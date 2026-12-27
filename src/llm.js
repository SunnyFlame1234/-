/**
 * 大模型接入（提示词 1225 建议第 2 条）：其余三个 AI 玩家可以选择由大模型决定出牌 / 碰杠 / 自摸。
 *
 * - 纯浏览器请求（fetch），不引入任何依赖；支持任何 OpenAI 兼容的 /chat/completions 接口。
 * - 只在「启用」时调用；不启用、调用失败、超时或返回不合法时，main.js 会退回本地 AI（ai.js），规则和以前一样。
 * - 只发送该座位看得见的信息（自己的手牌、各家弃牌、碰杠、癞子、牌墙余量），不发送别人的手牌。
 * - 配置（包括 API Key）只存在本机浏览器 localStorage 的 sc.llm 里。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./tiles.js') : root.SCTiles);
  if (isNode) module.exports = api;
  else root.SCLLM = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles) {
  'use strict';

  const STORAGE_KEY = 'sc.llm';
  /** 超时：超过就改用本地 AI，保证出牌不会卡住太久。 */
  const DEFAULT_TIMEOUT_MS = 12000;
  /** 决定类请求的回复长度上限：只够一个 JSON 加一句短理由，不给长篇思考的空间，出牌才快。 */
  const DEFAULT_MAX_TOKENS = 200;
  /** 会用大模型的三个 AI 座位：下家、对家、上家（人类是 0）。三家可以分别配置。 */
  const SEATS = [1, 2, 3];

  /**
   * 可选的大模型服务。都走 OpenAI 兼容接口（POST {baseUrl}/chat/completions）。
   * 本软件自己不托管模型、不提供公共 Key：Ollama 是本机免费的用法；标「免费额度」的是服务商的免费模型，
   * 仍需自己注册拿 Key，额度与模型名以服务商官网为准。
   */
  const PROVIDERS = [
    {
      id: 'ollama', label: 'Ollama 本地（免费，无需 API Key）',
      baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', needsKey: false,
      note: '免费：需在本机安装 Ollama 并拉取模型（如 ollama pull qwen2.5:7b），不联网、不花钱；速度取决于本机显卡。双击打开本页时，需先设置环境变量 OLLAMA_ORIGINS=* 并重启 Ollama，否则浏览器会被拦截。',
      corsHint: '请确认：① Ollama 已启动（任务栏有 Ollama 图标，或命令行运行 ollama serve）；② 已拉取模型（ollama pull qwen2.5:7b）；③ 已设置环境变量 OLLAMA_ORIGINS=* 并重启 Ollama（双击打开本页时浏览器来源是 file://，Ollama 默认不放行）。',
    },
    {
      id: 'zhipu', label: '智谱 GLM-4-Flash（有免费额度；浏览器直连会被拦截）',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', needsKey: true,
      note: '注意：智谱接口目前不允许浏览器直接调用（不返回跨域 CORS 头），在本页直接测试会失败。想用免费模型建议选「硅基流动」或本地 Ollama。',
      corsHint: '智谱接口不允许浏览器直接调用（服务端没有返回跨域 CORS 头），这不是 Key 的问题。请改用硅基流动（有免费模型）、DeepSeek、通义千问或本地 Ollama。',
    },
    {
      id: 'siliconflow', label: '硅基流动 SiliconFlow（有免费模型）',
      baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', needsKey: true,
      note: '需自己注册并创建 API Key；部分小参数模型免费（如 Qwen/Qwen2.5-7B-Instruct），以官网为准。支持浏览器直接调用。',
    },
    {
      id: 'deepseek', label: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', needsKey: true,
      note: '需自己到 DeepSeek 开放平台创建 API Key 并充值（余额为 0 时返回 402）。支持浏览器直接调用。模型请用 deepseek-chat（快）；deepseek-reasoner 每手要想十几秒以上，容易超时改用本地 AI，不推荐。',
    },
    {
      id: 'dashscope', label: '通义千问（阿里云百炼）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-turbo', needsKey: true,
      note: '需自己到阿里云百炼开通服务并创建 API Key。支持浏览器直接调用。',
    },
    {
      id: 'openai', label: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true,
      note: '需自己创建 API Key；国内网络需要能访问 api.openai.com（浏览器开代理）。',
      corsHint: '国内网络一般无法直接访问 api.openai.com，请确认浏览器已开代理且能打开 https://api.openai.com 。',
    },
    {
      id: 'custom', label: '其他地址（直接填写，OpenAI 兼容）',
      baseUrl: '', model: '', needsKey: false,
      note: '任何兼容 /chat/completions 的地址都可以。想长期保存、给多家复用，建议用下拉框最后的「＋ 新增自定义供应商」。',
    },
  ];

  /** 自定义供应商支持的接口格式。 */
  const FORMATS = [
    { id: 'openai', label: 'OpenAI 兼容（/chat/completions）', basePlaceholder: 'https://api.example.com/v1', modelPlaceholder: '例如 deepseek-chat' },
    { id: 'anthropic', label: 'Anthropic（/messages）', basePlaceholder: 'https://api.anthropic.com/v1', modelPlaceholder: '例如 claude-sonnet-5-6' },
  ];
  const MAX_CUSTOM = 20;

  const ACTION_NAMES = {
    discard: '打出', win: '自摸', fourJokerKong: '4 癞子杠', addKong: '补杠', concealedKong: '暗杠',
    pung: '碰', kong: '明杠', pass: '过',
  };
  const SEAT_NAMES = ['你', '下家', '对家', '上家'];
  /** 从 seat 的角度称呼 other：自己 / 下家 / 对家 / 上家（逆时针行牌，下家是自己之后出牌的人）。 */
  const relName = (seat, other) => ['你自己', '你的下家', '你的对家', '你的上家'][(other - seat + 4) % 4];

  function providerById(id) {
    return PROVIDERS.find(p => p.id === id) || PROVIDERS[PROVIDERS.length - 1];
  }

  /** 一家 AI 的默认配置：关闭、Ollama 本地。 */
  function defaultSeatConfig() {
    const p = providerById('ollama');
    return { enabled: false, provider: p.id, baseUrl: p.baseUrl, model: p.model, apiKey: '', timeoutMs: DEFAULT_TIMEOUT_MS };
  }

  /** 完整配置：下家 / 对家 / 上家各一份，可以分别用不同的服务商、接口和模型；custom 是用户自己添加的供应商。 */
  function defaultConfig() {
    const seats = {};
    for (const s of SEATS) seats[s] = defaultSeatConfig();
    return { seats, custom: [] };
  }

  /** 清理粘贴进来的 Key：去掉首尾空白（含全角空格、换行）、引号和多余的「Bearer 」前缀。 */
  function cleanKey(v) {
    if (typeof v !== 'string') return '';
    return v.replace(/[\s\u3000\u200b\ufeff]+/g, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/^bearer/i, '');
  }

  function newCustomId() {
    return 'cp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  const isCustomId = id => typeof id === 'string' && /^cp_[a-z0-9]{1,24}$/.test(id);

  /** 模型列表：数组，或用换行 / 逗号分隔的字符串；去空、去重。 */
  function parseModels(v) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,，;；]+/) : [];
    return [...new Set(list.map(x => String(x).trim()).filter(Boolean))].slice(0, 200);
  }

  /**
   * 自定义供应商（像 WorkBuddy 那样先保存供应商，再在每家的下拉框里选用）：
   * { id, name, format: 'openai' | 'anthropic', baseUrl, apiKey, models: [] }
   */
  function normalizeCustomProvider(raw, index = 0) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
    return {
      id: isCustomId(r.id) ? r.id : newCustomId(),
      name: name || `自定义供应商 ${index + 1}`,
      format: FORMATS.some(f => f.id === r.format) ? r.format : 'openai',
      baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl.trim() : '',
      apiKey: cleanKey(r.apiKey),
      models: parseModels(r.models),
    };
  }

  function normalizeCustomList(list) {
    const out = [];
    const seen = new Set();
    for (const [i, raw] of (Array.isArray(list) ? list : []).slice(0, MAX_CUSTOM).entries()) {
      const cp = normalizeCustomProvider(raw, i);
      if (seen.has(cp.id)) cp.id = newCustomId();
      seen.add(cp.id);
      out.push(cp);
    }
    return out;
  }

  /**
   * 补齐一家 AI 配置的缺省值、修剪空白；未知的服务商按 Ollama 处理。
   * 选的是自定义供应商时，地址和 Key 由供应商提供，这里只记供应商 id、模型、开关和超时。
   * 引用的自定义供应商已经删除时，这一家恢复默认（关闭）。
   */
  function normalizeSeatConfig(raw, custom = []) {
    const d = defaultSeatConfig();
    const r = raw && typeof raw === 'object' ? raw : {};
    if (isCustomId(r.provider) && !custom.some(c => c.id === r.provider)) return d;
    const known = PROVIDERS.some(p => p.id === r.provider) || custom.some(c => c.id === r.provider);
    const provider = known ? r.provider : d.provider;
    const p = providerById(provider);
    const timeout = Number(r.timeoutMs);
    return {
      enabled: !!r.enabled,
      provider,
      baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl.trim() : p.baseUrl,
      model: typeof r.model === 'string' ? r.model.trim() : p.model,
      apiKey: cleanKey(r.apiKey),
      timeoutMs: Number.isFinite(timeout) && timeout > 0 ? Math.min(120000, Math.max(2000, Math.round(timeout))) : d.timeoutMs,
    };
  }

  /**
   * 一家实际要用的请求参数：内置服务商用这一家自己填的地址 / Key；自定义供应商用供应商里的地址 / Key / 接口格式。
   * 返回值带 resolved: true，可以直接交给 chat / decide / testConnection。
   */
  function effectiveConfig(raw, custom = []) {
    if (raw && raw.resolved) return raw;
    const c = normalizeSeatConfig(raw, custom);
    const cp = custom.find(x => x.id === c.provider);
    if (cp) {
      return {
        ...c, resolved: true, custom: true, label: cp.name, format: cp.format,
        baseUrl: cp.baseUrl, apiKey: cp.apiKey, needsKey: false, corsHint: null,
      };
    }
    const p = providerById(c.provider);
    return { ...c, resolved: true, custom: false, label: p.label, format: 'openai', needsKey: p.needsKey, corsHint: p.corsHint || null };
  }

  /** 自定义供应商编辑页里「测试连接 / 获取模型列表」用的请求参数。 */
  function customProviderConfig(cp, model, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const c = normalizeCustomProvider(cp);
    return {
      enabled: true, provider: c.id, resolved: true, custom: true, label: c.name, format: c.format,
      baseUrl: c.baseUrl, apiKey: c.apiKey, model: (model || c.models[0] || '').trim(),
      timeoutMs, needsKey: false, corsHint: null,
    };
  }

  /**
   * 完整配置的规范化。兼容旧版（2026-12-25 之前）「三家共用一份」的格式：
   * 读到旧格式时迁移成三家各一份，不会丢用户已经填好的 Key。
   */
  function normalizeConfig(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const custom = normalizeCustomList(r.custom);
    const seats = {};
    if (r.seats && typeof r.seats === 'object' && !Array.isArray(r.seats)) {
      for (const s of SEATS) seats[s] = normalizeSeatConfig(r.seats[s], custom);
    } else {
      const shared = normalizeSeatConfig(r, custom);
      for (const s of SEATS) seats[s] = { ...shared };
    }
    return { seats, custom };
  }

  /** 取某一家实际要用的配置（已解析自定义供应商）。传进来的是单独一家的配置时，也照样处理。 */
  function seatConfig(config, seat) {
    const r = config && typeof config === 'object' ? config : {};
    if (r.resolved) return r;
    const custom = normalizeCustomList(r.custom);
    if (r.seats && typeof r.seats === 'object' && !Array.isArray(r.seats)) return effectiveConfig(r.seats[seat], custom);
    return effectiveConfig(r, custom);
  }

  /** 已启用大模型的座位号（例如 [1, 3]）。 */
  function enabledSeats(config) {
    return SEATS.filter(s => seatConfig(config, s).enabled);
  }

  function loadConfig(storage) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      return normalizeConfig(raw ? JSON.parse(raw) : null);
    } catch (err) {
      return defaultConfig();
    }
  }

  function saveConfig(storage, config) {
    const c = normalizeConfig(config);
    try { storage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch (err) { /* 存不了就只在本页生效 */ }
    return c;
  }

  // ---------- 牌名转换 ----------

  const CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  const CN_SUIT = { '万': 'w', '萬': 'w', '条': 't', '條': 't', '筒': 'b', '饼': 'b', '餅': 'b' };

  /** 把牌码（"w5"、"t5"、"z"）或中文牌名（"5万"、"五万"、"红中"）转成牌码；认不出返回 null。 */
  function toTileCode(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim().toLowerCase().replace(/\s+/g, '');
    if (/^[wtb][1-9]$/.test(s) || s === 'z') return s;
    if (['红中', '紅中', '中', 'zhong', 'hongzhong', 'red'].includes(s)) return 'z';
    const m = s.match(/^([1-9一二三四五六七八九])([万萬条條筒饼餅])$/);
    if (!m) return null;
    const n = CN_NUM[m[1]] || Number(m[1]);
    return CN_SUIT[m[2]] + n;
  }

  function tileLabel(tile, ctx) {
    let s = Tiles.tileName(tile);
    if (ctx && Tiles.isJoker(tile, ctx)) s += '（癞子）';
    else if (tile === Tiles.ZHONG && ctx) s += `（当${Tiles.tileName(ctx.joker)}，不是癞子）`;
    return s;
  }

  // ---------- 可选项 ----------

  /**
   * 这个座位现在可以做的操作（规则层给的合法选项）。碰杠阶段只给碰 / 明杠 / 过；自己回合给自摸 / 杠 / 出牌。
   * @returns {{type: string, tiles?: string[], layers?: string[], keys?: string[]}[]}
   */
  function allowedActions(round, seat) {
    if (!round || round.result) return [];
    if (round.phase === 'claim') {
      const o = round.claimOptions()[seat];
      if (!o) return [];
      const list = [];
      if (o.kong) list.push({ type: 'kong' });
      if (o.pung) list.push({ type: 'pung' });
      list.push({ type: 'pass' });
      return list;
    }
    if (round.phase !== 'turn' || round.current !== seat) return [];
    const opt = round.turnOptions();
    if (!opt || opt.seat !== seat) return [];
    const list = [];
    if (opt.win) list.push({ type: 'win' });
    if (opt.fourJokerKong) list.push({ type: 'fourJokerKong', layers: ['top', 'bottom'] });
    for (const k of opt.concealedKongs) list.push({ type: 'concealedKong', keys: [k] });
    for (const k of opt.addKongs) list.push({ type: 'addKong', keys: [k] });
    if (opt.discards.length) list.push({ type: 'discard', tiles: opt.discards.slice() });
    return list;
  }

  // ---------- 提示词 ----------

  function listTiles(tiles, ctx) {
    return tiles.map(t => `${Tiles.tileName(t)}(${t})${ctx && Tiles.isJoker(t, ctx) ? '[癞子]' : ''}`).join('、') || '无';
  }

  function meldText(m, ctx) {
    const kind = m.fourJoker ? '4 癞子杠' : m.kind === 'pung' ? '碰' : m.added ? '补杠' : m.concealed ? '暗杠' : '明杠';
    return `${kind} ${listTiles(m.tiles || [m.tile, m.tile, m.tile, m.tile], ctx)}`;
  }

  /**
   * 给大模型的消息。只包含这个座位看得见的信息：自己的手牌和碰杠、各家弃牌、各家碰杠、癞子指示牌、牌墙余量。
   * 不会出现其他三家的手牌。
   */
  function buildMessages(round, seat, advice = null) {
    const ctx = round.ctx;
    const p = round.players[seat];
    const claim = round.phase === 'claim';
    const allowed = allowedActions(round, seat);
    const rules = [
      '你在玩安徽舒城麻将，只能自摸胡牌，不能吃，不能点炮胡（别人打出的牌不能胡）。',
      '牌共 112 张：万、条、筒各 1–9 每种 4 张，加红中 4 张。4 名玩家逆时针行牌，座位顺序：你（本座位）→下家→对家→上家。',
      '癞子是万能牌，可当任意数牌组成顺子、刻子、将牌。红中在癞子不是红中时，当「癞子那张牌的牌面」使用，是普通牌，不是万能牌。',
      '牌型底数：鸡胡（单吊、两头得）1；卡张（胡顺子中间张，边张 1-2 等 3、8-9 等 7 也算）2；对对胡 3。加分：明杠/补杠 +1、暗杠 +2、连庄 +庄数；倍数：杠上开花 ×4、两连杠开花 ×8、三连杠开花 ×12、4 癞子杠摸到能胡 ×8。加分先并入底数再乘倍数。',
      '碰牌后不能自摸，也不能发动 4 癞子杠，但可以马上暗杠或补杠，然后必须出牌。',
      '舒城麻将游戏经验：① 为了追求胡得大，有杠的机会时，多数玩家会先留着，等「杠后必胡」（杠完无论补到什么牌都胡）再开杠，追求杠上开花（×4、×8、×12）；没听牌一律不杠；用癞子时可以追求「杠后摸什么牌都能胡」。本地算法分析说「先不杠…」时就先别杠，推荐补杠 / 暗杠时再杠。',
      '② 没有大牌机会（牌型小、没杠）时，庄家要追求连庄：连庄次数会加到每一手牌的底数里，庄连得越久越值钱。',
      '③ 胡牌效率和胡牌大小要综合权衡：同样听牌时，优先选「胡牌期望」分数高的打法，而不是只看剩几张。',
      '④ 如果杠后补什么牌都 100% 胡，可以等，但要判断对手提前胡牌的机会大不大；有机会杠开或必杠开时，可以舍弃手里已经能自摸的小胡。⑤ 如果对手可能连庄太多、或可能胡大牌（有杠、两副以上碰杠），要快速胡牌进入下一局，不要等大牌。',
      '1226 实测补充：碰牌不只看向听数，要看综合期望——碰后听牌 / 胡牌概率更大，或能增大对对胡等大牌可能，就可以碰；不要为了快一点听牌而无谓拆三张一样的牌，要算期望是否划算。',
      '目标是让自己赢得最多分。牌效率以「本地算法分析」为准：优先打它标注「推荐」的牌；只有当你有明确理由（例如这张牌是危险牌、对手明显在做这门牌、或者碰杠后的分析更好）时才改选其他项，并在 reason 里说明。',
      '硬性要求：只能从「可选操作」里选一个；出牌必须是自己的手牌；只输出一个 JSON 对象，不要输出其他内容。',
    ].join('\n');

    const lines = [];
    lines.push(`你坐「${SEAT_NAMES[seat]}」（座位 ${seat}；下面提到的下家 / 对家 / 上家都是相对你自己说的）。庄家是${relName(seat, round.dealer)}，本局是第 ${round.dealerStreak} 庄。`);
    lines.push(`癞子：${tileLabel(ctx.joker, null)}${ctx.joker === Tiles.ZHONG ? '' : `（红中当${Tiles.tileName(ctx.joker)}用，不是癞子）`}。牌墙还剩 ${round.wall.remaining} 张。`);
    lines.push('');
    lines.push(`【你的手牌】${p.hand.length} 张：${listTiles(p.hand, ctx)}`);
    if (round.lastDraw && round.lastDraw.seat === seat && round.lastDraw.tile) {
      lines.push(`【刚拿到】${round.lastDraw.tile ? tileLabel(round.lastDraw.tile, ctx) : ''}（${round.lastDraw.source === 'pung' ? '碰牌后' : round.lastDraw.source === 'replacement' ? '杠后补牌' : round.lastDraw.source === 'deal' ? '开局' : '摸牌'}）`);
    } else if (claim) {
      lines.push('【当前】碰牌后，还没有摸牌。');
    }
    lines.push(`【你的碰杠】${p.melds.length ? p.melds.map(m => meldText(m, ctx)).join('；') : '无'}`);
    lines.push('');
    lines.push('【桌面公开信息】');
    for (let s = 0; s < 4; s++) {
      const q = round.players[s];
      const who = s === seat ? '你' : relName(seat, s);
      lines.push(`- ${who}：弃牌 ${q.discards.length ? listTiles(q.discards, ctx) : '无'}；碰杠 ${q.melds.length ? q.melds.map(m => meldText(m, ctx)).join('；') : '无'}`);
    }
    if (claim) {
      lines.push('');
      lines.push(`【当前】${relName(seat, round.lastDiscard.seat)}刚打出 ${tileLabel(round.lastDiscard.tile, ctx)}。其他玩家出牌后只能碰、明杠或过（不能吃，不能点炮胡）。`);
    }
    lines.push('');
    lines.push('【本地算法分析】（精确计算的牌效率，仅供参考，你可以不采纳）');
    if (advice && advice.length) {
      for (const a of advice) lines.push(`- ${a}`);
    } else {
      lines.push('- 无');
    }
    lines.push('');
    lines.push('【可选操作】（只能选其中一个）');
    for (const a of allowed) {
      if (a.type === 'discard') lines.push(`- 出牌：从手牌里选一张打出，输出 {"action":"discard","tile":"牌码"}；可选牌：${a.tiles.map(t => `${Tiles.tileName(t)}(代码 ${t})`).join('、')}`);
      else if (a.type === 'fourJokerKong') lines.push('- 4 癞子杠：亮出 4 张癞子，从牌墙末尾选上层或下层取 8 张，有能胡的牌按 ×8，没有则流局。输出 {"action":"fourJokerKong","layer":"top"} 或 {"action":"fourJokerKong","layer":"bottom"}（top=上层，bottom=下层）');
      else if (a.type === 'concealedKong') lines.push(`- 暗杠：${a.keys.map(k => `${Tiles.tileName(k)}(代码 ${k})`).join('、')}，输出 {"action":"concealedKong","tile":"牌码"}`);
      else if (a.type === 'addKong') lines.push(`- 补杠：${a.keys.map(k => `${Tiles.tileName(k)}(代码 ${k})`).join('、')}，输出 {"action":"addKong","tile":"牌码"}`);
      else if (a.type === 'win') lines.push('- 自摸胡牌：输出 {"action":"win"}');
      else lines.push(`- ${ACTION_NAMES[a.type]}：输出 {"action":"${a.type}"}`);
    }
    lines.push('');
    lines.push('请只输出一个 JSON 对象，例如 {"action":"discard","tile":"w5","reason":"一句话理由"}。reason 可选，不超过 20 个字。');

    return [
      { role: 'system', content: `你是安徽舒城麻将的 AI 玩家。\n${rules}` },
      { role: 'user', content: lines.join('\n') },
    ];
  }

  // ---------- 返回解析与校验 ----------

  /** 从模型回复里取出 JSON 对象：支持 ```json 代码块、前后带解释文字的情况。 */
  function extractJson(text) {
    if (typeof text !== 'string') return null;
    let s = text.trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    try {
      const v = JSON.parse(s);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch (err) { /* 继续尝试截取第一个 {…} */ }
    const start = s.indexOf('{');
    if (start < 0) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            const v = JSON.parse(s.slice(start, i + 1));
            return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
          } catch (err) {
            return null;
          }
        }
      }
    }
    return null;
  }

  const TYPE_ALIASES = {
    discard: 'discard', 出牌: 'discard', 打牌: 'discard', 打出: 'discard',
    win: 'win', 自摸: 'win', hu: 'win',
    fourjokerkong: 'fourJokerKong', 四癞子杠: 'fourJokerKong', '4癞子杠': 'fourJokerKong', 癞子杠: 'fourJokerKong',
    addkong: 'addKong', 补杠: 'addKong',
    concealedkong: 'concealedKong', 暗杠: 'concealedKong', angang: 'concealedKong',
    pung: 'pung', pong: 'pung', 碰: 'pung',
    kong: 'kong', 明杠: 'kong', minggang: 'kong', gang: 'kong', 杠: 'kong',
    pass: 'pass', 过: 'pass', 不要: 'pass',
  };

  function normalizeType(v) {
    if (typeof v !== 'string') return null;
    const k = v.trim().toLowerCase().replace(/[\s_-]/g, '');
    return TYPE_ALIASES[k] || TYPE_ALIASES[v.trim()] || null;
  }

  function normalizeLayer(v) {
    if (v === undefined || v === null || v === '') return 'top';
    const s = String(v).trim().toLowerCase();
    if (['top', 'upper', 'up', '上', '上层'].includes(s)) return 'top';
    if (['bottom', 'lower', 'down', '下', '下层'].includes(s)) return 'bottom';
    return null;
  }

  /**
   * 把模型回复解析成合法操作。不在可选操作里、牌不在手里、格式不对，都返回 null。
   * @returns {{type: string, tile?: string, key?: string, layer?: string} | null}
   */
  function parseDecision(content, round, seat) {
    const obj = extractJson(content);
    if (!obj) return null;
    const allowed = allowedActions(round, seat);
    if (!allowed.length) return null;
    const type = normalizeType(obj.action !== undefined ? obj.action : obj.type);
    if (!type) return null;
    const spec = allowed.find(a => a.type === type);
    if (!spec) return null;
    if (type === 'discard') {
      const tile = toTileCode(obj.tile !== undefined ? obj.tile : obj.key);
      return tile && spec.tiles.includes(tile) ? { type, tile, ...reasonOf(obj) } : null;
    }
    if (type === 'concealedKong' || type === 'addKong') {
      const key = toTileCode(obj.tile !== undefined ? obj.tile : obj.key);
      return key && spec.keys.includes(key) ? { type, key, ...reasonOf(obj) } : null;
    }
    if (type === 'fourJokerKong') {
      const layer = normalizeLayer(obj.layer);
      return layer ? { type, layer, ...reasonOf(obj) } : null;
    }
    return { type, ...reasonOf(obj) };
  }

  /** 模型可选附带的一句理由（不参与合法性判断）。 */
  function reasonOf(obj) {
    const reason = typeof obj.reason === 'string' ? obj.reason.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    return reason ? { reason } : {};
  }

  // ---------- 请求 ----------

  function baseOf(baseUrl) {
    const base = String(baseUrl || '').trim().replace(/\/+$/g, '');
    if (!/^https?:\/\//i.test(base)) throw new Error('接口地址要以 http:// 或 https:// 开头');
    return base;
  }

  function endpointOf(baseUrl, format = 'openai') {
    const base = baseOf(baseUrl);
    if (format === 'anthropic') {
      if (/\/messages$/i.test(base)) return base;
      return /\/v1$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
    }
    return /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
  }

  /** 获取模型列表的地址：{base}/models（Anthropic 为 {base}/v1/models）。 */
  function modelsEndpointOf(baseUrl, format = 'openai') {
    const base = baseOf(baseUrl).replace(/\/(chat\/completions|messages)$/i, '');
    if (format === 'anthropic' && !/\/v1$/i.test(base)) return `${base}/v1/models`;
    return `${base}/models`;
  }

  function checkConfig(config) {
    const c = effectiveConfig(config);
    if (!c.model) throw new Error('请填写模型名称');
    endpointOf(c.baseUrl, c.format);
    if (c.needsKey && !c.apiKey) throw new Error('这个服务需要 API Key，请先填写');
    if (/[^\x21-\x7e]/.test(c.apiKey)) throw new Error('API Key 里有中文、全角或其他非英文字符，可能复制时多带了内容，请重新复制一次 Key');
    return c;
  }

  function friendlyHttpError(status, body, c) {
    const snippet = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const tail = snippet ? '：' + snippet : '';
    if (status === 403 && c.provider === 'ollama') return `Ollama 拒绝了浏览器的请求（HTTP 403）。请设置环境变量 OLLAMA_ORIGINS=* 后重启 Ollama${tail}`;
    if (status === 401 || status === 403) return `API Key 无效或没有权限（HTTP ${status}）。请检查 Key 是否复制完整、是否属于「${c.label}」这家${tail}`;
    if (status === 402) return `账户余额不足（HTTP 402），请到服务商后台充值或换用免费模型${tail}`;
    if (status === 404) return `接口地址或模型名不对（HTTP 404）。请检查接口地址末尾是否为 /v1 这类路径、模型名是否存在${tail}`;
    if (status === 400) return `请求被拒绝（HTTP 400），常见原因是模型名写错或该模型未开通${tail}`;
    if (status === 429) return `请求太频繁或额度用完（HTTP 429）${tail}`;
    return `服务返回错误 HTTP ${status}${tail}`;
  }

  /** 带超时 / 取消 / 中文错误提示地发一次请求，返回 { status, text }（HTTP 非 2xx 时抛出中文错误）。 */
  async function request({ c, url, init, fetchImpl, signal }) {
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) throw new Error('当前环境不支持 fetch');
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, c.timeoutMs);
    const onAbort = () => ctrl.abort();
    if (signal) {
      if (signal.aborted) ctrl.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    let res;
    try {
      res = await doFetch(url, { ...init, signal: ctrl.signal });
    } catch (err) {
      if (timedOut) throw new Error(`请求超时（${Math.round(c.timeoutMs / 1000)} 秒内没有返回）`);
      if (signal && signal.aborted) throw new Error('请求已取消');
      const detail = err && err.message ? err.message : String(err);
      const hint = c.corsHint || '请检查接口地址是否正确、网络是否通；如果是自建或第三方服务，确认它允许浏览器跨域调用（返回 Access-Control-Allow-Origin 头）。';
      throw new Error(`连不上接口（${detail}）。${hint}`);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    const text = await res.text();
    if (!res.ok) throw new Error(friendlyHttpError(res.status, text, c));
    return text;
  }

  function headersOf(c) {
    const headers = { 'Content-Type': 'application/json' };
    if (c.format === 'anthropic') {
      headers['anthropic-version'] = '2023-06-01';
      // Anthropic 官方接口要求浏览器直连时显式声明
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (c.apiKey) headers['x-api-key'] = c.apiKey;
    } else if (c.apiKey) {
      headers.Authorization = `Bearer ${c.apiKey}`;
    }
    return headers;
  }

  /**
   * 调一次大模型，返回回复的文字。默认 OpenAI 兼容的 /chat/completions；自定义供应商可选 Anthropic /messages。
   * 浏览器直接请求受服务商 CORS 策略影响；被拦截时给出中文提示。
   */
  async function chat({ config, messages, fetchImpl, signal, maxTokens }) {
    const c = checkConfig(config);
    const url = endpointOf(c.baseUrl, c.format);
    let body;
    if (c.format === 'anthropic') {
      const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      body = {
        model: c.model,
        max_tokens: maxTokens || 256,
        temperature: 0.2,
        messages: messages.filter(m => m.role !== 'system'),
      };
      if (system) body.system = system;
    } else {
      body = { model: c.model, messages, temperature: 0.2, stream: false };
      if (maxTokens) body.max_tokens = maxTokens;
    }
    const text = await request({ c, url, fetchImpl, signal, init: { method: 'POST', headers: headersOf(c), body: JSON.stringify(body) } });
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error(`接口返回的不是 JSON（可能不是 ${c.format === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容'}接口，请检查接口格式和地址）`);
    }
    let content;
    if (c.format === 'anthropic') {
      content = Array.isArray(data && data.content) ? data.content.filter(x => x && x.type === 'text').map(x => x.text || '').join('') : '';
    } else {
      const msg = data && data.choices && data.choices[0] && data.choices[0].message;
      content = msg && (msg.content !== undefined && msg.content !== null ? msg.content : msg.reasoning_content);
      if (Array.isArray(content)) content = content.map(x => (x && typeof x === 'object' ? x.text || '' : String(x))).join('');
    }
    if (typeof content !== 'string' || !content.trim()) throw new Error('模型返回了空内容');
    return content;
  }

  /** 获取接口提供的模型列表（GET {base}/models），用于自定义供应商「获取模型列表」。 */
  async function listModels({ config, fetchImpl, signal }) {
    const t0 = Date.now();
    try {
      const c = effectiveConfig(config);
      if (/[^\x21-\x7e]/.test(c.apiKey)) throw new Error('API Key 里有中文、全角或其他非英文字符，请重新复制一次 Key');
      const headers = headersOf(c);
      delete headers['Content-Type'];
      const text = await request({ c, url: modelsEndpointOf(c.baseUrl, c.format), fetchImpl, signal, init: { method: 'GET', headers } });
      let data;
      try { data = JSON.parse(text); } catch (err) { throw new Error('模型列表接口返回的不是 JSON'); }
      const arr = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : Array.isArray(data && data.models) ? data.models : [];
      const models = parseModels(arr.map(m => (typeof m === 'string' ? m : m && (m.id || m.name || m.model))).filter(Boolean)).sort();
      if (!models.length) throw new Error('接口没有返回任何模型，请手动填写模型名');
      return { ok: true, models, ms: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: err.message || String(err), ms: Date.now() - t0 };
    }
  }

  /**
   * 替 AI 座位问一次大模型。不抛异常：失败时返回 {ok:false, error}，由调用方退回本地 AI。
   * @returns {Promise<{ok: boolean, action?: object, raw?: string, error?: string, ms: number}>}
   */
  async function decide({ round, seat, config, advice = null, fetchImpl, signal }) {
    const t0 = Date.now();
    const allowed = allowedActions(round, seat);
    if (!allowed.length) return { ok: false, error: '这个座位现在没有可选操作', ms: 0 };
    // 三家共用一份配置（旧版）时也按这个座位处理；传整份配置时取这一家的。
    const seatCfg = seatConfig(config, seat);
    let raw = '';
    try {
      raw = await chat({ config: seatCfg, messages: buildMessages(round, seat, advice), fetchImpl, signal, maxTokens: DEFAULT_MAX_TOKENS });
    } catch (err) {
      return { ok: false, error: err.message || String(err), ms: Date.now() - t0 };
    }
    const action = parseDecision(raw, round, seat);
    if (!action) return { ok: false, error: '大模型返回的不是合法的可选操作', raw, ms: Date.now() - t0 };
    return { ok: true, action, raw, ms: Date.now() - t0 };
  }

  /** 在设置面板里点「测试连接」时用：发一句最短的话看接口是否通。 */
  async function testConnection({ config, fetchImpl }) {
    const t0 = Date.now();
    try {
      checkConfig(config);
      const reply = await chat({
        config, fetchImpl, maxTokens: 16,
        messages: [
          { role: 'system', content: '你是连接测试助手。只回复两个字：正常。' },
          { role: 'user', content: '测试' },
        ],
      });
      return { ok: true, reply: reply.trim().slice(0, 60), ms: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: err.message || String(err), ms: Date.now() - t0 };
    }
  }

  // ---------- 执行 ----------

  /** 执行自己回合的操作（出牌 / 自摸 / 暗杠 / 补杠 / 4 癞子杠）。 */
  function applyTurnAction(round, seat, action) {
    switch (action.type) {
      case 'win': return round.declareWin(seat);
      case 'fourJokerKong': return round.fourJokerKong(seat, action.layer || 'top');
      case 'addKong': return round.addKong(seat, action.key);
      case 'concealedKong': return round.concealedKong(seat, action.key);
      case 'discard': return round.discard(seat, action.tile);
      default: throw new Error(`不支持的操作: ${action.type}`);
    }
  }

  function describeAction(action, ctx) {
    const name = action.tile || action.key;
    let s = ACTION_NAMES[action.type] || action.type;
    if (name && ctx && Tiles.tileName(name)) s += ' ' + Tiles.tileName(name);
    if (action.type === 'fourJokerKong') s += `（取${action.layer === 'bottom' ? '下' : '上'}层）`;
    const reason = typeof action.reason === 'string' ? action.reason.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (reason) s += `（理由：${reason}）`;
    return s;
  }

  return {
    STORAGE_KEY, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_TOKENS, SEATS, PROVIDERS, FORMATS, MAX_CUSTOM, ACTION_NAMES,
    providerById, defaultSeatConfig, defaultConfig, normalizeSeatConfig, normalizeConfig,
    normalizeCustomProvider, parseModels, effectiveConfig, customProviderConfig, isCustomId, newCustomId,
    seatConfig, enabledSeats, loadConfig, saveConfig,
    toTileCode, allowedActions, buildMessages, extractJson, parseDecision,
    chat, listModels, decide, testConnection, applyTurnAction, describeAction,
  };
});
