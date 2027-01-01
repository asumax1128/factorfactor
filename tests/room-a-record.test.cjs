// Ver.6.50: A-mode results go through the match-id save path. The REAL recordMatch of the page is compared with the frozen Ver.6.49 one
// (tests/record-match-649.fixture.txt, whose A branch had no match id), then the exactly-once rules are checked one by one.
process.env.WITH_ORDER = "1";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), crypto = require("node:crypto");
const { world, acct, clone, html, cut } = require("./a-batch-harness.cjs");
const ML = require("../src/match-log-next.cjs"), RA = require("../src/room-a-record.cjs"), Streak = require("../src/streak-next.cjs");
const OLD = fs.readFileSync("tests/record-match-649.fixture.txt", "utf8"), T0 = 1_800_000_000_000, MIN = 60000, DAY = 86400000;
assert.equal(crypto.createHash("sha256").update(OLD).digest("hex"), "bf7ca1bef224dd469c4dc5f84d3ea9675f627d9d82fdb4e83a8ef9533105736f", "the frozen Ver.6.49 recordMatch is untouched");
const rng = (n) => () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function page(init, old) {
  const rc = { at: {}, failed: {}, note: {}, a: {} };
  const w = world(init && clone(init), { globals: { B2_RCPT: rc }, extra: old ? [OLD] : [] });
  w.sandbox.window.StreakNext = Streak; w.rc = rc; w.now = T0; w.sandbox.fbNow = () => w.now; w.sandbox.Date = class extends Date { static now() { return w.now; } };
  w.save = (info) => w.api.recordMatch(acct, clone(info));
  w.open = (gid, startAt, opponents = [], prove = true) => { const s = w.db.value = w.db.value || {}; ML.open(s, { id: "r-1234-" + gid, kind: "r", opponents, startAt, now: startAt - 4000 }); if (prove) ML.prove(s, { id: "r-1234-" + gid, now: startAt - 3000 }); };
  return w;
}
const info = (gid, o, t, x = {}) => ({ sk: { id: "r-1234-" + gid, t, o, s: "r" }, outcome: o, mode: "A", vs: [], perfects: 0, comeback: false, dr: 0, tourWin: false, add: {}, max: {}, min: {}, or: {}, exp: 30, bot: false, ...x });
const game = (r, gid, t, mode = "A") => {   // one random result with every field BattleGame fills for mode A
  const o = "wwwlld"[Math.floor(r() * 6)], win = o === "w", p = Math.floor(r() * 6), vs = ["ax", "ay", "az"].filter(() => r() < 0.5).map((key) => ({ key, o: win ? "w" : r() < 0.8 ? o : "w" }));
  return info(gid, o, t, { mode, vs, perfects: p, comeback: win && r() < 0.3, dr: Math.round((win ? 1 : -1) * r() * 200) / 10, tourWin: win && r() < 0.1, exp: (win ? 30 : o === "d" ? 20 : 15) + p,
    add: { otetsuki: Math.floor(r() * 4), lv9p: Math.floor(r() * 2), ...(win && r() < 0.3 ? { shutouts: 1 } : {}), ...(win && r() < 0.3 ? { calmWins: 1 } : {}), ...(r() < 0.2 ? { accuracy10: 1 } : {}), ...(win && r() < 0.2 ? { giantWins: 1, giant250Wins: 1 } : {}), ...(win && r() < 0.2 ? { handiSelf: 1 } : {}) },
    max: { maxCombo: Math.floor(r() * 9) }, min: r() < 0.8 ? { bestMs: 700 + Math.floor(r() * 4000) } : {}, or: r() < 0.5 ? { lvP: 1 << Math.floor(r() * 9) } : {} });
};
// without the two bookkeeping fields of the new path; a missing streak (a first match that is a draw) reads as 0 everywhere, the new path writes the 0
const plain = (s) => { const { ml, roomSeen, ...rest } = clone(s); return { ...rest, streak: rest.streak || 0 }; };
const veteran = { games: 40, w: 20, l: 18, d: 2, exp: 900, rating: 1612.4, maxRating: 1640, seasonMax: 1640, season: "2026-10", streak: 4, maxStreak: 9, revenges: 3, lastDay: "2027-1-14", dayStreak: 3, maxDayStreak: 6, A: { w: 10, l: 9 }, vs: { ax: { w: 2, l: 3, last: "l" }, ay: { w: 1, last: "w" } }, bestMs: 1500, maxCombo: 4, perfects: 30, sk: { v: 1, n: 2, best: 5, n0: 2, l: {} } };

