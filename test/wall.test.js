// 运行：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const W = require('../src/wall.js');

// 按圈序摆牌，每张牌用 "R<墩>T" / "R<墩>B" 记录位置，方便检查从哪里取的牌。
const positional = () => Array.from({ length: 112 }, (_, i) => `R${i >> 1}${i % 2 ? 'B' : 'T'}`);
const newWall = (dealer, dice) => new W.Wall(positional(), { dealer, dice });

test('掷骰子定牌墙：1/5/9 自家，2/6/10 下家，3/7/11 对家，4/8/12 上家', () => {
  const rel = s => W.RELATIVE_NAMES[W.relativeWallForSum(s)];
  assert.deepEqual([1, 5, 9].map(rel), ['自家', '自家', '自家']);
  assert.deepEqual([2, 6, 10].map(rel), ['下家', '下家', '下家']);
  assert.deepEqual([3, 7, 11].map(rel), ['对家', '对家', '对家']);
  assert.deepEqual([4, 8, 12].map(rel), ['上家', '上家', '上家']);
});

test('说明书例子：骰子 4 和 6，从下家牌墙顺时针留 4 墩起牌', () => {
  const wall = newWall(2, [4, 6]);
  assert.equal(wall.startWallSeat, 3);
  assert.equal(wall.startWallName, '下家');
  assert.equal(wall.skipStacks, 4);
  // 座位 3 的牌墙占圈位 14–27，留 4 墩后从第 18 墩开始。
  assert.equal(W.ringStartOfSeat(3), 14);
  assert.equal(wall.draw().tile, 'R18T');
  assert.equal(wall.draw().tile, 'R18B');
  assert.equal(wall.draw().tile, 'R19T');
});

test('顺时针抓牌：自家牌墙之后是上家的牌墙，绕圈接回', () => {
  assert.deepEqual([0, 1, 2, 3].map(W.ringStartOfSeat), [0, 42, 28, 14]);
  // 庄家 0，骰子 6 和 6 → 和 12 上家（座位 3）牌墙，留 6 墩。
  const wall = newWall(0, [6, 6]);
  assert.equal(wall.startWallSeat, 3);
  const seats = [];
  for (let i = 0; i < 112; i++) seats.push(wall.draw().seat);
  const order = seats.filter((s, i) => i === 0 || s !== seats[i - 1]);
  assert.deepEqual(order, [3, 2, 1, 0, 3]);
  assert.equal(wall.draw(), null);
});

test('发牌：庄家 14 张、闲家 13 张，共 53 张来自牌墙头部', () => {
  for (const dealer of [0, 1, 2, 3]) {
    const wall = newWall(dealer, [3, 5]);
    const hands = wall.deal();
    assert.deepEqual(hands.map(h => h.length), [0, 1, 2, 3].map(s => (s === dealer ? 14 : 13)));
    assert.equal(wall.remaining, 112 - 53);
    const dealt = new Set(hands.flat());
    assert.equal(dealt.size, 53);
    // 发出去的正好是从头数的前 53 张。
    const head = wall.headRing;
    for (let i = 0; i < 53; i++) {
      const ring = (head + (i >> 1)) % 56;
      assert.ok(dealt.has(`R${ring}${i % 2 ? 'B' : 'T'}`));
    }
  }
});

test('翻癞子：翻牌墙末尾那一墩的上层，指示牌留在原位不会被发出去', () => {
  const wall = newWall(2, [4, 6]);
  const hands = wall.deal();
  const ind = wall.revealIndicator();
  // 头在第 18 墩，末尾是它前一墩，第 17 墩。
  assert.equal(ind.tile, 'R17T');
  assert.equal(ind.ring, 17);
  assert.ok(!hands.flat().includes('R17T'));
  assert.equal(wall.stacks[17].top, 'R17T');
  assert.throws(() => wall.revealIndicator());
});

test('翻癞子按 +1 定癞子，9 接 1，红中为红中', () => {
  const tiles = Tiles.createTileSet();
  // 庄家 0，骰子 1 和 4 → 自家牌墙留 1 墩，头是第 1 墩，末尾第 0 墩上层是 tiles[0]。
  for (const [ind, joker] of [['w3', 'w4'], ['b9', 'b1'], ['z', 'z']]) {
    const t = tiles.slice();
    const k = t.indexOf(ind);
    [t[0], t[k]] = [t[k], t[0]];
    const r = W.setupRound({ dealer: 0, dice: [1, 4], tiles: t });
    assert.equal(r.indicator.tile, ind);
    assert.equal(r.ctx.joker, joker);
  }
});

test('杠后补牌：从末尾倒着数到第"点数和"墩，先取上层，上层没了取下层', () => {
  const wall = newWall(2, [4, 6]);
  wall.deal();
  wall.revealIndicator();
  // 末尾第 1 墩是 17，第 5 墩是 13。
  let r = wall.drawReplacement([2, 3]);
  assert.equal(r.tile, 'R13T');
  assert.equal(r.countFromTail, 5);
  r = wall.drawReplacement([2, 3]);
  assert.equal(r.tile, 'R13B');
  // 第 13 墩取空后不再计数，倒数第 5 墩变成第 12 墩。
  r = wall.drawReplacement([1, 4]);
  assert.equal(r.tile, 'R12T');
  // 末尾第 1 墩就是指示牌那一墩，可以被补走。
  assert.equal(wall.drawReplacement([1, 1]).countFromTail, 2);
  assert.throws(() => wall.drawReplacement([0, 7]));
});

