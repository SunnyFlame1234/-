/**
 * 音效（Q4）：全部用 Web Audio API 现场合成，不引入任何音频文件、不联网，守住「0 资源、双击即开」。
 *
 * 浏览器禁止在用户手势之前出声：首次 pointerdown / keydown 时才创建 AudioContext（unlock），
 * 在此之前 play() 只计数、不建节点，避免控制台出现自动播放告警。
 *
 * 对外 API（挂在 root.SCAudio）：
 *   play(name)       播放一个音效：'click' 按钮 | 'draw' 摸牌 | 'discard' 落牌 | 'pung' 碰
 *                    | 'kong' 杠（明杠/暗杠/补杠/4 癞子杠）| 'win' 自摸 | 'drawn' 流局
 *   unlock()         用户手势后调用（本文件已自动绑定 pointerdown / keydown）
 *   setEnabled(v)    开关（main.js 从 localStorage 的 sc.sound 恢复）
 *   isEnabled()
 *   report()         自检用：{ enabled, state, counts, voices }
 */
(function (root) {
  'use strict';
  /** 总音量：所有音效都偏轻，不盖过思考。 */
  const MASTER = 0.55;

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let enabled = true;
  /** 每个音效被调用的次数（不受开关与解锁状态影响，自检用）。 */
  const counts = Object.create(null);

  function unlock() {
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = MASTER;
        master.connect(ctx.destination);
      } catch (err) {
        ctx = null;
        return;
      }
    }
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  /** 一个带指数衰减包络的振荡器音。freq→slideTo 做下滑，模拟木头/鼓的闷响。 */
  function tone(type, freq, t0, dur, peak, slideTo) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  }

  /** 一小段带通噪声：牌面/牌面接触的“嗒”声。噪声缓冲只建一次，全部音效复用。 */
  function noise(t0, dur, freq, q, peak) {
    if (!noiseBuf) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.4));
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      // 一阶低通的白噪声：高频不那么刺，更像木牌而不是电子滴答
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.22 * white) / 1.22;
        data[i] = last * 2.6;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t0);
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(t0, Math.random() * 0.15);
    src.stop(t0 + dur + 0.03);
  }

  /** 音色表：每个函数在 t0 时刻排布若干 tone / noise。 */
  const SOUNDS = {
    // 按钮：一声很轻的触碰
    click(t) {
      noise(t, 0.022, 2600, 2.4, 0.07);
    },
    // 摸牌：轻、短、偏亮
    draw(t) {
      noise(t, 0.034, 2100, 1.8, 0.13);
      tone('sine', 310, t, 0.07, 0.06, 230);
    },
    // 落牌：短促的木头“嗒”（噪声 + 低频闷响）
    discard(t) {
      noise(t, 0.055, 1050, 1.3, 0.30);
      tone('sine', 190, t, 0.10, 0.16, 120);
    },
    // 碰：两声连击，第二声略轻
    pung(t) {
      [0, 0.075].forEach((d, i) => {
        noise(t + d, 0.06, 980, 1.3, i ? 0.24 : 0.30);
        tone('sine', 178, t + d, 0.12, i ? 0.13 : 0.17, 110);
      });
    },
    // 杠：三声渐沉 + 一记低鼓
    kong(t) {
      [0, 0.085, 0.17].forEach((d, i) => {
        noise(t + d, 0.065, 900, 1.2, i === 2 ? 0.28 : 0.23);
        tone('sine', 160 - i * 12, t + d, 0.14, 0.14, 96);
      });
      tone('sine', 92, t + 0.17, 0.3, 0.15, 58);
    },
    // 自摸：五声音阶上行（C5 E5 G5 C6），三角波 + 高八度泛音
    win(t) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone('triangle', f, t + i * 0.085, 0.55, 0.16);
        tone('sine', f * 2, t + i * 0.085, 0.28, 0.045);
      });
      noise(t, 0.5, 5200, 0.8, 0.03);
    },
    // 流局：三音下行，收得干净
    drawn(t) {
      [392, 329.63, 261.63].forEach((f, i) => {
        tone('triangle', f, t + i * 0.13, 0.42, 0.12);
      });
    },
  };

  function play(name) {
    counts[name] = (counts[name] || 0) + 1;
    if (!enabled || !ctx || ctx.state === 'closed' || !SOUNDS[name]) return false;
    // 已经在手势里 resume 过；万一还挂着，这里再催一次（不会抛错，失败交给 catch）
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    try {
      SOUNDS[name](ctx.currentTime + 0.005);
      return true;
    } catch (err) {
      return false;
    }
  }

  function setEnabled(v) {
    enabled = !!v;
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function report() {
    return { enabled, state: ctx ? ctx.state : 'locked', counts: Object.assign({}, counts), voices: Object.keys(SOUNDS) };
  }

  // 首次用户手势时创建并恢复 AudioContext（捕获阶段，先于页面上的点击逻辑）
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
  }

  root.SCAudio = { play, unlock, setEnabled, isEnabled, report };
})(typeof self !== 'undefined' ? self : globalThis);
