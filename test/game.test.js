// 运行：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const G = require('../src/game.js');

// 癞子是 9 条（翻 8 条），下面的手牌都不含 9 条和红中。
const CTX = Tiles.makeContext('t9');
// 没有对子的闲牌，不会碰到测试里打出的牌。
const FILLER = ['w2', 'w3', 'w8', 't4', 't5', 't6', 't7', 'b3', 'b4', 'b6', 'b1', 'w9', 't8'];

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

/** 开一局，然后把癞子、各家手牌换成测试指定的牌，轮到 turn 刚摸到 draw。 */
function makeRound({ hands = {}, turn = 0, draw, dice = [[1, 2]], melds = {}, ctx = CTX, dealer = 0, dealerStreak = 1 } = {}) {
  const queue = dice.slice();
  const round = new G.Round({ dealer, dealerStreak, rng: seeded(11), dice: [3, 5], rollDice: () => queue.shift() || [1, 2] });
  round.ctx = ctx;
  for (let s = 0; s < 4; s++) {
    round.players[s].hand = (hands[s] || FILLER).slice();
    round.players[s].melds = (melds[s] || []).map(m => ({ ...m, tiles: m.tiles.slice() }));
  }
  round.players[turn].hand.push(draw);
  round.beginTurn(turn, { tile: draw, source: 'wall' });
  round.kongChain = 0;
  return round;
}

/** 把接下来正常摸到的牌依次设成 tiles。 */
function setHead(round, tiles) {
  const live = round.wall.liveStacks();
  tiles.forEach((t, i) => { round.wall.stacks[live[i >> 1]][i % 2 ? 'bottom' : 'top'] = t; });
}

/** 把从末尾数第 n 墩的上下层设成指定的牌（杠后补牌、4 癞子杠用）。 */
function setFromTail(round, n, top, bottom) {
  const live = round.wall.liveStacks();
  const s = round.wall.stacks[live[live.length - n]];
  if (top !== undefined) s.top = top;
  if (bottom !== undefined) s.bottom = bottom;
}

test('开局：庄家 14 张先出牌，然后轮到下家（座位 +1）摸牌', () => {
  const round = new G.Round({ dealer: 2, rng: seeded(5) });
  assert.equal(round.current, 2);
  assert.deepEqual(round.players.map(p => p.hand.length), [13, 13, 14, 13]);
  assert.ok(round.turnOptions());
  round.discard(2, round.players[2].hand[0]);
  if (round.phase === 'claim') round.resolveClaims({});
  assert.equal(round.current, 3);
  assert.equal(round.players[3].hand.length, 14);
  assert.equal(round.lastDraw.source, 'wall');
});

test('不能吃：手里有 1、2、4、5 条，上家打 3 条也没有任何选项，直接摸牌', () => {
  const round = makeRound({
    hands: { 1: ['t1', 't2', 't4', 't5', 'b5', 'b7', 'b8', 'w1', 'w1', 'b2', 'b2', 'w4', 'w4'] },
    draw: 't3',
  });
  round.discard(0, 't3');
  assert.equal(round.phase, 'turn');
  assert.equal(round.current, 1);
  assert.throws(() => round.resolveClaims({ 1: 'chi' }));
});

test('不能点炮：听 5 筒单吊，别人打出 5 筒不能胡，也没有胡牌选项', () => {
  const ready = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 't1', 't2', 't3', 'b7', 'b8', 'b9', 'b5'];
  const round = makeRound({ hands: { 1: ready, 2: ['b5', 'b5', ...FILLER.slice(2)] }, draw: 'b5' });
  setHead(round, ['w7']);
  round.discard(0, 'b5');
  // 座位 2 有一对 5 筒，只能碰或过；座位 1 听这张牌，但没有任何选项。
  assert.deepEqual(round.claimOptions(), { 2: { pung: true, kong: false } });
  assert.throws(() => round.resolveClaims({ 1: 'win' }));
  round.resolveClaims({ 2: 'pass' });
  assert.equal(round.result, null);
  assert.equal(round.current, 1);
  assert.equal(round.lastDraw.tile, 'w7');
  assert.equal(round.turnOptions().win, null);
});

