// Ver.6.45: when a browser is no longer linked to the logged-in account (logins/{acct}/{uid} missing, e.g. after
// switching device/browser), creating a class tournament / class raid room is refused with permission_denied.
// The lobby then tells the player to log out and log in again with name + passphrase. An ordinary 4-digit room gets
// the general guidance of src/error-text-next.cjs since Ver.6.47 (it needs no link, so the cause is different). The refusal is simulated on the room meta write.
const assert = require("node:assert/strict");
const { chromium, context } = require("./browser-harness.cjs");
const exe = process.env.CHROMIUM_PATH || "/usr/bin/chromium";
const GUIDE = /ログインし直しが必要です。いちどログアウトして、名前と合言葉でログインし直してから、もう一度ためしてください。/;
const tree = () => ({ games: { factor: { teachers: { ateacher: true }, accounts: { ateacher: { name: "Teacher", stats: {} } } } } });
const deny = (op) => { if (/^games\/factor\/rooms\/\d{4}\/meta$/.test(op.path)) throw Error("PERMISSION_DENIED: Client doesn't have permission to access the desired data."); };
(async () => {
  const b = await chromium.launch({ executablePath: exe });
  try {
    for (const [label, button] of [["class tournament", /クラス大会を開く/], ["class raid", /クラス協力レイドを開く/], ["ordinary room", "部屋を作る（ホスト）"]]) {
      const t = await context(b, { tree: tree(), onOperation: deny }), p = t.page;
      await p.locator(".action-card.online").click();
      await p.getByRole("button", { name: button, exact: typeof button === "string" }).click();
      const body = p.locator("body");
      if (label === "ordinary room") {
        await p.getByText(/部屋を作れませんでした。サーバーに受けつけてもらえませんでした/).first().waitFor({ timeout: 10000 });
        assert.doesNotMatch(await body.innerText(), /PERMISSION_DENIED/i, "ordinary room: no raw code (Ver.6.47)");
        assert.doesNotMatch(await body.innerText(), GUIDE, "ordinary room: not the re-login guidance");
      } else {
        await p.getByText(GUIDE).first().waitFor({ timeout: 10000 });
        assert.doesNotMatch(await body.innerText(), /部屋を作れませんでした/, label + ": the guidance replaces the raw error");
      }
      assert.equal(Object.keys(t.writes.filter((w) => /\/rooms\/\d{4}\/state$/.test(w.path))).length, 0, label + ": no room was opened");
      await t.ctx.close();
      console.log(`PASS ${label}: permission_denied on room creation → ${label === "ordinary room" ? "general guidance" : "log-out / log-in-again guidance"}`);
    }
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