test("the same A results give the same stats as Ver.6.49, field by field, after every match (new, veteran; with and without a saved start)", async () => {
  let compared = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 7919), init = seed % 2 ? veteran : null, a = page(init, true), b = page(init, false);
    let t = T0;
    for (let i = 0; i < 90; i++) {   // more than the 64 entries the log keeps
      t += r() < 0.1 ? DAY : Math.floor((1.5 + r() * 30) * MIN); const g = "g" + i, x = game(r, g, t);
      if (r() < 0.8) b.open(g, t - 80000, x.vs.map((v) => v.key), r() < 0.8);
      a.now = b.now = t;
      const ra = await a.save(x), rb = await b.save({ ...x, id: g });
      assert.deepEqual(plain(b.db.value), plain(a.db.value), `seed ${seed} match ${i}`);
      assert.deepEqual(clone([rb.dr, rb.exp, rb.badges.map((z) => z.id)]), clone([ra.dr, ra.exp, ra.badges.map((z) => z.id)]), "the result screen gets the same numbers and titles");
      compared++;
    }
  }
  assert.equal(compared, 5400);
});
test("rooms that mix A and B: a B result alone saves exactly what Ver.6.49 saved; nobody ever gets less than before", async () => {
  const r = rng(4242);
  for (let k = 0; k < 200; k++) {   // B only
    const a = page(k % 2 ? veteran : null, true), b = page(k % 2 ? veteran : null, false); let t = T0;
    for (let i = 0; i < 12; i++) { t += Math.floor((1 + r() * 30) * MIN); const g = "b" + i, x = { ...game(r, g, t, "B"), id: g }; if (r() < 0.8) { const p = r() < 0.8; a.open(g, t - 80000, x.vs.map((v) => v.key), p); b.open(g, t - 80000, x.vs.map((v) => v.key), p); } a.now = b.now = t; if (r() < 0.2) a.rc.at[g] = b.rc.at[g] = t - 50000; await a.save(x); await b.save(x); }
    assert.deepEqual(clone(b.db.value), clone(a.db.value), "B: identical including the match log");
  }
  for (let k = 0; k < 200; k++) {   // A and B mixed
    const a = page(veteran, true), b = page(veteran, false); let t = T0;
    for (let i = 0; i < 20; i++) {
      t += Math.floor((1.5 + r() * 30) * MIN); const g = "m" + i, isB = r() < 0.5, x = game(r, g, t, isB ? "B" : "A"), opp = x.vs.map((v) => v.key);
      if (isB) a.open(g, t - 80000, opp); b.open(g, t - 80000, opp); a.now = b.now = t;
      await a.save(isB ? { ...x, id: g } : x); await b.save({ ...x, id: g });
      const pa = plain(a.db.value), pb = plain(b.db.value);
      for (const key of ["maxStreak", "revenges"]) { assert(pb[key] >= pa[key], key); delete pa[key]; delete pb[key]; }
      assert(pb.sk.best >= pa.sk.best); delete pa.sk.best; delete pb.sk.best;
      assert.deepEqual(pb, pa);
    }
  }
});
test("exactly once: the same match reported again (reload, a second tab, a retry) changes nothing and shows no gain", async () => {
  const w = page(veteran), t = T0; w.now = t; const x = { ...info("G1", "w", t, { vs: [{ key: "ax", o: "w" }], dr: 12, add: { shutouts: 1 } }), id: "G1" };
  w.open("G1", t - 60000, ["ax"]); const first = await w.save(x), one = clone(w.db.value);
  assert.equal(one.games, 41); assert.equal(one.exp, 930); assert.equal(one.revenges, 4); assert.equal(one.rating, 1624.4);
  w.now += 5000; const again = await w.save({ ...x, sk: { ...x.sk, t: t + 5000 } });
  w.rc.at.G1 = t; const late = await w.save(x);
  assert.deepEqual(clone(w.db.value), one); assert.equal(first.exp.after, 930);
  for (const r of [again, late]) assert.deepEqual(clone([r.dr, r.exp, r.badges]), [0, { before: 930, after: 930 }, []]);
});
test("late arrival with nothing newer saved = the same stats as an on-time save, at the real match time", async () => {
  for (const o of ["w", "l", "d"]) {
    const x = { ...info("G1", o, T0, { vs: [{ key: "ax", o }], dr: o === "w" ? 9 : -9, perfects: 2, add: { otetsuki: 1 }, max: { maxCombo: 7 } }), id: "G1" };
    const a = page(veteran), b = page(veteran); a.open("G1", T0 - 60000, ["ax"]); b.open("G1", T0 - 60000, ["ax"]);
    a.now = T0; await a.save(x);
    b.now = T0 + DAY + 3600e3; b.rc.at.G1 = T0; await b.save({ ...x, sk: { ...x.sk, t: b.now } });   // the next day
    assert.deepEqual(clone(b.db.value), clone(a.db.value), o);
  }
});
test("late arrival after newer matches: counted once, streak / revenge / days rebuilt in the order the matches were played", async () => {
  const play = async (order) => {
    const w = page(null), R = { G1: ["l", 0], G2: ["w", 10], G3: ["w", 20] };
    for (const g of ["G1", "G2", "G3"]) w.open(g, T0 + R[g][1] * MIN, ["ax"]);
    for (const g of order) { const [o, m] = R[g], t = T0 + (m + 2) * MIN; w.now = T0 + 60 * MIN; if (order.indexOf(g) > 0 || order[0] !== "G1") w.rc.at[g] = t; await w.save({ ...info(g, o, t, { vs: [{ key: "ax", o }], dr: 1 }), id: g }); }
    return w.db.value;
  };
  for (const order of [["G1", "G2", "G3"], ["G2", "G1", "G3"], ["G3", "G2", "G1"], ["G2", "G3", "G1"], ["G3", "G1", "G2"], ["G1", "G3", "G2"]]) {
    const s = await play(order), m = order.join();
    assert.deepEqual([s.games, s.w, s.l, s.exp, s.streak, s.revenges, s.dayStreak, s.sk.n], [3, 2, 1, 90, 2, 1, 1, 2], m);
    assert.equal(s.maxStreak, 2, m);
  }
});
test("a revenge is never counted twice when a missing result arrives afterwards", async () => {
  const w = page(null); const S = async (g, o, m, late) => { const t = T0 + m * MIN; w.now = late ? T0 + 90 * MIN : t; if (late) w.rc.at[g] = t; await w.save({ ...info(g, o, t, { vs: [{ key: "ax", o }] }), id: g }); };
  w.open("L1", T0, ["ax"]); await S("L1", "l", 2); w.open("X", T0 + 5 * MIN, ["ax"]); w.open("W1", T0 + 10 * MIN, ["ax"]); await S("W1", "w", 12);
  assert.equal(w.db.value.revenges, 1, "in order: the old rule"); await S("X", "l", 7, true); assert.equal(w.db.value.revenges, 1, "the missing loss arrives: still one");
  const v = page(null); v.now = T0; v.open("L1", T0, ["ax"]); v.open("W1", T0 + 5 * MIN, ["ax"]); v.open("W2", T0 + 10 * MIN, ["ax"]);
  const V = async (g, o, m, now) => { v.now = T0 + now * MIN; if (now !== m) v.rc.at[g] = T0 + m * MIN; await v.save({ ...info(g, o, T0 + m * MIN, { vs: [{ key: "ax", o }] }), id: g }); };
  await V("L1", "l", 2, 2); await V("W1", "w", 7, 40); await V("W2", "w", 12, 41); assert.equal(v.db.value.revenges, 1, "L, W, W is one revenge");
});
test("offline: a failed save is flagged and saving again later counts once", async () => {
  const w = page(veteran), db = w.sandbox.FB.db, ref = db.ref; w.now = T0; const x = { ...info("G9", "w", T0), id: "G9" };
  db.ref = () => ({ transaction: async () => { throw Error("NETWORK"); } });
  assert.equal((await w.save(x)).failed, true); assert.equal(w.rc.failed.G9, true); assert.equal(w.db.value.games, 40);
  db.ref = ref; w.rc.at.G9 = T0; w.now = T0 + 3600e3; await w.save(x); await w.save(x); assert.equal(w.db.value.games, 41); assert.equal(w.db.value.exp, 930);
});
test("a start that never got a result can be taken back: the next matches are not affected", async () => {
  const a = page(null), b = page(null), R = [["G1", 0], ["G3", 20]];
  for (const w of [a, b]) for (const [g, m] of R) { if (w === b && g === "G3") { w.open("G2", T0 + 10 * MIN, ["ax"]); ML.voidOpen(w.db.value, { id: "r-1234-G2" }); } w.open(g, T0 + m * MIN); w.now = T0 + (m + 2) * MIN; await w.save({ ...info(g, "w", w.now, { mode: "B" }), id: g }); }
  assert.deepEqual(plain(b.db.value), plain(a.db.value)); assert.equal(b.db.value.maxStreak, 2);
});
test("old day records (no zero padding) still continue the streak", async () => {
  const w = page({ games: 2, lastDay: "2027-1-14", dayStreak: 4, maxDayStreak: 4 }); w.now = Date.parse("2027-01-15T03:00:00Z");
  await w.save({ ...info("G1", "w", w.now), id: "G1" }); assert.deepEqual([w.db.value.lastDay, w.db.value.dayStreak, w.db.value.maxDayStreak], ["2027-01-15", 5, 5]);
  assert(!/canonDay/.test(html), "the inline copy is gone");
});
test("what a reload forgets is put back: wrong answers, the deficit, the quickest answer", async () => {
  const f = RA.facts({ claims: [{ uid: "x", at: 1000 }, { uid: "me", at: 5000 }, { uid: "_none", at: 30000 }, { uid: "me", at: 33900 }], miss: 2, me: "me", ids: ["me", "x"], startAt: 0, nextDelay: 1400, score: (c) => ({ x: c.length ? 50 : 0, me: c.length >= 2 ? 60 : 0 }) });
  assert.deepEqual(f, { miss: 2, behind: true, fast: 2500 });
  const bad = { ...info("G", "w", T0, { add: { otetsuki: 0, calmWins: 1, accuracy10: 1, shutouts: 1 } }) }, r = RA.restore(bad, f);
  assert.deepEqual([r.add, r.min, r.comeback], [{ otetsuki: 2, shutouts: 1 }, { bestMs: 2500 }, true]);
  assert.equal(RA.restore(bad, { miss: 0, behind: true, fast: null }).add.calmWins, 1, "no wrong answer: kept");
  assert.equal(RA.restore({ ...bad, outcome: "l" }, f).comeback, false); assert.equal(RA.restore(bad, undefined), bad, "no reload: untouched");
});
test("the pending list: one entry per match and account, foreign and finished matches are told apart", () => {
  const m = {}, st = { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }, e = { code: "1234", gid: "G", uid: "me", acct: "aa", at: T0, state: { players: ["me", "x"], accts: { me: "aa" }, startAt: T0 } };
  RA.put(e, st); RA.put({ ...e, miss: 1 }, st); RA.put({ ...e, acct: "ab" }, st); assert.equal(RA.load(st).length, 2); assert.equal(RA.find("G", "aa", st).miss, 1); RA.drop("G", "aa", st); assert.equal(RA.load(st).length, 1); m[RA.KEY] = "broken"; assert.deepEqual(RA.load(st), []);
  const d = (state, result, x = e) => RA.decide(x, { state, result }), res = { rank: { me: 1, x: 2 }, at: T0 + 1 };
  assert.equal(d({ phase: "play", gid: "G" }, null), "wait"); assert.equal(d({ phase: "play", gid: "H" }, res), "ready", "a rematch has started: the result is still received"); assert.equal(d({ phase: "play", gid: "H" }, null), "gone"); assert.equal(d({ phase: "closed" }, null), "gone"); assert.equal(d(null, null), "gone");
  assert.equal(d({ phase: "tour", round: 0, rounds: [[{ gid: "G" }]] }, null), "wait"); assert.equal(d({ phase: "tour", round: 1, rounds: [[{ gid: "G" }], [{ gid: "Z" }]] }, null), "gone");
  assert.equal(d(null, res, { ...e, acct: "ab" }), "other"); assert.equal(d(null, { rank: { x: 1 }, at: 1 }), "other");
  assert.equal(RA.matchTime(e, res, T0 + 2), T0 + 1); assert.equal(RA.matchTime(e, { at: T0 - 15001 }, T0), null); assert.equal(RA.matchTime(e, { at: T0 - 1 }, T0), T0 - 1, 'left during the countdown'); assert.equal(RA.matchTime(e, { at: T0 + 99999 }, T0), null);
});
test("page wiring: rooms and tournaments in A mode go through RoomA; the room's own data keeps its rules", () => {
  assert.match(html, /return <RoomA key=\{m\.gid\}/); assert.match(html, /const Play = practice \? BattleGame : RoomA;/); assert.match(html, /<BattleGame \{\.\.\.props\} state=\{\{ \.\.\.state, rules: 'b2' \}\}/);
  assert(!/\['claims', 'ev', 'live', 'result', 'ko'\]\.map\(p => fref\(`rooms\/\$\{code\}/.test(cut("async function startMatch", "const tourRoundLabel")), "starting the next match keeps the earlier results");
});

test('leaving on purpose: the ranks of the page, always a loss for the one who left, and nobody waits for a match without players', () => {
  const RA = require('../src/room-a-record.cjs'), page = (ids, sc, winner) => {   // BattleGame.writeResult, as it is in the page
    const rank = {}, order = [...ids].sort((a, b) => (a === winner ? -1 : b === winner ? 1 : 0) || (sc[b] || 0) - (sc[a] || 0));
    order.forEach((u, i) => { const p = order[i - 1]; rank[u] = (i > 0 && p !== winner && (sc[u] || 0) === (sc[p] || 0)) ? rank[p] : i + 1; }); return rank;
  };
  for (const pts of [[0, 0, 0, 0], [10, 20, 20, 5], [50, 50, 0, 0], [7, 30, 2, 2]]) for (const winner of ['a', 'b', 'c', 'd']) { const ids = ['a', 'b', 'c', 'd'], sc = Object.fromEntries(ids.map((u, i) => [u, pts[i]])); assert.deepEqual(RA.exitResult({ ids, sc, winner, at: 1 }).rank, page(ids, sc, winner)); }
  const r = (rank, o = {}) => ({ winner: 'a', rank, ...o }), L = (x) => { const y = RA.asLoss(x, 'a'); return [y.rank, y.winner, !!y.draw]; };
  assert.deepEqual(L(r({ a: 1, b: 2, c: 3 })), [{ a: 2, b: 1, c: 3 }, 'b', false]);
  assert.deepEqual(L(r({ a: 1, b: 1 }, { winner: '', draw: true })), [{ a: 2, b: 1 }, 'b', false]);
  assert.deepEqual(L(r({ a: 1, b: 2, c: 2 })), [{ a: 3, b: 1, c: 1 }, '', false]);
  const lost = r({ a: 2, b: 1 }); assert.equal(RA.asLoss(lost, 'a'), lost, 'already a loss: untouched'); assert.equal(RA.asLoss(null, 'a'), null);
  const e = { uid: 'a', quit: 1000, state: { players: ['a', 'b', 'c'] } }, go = (x, o, now = 20000) => RA.abandoned({ ...e, ...x }, o, now);
  assert.equal(go({}, { what: 'wait', players: { b: {} }, ko: {} }), false, 'someone plays on'); assert.equal(go({}, { what: 'wait', players: { b: {} }, ko: { b: 1 } }), true);
  assert.equal(go({}, { what: 'wait', players: null, ko: null }), true); assert.equal(go({}, { what: 'wait', players: null }, 5000), false, 'not at once'); assert.equal(go({}, { what: 'gone' }, 1001), true);
  assert.equal(go({ quit: undefined }, { what: 'gone' }), false, 'a reload is not a leave');
});
