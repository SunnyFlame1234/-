// 运行：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const { evaluateWin } = require('../src/winCheck.js');
const Scoring = require('../src/scoring.js');
const FourJoker = require('../src/fourJoker.js');

// 癞子是 9 条（翻 8 条），下面的手牌都不含 9 条和红中。
const CTX = Tiles.makeContext('t9');
const BASE = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'];
const win = (concealed, winTile, ctx = CTX, melds = []) => evaluateWin({ concealed, melds, winTile, ctx });

test('牌张与癞子', () => {
  assert.equal(Tiles.createTileSet().length, 112);
  assert.equal(Tiles.jokerFromIndicator('w9'), 'w1');
  assert.equal(Tiles.jokerFromIndicator('t3'), 't4');
  assert.equal(Tiles.jokerFromIndicator('z'), 'z');
});

test('单吊（鸡胡）底数 1', () => {
  const r = win([...BASE, 't1', 't2', 't3', 'b7', 'b8', 'b9', 'b5', 'b5'], 'b5');
  assert.equal(r.type, 'danDiao');
  assert.equal(r.baseScore, 1);
});

test('两头得（鸡胡）底数 1，3 配 4、5 不算卡张', () => {
  assert.equal(win([...BASE, 't1', 't2', 't3', 'b5', 'b5', 't5', 't6', 't4'], 't4').type, 'liangTouDe');
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 't4', 't5', 't3'], 't3').baseScore, 1);
});

test('卡张底数 2：嵌张、1-2 等 3、8-9 等 7', () => {
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 't4', 't6', 't5'], 't5').type, 'kaZhang');
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 't1', 't2', 't3'], 't3').type, 'bianZhang');
  assert.equal(win([...BASE, 't1', 't2', 't3', 't5', 't5', 'b8', 'b9', 'b7'], 'b7').baseScore, 2);
});

test('对对胡底数 3，碰和杠计入刻子', () => {
  assert.equal(win(['w1', 'w1', 'w1', 'w5', 'w5', 'w5', 't7', 't7', 't7', 'b2', 'b2', 'b2', 'b3', 'b3'], 'b3').baseScore, 3);
  const melds = [{ kind: 'pung', tile: 'w1' }, { kind: 'kong', tile: 'w5', concealed: false }];
  assert.equal(win(['t7', 't7', 't7', 'b2', 'b2', 'b2', 'b3', 'b3'], 'b3', CTX, melds).type, 'duiDuiHu');
});

test('碰过的玩家也能胡（手牌少于 14 张）', () => {
  const melds = [{ kind: 'pung', tile: 'w9' }];
  assert.equal(win(['w4', 'w5', 'w6', 't1', 't2', 't3', 'b5', 'b5', 'b7', 'b8', 'b9'], 'b9', CTX, melds).baseScore, 1);
});

test('癞子：手里的癞子可凑卡张，摸到癞子按最大牌型算', () => {
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 't4', 't9', 't5'], 't5').baseScore, 2);
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 't4', 't6', 't9'], 't9').type, 'kaZhang');
  const r = win(['w1', 'w1', 'w1', 'w5', 'w5', 'w5', 't7', 't7', 't7', 'b2', 'b2', 'b2', 'b3', 't9'], 't9');
  assert.equal(r.type, 'duiDuiHu');
  assert.equal(r.winTileIsJoker, true);
});

test('红中代牌：癞子不是红中时，红中当癞子牌面用，但不是万能牌', () => {
  const ctxT4 = Tiles.makeContext('t4');
  assert.equal(win([...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 'z', 't6', 't5'], 't5', ctxT4).type, 'kaZhang');
  const hand = [...BASE, 'b7', 'b8', 'b9', 'b5', 'b5', 'z', 't7', 't8'];
  assert.equal(win(hand, 't8', ctxT4), null);
  assert.equal(win(hand, 't8', Tiles.makeContext('z')).baseScore, 2);
});

test('不能胡的牌和张数不对返回 null', () => {
  assert.equal(win([...BASE, 't1', 't2', 't4', 'b7', 'b8', 'b9', 'b5', 'b6'], 'b6'), null);
  assert.equal(win([...BASE, 'b5', 'b5'], 'b5'), null);
});

test('4 张癞子在手时判断不会卡顿', () => {
  const ctx = Tiles.makeContext('z');
  const start = Date.now();
  const r = win(['w1', 'w4', 'w7', 't2', 't5', 't8', 'b3', 'b6', 'b9', 'w9', 'z', 'z', 'z', 'z'], 'z', ctx);
  assert.equal(r, null);
  assert.ok(Date.now() - start < 500, `耗时 ${Date.now() - start} ms`);
});

