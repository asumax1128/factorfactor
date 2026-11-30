// Ver.6.45: CPU practice of the new B method (local DB). The shared transaction helper tx() (src/online-spark-client.cjs)
// read r.snapshot.val() after a commit, but the local practice DB (makeLocalDb, a protected function) resolves
// {committed:true} without a snapshot, so every answer showed "Cannot read properties of undefined (reading 'val')"
// (Safari: "undefined is not an object (evaluating 'r.snapshot.val')") at the bottom of the battle screen.
// Repro: CPU練習 → 新B方式 → answer one question → the error line [.or-room-error] appears. After the fix it must not.
const assert = require("node:assert/strict");
const { chromium, context, drag, sleep } = require("./browser-harness.cjs");
const exe = process.env.CHROMIUM_PATH || "/usr/bin/chromium";
(async () => {
  const b = await chromium.launch({ executablePath: exe });
  try {
    const t = await context(b, { tree: { games: { factor: { accounts: { ateacher: { name: "Teacher", stats: { exp: 100, rating: 1600 } } } } } } }), p = t.page;
    await p.locator(".action-card.solo").click(); await p.locator("[data-solo-mode=cpu]").click();
    await p.getByRole("group", { name: "方式", exact: true }).getByRole("button", { name: "新B方式" }).click();
    await p.getByRole("group", { name: "CPUの強さ", exact: true }).getByRole("button", { name: "よわい", exact: true }).click();
    await p.getByRole("button", { name: "CPUと練習スタート", exact: true }).click();
    await p.locator("[data-btile]").first().waitFor({ timeout: 30000 });
    await p.waitForFunction(() => document.querySelector("[data-online-ready]")?.dataset.onlineReady === "true", null, { timeout: 20000 });
    const solvedBefore = await p.locator(".or-stat-grid").innerText();
    await drag(p);
    await p.waitForFunction((s) => document.querySelector(".or-stat-grid")?.innerText !== s, solvedBefore, { timeout: 8000 });
    await sleep(1500);
    await drag(p).catch(() => {});
    await sleep(1500);
    const err = await p.locator(".or-room-error").allInnerTexts();
    assert.deepEqual(err, [], "no error line under the CPU practice battle: " + JSON.stringify(err));
    assert.match(await p.locator(".or-stat-grid").innerText(), /[1-9]問/, "the answer was accepted");
    assert.deepEqual(t.errors, []);
    await t.ctx.close();
    console.log("PASS CPU practice (new B, local DB): answers are accepted and no 'snapshot.val' error line is shown");
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
