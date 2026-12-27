// 运行：npm test
// 大模型接入（提示词 1225 建议第 2 条）：配置、提示词、返回解析校验、请求与失败退回。
const test = require('node:test');
const assert = require('node:assert/strict');
const Tiles = require('../src/tiles.js');
const G = require('../src/game.js');
const LLM = require('../src/llm.js');

const CTX = Tiles.makeContext('t9');
const FILLER = ['w2', 'w3', 'w8', 't4', 't5', 't6', 't7', 'b3', 'b4', 'b6', 'b1', 'w9', 't8'];

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

/** 开一局，换成指定手牌，轮到 turn 刚摸到 draw。 */
function makeRound({ hands = {}, turn = 0, draw } = {}) {
  const round = new G.Round({ dealer: 0, dealerStreak: 1, rng: seeded(11), dice: [3, 5], rollDice: () => [1, 2] });
  round.ctx = CTX;
  for (let s = 0; s < 4; s++) {
    round.players[s].hand = (hands[s] || FILLER).slice();
    round.players[s].melds = [];
    round.players[s].discards = [];
  }
  if (draw !== undefined) {
    round.players[turn].hand.push(draw);
    round.beginTurn(turn, { tile: draw, source: 'wall' });
  }
  round.kongChain = 0;
  return round;
}

const reply = content => async () => ({
  ok: true, status: 200,
  text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
});

test('大模型配置：默认关闭；服务商里有本地免费的 Ollama；保存和读取本机配置', () => {
  const d = LLM.defaultSeatConfig();
  assert.equal(d.enabled, false);
  assert.equal(d.provider, 'ollama');
  assert.deepEqual(LLM.enabledSeats(LLM.defaultConfig()), []);
  const ollama = LLM.providerById('ollama');
  assert.equal(ollama.needsKey, false);
  assert.match(ollama.baseUrl, /^http:\/\/127\.0\.0\.1:11434\/v1$/);
  assert.ok(LLM.PROVIDERS.some(p => p.id === 'zhipu' && /免费/.test(p.label)));
  assert.ok(LLM.PROVIDERS.some(p => p.id === 'custom'));

  const n = LLM.normalizeSeatConfig({ enabled: 1, provider: 'deepseek', baseUrl: ' https://x/v1 ', model: ' m ', apiKey: ' k ', timeoutMs: 999999 });
  assert.deepEqual([n.enabled, n.provider, n.baseUrl, n.model, n.apiKey, n.timeoutMs], [true, 'deepseek', 'https://x/v1', 'm', 'k', 120000]);
  assert.equal(LLM.normalizeSeatConfig({ provider: '不存在' }).provider, 'ollama');
  assert.equal(LLM.normalizeSeatConfig({ timeoutMs: 10 }).timeoutMs, 2000);
  assert.equal(LLM.normalizeSeatConfig({ timeoutMs: 'abc' }).timeoutMs, LLM.DEFAULT_TIMEOUT_MS);

  const store = new Map();
  const ls = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  LLM.saveConfig(ls, { seats: { 1: n, 2: { enabled: false }, 3: { enabled: true, provider: 'zhipu', model: 'glm-4-flash', baseUrl: 'https://z/v4', apiKey: 'k3' } } });
  assert.equal(store.has('sc.llm'), true);
  const loaded = LLM.loadConfig(ls);
  assert.equal(LLM.seatConfig(loaded, 1).apiKey, 'k');
  assert.equal(LLM.seatConfig(loaded, 3).apiKey, 'k3');
  assert.deepEqual(LLM.enabledSeats(loaded), [1, 3]);
  assert.deepEqual(LLM.enabledSeats(LLM.loadConfig({ getItem: () => '{坏数据' })), []);
});

