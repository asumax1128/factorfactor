// Ver.6.50: an A-mode match is saved exactly once on the real page: reload during the match, a result that arrives late, a save that
// failed while offline, entering the finished room again, leaving on purpose, and a class tournament in A mode.
const assert = require("node:assert/strict");
const { chromium, context, drag, sleep } = require("./browser-harness.cjs");
const key = (gid) => require("../src/match-log-next.cjs").safeId(`r-${"1234"}-${gid}`);
const ME = "me-uid", X = "x-uid", CODE = "1234", ROOM = "games/factor/rooms/" + CODE, STATS = "games/factor/accounts/ame/stats";
const BASE = { exp: 500, rating: 1500, maxRating: 1500, season: null, games: 20, w: 10, l: 10, streak: 2, maxStreak: 6, vs: { axx: { w: 1, l: 1, last: "l" } } };
async function open(b, { tour = false, onOperation = null } = {}) {
  const month = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7), names = { [ME]: "Me", [X]: "Ex" };
  const tree = { games: { factor: { accounts: { ame: { name: "Me", stats: { ...structuredClone(BASE), season: month } }, axx: { name: "Ex", stats: { rating: 1500 } } },
    rooms: { [CODE]: { meta: { host: "host-uid", createdAt: Date.now(), tour }, players: { [X]: { name: "Ex", acct: "axx", joinedAt: 1 } }, state: tour ? { phase: "lobby", tour: true, mode: "A", diff: "easy" } : { phase: "lobby", mode: "A", diff: "easy" } } } } } };
  const t = await context(b, { tree, uid: ME, account: { key: "ame", name: "Me" }, onOperation }), p = t.page, room = () => tree.games.factor.rooms[CODE];
  const put = async (path, v) => { const ks = path.split("/"); let n = tree; for (const k of ks.slice(0, -1)) n = n[k] ||= {}; n[ks.at(-1)] = v; await p.evaluate((o) => window.__fbApply && window.__fbApply(o), { kind: "set", path, v }).catch(() => {}); };
  const lobby = async () => { await p.getByRole("button", { name: "オンライン対戦（ロビー）", exact: true }).click(); await p.getByPlaceholder("部屋コード4桁").or(p.locator("[data-b2-recover]")).first().waitFor(); };   // a result that is ready can replace the lobby at once
  const join = async () => { await lobby(); await p.getByPlaceholder("部屋コード4桁").fill(CODE); await p.getByRole("button", { name: "参加", exact: true }).click(); };
  const s = { t, p, tree, room, put, lobby, join, gid: "", stats: () => tree.games.factor.accounts.ame.stats, prof: () => tree.games.factor.accounts.ame.prof || {}, pend: () => p.evaluate(() => JSON.parse(localStorage.getItem("fxf_a_pending_v1") || "[]")) };
  s.start = async () => {
    await join(); for (let i = 0; i < 80 && !(room().players || {})[ME]; i++) await sleep(50);
    const m = { gid: (tour ? "t" : "") + Date.now() + (tour ? "_0_0" : ""), seed: "room-a-save", startAt: Date.now() + 2500 }; s.gid = m.gid;
    const common = { names, accts: { [ME]: "ame", [X]: "axx" }, rt: { [ME]: 1500, [X]: 1500 }, nicks: {} };
    await put(ROOM + "/state", tour ? { phase: "tour", tour: true, mode: "A", diff: "easy", round: 0, rounds: [[{ a: ME, b: X, ...m }]], ...common } : { phase: "play", mode: "A", diff: "easy", qm: false, players: [X, ME], handi: {}, cpu: {}, ...m, ...common });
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
  s.saved = async (n = 21) => { for (let i = 0; i < 160 && s.stats().games !== n; i++) await sleep(100); assert.equal(s.stats().games, n, "the match is saved"); };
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
  async "leaving on purpose: no record, as before, and no open start is left behind"(b) {
    const s = await open(b), { p } = s; await s.start(); p.on("dialog", (d) => d.accept()); await p.locator(".pf-exit").click(); await p.getByPlaceholder("部屋コード4桁").waitFor();
    for (let i = 0; i < 60 && s.stats().ml.e?.[key(s.gid)]; i++) await sleep(50); assert.equal(s.stats().ml.e?.[key(s.gid)], undefined); assert.equal((await s.pend()).length, 0);
    await s.finish(X); await sleep(6000); assert.equal(s.stats().games, 20); assert.equal(s.stats().streak, 2); await s.still();
  },
  async "class tournament in A mode: reload in the final, the win and the title count are saved once"(b) {
    const s = await open(b, { tour: true }), { p } = s; await s.start(); await p.reload(); await s.finish(ME, 5); await s.lobby(); await p.locator("[data-b2-recover=saved]").waitFor({ timeout: 30000 }); await s.saved(); await s.confirmed();
    assert.deepEqual([s.stats().w, s.stats().tourWins, s.stats().exp], [11, 1, 535]); await s.still();
  },
};
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" }); let bad = 0;
  try { await Promise.all(Object.entries(scenes).map(async ([name, f]) => { try { await f(b); console.log("PASS " + name); } catch (e) { bad++; console.error("FAIL " + name + "\n", e); } })); } finally { await b.close(); }
  assert.equal(bad, 0);
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
