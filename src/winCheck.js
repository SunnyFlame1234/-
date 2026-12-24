/**
 * 胡牌判断（支持癞子和红中代牌）。
 * 枚举胡牌那张牌所在的每一种牌组和每一种癞子用法，取底数最大的牌型。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./tiles.js') : root.SCTiles);
  if (isNode) module.exports = api;
  else root.SCWinCheck = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles) {
  'use strict';

  const HAND_TYPES = {
    duiDuiHu: { name: '对对胡', baseScore: 3 },
    kaZhang: { name: '卡张', baseScore: 2 },
    bianZhang: { name: '卡张（边张）', baseScore: 2 },
    liangTouDe: { name: '两头得（鸡胡）', baseScore: 1 },
    danDiao: { name: '单吊（鸡胡）', baseScore: 1 },
    duiDao: { name: '对倒（鸡胡）', baseScore: 1 },
  };
  const MAX_BASE = 3;

  function countTiles(tiles, ctx) {
    const counts = new Array(27).fill(0);
    let jokers = 0;
    for (const t of tiles) {
      if (Tiles.isJoker(t, ctx)) jokers++;
      else counts[Tiles.faceIndex(Tiles.effectiveFace(t, ctx))]++;
    }
    return { counts, jokers };
  }

  /**
   * 依次取出 members 里的每张牌：手里有就用真牌，也可以用癞子顶替。
   * 每种取法都调用一次 next；next 返回 true 时停止枚举。
   */
  function takeMembers(counts, jokers, members, next, k = 0) {
    if (k === members.length) return next(counts, jokers);
    const m = members[k];
    if (counts[m] > 0) {
      counts[m]--;
      const stop = takeMembers(counts, jokers, members, next, k + 1);
      counts[m]++;
      if (stop) return true;
    }
    return jokers > 0 && takeMembers(counts, jokers - 1, members, next, k + 1);
  }

  /** counts + jokers 能否全部组成刻子/顺子；needPair 时还要多一对将。 */
  function canFormSets(counts, jokers, needPair, pungsOnly) {
    const i = counts.findIndex(n => n > 0);
    if (i < 0) return needPair ? jokers >= 2 && (jokers - 2) % 3 === 0 : jokers % 3 === 0;

    const tryGroup = (size, asPair) => {
      for (let real = Math.min(size, counts[i]); real >= 1; real--) {
        const fill = size - real;
        if (fill > jokers) continue;
        counts[i] -= real;
        const ok = canFormSets(counts, jokers - fill, asPair ? false : needPair, pungsOnly);
        counts[i] += real;
        if (ok) return true;
      }
      return false;
    };
    if (needPair && tryGroup(2, true)) return true;
    if (tryGroup(3, false)) return true;
    if (pungsOnly) return false;

    // i 是剩下最小的牌，比它小的顺子成员只能由癞子顶替。
    const suitStart = i - (i % 9);
    for (let start = i - 2; start <= i; start++) {
      if (start < suitStart || start + 2 > suitStart + 8) continue;
      const others = [start, start + 1, start + 2].filter(m => m !== i);
      counts[i]--;
      const ok = takeMembers(counts, jokers, others, (c, j) => canFormSets(c, j, needPair, false));
      counts[i]++;
      if (ok) return true;
    }
    return false;
  }

  /** 胡牌那张牌（牌面序号 f）可能所在的牌组，以及对应牌型。 */
  function waitShapes(f) {
    const v = (f % 9) + 1;
    const shapes = [
      { others: [f], group: 'pair', type: 'danDiao' },
      { others: [f, f], group: 'pung', type: 'duiDao' },
    ];
    if (v >= 2 && v <= 8) shapes.push({ others: [f - 1, f + 1], group: 'chow', type: 'kaZhang' });
    // 1、2 等 3 是边张卡张；8、9 等 7 对称处理。
    if (v <= 7) shapes.push({ others: [f + 1, f + 2], group: 'chow', type: v === 7 ? 'bianZhang' : 'liangTouDe' });
    if (v >= 3) shapes.push({ others: [f - 2, f - 1], group: 'chow', type: v === 3 ? 'bianZhang' : 'liangTouDe' });
    return shapes;
  }

  /**
   * 自摸胡牌判断。
   * @param {object} p
   * @param {string[]} p.concealed 手牌，包含刚摸到的 winTile
   * @param {{kind: 'pung'|'kong', tile: string, concealed?: boolean}[]} [p.melds] 已碰、已杠的牌组
   * @param {string} p.winTile 刚摸到的牌
   * @param {{joker: string}} p.ctx 本局癞子
   * @returns {null | {type, name, baseScore, winFace, winTileIsJoker}} 底数最大的拆法；不能胡返回 null
   */
  function evaluateWin({ concealed, melds = [], winTile, ctx }) {
    const setsInHand = 4 - melds.length;
    if (setsInHand < 0 || concealed.length !== setsInHand * 3 + 2) return null;
    const winIdx = concealed.indexOf(winTile);
    if (winIdx < 0) throw new Error(`手牌里没有胡的那张牌: ${winTile}`);

    const rest = concealed.filter((_, k) => k !== winIdx);
    const { counts, jokers } = countTiles(rest, ctx);
    const winTileIsJoker = Tiles.isJoker(winTile, ctx);
    const faces = winTileIsJoker
      ? [...Array(27).keys()]
      : [Tiles.faceIndex(Tiles.effectiveFace(winTile, ctx))];

    let best = null;
    const consider = (type, f) => {
      if (!best || HAND_TYPES[type].baseScore > best.baseScore) {
        best = { type, ...HAND_TYPES[type], winFace: Tiles.faceAt(f), winTileIsJoker };
      }
    };

    for (const f of faces) {
      for (const shape of waitShapes(f)) {
        takeMembers(counts, jokers, shape.others, (c, j) => {
          const needPair = shape.group !== 'pair';
          // 没有吃，已碰、已杠的都是刻子，所以对对胡只看手牌。
          if (shape.group !== 'chow' && canFormSets(c, j, needPair, true)) consider('duiDuiHu', f);
          else if (canFormSets(c, j, needPair, false)) consider(shape.type, f);
          return best !== null && best.baseScore === MAX_BASE;
        });
        if (best && best.baseScore === MAX_BASE) return best;
      }
    }
    return best;
  }

  return { HAND_TYPES, countTiles, canFormSets, evaluateWin };
});