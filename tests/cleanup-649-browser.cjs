// Ver.6.49: the old random match, the daily leftovers, the old tutorial / lobby and the development-only weekly code are gone.
// Checks the running page: no qm/slot read, すぐ遊ぶ still opens the rated match, a screen part that failed to load shows the
// reload notice, and the drill (the only user of PracticeRunner) still plays a wrong and a right answer.
const assert = require("node:assert/strict"), fs = require("node:fs");
const { chromium, context, drag } = require("./browser-harness.cjs");
const html = fs.readFileSync("index.html", "utf8"), src = html.match(/id="app-source">([\s\S]*?)<\/script>/)[1];
const swap = (s, from, to) => { assert.equal(s.split(from).length, 2, "fixture anchor occurs once: " + from); return s.replace(from, () => to); };
const firebaseSource = swap(fs.readFileSync("tests/firebase-mock.js", "utf8"), "      on(ev, fn, cancel) {", "      on(ev, fn, cancel) { (window.__subs = window.__subs || []).push(path);");
const tree = () => ({ games: { factor: { accounts: { ateacher: { name: "Teacher", stats: { rating: 1600, exp: 100 } } }, onlineSparkV1: { config: { enabled: true, protocol: "spark-v1" } } } } });
const online = (p) => p.getByRole("button", { name: "オンライン対戦（ロビー）", exact: true });
async function notice(p) {
  const box = p.locator("[data-reload-notice]"); await box.waitFor();
  assert.match(await box.innerText(), /ページを再読み込みしてください/);
  assert.equal(await box.getByRole("button", { name: "再読み込みする", exact: true }).count(), 1);
  await box.getByRole("button", { name: "もどる", exact: true }).click(); await box.waitFor({ state: "detached" });
}
(async () => {
  for (const name of ["quickMatch", "createQmRoom", "summonBot", "startQmVote", "QmVote", "QmWait", "QmChip", "pickGhost", "qm/slot", "DAILY_PENALTY", "kind === 'daily'", "TutorialV7", "PERIOD_CHAMPIONS", "RAID_CTR_EVERY", "RAID_CTR_WARN", "RAID_STUN", "NextAuthority", "AuthorityWeekly", "WeeklyRunNext", "TitlePresentationNext", "weeklyNextV1"])
    assert(!src.includes(name), "removed from the page: " + name);
  const bundles = ["online-spark.js", "next-home-ui.js", "next-results-ui.js", "online-rated-ui.js"].map((f) => fs.readFileSync(f, "utf8")).join("\n");
  assert(!/NextAuthority|AuthorityWeekly|WeeklyRunNext|TitlePresentationNext|weeklyNextV1|nextAuthorityV1/.test(bundles), "the development code is not in the public bundles");
  for (const f of ["src/daily-model.cjs", "tests/daily-model.test.cjs"]) assert(fs.existsSync(f), "kept: " + f);
  assert(src.includes("function makeBotProfile("), "kept: makeBotProfile (rated match)");
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" });
  try {
    await Promise.all([
      (async () => {
        const t = await context(b, { tree: tree(), firebaseSource }), p = t.page;
        await online(p).click(); await p.getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true }).waitFor(); await p.waitForTimeout(800);
        const subs = await p.evaluate(() => window.__subs);
        assert(subs.some((x) => /accounts\/ateacher\/stats$/.test(x)), "the recorder works: " + subs);
        assert(!subs.some((x) => /factor\/qm(\/|$)/.test(x)), "the battle screen does not subscribe to qm/slot");
        await p.getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true }).click();
        await p.locator("[data-online-mode], .or-menu, .or-page, [class^=or-]").first().waitFor();
        assert(!t.writes.some((w) => /factor\/(qm|rooms)\//.test(w.path)), "no old room or slot is written");
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS no qm/slot subscription; すぐ遊ぶ opens the rated match");
      })(),
      (async () => {
        const t = await context(b, { tree: tree(), blockedAssets: ["/next-results-ui.js"] }), p = t.page;
        await p.locator("[data-home-tile=help]").click(); await notice(p);
        await p.locator("[data-next-home] .home-content").waitFor();
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS あそびかた without its bundle: reload notice, back to the home");
      })(),
      (async () => {
        const broken = fs.readFileSync("next-home-ui.js", "utf8") + "\n;{const f=window.NextHomeFactory;window.NextHomeFactory=(H)=>{const N=f(H);delete N.Lobby;return N}}";
        const t = await context(b, { tree: tree(), assetOverrides: { "/next-home-ui.js": broken } }), p = t.page;
        await online(p).click(); await notice(p);
        assert.equal(await p.getByRole("button", { name: "部屋を作る（ホスト）", exact: true }).count(), 0);
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS lobby part missing: reload notice instead of the old lobby");
      })(),
      (async () => {
        const t = await context(b, { tree: tree() }), p = t.page;
        await p.locator(".action-card.solo").click(); await p.locator("[data-solo-mode=learn]").click();
        await p.getByRole("button", { name: "苦手ドリル", exact: true }).click();
        await p.locator("[data-learn-room]").getByRole("button", { name: /^Lv\.1/ }).first().click();
        await p.locator("[data-btile]").first().waitFor({ timeout: 15000 });
        await p.getByText("まちがえたら正解の2枚が光ります", { exact: true }).waitFor();
        await p.waitForTimeout(200); await drag(p, false);
        await p.getByText(/^正解は/).locator("visible=true").first().waitFor();
        for (let q = 2; q <= 10; q++) { await p.getByText(`問${q}/10`, { exact: true }).first().waitFor({ timeout: 8000 }); await p.waitForTimeout(80); await drag(p); }
        await p.getByText("9 / 10 問 正解", { exact: true }).waitFor({ timeout: 8000 });
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS drill: a wrong answer shows the right pair, then 9 right answers reach the result");
      })(),
    ]);
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