test('碰：碰后不能自摸，没有可杠的牌就出牌，然后轮到碰牌者的下家', () => {
  const round = makeRound({ hands: { 2: ['b5', 'b5', ...FILLER.slice(2)] }, draw: 'b5' });
  round.discard(0, 'b5');
  round.resolveClaims({ 2: 'pung' });
  assert.equal(round.current, 2);
  const p = round.players[2];
  assert.equal(p.hand.length, 11);
  assert.deepEqual(p.melds.map(m => [m.kind, m.tile, m.concealed]), [['pung', 'b5', false]]);
  assert.deepEqual(round.players[0].discards, []);
  const opt = round.turnOptions();
  assert.equal(opt.win, null);
  assert.deepEqual(opt.concealedKongs, []);
  round.discard(2, 'w8');
  assert.equal(round.current, 3);
});

test('明杠后杠上开花 ×4（闲家胡）：庄家付 (2 + 明杠 1 + 连庄 1) × 4，另两家付 (2 + 1) × 4', () => {
  const hand1 = ['w1', 'w1', 'w1', 'w4', 'w5', 'w6', 't1', 't2', 't3', 'b5', 'b5', 'b7', 'b9'];
  const round = makeRound({ hands: { 1: hand1 }, draw: 'w1', dice: [[1, 2]] });
  setFromTail(round, 3, 'b8');
  round.discard(0, 'w1');
  assert.deepEqual(round.claimOptions(), { 1: { pung: true, kong: true } });
  round.resolveClaims({ 1: 'kong' });
  assert.equal(round.lastDraw.source, 'replacement');
  assert.equal(round.lastDraw.tile, 'b8');
  assert.equal(round.kongChain, 1);
  const r = round.declareWin(1);
  assert.equal(r.win.type, 'kaZhang');
  assert.equal(r.score.multiplier, 4);
  assert.deepEqual([r.score.dealerPays, r.score.othersPay, r.score.total], [16, 12, 40]);
  assert.deepEqual(r.deltas, [-16, 40, -12, -12]);
});

test('对手第 2 庄时闲家杠开：只有庄家多付连庄分，赢家自己不按第 2 庄算', () => {
  // 用户实测的情形：庄家是对家（座位 2）第 2 庄，座位 1 明杠后杠上开花。
  const hand1 = ['w1', 'w1', 'w1', 'w4', 'w5', 'w6', 't1', 't2', 't3', 'b5', 'b5', 'b7', 'b9'];
  const round = makeRound({ hands: { 1: hand1 }, draw: 'w1', dealer: 2, dealerStreak: 2 });
  setFromTail(round, 3, 'b8');
  round.discard(0, 'w1');
  round.resolveClaims({ 1: 'kong' });
  const r = round.declareWin(1);
  // 庄家 (2 + 1 + 2) × 4 = 20；另两家 (2 + 1) × 4 = 12
  assert.deepEqual([r.score.dealerPays, r.score.othersPay, r.score.total], [20, 12, 44]);
  assert.deepEqual(r.deltas, [-12, 44, -20, -12]);
  assert.equal(r.deltas.reduce((a, b) => a + b, 0), 0);
});

test('两连杠开花 ×8：连续两个暗杠，(单吊 1 + 暗杠 4 + 连庄 1) × 8', () => {
  const hand = ['b2', 'b2', 'b2', 'b2', 'w7', 'w7', 'w7', 'w1', 'w2', 'w3', 't4', 't5', 't6'];
  const round = makeRound({ hands: { 0: hand }, draw: 'b5', dice: [[1, 2], [1, 2]] });
  setFromTail(round, 3, 'w7', 'b5');
  assert.deepEqual(round.turnOptions().concealedKongs, ['b2']);
  round.concealedKong(0, 'b2');
  assert.deepEqual(round.turnOptions().concealedKongs, ['w7']);
  round.concealedKong(0, 'w7');
  assert.equal(round.kongChain, 2);
  const r = round.declareWin(0);
  assert.equal(r.score.multiplier, 8);
  assert.equal(r.score.dealerPays, 48);
  assert.deepEqual(r.deltas, [144, -48, -48, -48]);
});

