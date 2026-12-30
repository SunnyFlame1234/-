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
  // 杠完是听牌（READY + b5 单吊）：马上杠，补的牌可能杠上开花
  assert.equal(AI.chooseTurnAction(kong, 0).type, 'concealedKong');
  assert.equal(AI.chooseTurnAction(kong, 0).key, 'b2');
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

// ---------- 舒城麻将经验（提示词「舒城麻将游戏经验」） ----------

test('经验 1：有暗杠但杠完没听牌 → 先不杠、出牌也不拆这 4 张；杠完听牌 → 马上杠（等杠开）', () => {
  // 4 张 2 筒，其余是散牌：杠完离听牌还远，先留着
  const hold = makeRound({ hands: { 0: ['b2', 'b2', 'b2', 'w1', 'w4', 'w7', 't1', 't3', 'b5', 'b8', 'w9', 't6'] }, draw: 'b2' });
  const a = AI.chooseTurnAction(hold, 0);
  assert.equal(a.type, 'discard');
  assert.deepEqual(a.holdKong, { type: 'concealedKong', key: 'b2' });
  assert.notEqual(a.tile, 'b2', '留着开杠的牌不应该打出去');
  const b2 = a.analysis.find(e => e.tile === 'b2');
  assert.equal(b2.breaksKong, true);
  assert.match(b2.text, /拆掉了留着开杠的牌/);
  // 训练里人类照 AI 推荐出牌也算对（推荐和 AI 实际选择一致）
  const t = new Trainer({ seat: 0 });
  assert.equal(t.discard(hold, a.tile).correct, true);

  // 杠完就听牌：马上杠
  const ready = makeRound({ hands: { 0: ['b2', 'b2', 'b2', ...READY, 'b5'] }, draw: 'b2' });
  const rk = AI.chooseTurnAction(ready, 0);
  assert.equal(rk.type, 'concealedKong');
  assert.equal(rk.key, 'b2');
  assert.equal(rk.kongReady, true);
  assert.ok(AI.kongBloomChance(ready, 0, 'b2', 'concealedKong') > 0, '杠完听牌，补牌有机会杠开');
  assert.equal(AI.kongBloomChance(hold, 0, 'b2', 'concealedKong'), 0);
});

test('经验 1：没听牌即使牌墙快摸完也不杠（提示词：没听牌，都不杠）', () => {
  const late = makeRound({ hands: { 0: ['b2', 'b2', 'b2', 'w1', 'w4', 'w7', 't1', 't3', 'b5', 'b8', 'w9', 't6'] }, draw: 'b2' });
  while (late.wall.remaining > AI.LATE_WALL) late.wall.draw();
  const a = AI.chooseTurnAction(late, 0);
  assert.equal(a.type, 'discard');
  assert.deepEqual(a.holdKong, { type: 'concealedKong', key: 'b2' });
});

test('经验 1：补杠同样等听牌再杠', () => {
  const round = makeRound({ hands: { 0: ['w1', 'w4', 'w7', 't1', 't3', 'b5', 'b8', 'w9', 't6', 'b1', 'b9'] }, draw: 'b2' });
  round.players[0].melds = [{ kind: 'pung', tile: 'b2', tiles: ['b2', 'b2', 'b2'], concealed: false, from: 1 }];
  assert.deepEqual(round.turnOptions().addKongs, ['b2']);
  const a = AI.chooseTurnAction(round, 0);
  assert.equal(a.type, 'discard');
  assert.deepEqual(a.holdKong, { type: 'addKong', key: 'b2' });
  assert.notEqual(a.tile, 'b2');
  // 训练决策记录里写清楚是「先不杠，等听牌再杠」，而不是笼统的「不杠，直接出牌」
  const t = new Trainer({ seat: 0 });
  const d = t.recordDecision(round, { type: 'discard' });
  assert.equal(d.correct, true);
  assert.equal(d.recommended, '先不杠 2筒，等杠后必胡再杠');
  assert.equal(d.chosen, '不杠，直接出牌');

  const ready = makeRound({ hands: { 0: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 't1', 't2', 't3', 'b5', 'b5'] }, draw: 'b2' });
  ready.players[0].melds = [{ kind: 'pung', tile: 'b2', tiles: ['b2', 'b2', 'b2'], concealed: false, from: 1 }];
  const rk = AI.chooseTurnAction(ready, 0);
  assert.equal(rk.type, 'addKong');
  assert.equal(rk.key, 'b2');
  assert.equal(rk.kongReady, true);
});

