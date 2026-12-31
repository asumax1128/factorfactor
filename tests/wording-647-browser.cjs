// Ver.6.47 on the real page: (1) the "cannot be earned now" note, (2) corrected wording, (3) Japanese guidance instead of raw codes.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { chromium, context } = require("./browser-harness.cjs");
const SHOTS = process.env.SHOT_DIR, shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
const NOTE = "現在は取得できません", NINE = ["dual", "dual50", "rgold", "master1600", "master1700", "master1900", "rmaster", "darkhorse", "tour_streak2"];
const RAW = /PERMISSION_DENIED|permission_denied|STALE_QUESTION|MAINTENANCE|FROZEN|undefined|desired data/;
const denied = () => Error("PERMISSION_DENIED: Client doesn't have permission to access the desired data.");
const tree = (stats = {}) => ({ games: { factor: { teachers: {}, accounts: { ateacher: { name: "Teacher", stats } } } } });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" });
  try {
    // 1. Titles. Player 1 holds two of the nine (rgold ★2-3 and darkhorse ★5, kept through stats.tk); player 2 holds none.
    for (const [label, held] of [["holder", ["rgold", "darkhorse"]], ["newcomer", []]]) for (const width of [390, 1440]) {
      const stats = { exp: 100, games: 5, w: 3, tk: { v: 1, at: 1, ...(held.length ? { ids: Object.fromEntries(held.map((x) => [x, 1])) } : {}) }, tv2: { v: 1, since: 1, base: { games: 5, Aw: 0, Bw: 0 } } };
      const t = await context(b, { tree: tree(stats), pc: width > 900 }), p = t.page;
      await p.setViewportSize({ width, height: 844 });
      await p.locator(".account-main").click(); await p.getByRole("tab", { name: "称号・実績" }).click();
      await p.locator("[data-title-inventory]").waitFor();
      if (held.length) await p.waitForFunction(() => document.querySelector('[data-title-id="rgold"]')?.dataset.state === "earned");
      const noted = await p.locator("[data-title-id]").evaluateAll((es) => es.filter((e) => e.querySelector("[data-title-suspended]")).map((e) => e.dataset.titleId));
      assert.deepEqual(noted.sort(), NINE.filter((x) => !held.includes(x)).sort(), label + ": exactly the unearned ones of the nine carry the note");
      for (const id of NINE) {
        const card = p.locator(`[data-title-id="${id}"]`), own = held.includes(id);
        assert.equal(await card.getAttribute("data-state"), own ? "earned" : "locked", id);
        assert.equal((await card.getAttribute("aria-label")).includes(NOTE), !own, id + ": read out too");
        await card.scrollIntoViewIfNeeded(); await card.click();
        const d = p.locator(`dialog[data-title-detail="${id}"]`); await d.waitFor(); const text = await d.innerText();
        assert.equal(text.includes(NOTE), !own, id + ": detail"); assert.match(text, /取得条件/);
        if (own) assert.equal(await d.locator("[data-title-equip]").count(), 1, id + ": a holder can still equip it");
        if (id === "rgold") await shot(p, `title-${label}-${width}-detail`);
        await d.getByRole("button", { name: "とじる" }).click();
      }
      await p.locator('[data-title-id="dual"]').scrollIntoViewIfNeeded(); await shot(p, `title-${label}-${width}`);
      assert(await p.locator("[data-title-id] [data-title-suspended]").evaluateAll((es) => es.every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === "inline")), "note fits its card");
      assert(!await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), "no sideways scroll");
      for (const [id, re] of [["games100", /ソロ・今週のボスを合わせて通算100回/], ["sp3", /？？？/]]) {
        await p.locator(`[data-title-id="${id}"]`).click(); assert.match(await p.locator(`dialog[data-title-detail="${id}"]`).innerText(), re); await p.locator("dialog[open]").getByRole("button", { name: "とじる" }).click();
      }
      assert.deepEqual(t.errors, []); await t.ctx.close();
      console.log(`PASS titles ${label} ${width}: note on ${noted.length} unearned titles, none on held ones`);
    }
    // 2. Wording: help, lobby, teacher box, tournament lobby
    {
      const t = await context(b, { tree: tree() }), p = t.page;
      await p.locator("[data-home-tile=help]").click(); const help = await p.locator("[data-next-help]").textContent();
      assert.match(help, /押さえたタイルが指についてきて/); assert.doesNotMatch(help, /金色の枠|指まで線/);
      assert.match(help, /60秒（「ロングラン」の週は90秒）/); assert.match(help, /4桁ルームとクラス大会の勝敗は、このレーティングに反映されません/);
      await p.locator("[data-guide-home]").click(); await p.locator(".action-card.online").click();
      const lobby = p.locator("[data-next-lobby]"); await lobby.waitFor(); assert.match(await lobby.innerText(), /プロフィールの上にある「ゴースト対戦」/);
      await p.getByRole("button", { name: /先生の方へ/ }).click(); const box = await lobby.innerText();
      assert.match(box, /でクラス協力レイドを開けるようになります/); assert.doesNotMatch(box, /クラス大会・クラス協力レイドを開ける/);
      await p.getByRole("button", { name: /クラス大会を開く/ }).click(); await p.getByRole("button", { name: "B：得点レース＋攻撃（時間制）", exact: true }).waitFor();
      assert.doesNotMatch(await p.locator("body").innerText(), /解き切り/); await shot(p, "tour-lobby");
      assert.deepEqual(t.errors, []); await t.ctx.close(); console.log("PASS wording: help, lobby, teacher box, tournament method");
    }
    // 3a. Creating (ordinary / friend raid) and joining a room (R01, R02)
    for (const [label, name] of [["ordinary room", "部屋を作る（ホスト）"], ["friend raid", /フレンドレイドを開く/]]) {
      const t = await context(b, { tree: tree(), onOperation: (op) => { if (/rooms\/\d{4}\/meta$/.test(op.path)) throw denied(); } }), p = t.page, log = [];
      p.on("console", (m) => log.push(m.text())); await p.locator(".action-card.online").click();
      await p.getByRole("button", { name, exact: typeof name === "string" }).click();
      await p.getByText(/部屋を作れませんでした。サーバーに受けつけてもらえませんでした。.*E21/).first().waitFor(); assert.doesNotMatch(await p.locator("body").innerText(), RAW);
      assert(log.some((x) => /\[fxf-error\] create-room:.*PERMISSION_DENIED/.test(x)), "original kept in the console"); await shot(p, "create-" + (label === "friend raid" ? "raid" : "room")); await t.ctx.close();
      console.log("PASS " + label + ": Japanese guidance, original in the console");
    }
    const mock = fs.readFileSync(path.join(__dirname, "firebase-mock.js"), "utf8"), offline = mock.replace("get() {", 'get() { if (window.__failGet && window.__failGet.test(path)) return Promise.reject(Error("Error: Client is offline."));');
    assert.notEqual(offline, mock);
    for (const button of ["参加", "観戦"]) {
      const t = await context(b, { tree: tree(), firebaseSource: offline }), p = t.page; await p.locator(".action-card.online").click(); await p.locator("[data-next-lobby]").waitFor();
      await p.evaluate(() => { window.__failGet = /rooms\/1234\/meta$/; });
      await p.getByPlaceholder("部屋コード4桁").fill("1234"); await p.getByRole("button", { name: button, exact: true }).click();
      const line = p.getByText(/接続できませんでした。通信がとぎれています/).first(); await line.waitFor({ timeout: 8000 }); assert.doesNotMatch(await p.locator("body").innerText(), /Client is offline/);
      await t.ctx.close(); console.log(`PASS ${button}: Japanese guidance`);
    }
    // 3b. Rated match screen (R08) and a new-B battle (R07)
    for (const [code, re] of [["MAINTENANCE", /メンテナンス中/], ["PERMISSION_DENIED: Permission denied", /ログインし直しが必要/], ["INVALID_MODE", /問い合わせ番号 E31/]]) {
      const t = await context(b, { tree: { games: { factor: { ...tree().games.factor, onlineSparkV1: { config: { enabled: true, protocol: "spark-v1" } } } } } }), p = t.page;
      await p.locator(".action-card.online").click(); await p.locator("[data-next-lobby]").waitFor();
      await p.evaluate((code) => { const c = window.OnlineSpark.create; window.OnlineSpark.create = (o) => ({ ...c(o), request: () => Promise.reject(Error(code)) }); }, code);
      await p.getByRole("button", { name: "すぐ遊ぶ（ランダム対戦）", exact: true }).click();
      const alert = p.locator("section[role=alert]"); await alert.waitFor(); const s = await alert.innerText(); assert.match(s, re); assert.doesNotMatch(s, RAW); assert.doesNotMatch(s, /INVALID_MODE/);
      await t.ctx.close(); console.log("PASS rated screen: " + code.split(":")[0]);
    }
    {
      const t = await context(b, { tree: tree() }), p = t.page;
      await p.evaluate(() => { const c = window.RoomB2.create; window.RoomB2.create = (o) => { window.__b2Error = (m) => o.onError(Error(m)); return c(o); }; });
      await p.locator(".action-card.solo").click(); await p.locator("[data-solo-mode=cpu]").click();
      await p.getByRole("group", { name: "方式", exact: true }).getByRole("button", { name: "新B方式" }).click(); await p.getByRole("button", { name: "CPUと練習スタート", exact: true }).click();
      await p.locator("[data-btile]").first().waitFor({ timeout: 30000 });
      for (const [code, re] of [["STALE_QUESTION", /問題が次に進んでいた/], ["FROZEN", /FREEZE中は答えられません/], ["INVALID_TILES", /もう一度、2枚を選んで/]]) {
        await p.evaluate((c) => window.__b2Error(c), code); await p.locator(".or-room-error").filter({ hasText: re }).waitFor(); assert(!(await p.locator(".or-room-error").innerText()).includes(code));
      }
      await shot(p, "b2-error"); await t.ctx.close(); console.log("PASS new-B battle: STALE_QUESTION / FROZEN / INVALID_TILES in Japanese");
    }
    // 3c. Whole-page error (R12): reload first, the stack only inside the closed details
    {
      const t = await context(b, { tree: tree() }), p = t.page; await p.locator(".action-card.online").waitFor();
      await p.evaluate(() => { setTimeout(() => { throw new Error("BOOM_STACK"); }, 0); });
      const box = p.locator("#boot-error"); await box.waitFor(); const s = await box.innerText();
      assert.match(s, /ページを再読み込みしてください/); assert.doesNotMatch(s, /BOOM_STACK|at /, "the stack is folded away");
      await box.scrollIntoViewIfNeeded(); await shot(p, "boot-error"); await box.locator("summary").click(); assert.match(await box.locator("pre").innerText(), /BOOM_STACK/);
      await p.evaluate(() => { Promise.reject(Error("LATER_ONE")); }); await p.waitForFunction(() => /LATER_ONE/.test(document.querySelector("#boot-error pre")?.textContent)); assert.equal(await box.locator("button").count(), 1);
      await Promise.all([p.waitForEvent("load"), box.getByRole("button", { name: "再読み込みする" }).click()]); await p.locator(".action-card.online").waitFor(); assert.equal(await p.locator("#boot-error").isVisible(), false);
      await t.ctx.close(); console.log("PASS whole-page error: reload guidance, folded details, reload works");
    }
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