test('大模型配置：下家、对家、上家可分别配置；旧版「三家共用一份」自动迁移', () => {
  const cfg = LLM.normalizeConfig({
    seats: {
      1: { enabled: true, provider: 'ollama', model: 'qwen2.5:7b', baseUrl: 'http://127.0.0.1:11434/v1' },
      2: { enabled: true, provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-ds' },
      3: { enabled: false },
    },
  });
  assert.equal(LLM.seatConfig(cfg, 1).model, 'qwen2.5:7b');
  assert.equal(LLM.seatConfig(cfg, 2).model, 'deepseek-chat');
  assert.equal(LLM.seatConfig(cfg, 2).apiKey, 'sk-ds');
  assert.equal(LLM.seatConfig(cfg, 1).apiKey, '', '一家的 Key 不会串到另一家');
  assert.equal(LLM.seatConfig(cfg, 3).enabled, false);
  assert.deepEqual(LLM.enabledSeats(cfg), [1, 2]);

  // 旧版（2026-12-25 之前）存的是一份共用配置：读出来后三家各一份，Key 不丢
  const legacy = { getItem: () => JSON.stringify({ enabled: true, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-old', timeoutMs: 30000 }) };
  const migrated = LLM.loadConfig(legacy);
  assert.deepEqual(Object.keys(migrated.seats), ['1', '2', '3']);
  for (const s of [1, 2, 3]) {
    assert.equal(LLM.seatConfig(migrated, s).apiKey, 'sk-old');
    assert.equal(LLM.seatConfig(migrated, s).timeoutMs, 30000);
  }
  assert.deepEqual(LLM.enabledSeats(migrated), [1, 2, 3]);
});

test('decide：传整份配置时，每家用自己的接口、模型和 Key', async () => {
  const round = makeRound({ hands: { 2: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)] }, turn: 2, draw: 'b2' });
  const config = LLM.normalizeConfig({
    seats: {
      1: { enabled: true, provider: 'deepseek', baseUrl: 'https://one.example/v1', model: 'm-one', apiKey: 'sk-one' },
      2: { enabled: true, provider: 'custom', baseUrl: 'https://two.example/v1', model: 'm-two', apiKey: 'sk-two' },
      3: { enabled: false },
    },
  });
  const calls = [];
  const res = await LLM.decide({
    round, seat: 2, config,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return reply('{"action":"discard","tile":"b2"}')(); },
  });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://two.example/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-two');
  assert.equal(JSON.parse(calls[0].init.body).model, 'm-two');
});

test('牌名转换：牌码和中文牌名都认，认不出的返回 null', () => {
  assert.equal(LLM.toTileCode('w5'), 'w5');
  assert.equal(LLM.toTileCode(' T9 '), 't9');
  assert.equal(LLM.toTileCode('z'), 'z');
  assert.equal(LLM.toTileCode('5万'), 'w5');
  assert.equal(LLM.toTileCode('五筒'), 'b5');
  assert.equal(LLM.toTileCode('紅中'), 'z');
  assert.equal(LLM.toTileCode('红中'), 'z');
  assert.equal(LLM.toTileCode('w0'), null);
  assert.equal(LLM.toTileCode('东'), null);
  assert.equal(LLM.toTileCode(5), null);
});

test('可选操作与返回校验：自己回合（出牌、暗杠）；碰杠阶段（碰、明杠、过）；4 癞子杠与自摸', () => {
  // 自己回合：摸到第 4 张 2 筒，可以暗杠，也可以打出手里的任意一种牌。
  const turn = makeRound({
    hands: { 1: ['b2', 'b2', 'b2', 'w9', ...FILLER.slice(0, 9)], 2: ['w5', 'w5', 'w5', ...FILLER.slice(0, 10)] },
    turn: 1, draw: 'b2',
  });
  const acts = LLM.allowedActions(turn, 1);
  assert.ok(acts.some(a => a.type === 'concealedKong' && a.keys.includes('b2')));
  assert.ok(acts.some(a => a.type === 'discard' && a.tiles.includes('b2') && a.tiles.includes('w9')));
  assert.ok(!acts.some(a => a.type === 'win'));
  assert.deepEqual(LLM.allowedActions(turn, 2), []);

  assert.deepEqual(LLM.parseDecision('{"action":"discard","tile":"b2"}', turn, 1), { type: 'discard', tile: 'b2' });
  assert.deepEqual(LLM.parseDecision('{"action":"discard","tile":"九万"}', turn, 1), { type: 'discard', tile: 'w9' });
  // 可以附带一句短理由；理由只用于显示，不影响合法性，超长会被截断
  const withReason = LLM.parseDecision('{"action":"discard","tile":"b2","reason":"这张是孤张，打掉向听不变"}', turn, 1);
  assert.equal(withReason.type, 'discard');
  assert.equal(withReason.tile, 'b2');
  assert.match(withReason.reason, /^这张是孤张/);
  assert.ok(withReason.reason.length <= 40);
  assert.match(LLM.describeAction(withReason, turn.ctx), /理由：这张是孤张/);
  assert.deepEqual(LLM.parseDecision('{"action":"concealedKong","tile":"b2"}', turn, 1), { type: 'concealedKong', key: 'b2' });
  // 不在可选操作里 / 手里没有这张牌 / 格式不对都返回 null。
  assert.equal(LLM.parseDecision('{"action":"win"}', turn, 1), null);
  assert.equal(LLM.parseDecision('{"action":"discard","tile":"w5"}', turn, 1), null);
  assert.equal(LLM.parseDecision('{"action":"concealedKong","tile":"w8"}', turn, 1), null);
  assert.equal(LLM.parseDecision('我觉得应该打 2 筒', turn, 1), null);
  assert.equal(LLM.parseDecision('[]', turn, 1), null);

  // 别人的回复里带代码块或解释文字，也能取出 JSON。
  assert.deepEqual(LLM.parseDecision('```json\n{"action":"discard","tile":"w9"}\n```', turn, 1), { type: 'discard', tile: 'w9' });
  assert.deepEqual(LLM.parseDecision('我选择打九万：{"action":"discard","tile":"w9"}，因为它是孤张。', turn, 1), { type: 'discard', tile: 'w9' });
  assert.deepEqual(LLM.parseDecision('{"action":"出牌","tile":"九万"}', turn, 1), { type: 'discard', tile: 'w9' });

  // 碰杠阶段：手里两张 5 筒可以碰或过，不能明杠。
  const pung = makeRound({ hands: { 1: ['b5', 'b5', ...FILLER.slice(0, 11)] }, turn: 0, draw: 'b5' });
  pung.discard(0, 'b5');
  assert.equal(pung.phase, 'claim');
  assert.deepEqual(LLM.allowedActions(pung, 1).map(a => a.type).sort(), ['pass', 'pung']);
  assert.deepEqual(LLM.parseDecision('{"action":"pung"}', pung, 1), { type: 'pung' });
  assert.deepEqual(LLM.parseDecision('{"action":"pass"}', pung, 1), { type: 'pass' });
  assert.equal(LLM.parseDecision('{"action":"kong"}', pung, 1), null);

  // 手里三张 5 筒可以明杠。
  const kong = makeRound({ hands: { 1: ['b5', 'b5', 'b5', ...FILLER.slice(0, 10)] }, turn: 0, draw: 'b5' });
  kong.discard(0, 'b5');
  assert.ok(LLM.allowedActions(kong, 1).some(a => a.type === 'kong'));
  assert.deepEqual(LLM.parseDecision('{"action":"明杠"}', kong, 1), { type: 'kong' });

  // 4 张癞子在手：可以 4 癞子杠（选上层或下层），同时这手也能自摸。
  const fj = makeRound({
    hands: { 1: ['t9', 't9', 't9', 't9', 'w1', 'w2', 'w3', 't1', 't2', 't3', 'b7', 'b8', 'b9'] },
    turn: 1, draw: 'b5',
  });
  const fjActs = LLM.allowedActions(fj, 1);
  assert.ok(fjActs.some(a => a.type === 'fourJokerKong' && a.layers.join() === 'top,bottom'));
  assert.ok(fjActs.some(a => a.type === 'win'));
  assert.deepEqual(LLM.parseDecision('{"action":"fourJokerKong","layer":"bottom"}', fj, 1), { type: 'fourJokerKong', layer: 'bottom' });
  assert.deepEqual(LLM.parseDecision('{"action":"fourJokerKong"}', fj, 1), { type: 'fourJokerKong', layer: 'top' });
  assert.deepEqual(LLM.parseDecision('{"action":"fourJokerKong","layer":"上层"}', fj, 1), { type: 'fourJokerKong', layer: 'top' });
  assert.equal(LLM.parseDecision('{"action":"fourJokerKong","layer":"中间"}', fj, 1), null);
  assert.deepEqual(LLM.parseDecision('{"action":"win"}', fj, 1), { type: 'win' });
});

test('提示词：含自己的手牌、癞子、弃牌和可选操作；不含其他玩家的手牌', () => {
  const round = makeRound({
    hands: {
      1: ['b2', 'b2', 'b2', 'w2', 'w3', 'w4', 'w8', 'b3', 'b4', 'b6', 'b7', 'b8', 'b9'],
      2: ['t6', 't6', 't6', 't6', 'w5', 'w5', 'w5', 'w5', 't1', 't2', 't4', 't5', 't8'],
      3: ['t7', 't7', 't7', 't7', 'b5', 'b5', 'b5', 'b5', 't1', 't2', 't3', 't4', 't5'],
    },
    turn: 1, draw: 'b2',
  });
  round.players[0].discards = ['w1', 't3'];
  const [sys, user] = LLM.buildMessages(round, 1);
  assert.equal(sys.role, 'system');
  assert.match(sys.content, /只能自摸/);
  assert.match(sys.content, /不能吃/);
  assert.match(sys.content, /不能点炮/);
  assert.match(user.content, /你坐「下家」/);
  assert.match(user.content, /2筒\(b2\)/);
  assert.match(user.content, /癞子：9条/);
  // 桌面信息用相对称呼：从下家（座位 1）看，人类（座位 0）是它的上家；只有自己叫「你」
  assert.match(user.content, /你的上家：弃牌 1万\(w1\)、3条\(t3\)/);
  assert.equal((user.content.match(/^- 你：/gm) || []).length, 1);
  assert.match(user.content, /庄家是你的上家/);
  assert.match(user.content, /"action":"concealedKong"/);
  assert.match(user.content, /"action":"discard"/);
  // 本地算法分析（可选）会写进提示词，并要求牌效率以它为准
  const withAdvice = LLM.buildMessages(round, 1, ['推荐打：2筒（向听 1，有效进张 12 张）', '打 4万：向听 2，有效进张 6 张'])[1].content;
  assert.match(withAdvice, /【本地算法分析】/);
  assert.match(withAdvice, /推荐打：2筒（向听 1，有效进张 12 张）/);
  assert.match(sys.content, /牌效率以「本地算法分析」为准/);
  // 舒城麻将游戏经验三条要写进系统提示词
  assert.match(sys.content, /等「杠后必胡」（杠完无论补到什么牌都胡）再开杠/);
  assert.match(sys.content, /追求连庄/);
  assert.match(sys.content, /胡牌效率和胡牌大小要综合/);
  assert.match(sys.content, /舍弃手里已经能自摸的小胡/);
  assert.match(sys.content, /快速胡牌/);
  assert.match(sys.content, /无谓拆三张一样的牌/);
  // 对家手里的 6 条（t6）、5 万（w5），上家手里的 7 条（t7）、5 筒（b5）都不是公开信息，不能出现在提示词中。
  // （提示词末尾的格式示例里固定有 "tile":"w5"，所以按「牌名」和「牌名(牌码)」检查。）
  for (const hidden of ['6条', '5万', '7条', '5筒', '(t6)', '(w5)', '(t7)', '(b5)']) {
    assert.ok(!user.content.includes(hidden), `下家的提示词里不应出现其他玩家的隐藏牌 ${hidden}`);
  }
  // 轮到对家时，提示词里是对家自己的手牌，不含下家手里的 2 筒（b2）。
  const m2 = LLM.buildMessages(round, 2)[1].content;
  assert.match(m2, /你坐「对家」/);
  assert.match(m2, /【你的手牌】13 张/);
  assert.match(m2, /6条\(t6\)/);
  assert.ok(!m2.includes('2筒'));
});

test('decide：调用 OpenAI 兼容接口，带 Bearer Key；成功返回合法操作', async () => {
  const round = makeRound({ hands: { 1: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)], 2: ['w5', 'w5', 'w5', ...FILLER.slice(0, 10)] }, turn: 1, draw: 'b2' });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return reply('```json\n{"action":"discard","tile":"b2"}\n```')();
  };
  const config = LLM.normalizeConfig({ enabled: true, provider: 'deepseek', baseUrl: 'https://api.example.com/v1/', model: 'm1', apiKey: 'sk-test' });
  const res = await LLM.decide({ round, seat: 1, config, fetchImpl });
  assert.equal(res.ok, true);
  assert.deepEqual(res.action, { type: 'discard', tile: 'b2' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.example.com/v1/chat/completions');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, 'm1');
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, LLM.DEFAULT_MAX_TOKENS, '决定类请求限制回复长度，出牌才快');
  assert.equal(body.messages.length, 2);
  const all = body.messages.map(m => m.content).join('\n');
  assert.match(all, /2筒\(b2\)/);
  assert.ok(!all.includes('5万'), '不能把其他玩家的手牌发给大模型');
  assert.equal(LLM.describeAction(res.action, round.ctx), '打出 2筒');
});

