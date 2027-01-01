const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  cp = require("node:child_process");
const { chromium, context, sleep } = require("./browser-harness.cjs");
const Babel = require("@babel/standalone");
// Ver.6.12: the AST audit pins the protected logic (math generation/judging, battle and online
// judging/scoring/rating, save/auth/rewards, ranking) EXACTLY against the last audited release.
// Presentation components are not pinned here; they are covered by the browser E2E below and the
// UI suites. A protected function may change only by deliberately moving PIN_BASE to a reviewed
// release commit (the previous test, against 56981bd + an allow-list, passed on PIN_BASE).
const PIN_BASE = "5f599f49c6aed811ea85805e01d92647988e9e41"; // Ver.6.11
const PROTECTED = {
  math: "gcd randInt randSign randNonZero factorKey toCoeffs multiply polyEqual formatLinear formatQuadraticFactor formatFactorTile formatPoly coprime genL1 genL2 genL3 genL4 genL5 genL6 genL7 genL8 genL9 getLevelWeights pickLevelForQuestion flipSign shiftConst foreignFactor genDummies buildBoard getJudgment buildReverseQuestion patternOf pairOf drillProblems hashSeed mulberry32 withSeed makeBank answerOf problemForA towerModProb towerSimProb",
  battle: "addOjama attackFor scoreA createBEngine bTarget BattleBoard GameA BattleGame",
  online: "rankOf ratingDelta matchOutcome openMatch recordMatch b2PendRaw b2PendWrite b2PendLoad b2PendAdd b2PendDrop b2Confirm swissStandings swissPair flushOnlineLearn fetchRatings makeBotProfile CpuBots",
  weekly: "weekKey weeklyInfo raidSchedule raidCalc chestRoll ensureWeekMeta settleWeek RaidPlay useBossGim",
  save: "levelOf addExp migrateGuest migrateGuestExtra applyLearn flushLearn statsTx keepFreezeOnLogin holdRetiredCounters acctKey acctLogin loadLS saveLS unlockTeacher fbStart makeLocalDb",
  ranking: "compareEntries dedupeByName withRanks aggregateTotalRanking fetchNetRanking submitNetScore loadRankingFromStorage saveRankingToStorage",
};
// Ver.6.15: the login screen is restyled. Its LOGIC stays pinned exactly: everything in the function except the returned markup
// (state, doLogin → acctLogin / migrateGuest) plus every behaviour attribute inside the markup (onClick, onChange, disabled, value,
// type, inputMode, maxLength, placeholder), so a changed handler, call or limit still fails. Colours, classes and layout are free.
const LOGIC_ONLY = ["AccountGate"], BEHAVIOUR_ATTRS = ["onClick", "onChange", "disabled", "value", "type", "inputMode", "maxLength", "placeholder"];
function logicOnly(jsx) {
  const ast = Babel.transform(jsx, { presets: ["react"], ast: true, code: false }).ast;
  const drop = ["loc", "start", "end", "leadingComments", "trailingComments", "innerComments", "extra"], j = (n) => JSON.stringify(n, (k, v) => (drop.includes(k) ? undefined : v));
  const out = {};
  for (const n of ast.program.body.filter((x) => x.type === "FunctionDeclaration" && LOGIC_ONLY.includes(x.id.name))) {
    // (The parsed tree is the React-transformed one: markup attributes are the props objects of the _jsx(...) calls.)
    const body = n.body.body, ret = body[body.length - 1];
    assert.equal(ret.type, "ReturnStatement", n.id.name + " ends with its markup");
    const attrs = [], keyOf = (p) => (p.key && (p.key.name || p.key.value)) || "";
    const walk = (x) => { if (!x || typeof x !== "object") return; if (x.type === "ObjectProperty" && BEHAVIOUR_ATTRS.includes(keyOf(x))) attrs.push([keyOf(x), j(x.value)]); for (const v of Object.values(x)) if (Array.isArray(v)) v.forEach(walk); else walk(v); };
    walk(ret.argument);
    // inputStyle (the old light colours of the inputs) is presentation, not logic.
    const logic = body.slice(0, -1).filter((st) => !(st.type === "VariableDeclaration" && st.declarations.every((d) => d.id.name === "inputStyle")));
    assert(attrs.length >= 8, "behaviour attributes found in the markup: " + attrs.length);
    out[n.id.name] = JSON.stringify({ params: j(n.params), logic: logic.map(j), attrs: attrs.sort((a, b) => (a.join() < b.join() ? -1 : 1)) });
  }
  return out;
}
const appSource = (html) =>
  html.match(/<script type="text\/plain" id="app-source">([\s\S]*?)<\/script>/)[1];
