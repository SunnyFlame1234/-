// 运行：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const WinCheck = require('../src/winCheck.js');
const G = require('../src/game.js');
const AI = require('../src/ai.js');
const { Trainer } = require('../src/trainer.js');

const CTX = Tiles.makeContext('t9');
const FILLER = ['w2', 'w3', 'w8', 't4', 't5', 't6', 't7', 'b3', 'b4', 'b6', 'b1', 'w9', 't8'];
const READY = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 't1', 't2', 't3'];

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function makeRound({ hands = {}, turn = 0, draw, ctx = CTX } = {}) {
  const round = new G.Round({ dealer: 0, rng: seeded(11), dice: [3, 5], rollDice: () => [1, 2] });
  round.ctx = ctx;
  for (let s = 0; s < 4; s++) {
    round.players[s].hand = (hands[s] || FILLER).slice();
    round.players[s].melds = [];
  }
  round.players[turn].hand.push(draw);
  round.beginTurn(turn, { tile: draw, source: 'wall' });
  round.kongChain = 0;
  return round;
}

test('向听数：胡牌 -1、听牌 0、一向听 1，癞子补一个缺口，碰杠减少要凑的组数', () => {
  assert.equal(AI.shanten([...READY, 'b7', 'b8', 'b9', 'b5', 'b5'], 0, CTX), -1);
  assert.equal(AI.shanten([...READY, 'b7', 'b8', 'b9', 'b5'], 0, CTX), 0);
  assert.equal(AI.shanten([...READY, 'b7', 'b8', 'b5', 'w9'], 0, CTX), 1);
  assert.equal(AI.shanten([...READY, 'b7', 'b8', 'b5', 't9'], 0, CTX), 0);
  assert.equal(AI.shanten(['w4', 'w5', 'w6', 't1', 't2', 't3', 'b7', 'b8', 'b9', 'b5', 'b5'], 1, CTX), -1);
  // 7-9 万配 1 张癞子成组，两张孤张各配 2 张癞子……能用上的真牌最多 6 张，加 4 张癞子共 10 张，还缺 4 张：3 向听。
  assert.equal(AI.shanten(['t9', 't9', 't9', 't9', 'w1', 'w4', 'w7', 'b2', 'b5', 'b8', 't1', 't4', 't7', 'w9'], 0, CTX), 3);
});

test('向听数与胡牌判断一致：随机手牌和随机胡牌型（含癞子、红中）', () => {
  const rng = seeded(42);
  const ctxs = ['w5', 't1', 'b9', 'z'].map(Tiles.makeContext);
  const pick = a => a[Math.floor(rng() * a.length)];
  let wins = 0;
  for (let n = 0; n < 1500; n++) {
    const ctx = pick(ctxs);
    let hand;
    if (n % 2) {
      // 随机拼出 4 组 + 1 对，再把几张换成癞子。
      hand = [];
      for (let g = 0; g < 4; g++) {
        const s = pick(['w', 't', 'b']);
        if (rng() < 0.5) { const v = 1 + Math.floor(rng() * 7); hand.push(s + v, s + (v + 1), s + (v + 2)); }
        else { const t = s + (1 + Math.floor(rng() * 9)); hand.push(t, t, t); }
      }
      const pair = pick(Tiles.FACES);
      hand.push(pair, pair);
      for (let k = Math.floor(rng() * 4); k > 0; k--) hand[Math.floor(rng() * 14)] = ctx.joker;
    } else {
      const all = Tiles.createTileSet();
      hand = Array.from({ length: 14 }, () => all.splice(Math.floor(rng() * all.length), 1)[0]);
    }
    const { counts, jokers } = WinCheck.countTiles(hand, ctx);
    const isWin = WinCheck.canFormSets(counts, jokers, true, false);
    if (isWin) wins++;
    assert.equal(AI.shanten(hand, 0, ctx) === -1, isWin, `${hand.join(' ')} 癞子 ${ctx.joker}`);
  }
  assert.ok(wins > 500);
});

