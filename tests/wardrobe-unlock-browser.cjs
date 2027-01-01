// Ver.6.51 (S4): the real wardrobe with a record on the old side, the new side, both and neither; opening writes nothing, equipping writes stats.skin only.
const assert = require('node:assert/strict'), { chromium, context } = require('./browser-harness.cjs');
const P = (v) => ({ easy: { games: 9, rating: 1500, maxRating: 1500 }, normal: { games: 9, rating: 1500, maxRating: v } });
const scenes = [   // name, old stats, new profile, open tiles of [gold, gem, master], goldbg, master effect
  ['old side only', { maxRating: 1735 }, null, [true, true, false], true, false],
  ['new side only', {}, P(1735), [true, true, false], true, false],
  ['both, the new one is higher', { maxRating: 1600 }, P(1660), [true, false, false], true, false],
  ['both, the old one is higher', { maxRating: 1820 }, P(1600), [true, true, true], true, true],
  ['neither', {}, null, [false, false, false], false, false],
];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  try { await Promise.all(scenes.map(async ([name, old, profile, tiles, bg, fx]) => {
    const stats = { exp: 100, skin: { tile: 'std', bg: 'sky', fx: 'std' }, ...old }, tree = { games: { factor: { accounts: { ateacher: { name: 'Teacher', stats: structuredClone(stats) } }, ...(profile ? { onlineSparkV1: { profiles: { ateacher: structuredClone(profile) } } } : {}) } } };
    const t = await context(b, { tree }), p = t.page, now = () => tree.games.factor.accounts.ateacher.stats;
    await p.locator('.account-main').click(); await p.locator('[data-next-profile]').getByRole('button', { name: 'きせかえ', exact: true }).click();
    const m = p.getByRole('dialog', { name: 'きせかえ' }), item = (id) => m.locator(`[data-skin-item=${id}]`), isOpen = async (id, want) => { await m.locator(`[data-skin-item=${id}][aria-disabled=${!want}]`).waitFor(); assert.equal((await item(id).innerText()).includes('🔒'), !want, `${name}: ${id}`); };
    for (const [i, id] of ['gold', 'gem', 'master'].entries()) await isOpen(id, tiles[i]);
    await m.getByRole('button', { name: '背景', exact: true }).click(); await isOpen('goldbg', bg);
    await m.getByRole('button', { name: 'エフェクト', exact: true }).click(); await isOpen('master', fx);
    assert.deepEqual(now(), stats, 'opening the wardrobe writes nothing');
    await m.getByRole('button', { name: 'タイル', exact: true }).click(); await item('gold').dispatchEvent('click');
    if (tiles[0]) await p.waitForFunction(() => JSON.parse(localStorage.getItem('fxf_skin_v1')).tile === 'gold'); else await p.waitForTimeout(300);
    assert.deepEqual(now(), tiles[0] ? { ...stats, skin: { ...stats.skin, tile: 'gold' } } : stats, 'equipping changes stats.skin only; a locked item cannot be equipped');
    assert.deepEqual(tree.games.factor.onlineSparkV1?.profiles?.ateacher, profile || undefined); assert.deepEqual(t.errors, []);
    await t.ctx.close(); console.log('PASS ' + name);
  })); } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