function functions(jsx) {
  const ast = Babel.transform(jsx, { presets: ["react"], ast: true, code: false }).ast;
  const drop = ["loc", "start", "end", "leadingComments", "trailingComments", "innerComments", "extra"];
  return Object.fromEntries(
    ast.program.body
      .filter((n) => n.type === "FunctionDeclaration")
      .map((n) => [n.id.name, JSON.stringify(n, (k, v) => (drop.includes(k) ? undefined : v))]),
  );
}
const baseJsx = appSource(cp.execFileSync("git", ["show", PIN_BASE + ":index.html"], { encoding: "utf8", maxBuffer: 20e6 }));
const nowJsx = appSource(fs.readFileSync("index.html", "utf8"));
const before = functions(baseJsx), after = functions(nowJsx);
const names = Object.values(PROTECTED).flatMap((s) => s.split(/\s+/));
assert.equal(new Set(names).size, names.length, "protected list has duplicates");
// Self-test: a one-token change inside a protected function is detected.
{
  const mutated = functions(nowJsx.replace(/function getJudgment\(([^)]*)\)\s*\{/, (m) => m + " void 0;"));
  assert.notEqual(mutated.getJudgment, after.getJudgment, "self-test: the audit must detect a changed protected function");
}
// Owner-approved re-pins (2026-11-13): a protected function whose reviewed new version replaces the Ver.6.11 baseline. It stays
// pinned EXACTLY (sha256 of the same comment/position-free AST), so any further change still fails here.
//  - acctLogin (Ver.6.20): only the failure kind → message mapping changed (network / write failure vs. wrong name or passphrase).
//    The auth flow, the database paths and values written, and the return shape are the audited ones.
//  - Ver.6.32 (owner-approved 2026-11-15, removal of the daily missions): three functions lose exactly one statement each.
//      flushLearn        the call  missionEvent(acct, ev)                      (nothing else)
//      flushOnlineLearn  the call  await missionEvent(acct, ev, matchId, ...)  (nothing else)
//      b2Confirm         the check of the mission mark mis.s['room:' + gid]    (the stats.roomSeen and prof.onlineLearnSeen checks stay)
//  - Ver.6.37 (owner-approved 2026-11-15, removal of the bounty system): only the bounty lines are removed.
//      fetchRatings  the bty parameter and the bounty read  const b = bountyOf(st); if (bty && b) bty[u] = b;
//      BattleGame    bty / bountyGot / bountyLost, the add.bountyWins / bountyExp record, "+ bountyGot" in the EXP sum, the two
//                    fields bountyGot / bountyLost of the result record, the bounty band, and bty={...} handed to VsCutIn
//    LINES_REMOVED below proves it mechanically: removing exactly those pieces (each occurring once in the function) from the
//    Ver.6.11 baseline gives exactly the function that is in the page now, and touches no other protected function.
//  - Ver.6.48 (owner-approved 2026-12-31, removal of old B "race to the end + manual specials" and C "2 vs 2"):
//      GameB       deleted with its screen: the only name taken off the protected list (102 -> 101)
//      CpuBots     stays pinned. Only the old B / C engine part is removed (createBEngine bot, its event listener, its tick / answer /
//                  special step and the values only it used); the A-mode claim logic is untouched
//      BattleGame  stays pinned. Only the old B / C branches are removed (GameB, their result order and survivors, the C counters, the C
//                  opponents filter = `others` in every other mode, viewRef and the engine cheer they used, their texts). The A-mode result
//                  and the timed B result (state.b2Final) and the recordMatch call are untouched
//  - Ver.6.49 (owner-approved 2026-12-31, removal of the unreachable old random match): pickGhost is deleted with its only caller
//      (summonBot) and is the only name taken off the protected list (101 -> 100). makeBotProfile stays (rated online opponents).
//  - Ver.6.50 (owner-approved 2027-01-01, A-mode rooms and tournaments move to the match-id save path): recordMatch is re-pinned. The list
//      stays at 100 names and no other protected function changed (BattleGame gets its match id from the caller: RoomA).
//        + RA / RA.restore   an A result carries info.id; facts a reload forgets are put back
//        + aNow / avenged / skBest / RA.keepInOrder   an A result that arrives in order changes the stats exactly as the old A branch did
//        - the inline day record used when StatsOrderNext is missing, and canonDay (src/stats-order-next.cjs reads the old date form)
//      tests/room-a-record.test.cjs compares it with the frozen Ver.6.49 function, B results byte for byte.
const REPINNED = {
  recordMatch: "d2b5b4c7946ff4be33a9c8f2a16ae5dbd6be7263a35cc9013ee12b908e79c58a",
  acctLogin: "e8ad9483db79f1ff74eddf0963d7d049a6400d8631cfa2dacae87ce662b9a14e",
  flushLearn: "1e4ab5aab5e790deb40d369fb31e6fbc22a0503ba078c6bdbfa2f716be4d8e62",
  flushOnlineLearn: "541c120704bafd2d8a65dcdee8e6dfcfd99fdbca525c0728c32e1ad1929f7603",
  b2Confirm: "b72af1ae642dab45835e9568a62c5bd08d4d78b4d819c38806351b0160c88a68",
  fetchRatings: "aadbfddb096eb24edcd97d11a806512744ece2655760ffaedf5416e09c34ab92",
  BattleGame: "277d8226f0fb03eb25d77646e7731e3e2a543aa89183c1c62a6d997ddfe00870",
  CpuBots: "e0c787f8d2e3001b568f4e0b5b0e01d28fe33d57e0c9e37c19ae0a7480870ef4",
};
const LINES_REMOVED = {
  flushLearn: [["    if (ev.ok || extra) missionEvent(acct, ev);\n", ""]],
  flushOnlineLearn: [["    await missionEvent(acct,ev,matchId,late?(rc.at[gid]!=null?jstDate(rc.at[gid]):'unknown'):undefined);}", "    }"]],
  b2Confirm: [["  if (matchDay && matchDay === jstDate()) { const mi = await ck('mis'); if (!mi || mi.d !== matchDay || !mi.s || !mi.s['room:' + gid]) return { ok: false, why: 'mis' }; }\n", ""]],
  fetchRatings: [
    ["async function fetchRatings(accts, bty) {", "async function fetchRatings(accts) {"],
    [" const b = bountyOf(st); if (bty && b) bty[u] = b;", ""],
  ],
  BattleGame: [
    ["    const bty = state.bty || {};\n", ""],
    ["    const bountyGot = practice ? 0 : others.filter(u => rel(u) === 'w' && bty[u]).reduce((a, u) => a + bty[u], 0);\n", ""],
    ["    if (bountyGot) { add.bountyWins = 1; add.bountyExp = bountyGot; }\n", ""],
    ["    const bountyLost = !practice && bty[me] && outcome === 'l' ? bty[me] : 0;\n", ""],
    [" + Math.min(10, perfects) + bountyGot;", " + Math.min(10, perfects);"],
    ["badges: [], exp: null, bountyGot, bountyLost });", "badges: [], exp: null });"],
    ["    if (bountyGot) setTimeout(() => { FX.band(`💰 懸賞金ゲット！ +${bountyGot} EXP`, { color: '#d4a017', sub: '連勝ストップ！', ms: 2200 }); fxSound('fever'); }, 900);\n", ""],
    [" bty={state.bty || {}}", ""],
    // Ver.6.48
    ["  const viewRef = useRef({ live, ko });\n  viewRef.current = { live, ko };\n", ""],
    ["      const eng = mine.current.eng;\n      if (isBm(mode) && eng && eng.cheer(CHEER_HEAL)) { FX.band('📣 応援パワー！', { color: '#ff7b00', sub: `観戦しているみんなの応援で 体力+${CHEER_HEAL}%`, ms: 1600 }); FX.flash('#ffd54a', 0.3, 250); }\n      else FX.band(", "      FX.band("],
    ["    const { live: L0, ko: K } = viewRef.current;\n    const L = u => (L0 || {})[u] || {};\n", ""],
    ["    if (mode === 'C') {\n      // C：勝ったチームの2人が1位、負けたチームの2人が2位\n      const T = state.tm || {}, wt = T[winner];\n      ids.forEach(u => { rank[u] = T[u] === wt ? 1 : 2; });\n      extra.team = wt == null ? -1 : wt;\n    } else if (mode === 'A') {\n", "    if (mode === 'A') {\n"],
    ["    } else {\n      const rest = ids.filter(u => u !== winner).sort((a, b) => {\n        const ka = !!(K && K[a]), kb = !!(K && K[b]);\n        if (ka !== kb) return ka ? 1 : -1;\n        if (ka) return ((K[b].at) || 0) - ((K[a].at) || 0);\n        return (L(b).c || 0) - (L(a).c || 0) || (L(b).score || 0) - (L(a).score || 0);\n      });\n      [winner, ...rest].forEach((u, i) => { rank[u] = i + 1; });\n    }\n", "    }\n"],
    ["    if (mode === 'C') {\n      const T = state.tm || {}, at = [...new Set(alive.map(u => T[u]))];\n      const allLeftC = ids.filter(u => ko[u]).every(u => ko[u].left);\n      if (at.length === 1) writeResult(alive[0], allLeftC ? 'leave' : 'ko');\n      else if (at.length === 0) writeResult([...ids].sort((a, b) => (ko[b].at || 0) - (ko[a].at || 0))[0], 'ko');\n      return;\n    }\n", ""],
    ["const outcome = mode === 'C' ? (result.team === (state.tm || {})[me] ? 'w' : 'l') : result.draw", "const outcome = result.draw"],
    ["    const foesR = mode === 'C' ? others.filter(u => (state.tm || {})[u] !== (state.tm || {})[me]) : others;\n", ""],
    ["const vs = foesR.filter(", "const vs = others.filter("],
    ["const opps = foesR.filter(", "const opps = others.filter("],
    ["    if (foesR.some(u =>", "    if (others.some(u =>"],
    ["result.reason === 'ko' && mode !== 'C') add.survivors", "result.reason === 'ko') add.survivors"],
    ["      if (mode === 'C') { add.cGames = 1; add.unites = es.unites; add.covers = es.covers; if (win) add.cWins = 1; }\n", ""],
    ["で${isBm(mode) ? '回復' : 'パワー'}）`", "でパワー）`"],
    [" N={N} viewRef={viewRef} claims={claims} onClear={u => writeResult(u, 'clear')} />}\n", " N={N} claims={claims} />}\n"],
    ["<VsCutIn tm={mode === 'C' ? state.tm : null} ids", "<VsCutIn ids"],
    ["{mode === 'A' ? `先に正解した人だけ得点！", "{`先に正解した人だけ得点！"],
    ["問は得点2倍` : mode === 'C' ? `${TEAM_INFO_C[(state.tm || {})[me] || 0].name}：体力は2人で共有！ 仲間の予告もカバー、息をあわせて合体攻撃` : `コンボで攻撃（${others.length > 1 ? '1位の人をねらう' : '相手へ'}）！ ゲージがたまったら必殺技`}</div>", "問は得点2倍`}</div>"],
    ["players, hc, mine, viewRef, muted, nicks", "players, hc, mine, muted, nicks"],
    ["  return wrap(mode === 'A' ? <GameA {...props} claims={claims} onEnd={() => writeResult(null, 'points')} /> : <GameB {...props} onClear={u => writeResult(u, 'clear')} />, true);", "  return wrap(<GameA {...props} claims={claims} onEnd={() => writeResult(null, 'points')} />, true);"],
  ],
  CpuBots: [
    ["function CpuBots({ code, state, bank, N, viewRef, claims, onClear }) {", "function CpuBots({ code, state, bank, N, claims }) {"],
    ["  const ids = state.players || [];\n  const gid = state.gid, mode = state.mode || 'B', diff = state.diff || 'easy';\n", "  const gid = state.gid;\n"],
    ["    const offs = [];\n", ""],
    [", planQ: null, lockUntil: 0, spAt: 0, useSp: Math.random() < (conf.sp == null ? 1 : conf.sp) };", ", planQ: null, lockUntil: 0 };"],
    ["      if (isBm(mode)) {\n        bot.eng = createBEngine({ code, gid, uid, ids, bank, N, diff, hc: (state.handi || {})[uid] || 0, tm: mode === 'C' ? state.tm : null, view: () => viewRef.current, sound: null, fx: null, onClear });\n        const r = fref(`rooms/${code}/ev/${gid}/${uid}`), fn = snap => bot.eng.receive(snap.val());\n        r.on('value', fn); offs.push(() => r.off('value', fn)); offs.push(() => bot.eng.dispose());\n        bot.eng.writeLive(true);\n      }\n", ""],
    ["      if (now < state.startAt) { bots.forEach(b => { if (b.eng) { b.eng.s.qStart = Date.now(); b.eng.s.lastT = Date.now(); } }); return; }\n", "      if (now < state.startAt) return;\n"],
    ["        if (isBm(mode)) {\n          const e = b.eng, s = e.s;\n          e.tick();\n          if (s.over) return;\n          if (!s.resolving && s.cur) {\n            if (b.planQ !== s.qStart) { b.planQ = s.qStart; b.plan = s.qStart + cpuThink(b.conf, s.cur.level); }\n            if (Date.now() >= b.plan) e.answer(Math.random() >= cpuMiss(b.conf, s.cur.level));\n          }\n          if (s.sp >= SP_MAX && b.useSp) {\n            if (!b.spAt) b.spAt = Date.now() + 600 + Math.random() * 1500;\n            else if (Date.now() >= b.spAt) { b.spAt = 0; e.special(s.hp < 40 ? 'heal' : s.pend.length ? 'shield' : 'big'); }\n          }\n        } else {\n", ""],
    ["at: TSV(), j }).catch(() => {});\n          }\n        }\n", "at: TSV(), j }).catch(() => {});\n          }\n"],
    ["    return () => { clearInterval(t); offs.forEach(f => f()); };", "    return () => { clearInterval(t); };"],
  ],
};
assert.equal(names.length, 100, "protected functions: 102 before Ver.6.48, minus GameB (6.48) and pickGhost (6.49); recordMatch is re-pinned in 6.50");
assert(!after.GameB && !after.pickGhost, "GameB and pickGhost are deleted");
const astHash = (s) => require("node:crypto").createHash("sha256").update(s).digest("hex");
for (const name of names) {
  assert.ok(before[name], "Protected function missing from the pin baseline: " + name);
  assert.ok(after[name], "Protected function removed: " + name);
  if (REPINNED[name]) {
    assert.notEqual(after[name], before[name], "Re-pin is stale (function equals the old baseline again): " + name);
    assert.equal(astHash(after[name]), REPINNED[name], "Re-pinned protected function changed: " + name + " (needs a new owner approval)");
  } else assert.equal(after[name], before[name], "Protected function changed: " + name + " (review it, then move PIN_BASE deliberately)");
}
for (const name of Object.keys(REPINNED)) assert.ok(names.includes(name), "re-pin names a protected function: " + name);
// Where a protected function sits in a source text (character offsets of the whole declaration).
const spanOf = (jsx, name) => {
  const n = Babel.transform(jsx, { presets: ["react"], ast: true, code: false }).ast.program.body.find((x) => x.type === "FunctionDeclaration" && x.id.name === name);
  assert.ok(n, "function found in the baseline: " + name);
  return [n.start, n.end];
};
for (const [name, pieces] of Object.entries(LINES_REMOVED)) {
  assert.ok(REPINNED[name], "a function with removed lines is re-pinned: " + name);
  const [a, b] = spanOf(baseJsx, name);
  let body = baseJsx.slice(a, b);
  for (const [from, to] of pieces) {
    assert.equal(body.split(from).length, 2, "each removed piece occurs exactly once in the baseline " + name + ": " + from.trim().slice(0, 60));
    body = body.replace(from, to);
  }
  const edited = functions(baseJsx.slice(0, a) + body + baseJsx.slice(b));
  assert.equal(edited[name], after[name], "the only change to " + name + " is the listed removed lines");
  for (const other of names) if (other !== name && before[other]) assert.equal(edited[other], before[other], "removing them touches no other protected function: " + other);
}
console.log("PASS re-pinned: flushLearn, flushOnlineLearn, b2Confirm (one mission statement each), fetchRatings (bounty lines only), BattleGame (bounty, old B / C) and CpuBots (old B / C) differ from Ver.6.11 by exactly the listed removed lines");
{
  const b0 = logicOnly(baseJsx), a0 = logicOnly(nowJsx);
  for (const name of LOGIC_ONLY) { assert.ok(b0[name] && a0[name], name + " found"); assert.equal(a0[name], b0[name], "Login logic changed: " + name + " (state / handlers / limits must stay as audited)"); }
  // Self-test: changing a handler call or a limit inside the login markup is detected; changing only a class is not.
  const swap = (from, to) => logicOnly(nowJsx.replace(from, to)).AccountGate;
  assert.notEqual(swap("doLogin(false); }}>ログイン", "doLogin(true); }}>ログイン"), a0.AccountGate, "self-test: handler change detected");
  assert.notEqual(swap("slice(0, 4))} placeholder=\"合言葉", "slice(0, 5))} placeholder=\"合言葉"), a0.AccountGate, "self-test: input limit change detected");
  assert.notEqual(swap("const r = await acctLogin(nm, pin, create);", "const r = await acctLogin(nm, pin, false);"), a0.AccountGate, "self-test: logic change detected");
  assert.equal(swap('className="lg-card"', 'className="lg-card x"'), a0.AccountGate, "self-test: styling-only change is allowed");
  console.log("PASS login logic (AccountGate state, handlers, limits) unchanged against Ver.6.11; markup/styling free");
}
console.log("PASS " + names.length + " protected functions unchanged (AST, exact) against Ver.6.11 " + PIN_BASE.slice(0, 7) + ": math/judging, battle/online scoring, save/auth/rewards, ranking");
(async () => {
  let b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  try {
    const t = await context(b, { account: { guest: true, name: "Guest" } }),
      p = t.page;
    await p.locator(".action-card.solo").click(); await p.locator('[data-solo-mode=play]').click();
    await p.getByRole("button", { name: "スタート", exact: true }).click();
    await p.locator("[data-tile-id]").first().waitFor();
    console.log("PASS solo battle");
    await p.reload();
    // Ver.6.13: the old メニュー sheet is gone; the learning room is the solo screen's 学びの部屋 card.
    await p.locator(".action-card.solo").click();
    await p.locator("[data-solo-mode=learn]").click();
    await p.getByText("レベル別の正答率と平均時間", { exact: true }).waitFor();
    console.log("PASS learning room");
    await p.reload();
    await p.locator('.action-card.solo').click(); await p.locator('[data-solo-mode=cpu]').click();
    await p
      .getByRole("button", { name: "CPUと練習スタート", exact: true })
      .click();
    await p.locator("[data-btile]").first().waitFor();
    console.log("PASS CPU battle");
    await p.reload();
    await p.getByRole("button", { name: /今週のボス/ }).click();
    await p.getByRole("button", { name: /出撃する/ }).click();
    await p.locator("[data-btile]").first().waitFor();
    console.log("PASS weekly raid");
    await p.reload();
    // Ver.6.30: the daily entries were removed (home tile, solo card, ranking hub). The home must not offer them.
    await p.locator("[data-next-home] .home-content").waitFor();
    assert.equal(await p.getByRole("button", { name: /デイリー/ }).count(), 0);
    console.log("PASS no daily entry on the home");
    assert.deepEqual(t.errors, []);
    await t.ctx.close();
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