test('推荐出牌：打掉孤张，保留搭子和将', () => {
  const round = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'w9'] }, draw: 'b1' });
  const a = AI.analyzeForSeat(round, 0);
  assert.ok(['w9', 'b1'].includes(a[0].tile));
  assert.equal(a[0].shanten, 1);
  const tenpai = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'w9' });
  const t = AI.analyzeForSeat(tenpai, 0);
  assert.equal(t[0].shanten, 0);
  assert.ok(t[0].ukeire > 0);
  assert.deepEqual(t[0].kinds.includes('b6') && t[0].kinds.includes('b9'), true);
});

test('推荐出牌：向听数相同时不打癞子', () => {
  const round = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 't9'] }, draw: 'w9' });
  const a = AI.analyzeForSeat(round, 0);
  assert.equal(a[0].isJoker, false);
  const jokerRank = a.findIndex(e => e.isJoker);
  assert.ok(a.slice(jokerRank).every(e => e.isJoker || e.shanten > a[jokerRank].shanten));
});

test('碰的决定：能减少向听数才碰，已经听牌不乱碰', () => {
  const r1 = makeRound({ hands: { 1: [...READY, 'b5', 'b5', 'b8', 'w9'] }, draw: 'b5' });
  r1.discard(0, 'b5');
  assert.equal(AI.chooseClaim(r1, 1), 'pung');
  const r2 = makeRound({ hands: { 1: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'b5' });
  r2.discard(0, 'b5');
  assert.equal(AI.chooseClaim(r2, 1), 'pass');
  assert.equal(AI.chooseClaim(r2, 2), 'pass');
});

test('自己回合：能胡就胡；能暗杠且不变差就杠', () => {
  const win = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b9', 'b5'] }, draw: 'b5' });
  assert.equal(AI.chooseTurnAction(win, 0).type, 'win');
  const kong = makeRound({ hands: { 0: ['b2', 'b2', 'b2', ...READY, 'b5'] }, draw: 'b2' });
  assert.deepEqual(AI.chooseTurnAction(kong, 0), { type: 'concealedKong', key: 'b2' });
});

test('4 癞子杠：没听牌不发动；听牌时按 8 张里摸到能胡的牌的概率决定', () => {
  const ctx = Tiles.makeContext('t4');
  const notReady = makeRound({ ctx, hands: { 0: ['t4', 't4', 't4', 'w1', 'w5', 'w9', 'b1', 'b5', 'b9', 't1', 't7', 'b3', 'w3'] }, draw: 't4' });
  const d0 = AI.fourJokerDecision(notReady, 0);
  assert.equal(d0.probability, 0);
  assert.equal(d0.declare, false);
  assert.notEqual(AI.chooseTurnAction(notReady, 0).type, 'fourJokerKong');

  const ready = makeRound({ ctx, hands: { 0: ['t4', 't4', 't4', 'w1', 'w2', 'w3', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'] }, draw: 't4' });
  const d1 = AI.fourJokerDecision(ready, 0);
  assert.deepEqual(d1.winningTiles.sort(), ['b2', 'b5', 'b8']);
  assert.ok(d1.probability > 0.4 && d1.probability < 0.8);
  assert.equal(d1.declare, d1.probability > AI.FOUR_JOKER_THRESHOLD);
  // 这手牌本身已经能胡；概率超过 50% 时 AI 仍选 4 癞子杠，固定取上层。
  assert.ok(ready.turnOptions().win);
  assert.ok(d1.probability > 0.5);
  assert.deepEqual(AI.chooseTurnAction(ready, 0), { type: 'fourJokerKong', layer: 'top', decision: d1 });

  // 只有一种牌能胡（剩 3 张），概率不到 50%：直接自摸。
  const single = makeRound({ ctx, hands: { 0: ['t4', 't4', 't4', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'b7', 'b8', 'b9', 'b5'] }, draw: 't4' });
  assert.ok(AI.fourJokerDecision(single, 0).probability < 0.5);
  assert.equal(AI.chooseTurnAction(single, 0).type, 'win');
  assert.equal(AI.atLeastOne(10, 10, 8), 1);
  assert.equal(AI.atLeastOne(100, 0, 8), 0);
});

test('训练：与推荐一致算对，不一致给出推荐和理由，统计正确率', () => {
  const trainer = new Trainer({ seat: 0 });
  const r1 = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'w9' });
  const good = trainer.recordDiscard(r1, 'w9');
  assert.equal(good.correct, true);
  assert.ok(good.reason.includes('与推荐一致'));
  const r2 = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'w9' });
  const bad = trainer.discard(r2, 'b7');
  assert.equal(bad.correct, false);
  assert.ok(bad.reason.startsWith('推荐打'));
  assert.equal(r2.players[0].discards.at(-1), 'b7');
  const s = trainer.summary();
  assert.deepEqual([s.total, s.correct, s.accuracy], [2, 1, 0.5]);
  assert.ok(trainer.hint(makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'w9' })).text.startsWith('推荐打'));
});

