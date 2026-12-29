'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Log = require('../src/gamelog.js');
const Game = require('../src/game.js');
const Trainer = require('../src/trainer.js');
const AI = require('../src/ai.js');

function memStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}

function playRound() {
  const round = new Game.Round({ dealer: 0 });
  const trainer = new Trainer.Trainer(0);
  let guard = 0;
  while (!round.result && guard++ < 2000) {
    if (round.phase === 'claim') { round.resolveClaims(AI.claimChoices(round, [])); continue; }
    if (round.current === 0 && round.phase === 'turn') {
      const a = AI.chooseTurnAction(round, 0);
      if (a.type === 'discard') trainer.discard(round, a.tile); else AI.playTurn(round, 0);
    } else AI.playTurn(round, round.current);
  }
  return { round, trainer };
}

test('构建记录：纯 JSON、含想法、不含密钥字段', () => {
  const { round, trainer } = playRound();
  const rec = Log.buildRecord({
    seq: 3, now: 1000, round, match: { rounds: [1, 2] }, summary: trainer.summary(),
    seats: [{ seat: 0, kind: 'human' }, { seat: 1, kind: 'llm', model: 'deepseek/deepseek-chat' }],
    aiDecisions: [{ seat: 1, ph: 'turn', act: 'discard', tile: 'w1' }], note: '上家太早拆对子',
  });
  assert.equal(rec.id, 'r1000-3');
  assert.equal(rec.note, '上家太早拆对子');
  assert.equal(rec.matchRound, 2);
  assert.equal(rec.finalHands.length, 4);
  assert.ok(rec.events.length > 10);
  assert.ok(rec.events.every(e => !('dice' in e) && !('countFromTail' in e)));
  assert.deepEqual(JSON.parse(JSON.stringify(rec)), rec);
  assert.doesNotMatch(JSON.stringify(rec), /apiKey|baseUrl|sk-/);
  assert.ok(rec.result.type === 'win' || rec.result.type === 'drawn');
  assert.equal(rec.human.discards.total, rec.human.entries.length);
});

test('超过上限丢最早的记录', () => {
  let list = [];
  for (let i = 1; i <= 25; i++) list = Log.append(list, { id: 'x' + i, seq: i }, 20).records;
  assert.equal(list.length, 20);
  assert.equal(list[0].seq, 6);
  const r = Log.append(list, { id: 'y', seq: 26 }, 20);
  assert.equal(r.dropped.length, 1);
  assert.equal(r.dropped[0].seq, 6);
  assert.equal(Log.nextSeq(list), 26);
});

test('上限只能是 20/50/100，其它回到默认 50', () => {
  assert.equal(Log.normalizeCap(100), 100);
  assert.equal(Log.normalizeCap(7), 50);
  const st = memStorage();
  assert.equal(Log.loadCap(st), 50);
  Log.saveCap(st, 20);
  assert.equal(Log.loadCap(st), 20);
});

test('想法可以事后修改，并限制长度', () => {
  const list = [{ id: 'a', seq: 1, note: '' }];
  assert.ok(Log.setNote(list, 'a', 'x'.repeat(5000)));
  assert.equal(list[0].note.length, Log.NOTE_MAX);
  assert.equal(Log.setNote(list, 'zzz', 'q'), false);
});

test('存取与未导出统计', () => {
  const st = memStorage();
  const list = [{ id: 'a', seq: 1 }, { id: 'b', seq: 2 }, { id: 'c', seq: 3 }];
  Log.save(st, list);
  assert.equal(Log.load(st).length, 3);
  assert.equal(Log.unexported(list, Log.loadMeta(st)).length, 3);
  Log.saveMeta(st, { exportedSeq: 2 });
  assert.equal(Log.unexported(list, Log.loadMeta(st)).length, 1);
  st.setItem(Log.KEY, '坏数据{');
  assert.deepEqual(Log.load(st), []);
});

