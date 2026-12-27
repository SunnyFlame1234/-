/**
 * 对局记录：每局结算时存一条（含用户写的想法），超过上限丢最早的，可导出为 JSON 交给开发者分析。
 * 纯数据模块，不碰 DOM；存储对象（localStorage）由调用方传入，方便测试。
 * 导出内容不含任何 API Key / 接口地址（座位只记「本地 AI」或「大模型 供应商/型号」）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SCGameLog = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const KEY = 'sc.log';
  const CAP_KEY = 'sc.logCap';
  const META_KEY = 'sc.logMeta';
  const CAP_OPTIONS = [20, 50, 100];
  const DEFAULT_CAP = 50;
  const NOTE_MAX = 2000;
  const FORMAT = 'shucheng-mahjong-log';
  const VERSION = 1;

  function read(storage, key, fallback) {
    try {
      const raw = storage && storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function write(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function normalizeCap(n) {
    n = Number(n);
    return CAP_OPTIONS.includes(n) ? n : DEFAULT_CAP;
  }

  const loadCap = storage => normalizeCap(read(storage, CAP_KEY, DEFAULT_CAP));
  const saveCap = (storage, cap) => write(storage, CAP_KEY, normalizeCap(cap));

  function load(storage) {
    const list = read(storage, KEY, []);
    return Array.isArray(list) ? list.filter(r => r && typeof r === 'object' && r.id) : [];
  }

  /** 存满了浏览器配额时，逐条丢掉最早的再试，保证至少能存下新的一局。 */
  function save(storage, records) {
    let list = records;
    while (list.length) {
      if (write(storage, KEY, list)) return list;
      list = list.slice(1);
    }
    write(storage, KEY, []);
    return list;
  }

  function loadMeta(storage) {
    const m = read(storage, META_KEY, {});
    return { exportedSeq: Number.isFinite(m && m.exportedSeq) ? m.exportedSeq : 0 };
  }
  const saveMeta = (storage, meta) => write(storage, META_KEY, meta);

  const nextSeq = records => (records.length ? records[records.length - 1].seq || 0 : 0) + 1;

  /** 追加一条，超过上限丢最早的；返回新数组和被丢掉的记录。 */
  function append(records, rec, cap) {
    const all = records.concat([rec]);
    const over = Math.max(0, all.length - normalizeCap(cap));
    return { records: all.slice(over), dropped: all.slice(0, over) };
  }

  /** 还没导出过的记录（seq 大于上次导出到的序号）。 */
  const unexported = (records, meta) => records.filter(r => (r.seq || 0) > (meta ? meta.exportedSeq : 0));

  function setNote(records, id, note) {
    const r = records.find(x => x.id === id);
    if (!r) return false;
    r.note = String(note || '').slice(0, NOTE_MAX);
    return true;
  }

  /** 事件压缩：去掉骰子、牌墙堆数等只和动画有关的字段，只留复盘要用的。 */
  function compactEvents(events) {
    const out = [];
    for (const e of events || []) {
      switch (e.type) {
        case 'discard': out.push({ t: 'discard', s: e.seat, tile: e.tile }); break;
        case 'pung': case 'kong': out.push({ t: e.type, s: e.seat, tile: e.tile, from: e.from }); break;
        case 'concealedKong': case 'addKong': out.push({ t: e.type, s: e.seat, tile: e.tile }); break;
        case 'draw': out.push({ t: 'draw', s: e.seat, tile: e.tile, src: e.source }); break;
        case 'fourJokerKong': out.push({ t: e.type, s: e.seat, layer: e.layer, tiles: e.tiles }); break;
        case 'end': out.push({ t: 'end', result: e.type, winner: e.winner }); break;
        default: break;
      }
    }
    return out;
  }

  const meldOf = m => ({ kind: m.kind || m.type, tile: m.tile, ...(m.concealed ? { concealed: true } : {}) });

  /**
   * 生成一局的记录。
   * @param {object} p { seq, now, round, match, summary, seats, aiDecisions, note }
   *   seats: [{ seat, kind: 'human'|'local'|'llm', model? }]
   */
  function buildRecord({ seq, now = Date.now(), round, match, summary, seats, aiDecisions = [], note = '' }) {
    const res = round.result || {};
    const win = res.win || null;
    const score = res.score || null;
    const entries = (summary && summary.entries) || [];
    const decisions = (summary && summary.decisions && summary.decisions.entries) || [];
    const rec = {
      id: `r${now}-${seq}`,
      seq,
      at: now,
      matchRound: match && match.rounds ? match.rounds.length : null,
      joker: round.ctx && round.ctx.joker,
      indicator: round.setup && round.setup.indicator && round.setup.indicator.tile,
      dealer: round.dealer,
      dealerStreak: round.dealerStreak,
      wallLeft: round.wall && round.wall.remaining,
      seats: (seats || []).map(s => ({ ...s })),
      result: {
        type: res.type,
        winner: res.winner,
        winTile: res.winTile,
        source: res.source,
        reason: res.reason,
        win: win && { name: win.name, baseScore: win.baseScore },
        score: score && { base: score.base, streakBonus: score.streakBonus, multiplier: score.multiplier, total: score.total },
        deltas: res.deltas,
        kongChain: res.kongChain,
        fourJokerKong: res.fourJokerKong,
        message: res.message,
      },
      finalHands: (round.players || []).map(p => ({
        hand: p.hand.slice().sort(),
        melds: (p.melds || []).map(meldOf),
        discards: p.discards.slice(),
      })),
      events: compactEvents(round.events),
      human: {
        discards: { total: entries.length, correct: entries.filter(e => e.correct).length },
        decisions: { total: decisions.length, correct: decisions.filter(e => e.correct).length },
        // 用户每一手：手牌、实际打的牌、推荐、是否一致与原因
        entries: entries.map(e => ({
          n: e.index, hand: e.hand, chosen: e.chosen, recommended: e.recommended,
          acceptable: e.acceptable, ok: !!e.correct, reason: e.reason,
        })),
        // 碰杠/自摸/放弃等选择
        choices: decisions.map(e => ({ chosen: e.chosen, recommended: e.recommended, ok: !!e.correct, reason: e.reason })),
      },
      ai: aiDecisions,
      note: String(note || '').slice(0, NOTE_MAX),
    };
    // 保证是纯 JSON（去掉 undefined / 函数 / 循环）
    return JSON.parse(JSON.stringify(rec));
  }

  function exportPayload(records, { now = Date.now(), cap = DEFAULT_CAP } = {}) {
    return {
      format: FORMAT,
      version: VERSION,
      exportedAt: new Date(now).toISOString(),
      cap,
      count: records.length,
      about: '舒城麻将训练版对局记录。note=用户对各家出牌的想法；human=用户每手出牌与推荐对比；ai=三家AI的关键决策；events=简化后的全局事件。不含任何密钥。',
      records,
    };
  }

  function exportFilename(now = new Date()) {
    const p = n => String(n).padStart(2, '0');
    const d = now instanceof Date ? now : new Date(now);
    return `舒城麻将记录-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  }

  return {
    KEY, CAP_KEY, META_KEY, CAP_OPTIONS, DEFAULT_CAP, NOTE_MAX, FORMAT, VERSION,
    normalizeCap, loadCap, saveCap, load, save, loadMeta, saveMeta, nextSeq,
    append, unexported, setNote, compactEvents, buildRecord, exportPayload, exportFilename,
  };
});
