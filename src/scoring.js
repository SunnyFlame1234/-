/**
 * 计分与结算。
 * 最终分 = (牌型底数 + 明杠 ×1 + 暗杠 ×2 + 连庄加分) × 倍数
 * 加分先并入底数，再乘倍数。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SCScoring = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  /**
   * kongChain：胡牌前赢家连续开杠的次数（正常摸牌胡为 0）。
   * 两连杠 ×8、三连杠 ×12 替代杠上开花的 ×4，不叠乘。
   */
  function winMultiplier({ kongChain = 0, fourJokerKong = false } = {}) {
    if (fourJokerKong) return { multiplier: 8, name: '4 癞子杠上开花' };
    if (kongChain >= 3) return { multiplier: 12, name: '三连杠开花' };
    if (kongChain === 2) return { multiplier: 8, name: '两连杠开花' };
    if (kongChain === 1) return { multiplier: 4, name: '杠上开花' };
    return { multiplier: 1, name: null };
  }

  function kongBonus(melds = []) {
    let exposed = 0;
    let concealed = 0;
    for (const m of melds) {
      if (m.kind !== 'kong') continue;
      if (m.concealed) concealed++;
      else exposed++;
    }
    return { exposed, concealed, bonus: exposed + concealed * 2 };
  }

  /**
   * @param {object} p
   * @param {{name: string, baseScore: number}} p.win evaluateWin 的结果
   * @param {object[]} [p.melds] 赢家已碰、已杠的牌组（补杠记为明杠）
   * @param {number} [p.dealerStreak] 本局庄家是第几庄（第 1 庄 +1），庄家输赢都加
   * @param {number} [p.kongChain]
   * @param {boolean} [p.fourJokerKong]
   * @returns {{base: number, multiplier: number, total: number, log: string[]}} total 是每家输家要付的分
   */
  function scoreWin({ win, melds = [], dealerStreak = 1, kongChain = 0, fourJokerKong = false }) {
    if (!win) throw new Error('没有胡牌，不能计分');
    if (!(Number.isInteger(dealerStreak) && dealerStreak >= 1)) throw new Error(`连庄数无效: ${dealerStreak}`);

    const kongs = kongBonus(melds);
    const base = win.baseScore + kongs.bonus + dealerStreak;
    const { multiplier, name } = winMultiplier({ kongChain, fourJokerKong });
    const total = base * multiplier;

    const log = [`${win.name}：底数 ${win.baseScore}`];
    if (kongs.exposed) log.push(`明杠 ${kongs.exposed} 个：+${kongs.exposed}`);
    if (kongs.concealed) log.push(`暗杠 ${kongs.concealed} 个：+${kongs.concealed * 2}`);
    log.push(`连庄（第 ${dealerStreak} 庄）：+${dealerStreak}`);
    log.push(`底数合计 ${base}`);
    if (multiplier > 1) log.push(`${name}：×${multiplier}`);
    log.push(`每家付 ${total}`);
    return { base, multiplier, total, log };
  }

  /** 只能自摸，三家各付 total 给赢家。返回每个座位的分数变化。 */
  function settleSelfDraw(winner, total, playerCount = 4) {
    return Array.from({ length: playerCount }, (_, p) => (p === winner ? total * (playerCount - 1) : -total));
  }

  /** 流局不结算。 */
  function settleDrawnGame(playerCount = 4) {
    return new Array(playerCount).fill(0);
  }

  return { winMultiplier, kongBonus, scoreWin, settleSelfDraw, settleDrawnGame };
});