test('经验 1：别人打出第 4 张时，没听牌不明杠（先碰，把第 4 张留着补杠）；杠完听牌才直接明杠；牌墙将尽但没听牌仍不杠', () => {
  // 散牌：碰了向听数不变 → 不碰不杠
  const hand = ['b5', 'b5', 'b5', 'w1', 'w4', 'w7', 't3', 't6', 'b1', 'b9', 'w2', 't9', 'w6'];
  const r = makeRound({ hands: { 1: hand }, draw: 'b5' });
  r.discard(0, 'b5');
  assert.deepEqual(r.claimOptions()[1], { pung: true, kong: true });
  assert.equal(AI.chooseClaim(r, 1), 'pung', '没听牌不明杠；碰了向听数不变差 → 先碰，第 4 张留着以后补杠（1227 第 3 局）');

  // 碰了向听数变少、杠完没听牌 → 先碰，把第 4 张留在手里等听牌 / 必胡再补杠
  const pung = makeRound({ hands: { 1: ['b5', 'b5', 'b5', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w1', 'w1', 'w2', 'b3'] }, draw: 'b5' });
  pung.discard(0, 'b5');
  assert.equal(AI.chooseClaim(pung, 1), 'pung');
  pung.resolveClaims({ 1: 'pung' });
  const a = AI.chooseTurnAction(pung, 1);
  assert.equal(a.type, 'discard');
  assert.deepEqual(a.holdKong, { type: 'addKong', key: 'b5' });
  assert.notEqual(a.tile, 'b5');

  // 杠完就听牌 → 直接明杠（补牌有机会杠上开花）
  const ready = makeRound({ hands: { 1: ['b5', 'b5', 'b5', ...READY, 'w9'] }, draw: 'b5' });
  ready.discard(0, 'b5');
  assert.equal(AI.chooseClaim(ready, 1), 'kong');

  // 牌墙将尽但杠完没听牌 → 仍不杠（没听牌，都不杠）
  const late = makeRound({ hands: { 1: hand }, draw: 'b5' });
  late.discard(0, 'b5');
  while (late.wall.remaining > AI.LATE_WALL) late.wall.draw();
  assert.notEqual(AI.chooseClaim(late, 1), 'kong');
});

test('经验 2、3：听牌时按「能胡的张数 × 每张能得的分（含连庄分）」比较，综合胡牌效率和大小', () => {
  // 三副刻子 + 一对 + 两张：打法不同，听的牌和牌型（对对胡 3 分 / 鸡胡 1 分）不同
  const round = makeRound({ hands: { 0: ['w1', 'w1', 'w1', 't2', 't2', 't2', 'b3', 'b3', 'b3', 'w5', 'w5', 'w7', 'w7'] }, draw: 'w8' });
  const a = AI.analyzeForSeat(round, 0);
  const tenpai = a.filter(e => e.shanten === 0 && !e.isJoker && !e.breaksKong);
  assert.ok(tenpai.length >= 2);
  for (const e of tenpai) {
    assert.ok(e.waits.length > 0);
    assert.equal(e.value, e.waits.reduce((s, w) => s + w.count * w.total, 0));
    assert.match(e.text, /胡牌期望 \d+ 分/);
  }
  // 排序：听牌的打法里期望分高的排前面
  for (let i = 1; i < tenpai.length; i++) assert.ok(tenpai[i - 1].value >= tenpai[i].value);
  // 打 8 万留下 w5w5 w7w7 双碰（对对胡）——期望分应比只看张数时更受重视
  const dd = a.find(e => e.tile === 'w8');
  assert.ok(dd.waits.some(w => /对对胡/.test(w.name)));

  // 连庄：同一手牌，庄家第 3 庄时每张能得的分更高
  const dealer3 = makeRound({ hands: { 0: ['w1', 'w1', 'w1', 't2', 't2', 't2', 'b3', 'b3', 'b3', 'w5', 'w5', 'w7', 'w7'] }, draw: 'w8' });
  dealer3.dealerStreak = 3;
  const v1 = dd.value;
  const v3 = AI.analyzeForSeat(dealer3, 0).find(e => e.tile === 'w8').value;
  assert.ok(v3 > v1, `连庄后听牌价值应更高（${v1} → ${v3}）`);
});

// ---------- 经验第 4、5 条：杠后必胡、对手威胁、快胡模式 ----------

test('经验 4：杠后无论摸什么牌都胡 → 立刻杠（必杠开），哪怕手里已经能自摸小胡（1226 第 2 条）', () => {
  // 癞子 9 条 ×3 + 4 张 2 筒：暗杠 2 筒后剩两副顺子 + 7 条 + 3 癞子，补任何牌都胡
  const round = makeRound({ hands: { 0: ['b2', 'b2', 'b2', 't9', 't9', 't9', 'w1', 'w2', 'w3', 'b4', 'b5', 'b6', 't7'] }, draw: 'b2' });
  const st = AI.kongAfterState(round.players[0].hand, [], round.ctx, AI.visibleCounts(round, 0), 'b2', 'concealedKong');
  assert.equal(st.universal, true, '杠后应必胡');
  const opt = round.turnOptions();
  assert.ok(opt.win, '现在其实已经能自摸');
  const a = AI.chooseTurnAction(round, 0);
  assert.equal(a.type, 'concealedKong');
  assert.equal(a.key, 'b2');
  assert.equal(a.kongUniversal, true);
  assert.equal(a.abandonWin, true);
  assert.ok(a.bloom.ev > opt.score.total, '杠开期望分要比直接自摸高');
  // 对手有大牌（快胡模式）时，100% 杠开仍然杠
  round.players[1].melds = [
    { kind: 'pung', tile: 't1', tiles: ['t1', 't1', 't1'], concealed: false, from: 2 },
    { kind: 'pung', tile: 't2', tiles: ['t2', 't2', 't2'], concealed: false, from: 3 },
  ];
  assert.equal(AI.chooseTurnAction(round, 0).type, 'concealedKong');
});

test('经验 4：听牌但差一张牌就能杠后必胡、对手威胁低 → 先不杠等着；威胁高就现在杠', () => {
  // 2 个癞子（9 条）+ 1 万 + 5 万，补杠 2 筒：杠后摸到 1 万 / 5 万 / 癞子之一，再杠就必胡
  const round = makeRound({ hands: { 0: ['t9', 't9', 'w1', 'w5'] }, draw: 'b2' });
  round.players[0].melds = [
    { kind: 'pung', tile: 'b2', tiles: ['b2', 'b2', 'b2'], concealed: false, from: 1 },
    { kind: 'pung', tile: 'w5', tiles: ['w5', 'w5', 'w5'], concealed: false, from: 2 },
    { kind: 'pung', tile: 'b8', tiles: ['b8', 'b8', 'b8'], concealed: false, from: 3 },
  ];
  const st = AI.kongAfterState(round.players[0].hand, round.players[0].melds, round.ctx, AI.visibleCounts(round, 0), 'b2', 'addKong');
  assert.equal(st.ready, true);
  assert.equal(st.universal, false);
  assert.ok(st.missing.length > 0);
  const a = AI.chooseTurnAction(round, 0);
  assert.equal(a.type, 'discard', '差一张就必胡，先等');
  assert.equal(a.holdKong.waitUniversal, true);

  // 对手已有 2 副碰杠（威胁高）→ 不再等，现在就杠
  round.players[1].melds = [
    { kind: 'pung', tile: 't1', tiles: ['t1', 't1', 't1'], concealed: false, from: 2 },
    { kind: 'pung', tile: 't2', tiles: ['t2', 't2', 't2'], concealed: false, from: 3 },
  ];
  assert.equal(AI.situation(round, 0).threat, 'high');
  assert.equal(AI.chooseTurnAction(round, 0).type, 'addKong');
});

test('1226 第 2 条：杠后补牌能胡的概率低时，不舍弃手里已经能自摸的胡', () => {
  // 已经自摸：杠 2 筒后只有少数牌能胡，概率很低 → 直接自摸
  const round = makeRound({ hands: { 0: ['b2', 'b2', 'b2', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 't1', 't2', 't3', 'b5'] }, draw: 'b5' });
  assert.ok(round.turnOptions().win);
  const b = AI.kongBloom(round, 0, 'b2', 'concealedKong');
  assert.equal(b.universal, false);
  assert.ok(b.p < 0.4, `杠开概率 ${b.p}`);
  assert.equal(AI.chooseTurnAction(round, 0).type, 'win');
});

test('1226 第 1 条：碰牌看综合期望分，不再只看向听数；已经听牌的好牌不乱碰', () => {
  // 对子多（对对胡苗头）：碰后期望更高
  const hand = ['w2', 'w2', 'w6', 'w6', 't3', 't3', 'b4', 'b4', 'b8', 't7', 't5', 'b1', 'w9'];
  const r = makeRound({ hands: { 1: hand }, draw: 'w2' });
  r.discard(0, 'w2');
  const ev0 = AI.evOfHand(r.players[1].hand, [], r.ctx, AI.visibleCounts(r, 1), { dealerStreak: 1, isDealer: false, turns: 14 });
  assert.ok(ev0 >= 0);
  assert.equal(AI.chooseClaim(r, 1), 'pung');
  // 已经听牌、碰了变成更差的单吊：不碰
  const r2 = makeRound({ hands: { 1: [...READY, 'b7', 'b8', 'b5', 'b5'] }, draw: 'b5' });
  r2.discard(0, 'b5');
  assert.equal(AI.chooseClaim(r2, 1), 'pass');
});

test('1226 第 3 条：不无谓拆三张一样的牌（已成刻的牌被标出，排在后面）', () => {
  const round = makeRound({ hands: { 0: ['w5', 'w5', 'w5', 'w1', 'w2', 'w3', 't4', 't5', 't6', 'b2', 'b8', 't1', 't8'] }, draw: 'b9' });
  const a = AI.analyzeForSeat(round, 0);
  assert.ok(!a[0].breaksTriplet, `第一推荐不该拆刻子，实际打 ${a[0].tile}`);
  const broken = a.find(e => e.tile === 'w5');
  assert.equal(broken.breaksTriplet, true);
  assert.match(broken.text, /拆了三张一样的牌/);
  assert.ok(a.indexOf(broken) > 0);
});

test('经验 5：对手连庄多或有杠 → 快胡模式（先比能胡张数，听牌就杠）', () => {
  // 对手是庄家且连 2 庄 → 快胡
  const round = makeRound({ hands: { 0: ['w1', 'w1', 'w1', 't2', 't2', 't2', 'b3', 'b3', 'b3', 'w5', 'w5', 'w7', 'w7'] }, draw: 'w8', turn: 0 });
  round.dealer = 1;
  round.dealerStreak = 2;
  const sit = AI.situation(round, 0);
  assert.equal(sit.hurry, true);
  assert.ok(sit.reasons.some(s => /连 2 庄/.test(s)));
  // 快胡：听牌的打法里，能胡张数多的排前面
  const a = AI.analyzeForSeat(round, 0).filter(e => e.shanten === 0 && !e.isJoker);
  for (let i = 1; i < a.length; i++) assert.ok(a[i - 1].waitCount >= a[i].waitCount);

  // 对手有杠 → 快胡：听牌就杠，不再等必胡
  const kong = makeRound({ hands: { 0: ['w1', 'w2', 'w3', 't7', 'b2'] }, draw: 'b2' });
  kong.players[0].melds = [
    { kind: 'pung', tile: 'b2', tiles: ['b2', 'b2', 'b2'], concealed: false, from: 1 },
    { kind: 'pung', tile: 'w5', tiles: ['w5', 'w5', 'w5'], concealed: false, from: 2 },
    { kind: 'pung', tile: 'b8', tiles: ['b8', 'b8', 'b8'], concealed: false, from: 3 },
  ];
  kong.players[2].melds = [{ kind: 'kong', tile: 't3', tiles: ['t3', 't3', 't3', 't3'], concealed: true }];
  assert.equal(AI.situation(kong, 0).hurry, true);
  assert.equal(AI.chooseTurnAction(kong, 0).type, 'addKong');
});

test('1227 第 3 局：下家有 3 张 1 筒 + 2 张癞子，别人打出第 4 张 1 筒 → 先碰（不明杠），手里留 1 张 1 筒等以后补杠', () => {
  const ctx = { ...CTX, joker: 'w2' };
  const r = makeRound({ hands: { 1: ['b1', 'b1', 'b1', 'b3', 'b4', 't3', 't4', 'w2', 'w2', 'w4', 'w6', 'w8', 'z'] }, draw: 'b1', ctx });
  r.discard(0, 'b1');
  assert.equal(AI.chooseClaim(r, 1), 'pung');
  r.resolveClaims({ 1: 'pung' });
  const a = AI.chooseTurnAction(r, 1);
  assert.equal(a.type, 'discard');
  assert.deepEqual(a.holdKong, { type: 'addKong', key: 'b1' });
  assert.notEqual(a.tile, 'b1');
});

test('1227 分析改进 1：与推荐差距很小（向听相同、进张/听牌张数不少于推荐的 90%、期望不低于推荐 92%）算可接受', () => {
  const mk = (o) => ({ shanten: 1, ukeire: 10, waitCount: 0, value: 0, breaksKong: false, breaksTriplet: false, isJoker: false, evOk: true, ...o });
  assert.equal(AI.closeEnough(mk({ ukeire: 9 }), mk({ ukeire: 10 })), true, '一向听进张 9 对 10 可接受');
  assert.equal(AI.closeEnough(mk({ ukeire: 8 }), mk({ ukeire: 10 })), false, '进张差 20% 不可接受');
  assert.equal(AI.closeEnough(mk({ shanten: 2, ukeire: 10 }), mk({ ukeire: 10 })), false, '向听数不同不可接受');
  const tenpai = o => mk({ shanten: 0, ukeire: 20, waitCount: 20, value: 100, ...o });
  assert.equal(AI.closeEnough(tenpai({ value: 92 }), tenpai({})), true, '期望正好 92% 可接受');
  assert.equal(AI.closeEnough(tenpai({ value: 91 }), tenpai({})), false, '期望低于 92% 不可接受');
  assert.equal(AI.closeEnough(tenpai({ waitCount: 18 }), tenpai({})), true, '听牌张数 90% 且期望不低可接受');
  assert.equal(AI.closeEnough(tenpai({ waitCount: 17 }), tenpai({})), false, '听牌张数少于推荐 90% 不可接受');
  assert.equal(AI.closeEnough(tenpai({ breaksTriplet: true }), tenpai({})), false, '拆刻子不算差距很小');
  assert.equal(AI.closeEnough(tenpai({ evOk: false }), tenpai({})), false, '评估不完整不算差距很小');
  assert.equal(AI.closeEnough(null, tenpai({})), false);
});

test('1227 分析改进 1：训练复盘里「听牌时差距很小」的一手标为 close，并按正确计入正确率', () => {
  // 用固定牌局发牌：听牌时打 9 条和推荐（打 7 万）胡牌张数 / 期望都很接近
  const r = new G.Round({ dealer: 0, rng: seeded(1085), dice: [1, 1], rollDice: () => [1, 1] });
  const draw = r.players[0].hand[r.players[0].hand.length - 1];
  r.beginTurn(0, { tile: draw, source: 'wall' });
  r.kongChain = 0;
  const an = AI.analyzeForSeat(r, 0);
  const best = an[0];
  const chosen = an.find(e => e.tile !== best.tile && !AI.sameQuality(e, best) && AI.closeEnough(e, best));
  assert.ok(chosen, '这一手应存在差距很小的打法');
  assert.equal(best.shanten, 0);
  const t = new Trainer({ seat: 0 });
  const entry = t.recordDiscard(r, chosen.tile);
  assert.equal(entry.correct, false);
  assert.equal(entry.close, true);
  assert.ok(entry.reason.includes('差距很小') === false, '理由文字不变，差距很小由 UI 标出');
  const s = t.summary();
  assert.deepEqual([s.total, s.correct, s.near], [1, 1, 1]);
  assert.equal(s.accuracy, 1);
  // 乱打（向听数变多）仍是打错
  const r2 = new G.Round({ dealer: 0, rng: seeded(1085), dice: [1, 1], rollDice: () => [1, 1] });
  r2.beginTurn(0, { tile: r2.players[0].hand[r2.players[0].hand.length - 1], source: 'wall' });
  r2.kongChain = 0;
  const bad = AI.analyzeForSeat(r2, 0).find(e => e.shanten > 0 && !AI.sameQuality(e, best));
  assert.ok(bad);
  const t2 = new Trainer({ seat: 0 });
  const e2 = t2.recordDiscard(r2, bad.tile);
  assert.equal(e2.close, false);
  assert.deepEqual([t2.summary().correct, t2.summary().near], [0, 0]);
});

test('1227 快胡模式：碰了第 4 张（没听牌不明杠、留着补杠）后，出牌不能把那张能补杠的牌打掉（seq29 碰 9 条又打 9 条）', () => {
  const ctx = Tiles.makeContext('b9');
  const hand = ['b2', 'b2', 'b4', 'b4', 't9', 't9', 't9', 'w1', 'w1', 'w3', 'w4', 'w5', 'w6'];
  const r = makeRound({ hands: { 2: hand }, turn: 3, draw: 't9', ctx });
  r.players[0].melds = [
    { kind: 'pung', tile: 'z', tiles: ['z', 'z', 'z'], concealed: false, from: 2 },
    { kind: 'pung', tile: 't1', tiles: ['t1', 't1', 't1'], concealed: false, from: 3 },
  ];
  r.discard(3, 't9');
  assert.equal(AI.situation(r, 2).hurry, true, '对手已有 2 副碰杠 → 快胡模式');
  assert.equal(AI.chooseClaim(r, 2), 'pung');
  r.resolveClaims({ 2: 'pung' });
  assert.deepEqual(r.turnOptions().addKongs, ['t9']);
  const a = AI.chooseTurnAction(r, 2);
  assert.equal(a.type, 'discard');
  assert.notEqual(a.tile, 't9', '不能刚碰完就把留着补杠的 9 条打掉');
  assert.deepEqual(a.holdKong, { type: 'addKong', key: 't9' });
  assert.equal(a.analysis[0].tile, a.tile, '推荐列表和大模型分析的第一名要和实际打的牌一致');
  assert.match(a.analysis[0].text, /^打/);

  // 不在快胡模式时同样不会打掉能补杠的牌
  const r2 = makeRound({ hands: { 2: hand }, turn: 3, draw: 't9', ctx });
  r2.discard(3, 't9');
  r2.resolveClaims({ 2: 'pung' });
  const a2 = AI.chooseTurnAction(r2, 2);
  assert.notEqual(a2.tile, 't9');
  assert.deepEqual(a2.holdKong, { type: 'addKong', key: 't9' });
});