test('杠后补牌：剩下的墩数比点数和少时不补牌（跳过），正好相等时取最靠头的一墩', () => {
  const wall = newWall(0, [1, 1]);
  while (wall.remaining > 3) wall.draw();
  // 只剩 2 墩：头一墩只剩下层，后一墩完整。
  const skip = wall.drawReplacement([1, 2]);
  assert.equal(skip.skipped, true);
  assert.equal(skip.tile, null);
  assert.equal(skip.liveStacks, 2);
  assert.equal(wall.remaining, 3);
  const r = wall.drawReplacement([1, 1]);
  assert.equal(r.skipped, false);
  assert.equal(r.countFromTail, 2);
  assert.equal(r.layer, 'bottom');
  wall.draw();
  wall.draw();
  assert.equal(wall.remaining, 0);
  assert.equal(wall.drawReplacement([3, 3]), null);
});

test('4 癞子杠：从末尾起取上层或下层 8 张', () => {
  const top = newWall(2, [4, 6]);
  top.deal();
  assert.deepEqual(top.takeEight('top').map(x => x.tile), [17, 16, 15, 14, 13, 12, 11, 10].map(k => `R${k}T`));
  assert.equal(top.stacks[17].bottom, 'R17B');

  const bottom = newWall(2, [4, 6]);
  bottom.deal();
  assert.deepEqual(bottom.takeEight('bottom').map(x => x.tile), [17, 16, 15, 14, 13, 12, 11, 10].map(k => `R${k}B`));
  assert.throws(() => bottom.takeEight('middle'));
});

test('4 癞子杠：选中的层不够时用另一层补足，牌墙不足 8 张取剩下全部', () => {
  const wall = newWall(0, [1, 1]);
  while (wall.remaining > 9) wall.draw();
  // 剩 9 张：头一墩只剩下层，后面 4 墩完整 → 上层 4 张，下层 5 张。
  const got = wall.takeEight('top');
  assert.equal(got.length, 8);
  assert.equal(got.filter(x => x.layer === 'top').length, 4);
  assert.equal(wall.remaining, 1);
  assert.equal(wall.takeEight('bottom').length, 1);
  assert.deepEqual(wall.takeEight('top'), []);
});

test('开局：固定随机数可复现，112 张牌不多不少', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const a = W.setupRound({ dealer: 1, rng });
  seed = 7;
  const b = W.setupRound({ dealer: 1, rng });
  assert.deepEqual(a.hands, b.hands);
  assert.deepEqual(a.dice, b.dice);
  const all = [...a.hands.flat()];
  for (const s of a.wall.stacks) for (const t of [s.top, s.bottom]) if (t !== null) all.push(t);
  assert.deepEqual(all.sort(), Tiles.createTileSet().sort());
  assert.equal(a.skipStacks, Math.min(...a.dice));
  const snap = a.wall.snapshot();
  assert.equal(snap.length, 4);
  assert.ok(snap.every(w => w.length === 14));
  assert.equal(snap.flat().filter(s => s.isHead).length, 1);
  assert.equal(snap.flat().filter(s => s.isIndicator).length, 1);
});
test('牌墙快照：摸一张少一张，标出下一张、末尾、指示牌和杠后补牌取走的墩', () => {
  const wall = newWall(2, [4, 6]);
  wall.deal();
  wall.revealIndicator();
  const flat = () => wall.snapshot().flat();
  const count = () => flat().reduce((n, s) => n + (s.top !== null) + (s.bottom !== null), 0);
  assert.equal(count(), wall.remaining);
  // 发了 53 张：头在第 18 墩，发到第 44 墩上层，下一张是第 44 墩下层；末尾是第 17 墩（指示牌）。
  const one = key => flat().filter(s => s[key]).map(s => s.ring);
  assert.deepEqual(one('isHead'), [18]);
  assert.deepEqual(one('isNext'), [44]);
  assert.deepEqual(one('isTail'), [17]);
  assert.deepEqual(one('isIndicator'), [17]);
  assert.deepEqual(one('justTaken'), []);

  const before = wall.remaining;
  wall.draw();
  assert.equal(count(), before - 1);
  assert.deepEqual(one('isNext'), [45]);

  // 杠后补牌：从末尾倒数第 5 墩（第 13 墩）取上层，那一墩标为刚取走。
  wall.drawReplacement([2, 3]);
  const s13 = flat().find(s => s.ring === 13);
  assert.equal(s13.top, null);
  assert.equal(s13.bottom, 'R13B');
  assert.deepEqual(one('justTaken'), [13]);
  // 下一次正常摸牌后清除高亮。
  wall.draw();
  assert.deepEqual(one('justTaken'), []);

  // 4 癞子杠取走的墩也标出来。
  const got = wall.takeEight('top');
  assert.deepEqual(one('justTaken').sort((a, b) => a - b), [...new Set(got.map(x => x.ring))].sort((a, b) => a - b));
});