test('计分：加分先进底数，连杠倍数替代 ×4', () => {
  const kaZhang = { name: '卡张', baseScore: 2 };
  const melds = [{ kind: 'kong', tile: 'w5', concealed: false }, { kind: 'kong', tile: 'b1', concealed: true }];
  const pays = [0, 1, 2, 3].map(kongChain => Scoring.scoreWin({ win: kaZhang, melds, dealerStreak: 1, winnerIsDealer: true, kongChain }).dealerPays);
  // 底数 = 2 + 明杠 1 + 暗杠 2 + 连庄 1 = 6
  assert.deepEqual(pays, [6, 24, 48, 72]);
  assert.equal(Scoring.scoreWin({ win: kaZhang, dealerStreak: 3, winnerIsDealer: true, kongChain: 1 }).dealerPays, 20);
});

test('计分：庄家自摸，三家都加连庄分（需求文档 9.3 例 1）', () => {
  const kaZhang = { name: '卡张', baseScore: 2 };
  const melds = [{ kind: 'kong', tile: 'w5', concealed: false }, { kind: 'kong', tile: 'b1', concealed: true }];
  const s = Scoring.scoreWin({ win: kaZhang, melds, dealerStreak: 1, winnerIsDealer: true, kongChain: 1 });
  assert.deepEqual([s.dealerPays, s.othersPay, s.total], [24, 24, 72]);
  assert.deepEqual(Scoring.settleSelfDraw(2, 2, s), [-24, -24, 72, -24]);
});

test('计分：闲家自摸，连庄分只加在庄家的付款上（需求文档 9.3 例 2）', () => {
  const kaZhang = { name: '卡张', baseScore: 2 };
  const melds = [{ kind: 'kong', tile: 'w5', concealed: false }, { kind: 'kong', tile: 'b1', concealed: true }];
  const s = Scoring.scoreWin({ win: kaZhang, melds, dealerStreak: 2, winnerIsDealer: false, kongChain: 1 });
  // 庄家 (2 + 1 + 2 + 2) × 4 = 28，另两家 (2 + 1 + 2) × 4 = 20
  assert.deepEqual([s.dealerPays, s.othersPay, s.total], [28, 20, 68]);
  assert.deepEqual(Scoring.settleSelfDraw(0, 3, s), [68, -20, -20, -28]);
  assert.match(s.payText, /庄家付 28，另两家各付 20，共得 68/);
});

test('计分：必须说明赢家是不是庄家，结算的庄家要和计分一致', () => {
  const win = { name: '鸡胡', baseScore: 1 };
  assert.throws(() => Scoring.scoreWin({ win, dealerStreak: 1 }), /winnerIsDealer/);
  const s = Scoring.scoreWin({ win, dealerStreak: 1, winnerIsDealer: false });
  assert.throws(() => Scoring.settleSelfDraw(1, 1, s), /不一致/);
  assert.deepEqual(Scoring.settleDrawnGame(), [0, 0, 0, 0]);
});

test('4 癞子杠：取的牌能胡按 ×8，暗杠 +2 计入底数', () => {
  const ctx = Tiles.makeContext('t4');
  const concealed = ['t4', 't4', 't4', 't4', ...BASE, 'b7', 'b8', 'b9', 'b5'];
  assert.equal(FourJoker.canDeclareFourJokerKong({ concealed, ctx }), true);
  const r = FourJoker.resolveFourJokerKong({
    concealed, ctx, dealerStreak: 1, winnerIsDealer: true,
    drawnTiles: ['w9', 't1', 't2', 'b1', 'b5', 't7', 'w8', 'b2'],
  });
  assert.equal(r.outcome, 'win');
  assert.equal(r.winTile, 'b5');
  assert.equal(r.index, 4);
  // (单吊 1 + 暗杠 2 + 连庄 1) × 8
  assert.equal(r.score.dealerPays, 32);
  assert.equal(r.score.total, 96);
});

test('4 癞子杠：取的牌都不能胡则流局', () => {
  const ctx = Tiles.makeContext('t4');
  const concealed = ['t4', 't4', 't4', 't4', ...BASE, 'b7', 'b8', 'b9', 'b5'];
  const r = FourJoker.resolveFourJokerKong({ concealed, ctx, winnerIsDealer: true, drawnTiles: ['w9', 't1', 't2', 'b1', 'b6', 't7', 'w8', 'b2'] });
  assert.equal(r.outcome, 'drawnGame');
});

test('4 癞子杠：不足 4 张癞子不能发动', () => {
  const ctx = Tiles.makeContext('t4');
  const concealed = ['t4', 't4', 't4', 'w9', ...BASE, 'b7', 'b8', 'b9', 'b5'];
  assert.equal(FourJoker.canDeclareFourJokerKong({ concealed, ctx }), false);
  assert.throws(() => FourJoker.resolveFourJokerKong({ concealed, ctx, drawnTiles: ['b5'] }));
});