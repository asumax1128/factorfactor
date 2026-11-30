const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium, context } = require("./browser-harness.cjs");
const configPath = "games/factor/onlineSparkV1/config";
const mock = fs.readFileSync("tests/firebase-mock.js", "utf8").replace(
  "on(ev, fn, cancel) {",
  `on(ev, fn, cancel) {
  if (path === '${configPath}' && window.__denyConfig) {
    setTimeout(() => cancel && cancel(Object.assign(Error('PERMISSION_DENIED'), {code:'PERMISSION_DENIED'})), 0); return fn;
  }
  if (path === '${configPath}' && window.__holdConfig) {
    window.__releaseConfig = () => fn(snap(path));
    return fn;
  }
`,
);
(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  try {
    const t = await context(b, {
      firebaseSource: "window.__holdConfig = true;\n" + mock,
      tree: {
        games: {
          factor: {
            accounts: {
              ateacher: { name: "Teacher", stats: { rating: 1800 } },
            },
            onlineSparkV1: { config: { enabled: true, protocol: "spark-v1" } },
          },
        },
      },
    });
    const p = t.page;
    await p
      .getByRole("button", { name: "オンライン対戦（ロビー）", exact: true })
      .click();
    const quick = p.getByRole("button", {
      name: "すぐ遊ぶ（ランダム対戦）",
      exact: true,
    });
    await quick.waitFor();
    // A pending config must never be interpreted as disabled and enter legacy qm.
    await quick.evaluate((el) => el.click());
    await p.waitForTimeout(400);
    assert.equal(
      t.writes.filter((x) => /games\/factor\/(qm|rooms)\//.test(x.path)).length,
      0,
      "pending config incorrectly entered legacy matchmaking",
    );
    await p.evaluate(() => window.__releaseConfig());
    await p.waitForTimeout(100);
    await quick.click();
    await p
      .getByRole("button", { name: "イージーで相手を探す", exact: true })
      .waitFor();
    await p
      .getByRole("button", { name: "ノーマルで相手を探す", exact: true })
      .waitFor();
    assert.deepEqual(t.errors, []);
    console.log(
      "PASS delayed enabled config opens difficulty choice, never legacy queue",
    );
    await t.ctx.close();
    async function open(config, opts = {}) {
      const u = await context(b, {
        firebaseSource: (opts.prefix || "") + mock,
        blockedAssets: opts.blocked || [],
        tree: {
          games: {
            factor: {
              accounts: {
                ateacher: { name: "Teacher", stats: { rating: 1800 } },
              },
              onlineSparkV1: { config },
            },
          },
        },
      });
      await u.page
        .getByRole("button", { name: "オンライン対戦（ロビー）", exact: true })
        .click();
      await u.page
        .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
        .waitFor();
      return u;
    }
    function noLegacy(u) {
      assert.equal(
        u.writes.filter((x) => /games\/factor\/(qm|rooms)\//.test(x.path))
          .length,
        0,
      );
    }
    const denied = await open(
      { enabled: true, protocol: "spark-v1" },
      { prefix: "window.__denyConfig=true;" },
    );
    await denied.page
      .getByRole("alert")
      .filter({ hasText: "読み取り権限" })
      .waitFor();
    noLegacy(denied);
    await denied.page.evaluate(() => (window.__denyConfig = false));
    await denied.page
      .getByRole("button", { name: "設定を再試行", exact: true })
      .click();
    await denied.page
      .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
      .click();
    await denied.page
      .getByRole("button", { name: "ノーマルで相手を探す", exact: true })
      .waitFor();
    assert.deepEqual(denied.errors, []);
    console.log(
      "PASS permission error is visible; retry recovers without legacy matchmaking",
    );
    await denied.ctx.close();
    const timeout = await open(
      { enabled: true, protocol: "spark-v1" },
      {
        prefix:
          "window.__holdConfig=true; const nativeTimer=window.setTimeout; window.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms===10000?30:ms,...args);",
      },
    );
    await timeout.page
      .getByRole("alert")
      .filter({ hasText: "通信を確認" })
      .waitFor();
    noLegacy(timeout);
    await timeout.page.evaluate(() => (window.__holdConfig = false));
    await timeout.page
      .getByRole("button", { name: "設定を再試行", exact: true })
      .click();
    await timeout.page
      .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
      .click();
    await timeout.page
      .getByRole("button", { name: "ノーマルで相手を探す", exact: true })
      .waitFor();
    assert.deepEqual(timeout.errors, []);
    await timeout.ctx.close();
    console.log("PASS config timeout blocks legacy and retry recovers");
    for (const config of [
      { enabled: "true", protocol: "spark-v1" },
      { enabled: true, protocol: "other-v1" },
    ]) {
      const u = await open(config);
      await u.page.getByRole("alert").filter({ hasText: "protocol" }).waitFor();
      await u.page
        .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
        .evaluate((el) => el.click());
      noLegacy(u);
      assert.deepEqual(u.errors, []);
      await u.ctx.close();
    }
    console.log(
      "PASS non-boolean enabled and wrong protocol cannot fall back to legacy",
    );
    const missing = await open(
      { enabled: true, protocol: "spark-v1" },
      { blocked: ["/online-spark.js"] },
    );
    await missing.page
      .getByRole("alert")
      .filter({ hasText: "画面を読み込めません" })
      .waitFor();
    noLegacy(missing);
    assert.deepEqual(missing.errors, []);
    await missing.ctx.close();
    console.log(
      "PASS missing bundle produces actionable error, not old matchmaking",
    );
    // Approved spec (next major): explicit false disables random matchmaking with no
    // automatic fallback to the legacy qm queue; rooms and CPU practice stay available.
    const off = await open({ enabled: false, protocol: "spark-v1" });
    const offQuick = off.page.getByRole("button", {
      name: "すぐ遊ぶ（ランダム対戦）",
      exact: true,
    });
    assert.equal(await offQuick.isDisabled(), true, "random match must be disabled");
    await off.page
      .getByText(
        "レーティング対戦は現在利用できません。ルーム対戦を利用できます。",
        { exact: true },
      )
      .waitFor();
    for (const name of ["部屋を作る（ホスト）"])
      assert.equal(
        await off.page.getByRole("button", { name, exact: true }).isEnabled(),
        true,
        name + " must remain available",
      );
    // A forced DOM click on the disabled control must not reach any matchmaking path.
    await offQuick.evaluate((el) => el.click());
    await off.page.waitForTimeout(400);
    noLegacy(off);
    assert.equal(
      off.writes.filter((x) => /games\/factor\/onlineSparkV1\//.test(x.path))
        .length,
      0,
      "no rated matchmaking writes either",
    );
    assert.deepEqual(off.errors, []);
    await off.ctx.close();
    console.log(
      "PASS explicit false disables random match, explains rooms/CPU, never writes qm/rooms",
    );
    const publicPage = await context(b, {
      siteRoot: require("node:path").resolve("dist"),
      tree: {
        games: {
          factor: {
            accounts: {
              ateacher: { name: "Teacher", stats: { rating: 1800 } },
            },
            onlineSparkV1: { config: { enabled: true, protocol: "spark-v1" } },
          },
        },
      },
    });
    await publicPage.page
      .getByRole("button", { name: "オンライン対戦（ロビー）", exact: true })
      .click();
    await publicPage.page
      .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
      .click();
    await publicPage.page
      .getByRole("button", { name: "イージーで相手を探す", exact: true })
      .waitFor();
    await publicPage.page
      .getByRole("button", { name: "ノーマルで相手を探す", exact: true })
      .waitFor();
    await publicPage.page
      .getByRole("button", { name: "イージーで相手を探す", exact: true })
      .waitFor();
    await publicPage.page
      .getByRole("button", { name: "ノーマルで相手を探す", exact: true })
      .waitFor();
    for (const file of ["online-spark.js", "online-rated-ui.js"]) {
      const entry = JSON.parse(
        fs.readFileSync("dist/release-manifest.json"),
      ).files.find((x) => x.path === file);
      assert.ok(
        publicPage.requests.some((url) =>
          url.includes(file + "?v=" + entry.sha256.slice(0, 16)),
        ),
      );
    }
    noLegacy(publicPage);
    assert.deepEqual(publicPage.errors, []);
    await publicPage.page.screenshot({
      path:
        process.env.ONLINE_ENTRY_SCREENSHOT ||
        "/tmp/factor-spark-entry-fixed.png",
    });
    await publicPage.ctx.close();
    console.log(
      "PASS exact Pages payload/hash URLs render EASY/NORMAL without JS errors",
    );
    const cpu = await open({ enabled: false, protocol: "spark-v1" });
    await cpu.page.locator(".mobile-brand").click(); // the harness viewport is phone-width; the sidebar copy is hidden (and briefly unstyled while the stylesheet re-attaches)
    await cpu.page.locator(".action-card.solo").click();
    await cpu.page.locator("[data-solo-mode=cpu]").click();
    await cpu.page
      .getByRole("button", { name: "CPUと練習スタート", exact: true })
      .click();
    await cpu.page.locator("[data-btile]").first().waitFor();
    await cpu.page.evaluate(() =>
      window.__fbApply({
        kind: "update",
        path: "games/factor/onlineSparkV1/config",
        v: { enabled: true, protocol: "spark-v1" },
      }),
    );
    cpu.page.once("dialog", (dialog) => dialog.accept());
    await cpu.page.getByRole("button", { name: /退出/ }).first().click();
    // Ver.6.45: leaving the CPU practice now returns straight to the CPU settings, like leaving an online room
    // (RoomB2App calls onLeave once the leave is recorded). Before, tx() threw on the local practice DB (no snapshot),
    // onLeave was never called and the defeat result screen with 「CPUの設定にもどる」 appeared instead.
    await cpu.page
      .getByRole("button", { name: "CPUと練習スタート", exact: true })
      .waitFor();
    assert.equal(await cpu.page.locator(".or-room-error").count(), 0, "no error line after leaving");
    // CPU practice now lives under solo; the random match is reached from the online lobby
    await cpu.page.locator(".mobile-brand").click(); // the harness viewport is phone-width; the sidebar copy is hidden (and briefly unstyled while the stylesheet re-attaches)
    await cpu.page.locator(".action-card.online").click();
    await cpu.page
      .getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true })
      .click();
    await cpu.page
      .getByRole("button", { name: "イージーで相手を探す", exact: true })
      .waitFor();
    assert.deepEqual(cpu.errors, []);
    await cpu.ctx.close();
    console.log(
      "PASS real Firebase config stays enabled after CPU practice/local DB switch",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
