// Ver.6.50: an A-mode match is saved exactly once on the real page: reload during the match, a result that arrives late, a save that
// failed while offline, entering the finished room again, leaving on purpose, and a class tournament in A mode.
const assert = require("node:assert/strict");
const { chromium, context, drag, sleep } = require("./browser-harness.cjs");
const key = (gid) => require("../src/match-log-next.cjs").safeId(`r-${"1234"}-${gid}`);
const ME = "me-uid", X = "x-uid", CODE = "1234", ROOM = "games/factor/rooms/" + CODE, STATS = "games/factor/accounts/ame/stats";
const BASE = { exp: 500, rating: 1500, maxRating: 1500, season: null, games: 20, w: 10, l: 10, streak: 2, maxStreak: 6, vs: { axx: { w: 1, l: 1, last: "l" } } };
async function open(b, { tour = false, host = false, more = [], onOperation = null } = {}) {
  const month = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7), names = { [ME]: "Me", [X]: "Ex" };
  const tree = { games: { factor: { accounts: { ame: { name: "Me", stats: { ...structuredClone(BASE), season: month } }, axx: { name: "Ex", stats: { rating: 1500 } } },
    rooms: { [CODE]: { meta: { host: host ? ME : "host-uid", createdAt: Date.now(), tour }, players: { [X]: { name: "Ex", acct: "axx", joinedAt: 1 } }, state: tour ? { phase: "lobby", tour: true, mode: "A", diff: "easy" } : { phase: "lobby", mode: "A", diff: "easy" } } } } } };
  const t = await context(b, { tree, uid: ME, account: { key: "ame", name: "Me" }, onOperation }), p = t.page, room = () => tree.games.factor.rooms[CODE];
  const put = async (path, v) => { const ks = path.split("/"); let n = tree; for (const k of ks.slice(0, -1)) n = n[k] ||= {}; n[ks.at(-1)] = v; await p.evaluate((o) => window.__fbApply && window.__fbApply(o), { kind: "set", path, v }).catch(() => {}); };
  const lobby = async () => { await p.getByRole("button", { name: "オンライン対戦（ロビー）", exact: true }).click(); await p.getByPlaceholder("部屋コード4桁").or(p.locator("[data-b2-recover]")).first().waitFor(); };   // a result that is ready can replace the lobby at once
  const join = async () => { await lobby(); await p.getByPlaceholder("部屋コード4桁").fill(CODE); await p.getByRole("button", { name: "参加", exact: true }).click(); };
  const s = { t, p, tree, room, put, lobby, join, gid: "", stats: () => tree.games.factor.accounts.ame.stats, prof: () => tree.games.factor.accounts.ame.prof || {}, pend: () => p.evaluate(() => JSON.parse(localStorage.getItem("fxf_a_pending_v1") || "[]")) };
  s.start = async () => {
    await join(); for (let i = 0; i < 80 && !(room().players || {})[ME]; i++) await sleep(50);
    const m = { gid: (tour ? "t" : "") + Date.now() + (tour ? "_0_0" : ""), seed: "room-a-save", startAt: Date.now() + 2500 }; s.gid = m.gid;
    const common = { names, accts: { [ME]: "ame", [X]: "axx" }, rt: { [ME]: 1500, [X]: 1500 }, nicks: {} };
    for (const u of more) { await put(`${ROOM}/players/${u}`, { name: u, joinedAt: 2 }); names[u] = u; }
    await put(ROOM + "/state", tour ? { phase: "tour", tour: true, mode: "A", diff: "easy", round: 0, rounds: [[{ a: ME, b: X, ...m }]], ...common } : { phase: "play", mode: "A", diff: "easy", qm: false, players: [X, ME, ...more], handi: {}, cpu: {}, ...m, ...common });
    await p.locator("[data-btile]").first().waitFor({ timeout: 15000 });
    for (let i = 0; i < 60 && !/\|ro\|/.test(s.stats().ml?.e?.[key(s.gid)] || ""); i++) await sleep(50);
    assert.match(s.stats().ml.e[key(s.gid)], /\|ro\|/, "the start is saved before the result"); assert.equal((await s.pend()).length, 1); assert.equal(s.stats().games, 20);
  };
  // the rest of the match, played by the other clients while this page is (or is not) there
  s.finish = async (winner, mine = 0) => {
    const at = Date.now(), claims = { ...(room().claims || {})[s.gid] }; let q = Object.keys(claims).length;
    for (let i = 0; q < 10; q++, i++) claims[q] = { uid: i < mine ? ME : X, at: at - (12 - q) * 100, j: i < mine ? "Perfect" : "Good" };
    await put(`${ROOM}/claims/${s.gid}`, claims);
    await put(`${ROOM}/result/${s.gid}`, { winner, reason: "points", rank: { [ME]: winner === ME ? 1 : 2, [X]: winner === X ? 1 : 2 }, at, sc: {} }); return at;
  };
  s.quit = async () => { p.once("dialog", (d) => { assert.match(d.message(), /負けになります/); d.accept(); }); await p.locator(".pf-exit").click(); };
  s.lost = (exp) => { const r = s.stats(); assert.deepEqual([r.games, r.w, r.l, r.A.l, r.streak, r.maxStreak, r.exp, r.rating, r.vs.axx.l, r.vs.axx.last], [21, 10, 11, 1, 0, 6, exp, 1484, 2, "l"]); assert.match(r.ml.e[key(s.gid)], /\|rl/); assert(r.roomSeen[s.gid]); };
  s.saved = async (n = 21) => { for (let i = 0; i < 160 && s.stats().games !== n; i++) await sleep(100); if (s.stats().games !== n) console.log("DBG", JSON.stringify([s.gid, s.room().ko, s.room().result, s.room().players, s.room().state.phase, s.stats().ml, await s.pend(), t.errors]).slice(0, 2500), (await p.locator("body").innerText()).slice(0, 500)); assert.equal(s.stats().games, n, "the match is saved"); };
  s.confirmed = async () => { for (let i = 0; i < 160 && (await s.pend()).length; i++) await sleep(100); assert.equal((await s.pend()).length, 0, "the note on this device is cleared once the server confirmed the save"); };
  s.learned = () => Object.values(s.prof().lv || {}).reduce((a, x) => a + x.n, 0);
  s.still = async () => { const one = JSON.stringify([s.stats(), s.learned()]); await p.reload(); await lobby(); await sleep(7000); assert.equal(await p.locator("[data-b2-recover]").count(), 0, "nothing is offered again"); assert.equal(JSON.stringify([s.stats(), s.learned()]), one, "opening the page again adds nothing"); assert.deepEqual(t.errors, []); await t.ctx.close(); };
  return s;
}
const scenes = {
  async "reload during the match: the result that arrives while away is received once, with the wrong answer of before the reload"(b) {
    const s = await open(b), { p } = s; await s.start();
    await drag(p, false); for (let i = 0; i < 40 && !(await s.pend())[0]?.miss; i++) await sleep(50); assert.equal((await s.pend())[0].miss, 1);
    await p.reload(); const at = await s.finish(ME, 7); await s.put(ROOM + "/state", { phase: "play", mode: "A", gid: "another-match", players: [X, "z"], startAt: Date.now() });   // a rematch without this player has already started
    await s.lobby(); await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed();
    const r = s.stats(); assert.deepEqual([r.w, r.A.w, r.streak, r.revenges, r.otetsuki, r.calmWins, r.accuracy10, r.vs.axx.last], [11, 1, 3, 1, 1, undefined, undefined, "w"]);
    assert.equal(r.exp, 500 + 30 + 7); assert.equal(r.rating, 1516); assert.equal(r.last, at, "the real match time"); assert.match(r.ml.e[key(s.gid)], /\|rw/); assert(r.roomSeen[s.gid]); assert(s.learned() > 0);
    await s.still();
  },
  async "entering the finished room again: nothing is added"(b) {
    const s = await open(b), { p } = s; await s.start(); await s.finish(X, 2); await s.saved(); await s.confirmed();
    const one = JSON.stringify([s.stats(), s.learned()]); assert.deepEqual([s.stats().l, s.stats().streak, s.stats().maxStreak, s.stats().exp], [11, 0, 6, 517]); assert.equal(s.stats().rating, 1484);
    await p.reload(); await s.join(); await p.locator("[data-result-scroll]").waitFor({ timeout: 15000 }); await sleep(2500);
    assert.equal(JSON.stringify([s.stats(), s.learned()]), one); await s.still();
  },
  async "offline at the end: the save fails, the match is received after the connection is back"(b) {
    let cut = false; const s = await open(b, { onOperation: async (op) => { if (cut && op.path === STATS) throw Error("NETWORK"); } }), { p } = s; await s.start();
    cut = true; await s.finish(ME, 3); await p.locator("[data-result-scroll]").waitFor({ timeout: 15000 }); await sleep(1500); assert.equal(s.stats().games, 20); assert.equal((await s.pend()).length, 1);
    await p.reload(); await s.lobby(); await p.locator("[data-b2-recover=failed]").waitFor({ timeout: 40000 }); assert.equal(s.stats().games, 20, "still offline: nothing saved, nothing lost");
    cut = false; await p.getByRole("button", { name: "再試行", exact: true }).click();
    await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed(); assert.deepEqual([s.stats().w, s.stats().exp, s.stats().rating, s.stats().streak], [11, 533, 1516, 3]); await s.still();
  },
  async "entering the room again during the match: the rest is played and saved once; the earlier wrong answer is kept"(b) {
    const s = await open(b), { p } = s; await s.start(); await drag(p, false); for (let i = 0; i < 40 && !(await s.pend())[0]?.miss; i++) await sleep(50);
    await p.reload(); await s.join(); await p.locator("[data-btile]").first().waitFor({ timeout: 15000 }); await sleep(600); await s.finish(ME, 8); await s.saved(); await s.confirmed();
    assert.deepEqual([s.stats().w, s.stats().exp, s.stats().otetsuki, s.stats().calmWins], [11, 538, 1, undefined]); await s.still();
  },
  async "leaving on purpose: recorded once as a loss; the one who stays gets the win; a reload and entering again add nothing"(b) {
    const s = await open(b), { p } = s; await s.start(); await s.put(`${ROOM}/claims/${s.gid}`, { 0: { uid: ME, at: Date.now(), j: "Perfect" } }); await s.quit();
    await s.saved(); await s.confirmed(); s.lost(515 + 1);
    const r = s.room().result[s.gid]; assert.deepEqual([r.winner, r.reason, r.rank], [X, "leave", { [X]: 1, [ME]: 2 }]); assert.equal(s.room().ko[s.gid][ME].left, true); assert.equal((s.room().players || {})[ME], undefined);
    const one = JSON.stringify([s.stats(), s.learned(), r]);
    await p.reload(); await s.join(); await p.locator("[data-result-scroll]").waitFor({ timeout: 15000 }); await sleep(2500); assert.equal(JSON.stringify([s.stats(), s.learned(), s.room().result[s.gid]]), one); await s.still();
  },
  async "leaving, and a reload at the same moment: one loss"(b) {
    const s = await open(b), { p } = s; await s.start(); await s.quit(); await p.locator("[data-a-quitting]").waitFor(); await p.reload(); await s.lobby();
    for (let i = 0; i < 20 && !s.room().result?.[s.gid]; i++) await sleep(50);
    if (!s.room().result?.[s.gid]) await s.put(`${ROOM}/result/${s.gid}`, { winner: X, reason: "leave", rank: { [X]: 1, [ME]: 2 }, at: Date.now(), sc: {} });   // the page died before it could write: the other client does, 8 s later
    await s.saved(); await s.confirmed(); s.lost(515); await s.still();
  },
  async "reload first, then enter again and leave: one loss"(b) {
    const s = await open(b), { p } = s; await s.start(); await p.reload(); await s.join(); await p.locator("[data-btile]").first().waitFor({ timeout: 15000 }); await sleep(500); await s.quit(); await s.saved(); await s.confirmed(); s.lost(515); await s.still();
  },
  async "leaving while the save fails: the note stays on this device and the loss is received later, once"(b) {
    let cut = false; const s = await open(b, { onOperation: async (op) => { if (cut && op.path === STATS) throw Error("NETWORK"); } }), { p } = s; await s.start(); cut = true; await s.quit(); await p.locator("[data-a-quitting]").waitFor({ state: "detached" }); await sleep(1500);
    assert.equal(s.stats().games, 20); assert.equal((await s.pend()).length, 1); await p.reload(); await s.lobby(); await p.locator("[data-b2-recover=failed]").waitFor({ timeout: 40000 }); assert.equal(s.stats().games, 20);
    cut = false; await p.getByRole("button", { name: "再試行", exact: true }).click(); await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed(); s.lost(515); await s.still();
  },
  async "the host of a room of three leaves with the most points: the others play on, the host gets one loss when they finish"(b) {
    const s = await open(b, { host: true, more: ["y-uid"] }), { p } = s; await s.start(); await s.quit(); await p.getByPlaceholder("部屋コード4桁").waitFor();
    assert.equal(s.room().state.phase, "play", "the room is not closed"); assert.equal(s.room().result?.[s.gid], undefined, "two are still playing"); assert.equal(s.room().ko[s.gid][ME].left, true); assert.equal(s.stats().games, 20);
    await p.getByPlaceholder("部屋コード4桁").fill(CODE); await p.getByRole("button", { name: "参加", exact: true }).click(); await p.getByText("退出した試合です（負け）").waitFor(); assert.equal(await p.locator("[data-btile]").count(), 0, "no more answers"); await p.reload();
    const r = { winner: ME, reason: "points", rank: { [ME]: 1, [X]: 2, "y-uid": 3 }, at: Date.now(), sc: {} }; await s.put(`${ROOM}/claims/${s.gid}`, { 0: { uid: ME, at: r.at - 900, j: "Good" } }); await s.put(`${ROOM}/result/${s.gid}`, r);
    await s.lobby(); await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed(); assert.deepEqual([s.stats().w, s.stats().l, s.stats().streak, s.stats().vs.axx.l], [10, 11, 0, 2]); assert.deepEqual(s.room().result[s.gid], r, "the result of the room is not changed"); await s.still();
  },
  async "the opponent leaves before anyone scored: one win, and the result screen opens"(b) {
    const s = await open(b), { p } = s; await s.start(); const at = Date.now();
    await s.put(`${ROOM}/ko/${s.gid}/${X}`, { at, left: true }); await s.saved(); await s.confirmed(); await p.locator("[data-result-scroll]").waitFor({ timeout: 15000 });
    assert.deepEqual([s.stats().w, s.stats().l, s.stats().streak, s.stats().rating, s.room().result[s.gid].reason], [11, 10, 3, 1516, "leave"]);
    const r = s.room().result[s.gid]; delete r.aResult.events; await p.reload(); await s.join(); await p.locator("[data-result-scroll]").waitFor({ timeout: 15000 }); await sleep(1500);   // the database does not keep an empty list
    assert.equal(s.stats().games, 21); assert.equal(await p.getByText("うまく動かないところがありました").count(), 0); await s.still();
  },
  async "class tournament in A mode: leaving is one loss, and the opponent wins the match"(b) {
    const s = await open(b, { tour: true }), { p } = s; await s.start(); await s.quit(); await s.saved(); await s.confirmed(); s.lost(515); assert.equal(s.stats().tourWins, undefined); assert.equal(s.room().result[s.gid].winner, X); assert.equal(s.room().state.phase, "tour"); await s.still();
  },
  async "class tournament in A mode: reload in the final, the win and the title count are saved once"(b) {
    const s = await open(b, { tour: true }), { p } = s; await s.start(); await p.reload(); await s.finish(ME, 5); await s.lobby(); await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed();
    assert.deepEqual([s.stats().w, s.stats().tourWins, s.stats().exp], [11, 1, 535]); await s.still();
  },
};
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" }); let bad = 0;
  try { await Promise.all(Object.entries(scenes).filter(([n]) => !process.env.ONLY || new RegExp(process.env.ONLY).test(n)).map(async ([name, f]) => { try { await f(b); console.log("PASS " + name); } catch (e) { bad++; console.error("FAIL " + name + "\n", e); } })); } finally { await b.close(); }
  assert.equal(bad, 0);
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