test('decide：失败时返回 ok:false（由调用方退回本地 AI），不抛异常', async () => {
  const round = makeRound({ hands: { 1: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)] }, turn: 1, draw: 'b2' });
  const okConfig = { enabled: true, provider: 'deepseek', baseUrl: 'https://api.example.com/v1', model: 'm1', apiKey: 'sk-test' };

  const unauthorized = await LLM.decide({ round, seat: 1, config: okConfig, fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"error":"invalid key"}' }) });
  assert.equal(unauthorized.ok, false);
  assert.match(unauthorized.error, /API Key 无效/);

  const network = await LLM.decide({ round, seat: 1, config: okConfig, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(network.ok, false);
  assert.match(network.error, /连不上接口/);

  const badJson = await LLM.decide({ round, seat: 1, config: okConfig, fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>不是 JSON</html>' }) });
  assert.equal(badJson.ok, false);
  assert.match(badJson.error, /不是 JSON/);

  const empty = await LLM.decide({ round, seat: 1, config: okConfig, fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '' } }] }) }) });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /空内容/);

  const illegal = await LLM.decide({ round, seat: 1, config: okConfig, fetchImpl: reply('{"action":"win"}') });
  assert.equal(illegal.ok, false);
  assert.match(illegal.error, /不是合法的可选操作/);

  const noKey = await LLM.decide({ round, seat: 1, config: { ...okConfig, apiKey: '' }, fetchImpl: reply('{"action":"discard","tile":"b2"}') });
  assert.equal(noKey.ok, false);
  assert.match(noKey.error, /需要 API Key/);

  const badUrl = await LLM.decide({ round, seat: 1, config: { ...okConfig, baseUrl: 'ftp://x' }, fetchImpl: reply('{"action":"discard","tile":"b2"}') });
  assert.equal(badUrl.ok, false);
  assert.match(badUrl.error, /http/);

  // 没有可选操作（不是该座位行动）时直接返回失败，不发请求。
  let called = false;
  const none = await LLM.decide({ round, seat: 2, config: okConfig, fetchImpl: async () => { called = true; return reply('{}')(); } });
  assert.equal(none.ok, false);
  assert.equal(called, false);
});

