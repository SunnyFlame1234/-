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