test('四家 AI 整局：每局都能结束，牌数守恒，有人胡牌，训练记录座位 0', () => {
  let wins = 0;
  const start = Date.now();
  for (let seed = 1; seed <= 30; seed++) {
    const round = new G.Round({ dealer: seed % 4, rng: seeded(seed) });
    const trainer = new Trainer({ seat: 0 });
    let steps = 0;
    while (!round.result) {
      assert.ok(++steps < 600, `第 ${seed} 局没有结束`);
      if (round.phase === 'claim') { round.resolveClaims(AI.claimChoices(round)); continue; }
      if (round.current === 0) {
        const a = AI.chooseTurnAction(round, 0);
        if (a.type === 'discard') { trainer.discard(round, a.tile); continue; }
      }
      AI.playTurn(round, round.current);
    }
    if (round.result.type === 'win') wins++;
    const all = [];
    for (const p of round.players) all.push(...p.hand, ...p.discards, ...p.melds.flatMap(m => m.tiles));
    for (const s of round.wall.stacks) for (const t of [s.top, s.bottom]) if (t !== null) all.push(t);
    // 4 癞子杠取出的 8 张不回到任何地方，这种局不做牌数检查。
    if (!round.result.drawnTiles) assert.deepEqual(all.sort(), Tiles.createTileSet().sort());
    const sum = trainer.summary();
    assert.equal(sum.correct, sum.total, 'AI 自己的出牌应全部与推荐一致');
  }
  assert.ok(wins >= 10, `30 局只有 ${wins} 局胡牌`);
  assert.ok(Date.now() - start < 20000, `耗时 ${Date.now() - start} ms`);
});
test('训练：碰杠/自摸决策单独统计，不并入出牌正确率', () => {
  // 轮到自己能胡，却选择出牌：决策记错；出牌本身照常统计。
  const win = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b9', 'b5'] }, draw: 'b5' });
  const t1 = new Trainer({ seat: 0 });
  t1.discard(win, 'b5');
  let s = t1.summary();
  assert.equal(s.total, 1);
  assert.equal(s.decisions.total, 1);
  assert.equal(s.decisions.correct, 0);
  assert.equal(s.decisions.entries[0].recommended, '自摸');

  // 没有任何特殊选项时出牌不记决策。
  const plain = makeRound({ hands: { 0: [...READY, 'b7', 'b8', 'b5', 'w9'] }, draw: 'b1' });
  const t2 = new Trainer({ seat: 0 });
  t2.discard(plain, 'w9');
  assert.equal(t2.summary().decisions.total, 0);

  // 别人出牌后的碰/过：与 AI.chooseClaim 对比。
  const r = makeRound({ hands: { 1: [...READY, 'b5', 'b5', 'b8', 'w9'] }, draw: 'b5' });
  r.discard(0, 'b5');
  const t3 = new Trainer({ seat: 1 });
  assert.equal(t3.recordDecision(r, { type: 'pung' }).correct, true);
  assert.equal(t3.recordDecision(r, { type: 'pass' }).correct, false);
  assert.equal(new Trainer({ seat: 3 }).recordDecision(r, { type: 'pass' }), null);
  s = t3.summary();
  assert.deepEqual([s.decisions.correct, s.decisions.total, s.total], [1, 2, 0]);

  // 暗杠：杠的牌要对上。
  const kong = makeRound({ hands: { 0: ['b2', 'b2', 'b2', ...READY, 'b5'] }, draw: 'b2' });
  const t4 = new Trainer({ seat: 0 });
  assert.equal(t4.recordDecision(kong, { type: 'concealedKong', key: 'b2' }).correct, true);
});
