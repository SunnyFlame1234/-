// 运行：npm test
// 说明书里容易漏的边界情形：翻 9 / 翻红中定癞子、红中代牌不是万能牌、红中当癞子时的 4 癞子杠、连杠倍数封顶、连庄与换庄。
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const { evaluateWin } = require('../src/winCheck.js');
const Scoring = require('../src/scoring.js');
const FourJoker = require('../src/fourJoker.js');
const G = require('../src/game.js');

const REST = ['t1', 't2', 't3', 't4', 't5', 't6', 'b7', 'b8', 'b9', 'b5', 'b5'];
const FILLER = ['w2', 'w3', 'w8', 't4', 't5', 't6', 't7', 'b3', 'b4', 'b6', 'b1', 'w9', 't8'];

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

test('说明书例子：翻 9 万，1 万是癞子，红中算 1 万（不是癞子）', () => {
  const ctx = Tiles.makeContext(Tiles.jokerFromIndicator('w9'));
  assert.equal(ctx.joker, 'w1');
  assert.equal(Tiles.isJoker('z', ctx), false);
  // 红中当 1 万，和 2、3 万组成顺子。
  assert.ok(evaluateWin({ concealed: ['z', 'w2', 'w3', ...REST], winTile: 'b5', ctx }));
  // 红中不是万能牌：红中 + 5、6 万凑不成一组。
  assert.equal(evaluateWin({ concealed: ['z', 'w5', 'w6', ...REST], winTile: 'b5', ctx }), null);
  // 真正的 1 万是癞子，可以顺替 4 万或 7 万。
  assert.ok(evaluateWin({ concealed: ['w1', 'w5', 'w6', ...REST], winTile: 'b5', ctx }));
});

test('翻 9 任何花色都接同花色的 1；翻红中则 4 张红中都是癞子', () => {
  assert.deepEqual(['w9', 't9', 'b9'].map(Tiles.jokerFromIndicator), ['w1', 't1', 'b1']);
  const ctx = Tiles.makeContext(Tiles.jokerFromIndicator('z'));
  assert.equal(ctx.joker, 'z');
  // 两张红中癞子和 5 万凑成刻子。
  assert.ok(evaluateWin({ concealed: ['z', 'z', 'w5', ...REST], winTile: 'b5', ctx }));
  assert.equal(FourJoker.canDeclareFourJokerKong({ concealed: ['z', 'z', 'z', 'z', ...REST.slice(0, 9), 'w1'], ctx }), true);
});

test('红中是癞子时的 4 癞子杠：闲家发动，庄家第 2 庄，庄家付 (1 + 暗杠 2 + 2) × 8，另两家付 (1 + 2) × 8', () => {
  const ctx = Tiles.makeContext('z');
  const concealed = ['z', 'z', 'z', 'z', 'w1', 'w2', 'w3', 't4', 't5', 't6', 'b7', 'b8', 'b9', 'b5'];
  const r = FourJoker.resolveFourJokerKong({
    concealed, ctx, dealerStreak: 2, winnerIsDealer: false,
    drawnTiles: ['w9', 't1', 'b5', 'w9', 't1', 'w9', 't1', 'w9'],
  });
  assert.equal(r.outcome, 'win');
  assert.equal(r.winTile, 'b5');
  assert.equal(r.index, 2);
  assert.equal(r.score.multiplier, 8);
  assert.equal(r.score.dealerPays, 40);
  assert.equal(r.score.othersPay, 24);
  assert.equal(r.score.total, 88);
});

test('连杠倍数：一杠 ×4、两连杠 ×8、三连杠及以上 ×12 封顶；4 癞子杠 ×8', () => {
  const m = o => Scoring.winMultiplier(o).multiplier;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(k => m({ kongChain: k })), [1, 4, 8, 12, 12, 12]);
  assert.equal(m({ fourJokerKong: true }), 8);
});

