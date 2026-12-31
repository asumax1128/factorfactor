// Ver.6.48: CpuBots lost its old-B / C part. This proves the part that stays: in an A-mode CPU practice the CPUs really answer, score and
// move the match on to its result. Control: the same page with CpuBots switched off never scores (so the check is not passing by accident).
const assert = require("node:assert/strict"), fs = require("node:fs");
const { chromium, context } = require("./browser-harness.cjs");
const html = fs.readFileSync("index.html", "utf8");
const swap = (s, from, to) => { assert.equal(s.split(from).length, 2, "fixture anchor occurs once: " + from); return s.replace(from, () => to); };
const bots = "function CpuBots({ code, state, bank, N, claims }) {";
async function start(b, source, n) {
  const t = await context(b, { tree: { games: { factor: { accounts: { ateacher: { name: "Teacher", stats: { exp: 100 } } } } } }, assetOverrides: { "/": source } }), p = t.page;
  await p.locator(".action-card.solo").click(); await p.locator("[data-solo-mode=cpu]").click();
  const pick = (g, name) => p.getByRole("group", { name: g, exact: true }).getByRole("button", { name }).click();
  await pick("方式", /^A/); await pick("CPUの強さ", "つよい"); await pick("CPUの人数", n + "人");
  await p.getByRole("button", { name: "CPUと練習スタート", exact: true }).click();
  await p.locator("[data-btile]").first().waitFor({ timeout: 30000 });
  return { t, p };
}
const cpuScores = (p) => p.locator("[data-opp]").evaluateAll((els) => els.map((e) => Number((e.innerText.match(/(\d+)点/) || [])[1])));
const poly = (p) => p.locator("[data-poly]").first().getAttribute("data-poly");
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" });
  try {
    await Promise.all([
      (async () => { // the page as it is: 2 CPUs at their real speed, the player does nothing
        const { t, p } = await start(b, html, 2), first = await poly(p);
        await p.waitForFunction(() => [...document.querySelectorAll("[data-opp]")].some((e) => Number((e.innerText.match(/(\d+)点/) || [])[1]) > 0), null, { timeout: 60000 });
        await p.waitForFunction((q) => { const e = document.querySelector("[data-poly]"); return e && e.dataset.poly !== q; }, first, { timeout: 15000 });
        assert.equal((await cpuScores(p)).length, 2, "both CPUs are shown");
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS A CPU practice: a CPU answers, scores, and the next question comes");
      })(),
      (async () => { // the whole match, with quick CPUs: the 15 questions end in the normal result screen
        const quick = swap(html, "t: lv => 2.2 + lv * 0.5, miss: 0.05", "t: lv => 0.3, miss: 0.05");
        const { t, p } = await start(b, quick, 1);
        await p.locator('[data-result-scroll]').waitFor({ timeout: 90000 });
        const text = await p.locator("[data-result-scroll]").innerText();
        assert.match(text, /LOSE/); assert.match(text, /ふり返り（15問/);
        await p.getByRole("button", { name: "もう一戦（同じルール）", exact: true }).click();
        await p.locator("[data-btile]").first().waitFor({ timeout: 30000 });
        assert.deepEqual(t.errors, []); await t.ctx.close();
        console.log("PASS A CPU practice: the match runs through all 15 questions to the result, and a rematch starts");
      })(),
      (async () => { // control
        const { t, p } = await start(b, swap(html, bots, bots + " return null;"), 2), first = await poly(p);
        await p.waitForTimeout(13000); // long enough for a "つよい" CPU, shorter than the 20 s question timeout
        assert.deepEqual(await cpuScores(p), [0, 0], "control: without CpuBots nobody scores");
        assert.equal(await poly(p), first, "control: the question does not move on (before its timeout)");
        await t.ctx.close();
        console.log("PASS control: with CpuBots switched off there is no score and no progress");
      })(),
    ]);
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