test('测试连接：成功返回模型回复，失败给出原因', async () => {
  const config = { enabled: true, provider: 'deepseek', baseUrl: 'https://api.example.com/v1', model: 'm1', apiKey: 'sk-test' };
  const ok = await LLM.testConnection({ config, fetchImpl: reply('正常') });
  assert.deepEqual([ok.ok, ok.reply], [true, '正常']);
  const bad = await LLM.testConnection({ config, fetchImpl: async () => ({ ok: false, status: 404, text: async () => 'not found' }) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /接口地址或模型名不对/);
  const noKey = await LLM.testConnection({ config: { ...config, apiKey: '' }, fetchImpl: reply('正常') });
  assert.equal(noKey.ok, false);
  assert.match(noKey.error, /API Key/);

  // 粘贴的 Key 带「Bearer 」、引号、换行、全角空格：自动清理后照常发送
  let auth = null;
  const pasted = await LLM.testConnection({
    config: { ...config, apiKey: ' “Bearer sk-abc123”\n\u3000' },
    fetchImpl: async (url, init) => { auth = init.headers.Authorization; return reply('正常')(); },
  });
  assert.equal(pasted.ok, true);
  assert.equal(auth, 'Bearer sk-abc123');
  // Key 里混进中文：给出明确提示，不发请求
  let sent = false;
  const cn = await LLM.testConnection({ config: { ...config, apiKey: 'sk-abc中文' }, fetchImpl: async () => { sent = true; return reply('正常')(); } });
  assert.equal(cn.ok, false);
  assert.equal(sent, false);
  assert.match(cn.error, /非英文字符/);

  // 余额不足、浏览器跨域被拦（带服务商专属提示）
  const r402 = await LLM.testConnection({ config, fetchImpl: async () => ({ ok: false, status: 402, text: async () => 'Insufficient Balance' }) });
  assert.match(r402.error, /余额不足/);
  const cors = await LLM.testConnection({
    config: { ...config, provider: 'zhipu', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.match(cors.error, /智谱接口不允许浏览器直接调用/);
  const ollama = await LLM.testConnection({
    config: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.match(ollama.error, /OLLAMA_ORIGINS/);
});

test('执行大模型的决定：出牌、暗杠都能正常改变局面（和本地 AI 走同一套规则接口）', () => {
  const round = makeRound({ hands: { 1: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)] }, turn: 1, draw: 'b2' });
  LLM.applyTurnAction(round, 1, { type: 'discard', tile: 'b2' });
  assert.equal(round.players[1].discards[0], 'b2');
  assert.equal(round.players[1].hand.length, 13);
  assert.equal(round.lastDiscard.seat, 1);

  const r2 = makeRound({ hands: { 1: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)] }, turn: 1, draw: 'b2' });
  LLM.applyTurnAction(r2, 1, { type: 'concealedKong', key: 'b2' });
  assert.equal(r2.players[1].melds[0].kind, 'kong');
  assert.equal(r2.players[1].melds[0].concealed, true);
  assert.equal(r2.lastDraw.source, 'replacement');
  assert.equal(r2.kongChain, 1);
  assert.throws(() => LLM.applyTurnAction(r2, 1, { type: 'pung' }), /不支持的操作/);
});

test('自定义供应商：保存名称 / 格式 / 地址 / Key / 模型列表，三家可选用；删除后引用它的座位恢复默认', () => {
  const cfg = LLM.normalizeConfig({
    custom: [
      { id: 'cp_relay1', name: ' 我的中转站 ', format: 'openai', baseUrl: ' https://relay.example/v1 ', apiKey: ' Bearer sk-relay ', models: 'gpt-4o-mini\nqwen-plus, qwen-plus\n\n' },
      { id: 'cp_claude', name: 'Claude 官方', format: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant', models: ['claude-sonnet-5-6'] },
      { id: 'bad id!', name: '', format: '未知', models: [] },
    ],
    seats: {
      1: { enabled: true, provider: 'cp_relay1', model: 'qwen-plus' },
      2: { enabled: true, provider: 'cp_claude', model: 'claude-sonnet-5-6' },
      3: { enabled: true, provider: 'cp_deleted', model: 'x' },
    },
  });
  assert.equal(cfg.custom.length, 3);
  const [relay, , unnamed] = cfg.custom;
  assert.deepEqual([relay.name, relay.baseUrl, relay.apiKey, relay.models], ['我的中转站', 'https://relay.example/v1', 'sk-relay', ['gpt-4o-mini', 'qwen-plus']]);
  assert.match(unnamed.id, /^cp_/);
  assert.equal(unnamed.name, '自定义供应商 3');
  assert.equal(unnamed.format, 'openai');

  const s1 = LLM.seatConfig(cfg, 1);
  assert.deepEqual([s1.label, s1.baseUrl, s1.apiKey, s1.model, s1.format, s1.custom], ['我的中转站', 'https://relay.example/v1', 'sk-relay', 'qwen-plus', 'openai', true]);
  assert.equal(LLM.seatConfig(cfg, 2).format, 'anthropic');
  // 引用了不存在的自定义供应商：恢复默认（关闭）
  assert.equal(LLM.seatConfig(cfg, 3).enabled, false);
  assert.equal(LLM.seatConfig(cfg, 3).provider, 'ollama');
  assert.deepEqual(LLM.enabledSeats(cfg), [1, 2]);

  // 存取后不丢
  const store = new Map();
  const ls = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  LLM.saveConfig(ls, cfg);
  const loaded = LLM.loadConfig(ls);
  assert.equal(loaded.custom.length, 3);
  assert.equal(LLM.seatConfig(loaded, 1).apiKey, 'sk-relay');
});

test('自定义供应商：OpenAI 兼容格式走 Bearer + /chat/completions；Anthropic 格式走 x-api-key + /v1/messages', async () => {
  const round = makeRound({ hands: { 1: ['b2', 'b2', 'b2', ...FILLER.slice(0, 10)], 2: ['b2', 'b3', 'b4', ...FILLER.slice(0, 10)] }, turn: 1, draw: 'b2' });
  const cfg = LLM.normalizeConfig({
    custom: [
      { id: 'cp_relay1', name: '中转站', format: 'openai', baseUrl: 'https://relay.example/v1', apiKey: 'sk-relay', models: ['m-relay'] },
      { id: 'cp_claude', name: 'Claude', format: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant', models: ['claude-sonnet-5-6'] },
    ],
    seats: { 1: { enabled: true, provider: 'cp_relay1', model: 'm-relay' }, 2: { enabled: true, provider: 'cp_claude', model: 'claude-sonnet-5-6' } },
  });

  const calls = [];
  const res1 = await LLM.decide({ round, seat: 1, config: cfg, fetchImpl: async (url, init) => { calls.push({ url, init }); return reply('{"action":"discard","tile":"b2"}')(); } });
  assert.equal(res1.ok, true);
  assert.equal(calls[0].url, 'https://relay.example/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-relay');
  assert.equal(JSON.parse(calls[0].init.body).model, 'm-relay');

  // Anthropic：system 单独放，回复在 content[].text 里
  let antCall = null;
  const ant = await LLM.testConnection({
    config: LLM.seatConfig(cfg, 2),
    fetchImpl: async (url, init) => { antCall = { url, init }; return { ok: true, status: 200, text: async () => JSON.stringify({ content: [{ type: 'text', text: '正常' }] }) }; },
  });
  assert.deepEqual([ant.ok, ant.reply], [true, '正常']);
  assert.equal(antCall.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(antCall.init.headers['x-api-key'], 'sk-ant');
  assert.equal(antCall.init.headers['anthropic-version'], '2023-06-01');
  assert.equal(antCall.init.headers.Authorization, undefined);
  const body = JSON.parse(antCall.init.body);
  assert.equal(body.model, 'claude-sonnet-5-6');
  assert.match(body.system, /连接测试/);
  assert.ok(body.messages.every(m => m.role !== 'system'));
  assert.ok(body.max_tokens > 0);
});

test('自定义供应商：获取模型列表（OpenAI / Anthropic / Ollama 风格的返回都能解析）', async () => {
  const cp = { name: '中转站', format: 'openai', baseUrl: 'https://relay.example/v1/', apiKey: 'sk-relay' };
  let got = null;
  const ok = await LLM.listModels({
    config: LLM.customProviderConfig(cp, 'x'),
    fetchImpl: async (url, init) => { got = { url, init }; return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] }) }; },
  });
  assert.deepEqual([ok.ok, ok.models], [true, ['a-model', 'b-model']]);
  assert.equal(got.url, 'https://relay.example/v1/models');
  assert.equal(got.init.method, 'GET');
  assert.equal(got.init.headers.Authorization, 'Bearer sk-relay');

  let antUrl = null;
  const ant = await LLM.listModels({
    config: LLM.customProviderConfig({ ...cp, format: 'anthropic', baseUrl: 'https://api.anthropic.com' }, 'x'),
    fetchImpl: async url => { antUrl = url; return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'claude-x' }] }) }; },
  });
  assert.deepEqual(ant.models, ['claude-x']);
  assert.equal(antUrl, 'https://api.anthropic.com/v1/models');

  const ollamaStyle = await LLM.listModels({
    config: LLM.customProviderConfig(cp, 'x'),
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] }) }),
  });
  assert.deepEqual(ollamaStyle.models, ['qwen2.5:7b']);

  const empty = await LLM.listModels({ config: LLM.customProviderConfig(cp, 'x'), fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"data":[]}' }) });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /手动填写/);
  const denied = await LLM.listModels({ config: LLM.customProviderConfig(cp, 'x'), fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'no' }) });
  assert.equal(denied.ok, false);
  assert.match(denied.error, /API Key 无效/);
  assert.match(denied.error, /中转站/);
});
