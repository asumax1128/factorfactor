// Ver.6.47: every code the match / room / ghost code can throw reaches the player as Japanese guidance, never as the raw code.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs");
const T = require("../src/error-text-next.cjs");
const JP = /[ぁ-んァ-ヶ一-龠]/, RAW = /[A-Z]{2,}_[A-Z]|undefined|permission|Error/;
const quiet = (fn) => { const w = console.warn, out = []; console.warn = (...a) => out.push(a); try { return { value: fn(), out }; } finally { console.warn = w; } };
const show = (e, o) => quiet(() => T.text(e, o)).value;
const FILES = ["src/online-spark-client.cjs", "src/hyper-select.cjs", "src/ghost-model.cjs", "src/room-b2-client.cjs", "src/b2-pump.cjs", "server/online-rated/core.cjs", "server/online-rated/engine.cjs", "server/online-rated/b2.cjs"];
test("all codes thrown by the match code have their own row (none falls back to UNKNOWN)", () => {
  const codes = new Set();
  for (const f of FILES) for (const m of fs.readFileSync(f, "utf8").matchAll(/Error\(\s*["']([A-Z][A-Z0-9_]+)(:?)["']/g)) codes.add(m[1]);
  assert(codes.size >= 30, "codes found: " + codes.size);
  for (const c of codes) {
    assert.notEqual(T.classify(Error(c)), "UNKNOWN", c + " is in the table");
    const s = show(Error(c)); assert.match(s, JP, c); assert.doesNotMatch(s, RAW, c); assert(!s.includes(c) || c === "FROZEN" || c === "KO", c + " is not shown");
  }
});
test("representative codes", () => {
  assert.match(show(Error("STALE_QUESTION")), /問題が次に進んでいた/);
  assert.match(show(Error("FROZEN")), /FREEZE中は答えられません/);
  assert.match(show(Error("KO")), /HPが0/);
  assert.match(show(Error("MAINTENANCE")), /メンテナンス中/);
  assert.match(show(Error("INVALID_MODE")), /操作を受けつけられませんでした.*問い合わせ番号 E31/);
  assert.match(show(Error("INVALID_LEGACY_RATING:asecretkey")), /E32/); assert.doesNotMatch(show(Error("INVALID_LEGACY_RATING:asecretkey")), /asecretkey/);
});
test("Firebase and unexpected errors", () => {
  const denied = Object.assign(Error("PERMISSION_DENIED: Permission denied"), { code: "PERMISSION_DENIED" });
  for (const e of [denied, Error("permission_denied at /games/factor/rooms: Client doesn't have permission to access the desired data.")]) {
    assert.match(show(e), /受けつけてもらえませんでした.*E21/);
    assert.match(show(e, { permission: "LINKED_ACCOUNT_REQUIRED" }), /ログインし直しが必要/);
  }
  assert.match(show(Error("Error: Client is offline.")), /通信がとぎれています/);
  assert.match(show(Error("disconnect")), /通信がとぎれています/);
  for (const e of [TypeError("Cannot read properties of undefined (reading 'val')"), Error(""), null, undefined, "x", Error("constructor")]) assert.match(show(e), /うまく処理できませんでした.*E99/);
});
test("messages already written in Japanese are kept as they are", () => {
  for (const m of ["ただいま対戦の準備中です", "20問以上の学習記録が必要です"]) assert.equal(show(Error(m)), m);
});
test("the original goes to the console, once for a repeated error", () => {
  const e = Error("SEQUENCE_GAP");
  const { out } = quiet(() => { T.text(e, { where: "unit" }); T.text(e, { where: "unit" }); });
  assert.equal(out.length, 1); assert.match(out[0][0], /\[fxf-error\] unit: SEQUENCE_GAP/); assert.equal(out[0][1], e);
});
test("enquiry numbers are unique", () => { const n = Object.values(T.TABLE).map((r) => r.no).filter(Boolean); assert.equal(new Set(n).size, n.length); });
