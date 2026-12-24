/**
 * 计分与结算。
 * 最终分 = (牌型底数 + 明杠 ×1 + 暗杠 ×2 + 连庄加分) × 倍数
 * 加分先并入底数，再乘倍数。连庄加分只加在庄家相关的付款上（见 scoreWin）。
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
   * 连庄加分只算在庄家身上（需求文档 2.5 第 1 条）：
   *   庄家自摸：三家各付 (底数 + 杠分 + 连庄数) × 倍数
   *   闲家自摸：庄家付 (底数 + 杠分 + 连庄数) × 倍数，另两家各付 (底数 + 杠分) × 倍数
   * @param {object} p
   * @param {{name: string, baseScore: number}} p.win evaluateWin 的结果
   * @param {object[]} [p.melds] 赢家已碰、已杠的牌组（补杠记为明杠）
   * @param {number} [p.dealerStreak] 本局庄家是第几庄（第 1 庄 +1）
   * @param {boolean} p.winnerIsDealer 赢家是不是庄家；必须传，免得漏传时悄悄按闲家算
   * @param {number} [p.kongChain]
   * @param {boolean} [p.fourJokerKong]
   * @returns {{base: number, streakBonus: number, multiplier: number, dealerPays: number, othersPay: number,
   *   total: number, winnerIsDealer: boolean, payText: string, log: string[]}}
   *   base 是不含连庄的底数（牌型 + 杠分）；dealerPays 是庄家的付款（庄家自摸时是每家的付款）；
   *   othersPay 是另两家闲家各自的付款；total 是赢家一共得到的分。
   */
  function scoreWin({ win, melds = [], dealerStreak = 1, winnerIsDealer, kongChain = 0, fourJokerKong = false }) {
    if (!win) throw new Error('没有胡牌，不能计分');
    if (!(Number.isInteger(dealerStreak) && dealerStreak >= 1)) throw new Error(`连庄数无效: ${dealerStreak}`);
    if (typeof winnerIsDealer !== 'boolean') throw new Error('计分需要知道赢家是不是庄家（winnerIsDealer）');

    const kongs = kongBonus(melds);
    const base = win.baseScore + kongs.bonus;
    const { multiplier, name } = winMultiplier({ kongChain, fourJokerKong });
    const dealerPays = (base + dealerStreak) * multiplier;
    const othersPay = winnerIsDealer ? dealerPays : base * multiplier;
    const total = winnerIsDealer ? dealerPays * 3 : dealerPays + othersPay * 2;
    const payText = winnerIsDealer
      ? `三家各付 ${dealerPays}，共得 ${total}`
      : `庄家付 ${dealerPays}，另两家各付 ${othersPay}，共得 ${total}`;

    const log = [`${win.name}：底数 ${win.baseScore}`];
    if (kongs.exposed) log.push(`明杠 ${kongs.exposed} 个：+${kongs.exposed}`);
    if (kongs.concealed) log.push(`暗杠 ${kongs.concealed} 个：+${kongs.concealed * 2}`);
    if (winnerIsDealer) {
      log.push(`庄家自摸，连庄（第 ${dealerStreak} 庄）：三家都 +${dealerStreak}`);
      log.push(`底数合计 ${base + dealerStreak}`);
    } else {
      log.push(`连庄（第 ${dealerStreak} 庄）：只加在庄家的付款上 +${dealerStreak}`);
      log.push(`底数合计：庄家 ${base + dealerStreak}，另两家 ${base}`);
    }
    if (multiplier > 1) log.push(`${name}：×${multiplier}`);
    log.push(payText);
    return { base, streakBonus: dealerStreak, multiplier, dealerPays, othersPay, total, winnerIsDealer, payText, log };
  }

  /** 只能自摸：庄家付 dealerPays，其余输家付 othersPay（庄家自摸时两者相等）。返回每个座位的分数变化。 */
  function settleSelfDraw(winner, dealer, score, playerCount = 4) {
    if (!score || !Number.isInteger(score.dealerPays) || !Number.isInteger(score.othersPay)) throw new Error('结算需要 scoreWin 的结果');
    if ((winner === dealer) !== score.winnerIsDealer) throw new Error('结算的庄家和计分时不一致');
    return Array.from({ length: playerCount }, (_, p) => {
      if (p === winner) return score.total;
      return -(p === dealer ? score.dealerPays : score.othersPay);
    });
  }

  /** 流局不结算。 */
  function settleDrawnGame(playerCount = 4) {
    return new Array(playerCount).fill(0);
  }

  return { winMultiplier, kongBonus, scoreWin, settleSelfDraw, settleDrawnGame };
});