test('三连杠开花 ×12：(单吊 1 + 暗杠 6 + 连庄 1) × 12', () => {
  const hand = ['b2', 'b2', 'b2', 'b2', 'w7', 'w7', 'w7', 't8', 't8', 't8', 'w1', 'w2', 'w3'];
  const round = makeRound({ hands: { 0: hand }, draw: 'b5', dice: [[1, 2], [1, 2], [1, 2]] });
  setFromTail(round, 3, 'w7', 't8');
  setFromTail(round, 4, 'b5');
  round.concealedKong(0, 'b2');
  round.concealedKong(0, 'w7');
  round.concealedKong(0, 't8');
  const r = round.declareWin(0);
  assert.equal(r.kongChain, 3);
  assert.equal(r.score.multiplier, 12);
  assert.equal(r.score.dealerPays, 96);
  assert.equal(r.score.total, 288);
});

test('补杠：碰过的牌摸到第 4 张可以补杠，按明杠 +1', () => {
  const hand = ['w1', 'w2', 'w3', 't4', 't5', 't6', 'b7', 'b8', 'b9', 'b1'];
  const round = makeRound({ hands: { 0: hand }, melds: { 0: [{ kind: 'pung', tile: 'w5', tiles: ['w5', 'w5', 'w5'] }] }, draw: 'w5' });
  setFromTail(round, 3, 'b1');
  assert.deepEqual(round.turnOptions().addKongs, ['w5']);
  round.addKong(0, 'w5');
  const meld = round.players[0].melds[0];
  assert.deepEqual([meld.kind, meld.added, meld.concealed, meld.tiles.length], ['kong', true, false, 4]);
  const r = round.declareWin(0);
  assert.equal(r.score.dealerPays, (1 + 1 + 1) * 4);
});

test('连杠计数：开杠后出牌换人就清零', () => {
  const hand = ['b2', 'b2', 'b2', 'b2', 'w1', 'w2', 'w3', 't4', 't5', 't6', 'b7', 'b8', 'w9'];
  const round = makeRound({ hands: { 0: hand }, draw: 'b5' });
  setFromTail(round, 3, 'w8');
  round.concealedKong(0, 'b2');
  assert.equal(round.kongChain, 1);
  round.discard(0, 'w8');
  if (round.phase === 'claim') round.resolveClaims({});
  assert.equal(round.current, 1);
  assert.equal(round.kongChain, 0);
});

test('杠后补牌：剩下的墩数比点数和少时，不补牌不出牌，轮到下家', () => {
  const hand = ['b2', 'b2', 'b2', 'b2', 'w1', 'w2', 'w3', 't4', 't5', 't6', 'b7', 'b8', 'w9'];
  const round = makeRound({ hands: { 0: hand }, draw: 'b5', dice: [[3, 3]] });
  while (round.wall.liveStacks().length > 2) round.wall.draw();
  const before = round.wall.remaining;
  round.concealedKong(0, 'b2');
  assert.ok(round.events.some(e => e.type === 'replacementSkipped' && e.seat === 0));
  assert.equal(round.current, 1);
  assert.equal(round.lastDraw.source, 'wall');
  assert.equal(round.wall.remaining, before - 1);
  assert.equal(round.players[0].hand.length, 10);
  assert.equal(round.kongChain, 0);
});

test('流局：牌墙摸完无人胡，不计分', () => {
  const round = makeRound({ draw: 'w5' });
  while (round.wall.draw());
  const r = round.discard(0, 'w5');
  assert.equal(r.type, 'drawn');
  assert.equal(r.reason, 'wallExhausted');
  assert.deepEqual(r.deltas, [0, 0, 0, 0]);
  assert.throws(() => round.discard(1, 'w2'));
});

test('4 癞子杠：选上层取 8 张，有能胡的牌按 ×8 结算', () => {
  const ctx = Tiles.makeContext('t4');
  const hand = ['t4', 't4', 't4', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'b7', 'b8', 'b9', 'b5'];
  const round = makeRound({ ctx, hands: { 0: hand }, draw: 't4' });
  ['w9', 't1', 't2', 'b1', 'b5', 't7', 'w8', 'b2'].forEach((t, i) => setFromTail(round, i + 1, t));
  assert.equal(round.turnOptions().fourJokerKong, true);
  const r = round.fourJokerKong(0, 'top');
  assert.equal(r.type, 'win');
  assert.equal(r.winTile, 'b5');
  // (单吊 1 + 暗杠 2 + 连庄 1) × 8
  assert.equal(r.score.dealerPays, 32);
  assert.deepEqual(r.deltas, [96, -32, -32, -32]);
});

