// Ver.6.48: C方式 and the old B are removed (stats.C display stays). Leftovers of them — a saved practice config, a room of an older client —
// must be refused or shown as a safe notice, never crash, and never clear or write match records. Random match obeys the OFF switch even through the legacy lobby.
const assert = require('node:assert/strict');
const { chromium, context } = require('./browser-harness.cjs');
const cfg = (enabled) => ({ onlineSparkV1: { config: { enabled, protocol: 'spark-v1' } } });
const accounts = { ateacher: { name: 'Teacher', stats: { rating: 1700 } } };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  try {
    // 1. A device that saved a C practice config must not start C; it starts B instead.
    {
      const t = await context(b, { tree: { games: { factor: { accounts, ...cfg(true) } } } }), p = t.page;
      await p.evaluate(() => localStorage.setItem('fxf_cpu_cfg_v1', JSON.stringify({ mode: 'C', diff: 'easy', lv: 'normal', n: 1 })));
      await p.reload();
      await p.locator('.action-card.solo').click(); await p.locator('[data-solo-mode=cpu]').click();
      const choice = p.getByRole('group', { name: '方式', exact: true });
      assert.equal(await choice.getByRole('button', { name: /^C / }).count(), 0);
      await p.getByRole('button', { name: 'CPUと練習スタート', exact: true }).click();
      await p.locator('[data-btile]').first().waitFor();
      const body = await p.locator('body').innerText();
      assert(!/味方CPU|赤チーム/.test(body), 'not a C (team) battle');
      assert.deepEqual(t.errors, []);
      await t.ctx.close();
      console.log('PASS saved C practice config falls back to B, no C choice');
    }
    // 2. Joining a waiting C room made by an older client is refused with a visible explanation; no player entry is written.
    {
      const now = Date.now();
      const rooms = { 4321: { meta: { host: 'someone-else', createdAt: now }, state: { phase: 'lobby', mode: 'C', diff: 'easy' }, players: { someone: { name: 'Old', joinedAt: now } } } };
      const t = await context(b, { tree: { games: { factor: { accounts, rooms, ...cfg(true) } } } }), p = t.page;
      await p.locator('.action-card.online').click();
      await p.getByPlaceholder('部屋コード4桁').fill('4321');
      await p.getByRole('button', { name: '参加', exact: true }).click();
      await p.getByRole('alert').getByText(/この部屋の方式（2対2）は終了しました/).waitFor();
      assert.equal(t.writes.filter((x) => /rooms\/4321\/players\//.test(x.path)).length, 0, 'must not join');
      assert.deepEqual(t.errors, []);
      await t.ctx.close();
      console.log('PASS old C room join refused with guidance');
    }
    // 3. startMatch refuses C before writing anything to the room.
    //    Control: without the flip to C the very same click does start the match.
    for (const flip of [true, false]) {
      const t = await context(b, { tree: { games: { factor: { accounts, ...cfg(true) } } } }), p = t.page;
      await p.locator('.action-card.online').click();
      // Ver.6.13: create the room, then the host chooses A in the room lobby (the mode tiles were removed).
      await p.getByRole('button', { name: '部屋を作る（ホスト）', exact: true }).click();
      await p.getByRole('button', { name: '部屋を出る', exact: true }).waitFor();
      const code = Object.keys(t.tree.games.factor.rooms)[0];
      await p.locator('button').filter({ hasText: /^A：/ }).click();
      await p.waitForFunction(() => [...document.querySelectorAll('button[aria-pressed=true]')].some((e) => e.textContent.startsWith('A：')));
      for (let i = 0; i < 50 && t.tree.games.factor.rooms[code].state.mode !== 'A'; i++) await p.waitForTimeout(100);
      assert.equal(t.tree.games.factor.rooms[code].state.mode, 'A', 'host choice saved');
      await p.evaluate((c) => window.__fbApply({ kind: 'set', path: 'games/factor/rooms/' + c + '/players/cpu1', v: { name: 'CPU1', cpu: 'normal', joinedAt: Date.now() + 5 } }), code);
      const start = p.getByRole('button', { name: /対戦スタート/ });
      await start.waitFor();
      const before = t.writes.length;
      // flip the room to C right before pressing the (still A-looking) start button
      await start.evaluate((el, { c, flip }) => { if (flip) window.__fbApply({ kind: 'update', path: 'games/factor/rooms/' + c + '/state', v: { mode: 'C' } }); el.click(); }, { c: code, flip });
      await p.waitForTimeout(700);
      const after = t.writes.slice(before).filter((x) => x.path.startsWith('games/factor/rooms/' + code + '/'));
      if (!flip) {
        assert(after.some((x) => x.path.endsWith('/state') && x.v && x.v.phase === 'play' && x.v.mode === 'A'), 'control: handler really ran');
        assert(!after.some((x) => /\/(claims|result|live|ko)$/.test(x.path) && x.v === null), 'Ver.6.50: the earlier matches of the room are kept for late receipt');
      }
      else assert.deepEqual(after, [], 'nothing is cleared or started: ' + JSON.stringify(after.map((x) => x.path)));
      await t.ctx.close();
    }
    console.log('PASS startMatch refuses C before writing to the room (control without the flip proves the click reaches it)');
    // 3b. A match an older client started in a removed way: watching C or old B, or being a player of old B, shows the notice only.
    {
      const now = Date.now(), ids = ['p1', 'p2', 'p3', 'p4'], names = Object.fromEntries(ids.map((u) => [u, u]));
      const play = (mode, n) => ({ meta: { host: 'someone-else', createdAt: now }, state: { phase: 'play', mode, diff: 'easy', seed: 's', gid: 'g', startAt: now - 5000, players: ids.slice(0, n), names, tm: { p1: 0, p2: 0, p3: 1, p4: 1 } }, players: Object.fromEntries(ids.slice(0, n).map((u) => [u, { name: u, joinedAt: now }])) });
      for (const [code, room, button, uid] of [['4322', play('B', 2), '観戦', undefined], ['4323', play('B', 2), '参加', 'p1'], ['4324', play('C', 4), '観戦', undefined]]) {
        const t = await context(b, { ...(uid ? { uid } : {}), tree: { games: { factor: { accounts, rooms: { [code]: room }, ...cfg(true) } } } }), p = t.page;
        await p.locator('.action-card.online').click();
        await p.getByPlaceholder('部屋コード4桁').fill(code);
        await p.getByRole('button', { name: button, exact: true }).click();
        if (room.state.mode === 'C') await p.getByRole('alert').getByText(/この部屋の方式（2対2）は終了しました/).waitFor();
        else { await p.locator('[data-retired-mode]').waitFor(); await p.waitForTimeout(800); }
        assert.equal(await p.locator('[data-btile],[data-poly]').count(), 0, 'no old board');
        assert.equal(t.writes.filter((x) => /rooms\/\d+\/(result|ko|live|claims|ev|state)/.test(x.path)).length, 0, 'no match write');
        assert.deepEqual(t.errors, []);
        await t.ctx.close();
      }
      console.log('PASS rooms of an older client in old B / C: notice only, no board, no match write');
    }
    // 4. Ver.6.23: the legacy menu/lobby is no longer shown when the new home bundle is unavailable (that fallback was removed).
    //    The page shows a load error with a reload button instead, so the legacy random-match (qm) entry cannot be reached
    //    from there at all: nothing is written, whatever the switch says. (Before Ver.6.23 this case drove the legacy lobby.)
    for (const enabled of [false, true]) {
      const t = await context(b, { blockedAssets: ['/next-home-ui.js'], tree: { games: { factor: { accounts, ...cfg(enabled) } } } }), p = t.page;
      await p.locator('[data-home-load-error]').waitFor();
      await p.getByRole('alert').getByText('ホーム画面を読み込めませんでした。通信を確認して、もう一度読み込んでください。', { exact: true }).waitFor();
      assert.equal(await p.getByRole('button', { name: 'オンライン対戦（ロビー）', exact: true }).count(), 0, 'no legacy lobby entry');
      assert.equal(await p.getByRole('button', { name: 'すぐ遊ぶ（ランダム対戦）', exact: true }).count(), 0, 'no legacy random match button');
      await p.waitForTimeout(500);
      assert.equal(t.writes.filter((x) => /games\/factor\/(qm|rooms)\//.test(x.path)).length, 0, 'legacy qm must not start');
      assert.deepEqual(t.errors, []);
      await t.ctx.close();
    }
    console.log('PASS new home bundle unavailable: load error shown, no legacy lobby, no qm/rooms writes (switch OFF and ON)');
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
