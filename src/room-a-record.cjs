'use strict';
// Ver.6.50: what the A mode (4-digit rooms and class tournaments) needs on top of the save path the timed B rooms use
// (recordMatch keyed by the match id, the match log stats.ml, the late-receipt screen, b2Confirm). Nothing here writes a result by itself.
//
//   1. the local list of A matches whose save is not confirmed yet (this device, registered accounts). An entry is made when the match STARTS,
//      so a reload, a closed tab or a lost connection can be settled later; it goes away only when the server confirmed the save.
//   2. what the page forgets on a reload but a record needs: the number of wrong answers, the 40-point deficit, the quickest answer.
//   3. the A rules for the order-dependent records. An A result that arrives in order counts exactly as the old A branch did
//      (streak -> maxStreak, official best, revenge by "the last result against this opponent was a loss"); only a result that arrives
//      after a newer match follows the match log's proof rules, like B.
const ML = require('./match-log-next.cjs');
const KEY = 'fxf_a_pending_v1', TTL = 24 * 3600000, MAX = 10;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const list = (x) => (Array.isArray(x) ? x : isObj(x) ? Object.values(x) : []);

// ---- 1. pending matches ------------------------------------------------------------------------------------------------------
const good = (e) => isObj(e) && e.code && e.gid && e.uid && e.acct && isObj(e.state) && num(e.at) !== null;
function load(store = localStorage) { try { const a = JSON.parse(store.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(good) : []; } catch (_) { return []; } }
function write(a, store) { try { store.setItem(KEY, JSON.stringify(a.slice(-MAX))); return true; } catch (_) { return false; } }
const find = (gid, acct, store = localStorage) => load(store).find((e) => e.gid === gid && e.acct === acct) || null;
const put = (e, store = localStorage) => good(e) && write([...load(store).filter((x) => x.gid !== e.gid || x.acct !== e.acct), e], store);
const drop = (gid, acct, store = localStorage) => write(load(store).filter((x) => x.gid !== gid || x.acct !== acct), store);
const expired = (e, now) => now - e.at >= TTL;

// What to do with a pending match, from the room as it is now. `state` must be read BEFORE `result` (a result is written before the room moves on).
//   wait   the match is still being played, or the read is not conclusive        gone   it ended without a result (nobody gets a record for it)
//   ready  the result is there                                                    other  not this player's match
function decide(e, { state, result }, now) {
  const ids = list(e.state.players), accts = e.state.accts || {};
  if (!ids.includes(e.uid) || (accts[e.uid] && accts[e.uid] !== e.acct)) return 'other';
  if (isObj(result)) return isObj(result.rank) && num(result.rank[e.uid]) !== null ? 'ready' : 'other';
  if (isObj(state) && state.phase === 'play' && state.gid === e.gid) return 'wait';
  if (isObj(state) && state.phase === 'tour' && list(list(state.rounds)[state.round || 0]).some((m) => m && m.gid === e.gid && !m.done)) return 'wait';
  return 'gone';
}
// The real match time of a late result: the server time on the result node. Out of range = unknown (leaving during the countdown is in range).
const matchTime = (e, result, now) => { const at = num(result && result.at); return at !== null && at >= (num(e.state.startAt) || 0) - 15000 && at <= now + 60000 ? at : null; };

// Leaving on purpose (e.quit = the server time of it) is a loss. Normally the room has a result: the others, or the leaving page, wrote it.
// exitResult: the same ranks BattleGame.writeResult gives for a forced winner (the winner first, the others by points, equal points share a rank).
function exitResult({ ids, sc = {}, winner, at }) {
  const pts = (u) => sc[u] || 0, order = [...ids].sort((a, b) => (a === winner ? -1 : b === winner ? 1 : 0) || pts(b) - pts(a)), rank = {};
  order.forEach((u, i) => { const p = order[i - 1]; rank[u] = i > 0 && p !== winner && pts(u) === pts(p) ? rank[p] : i + 1; });
  return { winner, reason: 'leave', rank, at, sc };
}
// Nobody is left to finish the match: the leaving player's loss does not wait for a result that never comes.
function abandoned(e, { what, players, ko }, now) {
  if (!num(e.quit)) return false;
  return what === 'gone' || (what === 'wait' && now - e.quit > 15000 && !list(e.state.players).some((u) => u !== e.uid && (players || {})[u] && !(ko || {})[u]));
}
// The others played on and the leaving player still had the most points: it stays a loss. The best of the others move up, nobody else changes.
function asLoss(r, me) {
  if (!isObj(r) || !isObj(r.rank) || r.rank[me] !== 1) return r;
  const rest = Object.keys(r.rank).filter((u) => u !== me), best = Math.min(...rest.map((u) => r.rank[u])), top = rest.filter((u) => r.rank[u] === best);
  return { ...r, draw: false, winner: top.length === 1 ? top[0] : '', rank: { ...r.rank, ...Object.fromEntries(top.map((u) => [u, 1])), [me]: top.length + 1 } };
}

// ---- 2. what a reload forgets ------------------------------------------------------------------------------------------------
// claims = [{uid, at}] in question order; score(claims) = the points per player; returns { miss, behind, fast }
function facts({ claims, miss = 0, me, ids, startAt, nextDelay, score }) {
  let behind = false, fast = null;
  claims.forEach((c, q) => {
    if (c && c.uid === me && num(c.at) !== null) {
      const prev = q ? num(claims[q - 1] && claims[q - 1].at) : null, t = q ? (prev === null ? startAt : prev) + nextDelay : startAt, ms = Math.max(0, c.at - t);
      fast = fast === null ? ms : Math.min(fast, ms);
    }
    if (!behind) { const sc = score(claims.slice(0, q + 1)); behind = Math.max(0, ...ids.filter((u) => u !== me).map((u) => sc[u] || 0)) - (sc[me] || 0) >= 40; }
  });
  return { miss, behind, fast };
}
// The result screen was opened after a reload: put the forgotten facts back into the record (never the other way round).
function restore(info, f) {
  if (!f) return info;
  const add = { ...info.add }, min = { ...info.min }, miss = Math.max(num(add.otetsuki) || 0, num(f.miss) || 0);
  add.otetsuki = miss;
  if (miss > 0) { delete add.calmWins; delete add.accuracy10; }
  if (num(f.fast) !== null) min.bestMs = Math.min(num(min.bestMs) === null ? Infinity : min.bestMs, Math.round(f.fast));
  return { ...info, add, min, comeback: !!info.comeback || (info.outcome === 'w' && !!f.behind) };
}

// ---- 3. the order-dependent records ------------------------------------------------------------------------------------------
// Call between ML.begin and ML.settle. late = received after the fact. An A result is "in order" when nothing newer is in the log.
function inOrder(s, id, late) {
  if (!late) return true;
  const a = ML.entries(s.ml), key = ML.safeId(id);
  return a.length > 0 && a[a.length - 1].id === key && a[a.length - 1].r === 'o';
}
// The last result against an opponent: stats.vs[key].last, unless the log knows a newer one that arrived late (that one does not touch `last`).
function lostLast(s, key, last) {
  if (last !== 'l') return false;
  let o = null;
  for (const e of ML.entries(s.ml)) {
    if (e.r === 'x') o = null;
    else if (['w', 'l', 'd'].includes(e.r) && e.f !== 'L') e.v.forEach((x) => { if (x.k === key) o = x.o || 'w'; });   // no outcome = a pair that is already counted
  }
  return o === null || o === 'l';
}
// This revenge is counted here and now: take the loss out of the log's own pairs, so a win that arrives late in between does not count it again.
function avenge(s, key) {
  const ml = s.ml, e = ML.entries(ml).reverse().find((x) => x.v.some((v) => v.k === key && v.o === 'l'));
  if (e) ml.e = { ...ml.e, [e.id]: ML.format({ ...e, v: e.v.map((v) => (v.k === key ? { k: key } : v)) }) };
  else if (Array.isArray(ml.f.pl)) ml.f = { ...ml.f, pl: ml.f.pl.filter((k) => k !== key) };
}
// Call after ML.finish for an in-order result: the same maxStreak / official best the old A branch gave. sk = the official best StreakNext set.
function keepInOrder(s, outcome, sk) {
  if (outcome === 'w') s.maxStreak = Math.max(num(s.maxStreak) || 0, num(s.streak) || 0);
  if (isObj(s.sk) && num(sk) !== null) s.sk.best = Math.max(num(s.sk.best) || 0, sk);
  s.ml.d = ML.digestOf(s);   // our own write: not another client's
}
module.exports = { KEY, TTL, MAX, load, find, put, drop, expired, decide, matchTime, exitResult, abandoned, asLoss, facts, restore, inOrder, lostLast, avenge, keepInOrder };