test('存储配额不足时丢最早的仍能保存', () => {
  let limit = 2;
  const st = { setItem(k, v) { if (JSON.parse(v).length > limit) throw new Error('quota'); }, getItem: () => null };
  const out = Log.save(st, [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, 3);
});

test('导出格式与文件名', () => {
  const p = Log.exportPayload([{ id: 'a' }], { now: Date.UTC(2026, 11, 27), cap: 50 });
  assert.equal(p.format, 'shucheng-mahjong-log');
  assert.equal(p.version, 1);
  assert.equal(p.count, 1);
  assert.match(Log.exportFilename(new Date(2026, 11, 27, 9, 5)), /^舒城麻将记录-20261227-0905\.json$/);
});

test('1227 分析改进 3：记录带上碰杠、差距很小、双方评估、碰杠选择时的牌局', () => {
  const summary = {
    entries: [
      { index: 1, hand: ['w2', 'w3'], melds: [{ kind: 'pung', tile: 'w1' }], chosen: 'w2', recommended: 'w3', acceptable: ['w3'], correct: false, close: true, reason: '推荐打3万；你打2万', chosenStats: { shanten: 0, ukeire: 20, waits: 20, value: 92 }, bestStats: { shanten: 0, ukeire: 20, waits: 20, value: 100 } },
      { index: 2, hand: ['w4'], melds: [], chosen: 'w4', recommended: 'w5', acceptable: ['w5'], correct: false, close: false, reason: '推荐打5万；你打4万', chosenStats: { shanten: 1, ukeire: 8, waits: 0, value: 0 }, bestStats: { shanten: 0, ukeire: 15, waits: 15, value: 80 } },
      { index: 3, hand: ['w6'], melds: [], chosen: 'w6', recommended: 'w6', acceptable: ['w6'], correct: true, close: true, reason: '与推荐一致。' },
    ],
    decisions: {
      entries: [
        { chosen: '过', recommended: '碰', correct: false, reason: '推荐碰', claim: { tile: 'b5', from: 1, hand: ['b5', 'b5', 'w1'] } },
        { chosen: '自摸', recommended: '自摸', correct: true, reason: '与推荐一致' },
      ],
    },
  };
  const rec = Log.buildRecord({ seq: 1, now: 1000, round: { ctx: { joker: 'w2' }, players: [], events: [] }, match: null, summary, seats: [], aiDecisions: [] });
  assert.deepEqual(rec.human.discards, { total: 3, correct: 2, near: 1 });
  const e = rec.human.entries[0];
  assert.deepEqual(e.melds, [{ kind: 'pung', tile: 'w1' }]);
  assert.equal(e.ok, false);
  assert.equal(e.close, true);
  assert.deepEqual(e.chosenStats, { shanten: 0, ukeire: 20, waits: 20, value: 92 });
  assert.deepEqual(e.bestStats, { shanten: 0, ukeire: 20, waits: 20, value: 100 });
  assert.equal(rec.human.entries[1].close, false);
  assert.equal(rec.human.entries[2].ok, true);
  assert.deepEqual(rec.human.choices[0].claim, { tile: 'b5', from: 1, hand: ['b5', 'b5', 'w1'] });
  assert.equal('claim' in rec.human.choices[1], false);
  assert.equal(JSON.stringify(rec).includes('undefined'), false);
});

test('1227 分析改进 4：精简导出去掉事件流水和终局手牌，保留你的每一手、碰杠原因和 AI 决策条数', () => {
  const summary = {
    entries: [{ index: 1, hand: ['w1', 'w2'], melds: [], chosen: 'w1', recommended: 'w2', acceptable: ['w2'], correct: false, close: true, reason: '差距很小', chosenStats: { shanten: 0, ukeire: 20, waits: 20, value: 92 }, bestStats: { shanten: 0, ukeire: 20, waits: 20, value: 100 } }],
    decisions: { entries: [{ chosen: '碰', recommended: '碰', correct: true, reason: '与推荐一致', claim: { tile: 'b5', from: 2, hand: ['b5', 'b5'] } }] },
  };
  const aiDecisions = [
    { seat: 1, ph: 'turn', src: 'llm', act: 'discard', tile: 'w3', left: 50, hand: ['w3', 'w4'], ms: 600, reason: '随口解释一下' },
    { seat: 2, ph: 'turn', src: 'llm', act: 'discard', tile: 'w5', left: 49, hand: ['w5'], diff: true, local: 'discard:w6', reason: '大模型的不同理由', ms: 700 },
    { seat: 3, ph: 'claim', src: 'llm', act: 'pung', tile: 'b5', left: 48, hand: ['b5', 'b5'], reason: '碰了听牌', hurry: false, threat: 'mid' },
  ];
  const rec = Log.buildRecord({
    seq: 2, now: 2000, summary, seats: [{ seat: 0, kind: 'human' }], aiDecisions, note: '想法',
    round: { ctx: { joker: 'w2' }, players: [{ hand: ['w1'], melds: [], discards: ['w9'] }], events: [{ type: 'discard', seat: 0, tile: 'w9' }, { type: 'draw', seat: 1, tile: 'w1', source: 'wall', dice: [1, 2], countFromTail: 3 }], setup: { indicator: { tile: 'w1' } } },
  });
  const brief = Log.exportBriefPayload([rec], { now: 3000, cap: 50 });
  assert.equal(brief.brief, true);
  assert.equal(brief.format, Log.FORMAT);
  assert.deepEqual(brief.records.map(r => r.seq), [2]);
  const b = brief.records[0];
  assert.equal('events' in b, false);
  assert.equal('finalHands' in b, false);
  assert.equal(b.note, '想法');
  assert.deepEqual(b.human.entries, rec.human.entries);
  assert.deepEqual(b.human.choices, rec.human.choices);
  assert.deepEqual(b.human.discards, { total: 1, correct: 1, near: 1 });
  assert.equal(b.result.message, rec.result.message);
  assert.equal(b.ai.length, 3, 'AI 决策条数不变，便于统计大模型和本地的一致率');
  assert.equal('hand' in b.ai[0] || 'reason' in b.ai[0] || 'why' in b.ai[0], false, '大模型普通出牌不保留手牌和解释');
  assert.equal(b.ai[1].diff, true);
  assert.equal(b.ai[1].local, 'discard:w6');
  assert.equal(b.ai[1].reason, '大模型的不同理由');
  assert.equal(b.ai[2].reason, '碰了听牌');
  assert.equal(b.ai[2].hurry, false);
  assert.equal(b.ai[2].threat, 'mid');
  assert.deepEqual(b.ai[2].hand, ['b5', 'b5']);
  assert.ok(JSON.stringify(brief).length < JSON.stringify(Log.exportPayload([rec])) .length);
  assert.doesNotMatch(JSON.stringify(brief), /apiKey|baseUrl|sk-/);
  assert.match(Log.exportBriefFilename(new Date(2026, 11, 27, 9, 5)), /^舒城麻将记录-精简-20261227-0905\.json$/);
});
