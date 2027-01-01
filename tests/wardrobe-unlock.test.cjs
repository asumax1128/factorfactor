// Ver.6.51 (S4): rank cosmetics use the higher of the new profile's and the old profile's historical peak. The REAL code of index.html.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const s = fs.readFileSync('index.html', 'utf8'), cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert(i >= 0 && j > i, a); return s.slice(i, j); };
const X = vm.runInNewContext(`const RATING_INIT = 1500, levelOf = () => ({ lv: 1 }), badgesOf = () => [];
${cut('const RANKS = [', 'function RankPill(')}${cut('const SKIN_TILES = [', 'const SKINBUS')}${cut('function skinOpen(', 'const skinNeedText')}
${cut('const RatingHistory =', '// Presentation only:')}${cut('function skinInfo(', 'function useSkin()')}
({ RANKS, rankOf, SKIN_TILES, SKIN_BGS, SKIN_FX, skinOpen, RatingHistory, skinInfo })`);
const items = [...X.SKIN_TILES.map((x) => ['tile', x]), ...X.SKIN_BGS.map((x) => ['bg', x]), ...X.SKIN_FX.map((x) => ['fx', x])].filter(([, x]) => x.need && x.need.rank).map(([k, x]) => ({ id: `${k}:${x.id}`, need: x.need, min: X.RANKS[x.need.rank].min }));
const info = (profile, st) => X.skinInfo(st, 0, X.RatingHistory.highest(profile, st));
const open = (profile, st) => items.filter((x) => X.skinOpen(x.need, info(profile, st))).map((x) => x.id);
const oldRank = (st) => X.rankOf(Math.max((st || {}).maxRating || 1500, (st || {}).seasonMax || 0)).i;   // Ver.6.50, frozen
const ALL = { 'tile:gold': 1580, 'tile:gem': 1730, 'tile:master': 1820, 'bg:goldbg': 1650, 'fx:master': 1820 }, upTo = (v) => items.filter((x) => ALL[x.id] <= v).map((x) => x.id);
const P = (easy, normal) => ({ easy: { games: 9, rating: 1500, maxRating: easy }, normal: { games: 9, rating: 1500, maxRating: normal } });

test('the thresholds are unchanged', () => assert.deepEqual(Object.fromEntries(items.map((x) => [x.id, x.min])), ALL));
test('1. only the old profile has a record', () => { for (const v of [1579.99, 1580, 1650, 1730, 1820]) for (const p of [undefined, null, {}, { easy: { games: 0, rating: 1500, maxRating: 1500 } }]) { assert.deepEqual(open(p, { maxRating: v }), upTo(v)); assert.deepEqual(open(p, { seasonMax: v }), upTo(v)); } });
test('2. only the new profile has a record (EASY or NORMAL)', () => { for (const v of [1579.99, 1580, 1649.99, 1650, 1729.99, 1730, 1819.99, 1820]) for (const st of [undefined, {}, { exp: 10 }]) { assert.deepEqual(open(P(v, 1500), st), upTo(v)); assert.deepEqual(open(P(1500, v), st), upTo(v)); } });
test('3. both have a record: the higher one decides', () => { for (const [n, o] of [[1600, 1750], [1750, 1600], [1660, 1660], [1500, 1830], [1830, 1500]]) assert.deepEqual(open(P(n, 1500), { maxRating: o }), upTo(Math.max(n, o))); });
test('4. neither has a record: every rank item stays locked', () => { for (const p of [undefined, null, {}, P(null, undefined), { easy: { games: 0, rating: 1500, maxRating: 1500 } }]) for (const st of [undefined, null, {}]) assert.deepEqual(open(p, st), []); });
test('a current rating is not a historical peak; a ranking preview is not a record', () => { assert.deepEqual(open({ easy: { games: 9, rating: 1900 } }, { rating: 1900 }), []); assert.deepEqual(open({ ...P(1900, 1900), statsKnown: false }, {}), []); });
test('nothing that Ver.6.50 had open is closed, for any pair of records (also odd stored values)', () => {
  const vals = [undefined, null, 0, '', '1700', 'abc', -5, 1400, 1500, 1579.99, 1580, 1650, 1729.99, 1730, 1820, 2000]; let more = 0;
  for (const m of vals) for (const q of vals) for (const e of vals) for (const n of vals) {
    const st = { maxRating: m, seasonMax: q }, before = JSON.stringify([st, P(e, n)]), p = P(e, n), now = info(p, st).rank;
    assert(now >= oldRank(st), before); if (now > oldRank(st)) more++; assert.equal(JSON.stringify([st, p]), before, 'read only');
  }
  assert(more > 0);
});
test('the other conditions do not read the rating', () => { const a = info(P(1900, 1900), { maxRating: 1500 }), b = info(null, { maxRating: 1500 }); assert.deepEqual({ ...a, rank: 0 }, { ...b, rank: 0 }); });