test('4 癞子杠：选下层取的 8 张都不能胡，流局', () => {
  const ctx = Tiles.makeContext('t4');
  const hand = ['t4', 't4', 't4', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'b7', 'b8', 'b9', 'b5'];
  const round = makeRound({ ctx, hands: { 0: hand }, draw: 't4' });
  ['w9', 't1', 't2', 'b1', 'b6', 't7', 'w8', 'b2'].forEach((t, i) => setFromTail(round, i + 1, undefined, t));
  const r = round.fourJokerKong(0, 'bottom');
  assert.equal(r.type, 'drawn');
  assert.equal(r.reason, 'fourJokerMiss');
  assert.deepEqual(r.drawnTiles, ['w9', 't1', 't2', 'b1', 'b6', 't7', 'w8', 'b2']);
});

test('庄家：只有庄家胡才连庄 +1；闲家胡或流局由下家接庄，回到第 1 庄', () => {
  const s = { dealer: 1, dealerStreak: 2 };
  assert.deepEqual(G.nextDealerState(s, { type: 'win', winner: 1 }), { dealer: 1, dealerStreak: 3 });
  assert.deepEqual(G.nextDealerState(s, { type: 'drawn' }), { dealer: 2, dealerStreak: 1 });
  assert.deepEqual(G.nextDealerState({ dealer: 3, dealerStreak: 4 }, { type: 'drawn' }), { dealer: 0, dealerStreak: 1 });
  assert.deepEqual(G.nextDealerState(s, { type: 'win', winner: 0 }), { dealer: 2, dealerStreak: 1 });
  assert.deepEqual(G.nextDealerState({ dealer: 3, dealerStreak: 1 }, { type: 'win', winner: 2 }), { dealer: 0, dealerStreak: 1 });
});

test('对局：累计分数，连庄数传给下一局计分', () => {
  const match = new G.Match({ startDealer: 0, rng: seeded(3) });
  const r1 = match.newRound();
  r1.finish({ type: 'win', winner: 0, deltas: [30, -10, -10, -10] });
  assert.deepEqual(match.finishRound(r1), { dealer: 0, dealerStreak: 2, scores: [30, -10, -10, -10] });
  const r2 = match.newRound();
  assert.equal(r2.dealerStreak, 2);
  r2.finish({ type: 'win', winner: 3, deltas: [-5, -5, -5, 15] });
  assert.deepEqual(match.finishRound(r2), { dealer: 1, dealerStreak: 1, scores: [25, -15, -15, 5] });
  // 流局：下家接庄，第 1 庄，分数不变
  const r3 = match.newRound();
  r3.finish({ type: 'drawn', reason: 'wallExhausted', deltas: [0, 0, 0, 0] });
  assert.deepEqual(match.finishRound(r3), { dealer: 2, dealerStreak: 1, scores: [25, -15, -15, 5] });
});

test('随机整局：能胡就胡、能碰杠就碰杠，每局都能结束，112 张牌不多不少', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = seeded(seed);
    const round = new G.Round({ dealer: seed % 4, rng });
    let steps = 0;
    while (!round.result) {
      assert.ok(++steps < 500, `第 ${seed} 局没有结束`);
      if (round.phase === 'claim') {
        const choices = {};
        for (const [s, o] of Object.entries(round.claimOptions())) choices[s] = o.kong ? 'kong' : 'pung';
        round.resolveClaims(choices);
        continue;
      }
      const opt = round.turnOptions();
      if (opt.win) round.declareWin(opt.seat);
      else if (opt.concealedKongs.length) round.concealedKong(opt.seat, opt.concealedKongs[0]);
      else if (opt.addKongs.length) round.addKong(opt.seat, opt.addKongs[0]);
      else round.discard(opt.seat, opt.discards[Math.floor(rng() * opt.discards.length)]);
    }
    const all = [];
    for (const p of round.players) all.push(...p.hand, ...p.discards, ...p.melds.flatMap(m => m.tiles));
    for (const s of round.wall.stacks) for (const t of [s.top, s.bottom]) if (t !== null) all.push(t);
    assert.deepEqual(all.sort(), Tiles.createTileSet().sort(), `第 ${seed} 局牌数不对`);
    assert.equal(round.result.deltas.reduce((a, b) => a + b, 0), 0);
  }
});