test('庄家轮换：庄家连胡连庄累加；闲家胡或流局由右手边下家接庄；座位 3 下庄后回到座位 0', () => {
  let s = { dealer: 0, dealerStreak: 1 };
  s = G.nextDealerState(s, { type: 'win', winner: 0 });
  assert.deepEqual(s, { dealer: 0, dealerStreak: 2 });
  s = G.nextDealerState(s, { type: 'win', winner: 0 });
  assert.deepEqual(s, { dealer: 0, dealerStreak: 3 });
  s = G.nextDealerState(s, { type: 'win', winner: 2 });
  assert.deepEqual(s, { dealer: 1, dealerStreak: 1 });
  s = G.nextDealerState(s, { type: 'drawn' });
  assert.deepEqual(s, { dealer: 2, dealerStreak: 1 });
  assert.deepEqual(G.nextDealerState({ dealer: 3, dealerStreak: 4 }, { type: 'win', winner: 1 }), { dealer: 0, dealerStreak: 1 });
});

test('打出的癞子按普通牌处理：红中代癞子牌面，手里两张红中可以碰', () => {
  const ctx = Tiles.makeContext('w4');
  const round = new G.Round({ dealer: 0, rng: seeded(7), dice: [3, 5], rollDice: () => [1, 2] });
  round.ctx = ctx;
  for (let s = 0; s < 4; s++) { round.players[s].hand = FILLER.slice(); round.players[s].melds = []; }
  round.players[1].hand = ['z', 'z', ...FILLER.slice(0, 11)];
  round.players[0].hand.push('w4');
  round.beginTurn(0, { tile: 'w4', source: 'wall' });
  round.kongChain = 0;
  assert.equal(round.discard(0, 'w4'), null);
  assert.deepEqual(round.claimOptions(), { 1: { pung: true, kong: false } });
  round.resolveClaims({ 1: 'pung' });
  assert.equal(round.players[1].melds[0].tile, 'w4');
  assert.equal(round.current, 1);
});

function pungRound(claimerHand) {
  const ctx = Tiles.makeContext('t9');
  const round = new G.Round({ dealer: 0, rng: seeded(7), dice: [3, 5], rollDice: () => [1, 2] });
  round.ctx = ctx;
  for (let s = 0; s < 4; s++) { round.players[s].hand = FILLER.slice(); round.players[s].melds = []; }
  round.players[1].hand = claimerHand;
  round.players[0].hand.push('b2');
  round.beginTurn(0, { tile: 'b2', source: 'wall' });
  round.kongChain = 0;
  round.discard(0, 'b2');
  round.resolveClaims({ 1: 'pung' });
  return round;
}

test('碰牌后可以马上暗杠（用户确认）：不能自摸，暗杠后杠后补牌，连杠计 1', () => {
  const round = pungRound(['b2', 'b2', 'w5', 'w5', 'w5', 'w5', ...FILLER.slice(0, 7)]);
  const opt = round.turnOptions();
  assert.equal(opt.seat, 1);
  assert.equal(opt.win, null);
  assert.equal(opt.fourJokerKong, false);
  assert.deepEqual(opt.concealedKongs, ['w5']);
  assert.deepEqual(opt.addKongs, []);
  round.concealedKong(1, 'w5');
  assert.equal(round.current, 1);
  assert.equal(round.lastDraw.source, 'replacement');
  assert.equal(round.kongChain, 1);
  assert.equal(round.players[1].melds.length, 2);
});

test('碰牌后可以马上补杠：手里第 4 张补到刚碰的牌上，按明杠计', () => {
  const round = pungRound(['b2', 'b2', 'b2', ...FILLER.slice(0, 10)]);
  assert.deepEqual(round.turnOptions().addKongs, ['b2']);
  round.addKong(1, 'b2');
  const m = round.players[1].melds[0];
  assert.equal(m.kind, 'kong');
  assert.equal(m.added, true);
  assert.equal(m.concealed, false);
  assert.equal(round.lastDraw.source, 'replacement');
});
