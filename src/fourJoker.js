/**
 * 4 癞子杠：轮到自己时手里有 4 张癞子（都是自己摸的），可以选择发动。
 * 4 张癞子作为暗杠亮出，从牌墙选上层或下层取 8 张。
 * 8 张里任一张能胡，就按杠上开花 ×8 计分；一张都不能胡，流局。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = isNode
    ? factory(require('./tiles.js'), require('./winCheck.js'), require('./scoring.js'))
    : factory(root.SCTiles, root.SCWinCheck, root.SCScoring);
  if (isNode) module.exports = api;
  else root.SCFourJoker = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles, WinCheck, Scoring) {
  'use strict';

  const EIGHT = 8;

  function countJokers(tiles, ctx) {
    return tiles.filter(t => Tiles.isJoker(t, ctx)).length;
  }

  /** 摸牌后、出牌前调用：手牌张数完整且有 4 张癞子时可以发动。 */
  function canDeclareFourJokerKong({ concealed, melds = [], ctx }) {
    return concealed.length === (4 - melds.length) * 3 + 2 && countJokers(concealed, ctx) === 4;
  }

  /**
   * @param {object} p
   * @param {string[]} p.concealed 发动前的手牌（含 4 张癞子）
   * @param {object[]} [p.melds] 已碰、已杠的牌组
   * @param {{joker: string}} p.ctx
   * @param {string[]} p.drawnTiles 从牌墙上层或下层取出的牌，正常为 8 张，牌墙不足时为剩下的全部
   * @param {number} [p.dealerStreak]
   * @param {boolean} p.winnerIsDealer 发动的人是不是庄家（决定连庄加分加在谁的付款上）
   * @returns {{outcome: 'win', winTile, index, win, score, melds} | {outcome: 'drawnGame', melds, reason}}
   */
  function resolveFourJokerKong({ concealed, melds = [], ctx, drawnTiles, dealerStreak = 1, winnerIsDealer }) {
    if (!canDeclareFourJokerKong({ concealed, melds, ctx })) throw new Error('手里没有 4 张癞子，不能发动 4 癞子杠');
    if (!Array.isArray(drawnTiles) || drawnTiles.length === 0 || drawnTiles.length > EIGHT) {
      throw new Error(`4 癞子杠应取 1–${EIGHT} 张牌，实际 ${drawnTiles && drawnTiles.length}`);
    }

    const rest = concealed.filter(t => !Tiles.isJoker(t, ctx));
    const kongMelds = [...melds, { kind: 'kong', tile: ctx.joker, concealed: true, fourJoker: true }];

    let best = null;
    drawnTiles.forEach((tile, index) => {
      const win = WinCheck.evaluateWin({ concealed: [...rest, tile], melds: kongMelds, winTile: tile, ctx });
      if (!win) return;
      const score = Scoring.scoreWin({ win, melds: kongMelds, dealerStreak, winnerIsDealer, fourJokerKong: true });
      if (!best || score.total > best.score.total) best = { outcome: 'win', winTile: tile, index, win, score, melds: kongMelds };
    });
    return best || { outcome: 'drawnGame', melds: kongMelds, reason: '4 癞子杠取的牌都不能胡，流局' };
  }

  return { EIGHT, canDeclareFourJokerKong, resolveFourJokerKong };
});