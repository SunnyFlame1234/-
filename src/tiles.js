/**
 * 牌张定义。
 * 牌用字符串表示：w=万、t=条、b=筒，后接 1–9（例如 "t5" 是 5 条）；"z" 是红中。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SCTiles = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const SUITS = ['w', 't', 'b'];
  const SUIT_NAMES = { w: '万', t: '条', b: '筒' };
  const ZHONG = 'z';
  const FACES = SUITS.flatMap(s => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => s + v));

  function suitOf(tile) {
    return tile[0];
  }

  function valueOf(tile) {
    return tile === ZHONG ? null : Number(tile.slice(1));
  }

  function faceIndex(tile) {
    const s = SUITS.indexOf(suitOf(tile));
    const v = valueOf(tile);
    if (s < 0 || !(v >= 1 && v <= 9)) throw new Error(`不是数牌: ${tile}`);
    return s * 9 + v - 1;
  }

  function faceAt(index) {
    return FACES[index];
  }

  function tileName(tile) {
    return tile === ZHONG ? '红中' : valueOf(tile) + SUIT_NAMES[suitOf(tile)];
  }

  /** 112 张：万、条、筒各 1–9 每种 4 张，加 4 张红中。 */
  function createTileSet() {
    const tiles = [];
    for (const face of FACES) for (let i = 0; i < 4; i++) tiles.push(face);
    for (let i = 0; i < 4; i++) tiles.push(ZHONG);
    return tiles;
  }

  /** 翻开的牌 +1 为癞子，9 接 1；翻到红中则红中为癞子。 */
  function jokerFromIndicator(indicator) {
    if (indicator === ZHONG) return ZHONG;
    const v = valueOf(indicator);
    return suitOf(indicator) + (v === 9 ? 1 : v + 1);
  }

  function makeContext(joker) {
    return { joker };
  }

  function isJoker(tile, ctx) {
    return tile === ctx.joker;
  }

  /** 红中不是癞子时，当作癞子那张牌的牌面（普通牌，不是万能牌）。 */
  function effectiveFace(tile, ctx) {
    return tile === ZHONG ? ctx.joker : tile;
  }

  return {
    SUITS, SUIT_NAMES, ZHONG, FACES,
    suitOf, valueOf, faceIndex, faceAt, tileName,
    createTileSet, jokerFromIndicator, makeContext, isJoker, effectiveFace,
  };
});