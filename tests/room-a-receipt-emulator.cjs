// Ver.6.50, emulator only (demo project): an A-mode result against a real RTDB with the current candidate rules (the rules did not change).
// The REAL recordMatch / flushOnlineLearn / openMatch / b2Confirm of the page; counterpart of tests/room-b2-receipt-emulator.cjs.
const { start, sleep, DAY, jst, assert } = require('./room-b2-emulator-lib.cjs'), { set, ref } = require('firebase/database'), { assertFails } = require('@firebase/rules-unit-testing');
(async () => {
  const E = await start(['aa', 'ax'], () => ({ stats: { games: 5, w: 2, l: 3, streak: 1, maxStreak: 4, exp: 100, rating: 1500, lastDay: jst(Date.now() - DAY), dayStreak: 2, maxDayStreak: 2, vs: { ax: { l: 1, last: 'l' } } } }));
  try {
    const me = E.owner, now = Date.now(), code = '4650', acct = { key: 'aa' }, rows = [{ lv: 1, pid: null, ok: true, ms: 1200 }];
    const rec = (gid, o, t = Date.now()) => ({ id: gid, outcome: o, mode: 'A', dr: o === 'w' ? 16 : -16, exp: o === 'w' ? 30 : 15, perfects: 0, vs: [{ key: 'ax', o }], add: { otetsuki: 1 }, max: { maxCombo: 3 }, min: { bestMs: 900 }, or: {}, sk: { id: `r-${code}-${gid}`, t, o, s: 'r' } });
    const spec = (gid, startAt) => ({ id: `r-${code}-${gid}`, kind: 'r', opponents: ['ax'], startAt }), stats = () => E.read('aa', 'stats');
    // rules: the earlier match stays readable after the next one started; a player who left reads it, and cannot change its result
    const other = await E.open(), base = `games/factor/rooms/${code}`;
    await E.env.withSecurityRulesDisabled((c) => set(ref(c.database(), base), { meta: { host: other.uid, createdAt: now }, players: { [other.uid]: { name: 'Host', joinedAt: 1 } }, state: { phase: 'play', mode: 'A', gid: 'G1', players: [other.uid, me.uid], startAt: now },
      claims: { G1: [{ uid: me.uid, at: now, j: 'Good' }] }, result: { G1: { winner: me.uid, reason: 'points', rank: { [me.uid]: 1, [other.uid]: 2 }, at: now } } }));
    await other.db.ref(base + '/ev').remove(); await other.db.ref(base + '/state').set({ phase: 'play', mode: 'A', diff: 'easy', qm: false, gid: 'G2', seed: 's', startAt: now + 5000, players: [other.uid, me.uid], names: {}, accts: {}, handi: {}, rt: {}, cpu: {}, nicks: {} });
    const seen = await Promise.all(['result', 'claims', 'live', 'ko'].map((p) => me.db.ref(`${base}/${p}/G1`).get())); assert.equal(seen[0].val().winner, me.uid); assert.equal(seen[1].val()[0].uid, me.uid);
    assert.equal((await me.db.ref(base + '/state').get()).val().gid, 'G2'); await assertFails(me.db.ref(`${base}/result/G1/winner`).set(other.uid));
    console.log('PASS rules (unchanged): the next match starts without deleting the earlier result; a player who left can still read it and cannot change it');
    // leaving on purpose: the page marks itself as left, then writes the result while it is still in the list of players
    await me.db.ref(`${base}/players/${me.uid}`).set({ name: 'Me', joinedAt: 2 });
    const once = (path, v) => me.db.ref(path).transaction((cur) => (cur ? undefined : v));
    assert.equal((await once(`${base}/ko/G2/${me.uid}`, { at: Date.now(), left: true })).committed, true);
    const exit = require('../src/room-a-record.cjs').exitResult({ ids: [other.uid, me.uid], sc: { [other.uid]: 0, [me.uid]: 30 }, winner: other.uid, at: Date.now() });
    assert.equal((await once(`${base}/result/G2`, exit)).committed, true); assert.equal((await once(`${base}/result/G2`, { ...exit, winner: me.uid })).committed, false);
    await me.db.ref(`${base}/players/${me.uid}`).remove(); const left = (await me.db.ref(`${base}/result/G2`).get()).val(); assert.deepEqual([left.winner, left.rank[me.uid]], [other.uid, 2]);
    await assertFails(me.db.ref(`${base}/result/G3`).set(exit));
    console.log('PASS leaving (rules unchanged): the leaving player writes its own exit and the result once, and reads it after leaving');
    // the result screen, a second tab and a retry at the same time
    const a = E.bind(me.db), b = E.bind(me.db), second = await E.open();
    await E.env.withSecurityRulesDisabled((c) => set(ref(c.database(), `games/factor/logins/aa/${second.uid}`), 'x'));
    const c2 = E.bind(second.db); assert.equal((await a.api.openMatch(acct, spec('G1', Date.now() + 2500))).saved, true); await sleep(2600);
    const rs = await Promise.all([a, b, c2, a].map((x) => x.api.recordMatch(acct, rec('G1', 'w')))); await Promise.all([a, b, c2].map((x) => x.api.flushOnlineLearn(acct, 'room:G1', rows, { battle: 1 })));
    let s = await stats(); assert(rs.every((r) => !r.failed)); assert.deepEqual([s.games, s.w, s.A.w, s.exp, s.rating, s.streak, s.maxStreak, s.revenges, s.otetsuki, s.dayStreak], [6, 3, 1, 130, 1516, 2, 4, 1, 1, 3]);
    assert.equal((await E.read('aa', 'prof')).lv.L1.n, 1, 'learning record once'); assert.deepEqual({ ...(await a.api.b2Confirm(acct, 'G1')) }, { ok: true });
    console.log('PASS reload / second device / retry at the same time: one match, one EXP, one rating change, one learning record');
    // offline: the save waits for the connection; the receipt from another page arrives first
    const off = E.bind(me.db); await a.api.openMatch(acct, spec('G2', Date.now() + 2000)); await sleep(2100); me.db.goOffline(); const waiting = off.api.recordMatch(acct, rec('G2', 'w')); await sleep(300);
    const late = E.bind(second.db); late.B2_RCPT.at.G2 = Date.now(); await late.api.recordMatch(acct, rec('G2', 'w')); await late.api.flushOnlineLearn(acct, 'room:G2', rows, {}); me.db.goOnline(); await waiting;
    s = await stats(); assert.deepEqual([s.games, s.w, s.exp, s.rating, s.streak, s.revenges], [7, 4, 160, 1532, 3, 1]); assert.equal((await late.api.b2Confirm(acct, 'G2')).ok, true);
    console.log('PASS offline and back: the waiting save and the receipt give one match');
    // a loss received after a newer win
    await a.api.openMatch(acct, spec('G3', Date.now() + 1500)); await sleep(3600); await a.api.openMatch(acct, spec('G4', Date.now() + 1500)); await sleep(1600); await a.api.recordMatch(acct, rec('G4', 'w'));
    const t3 = Date.now() - 2500; late.B2_RCPT.at.G3 = t3; await late.api.recordMatch(acct, rec('G3', 'l')); await late.api.recordMatch(acct, rec('G3', 'l')); s = await stats();
    assert.deepEqual([s.games, s.w, s.l, s.exp, s.streak, s.sk.n], [9, 5, 4, 205, 1, 1], 'the loss sits before the win'); assert.equal(s.sk.l[`r-${code}-G3`].t, t3);
    console.log('PASS late arrival: counted once, at its own place in the order');
  } finally { await E.close(); }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
