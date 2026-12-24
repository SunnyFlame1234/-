/**
 * 浏览器里跑 Node 测试用的最小垫片：提供 require('node:test')、require('node:assert/strict')，
 * 以及 require('../src/xxx.js') → 浏览器全局变量（SCTiles 等）。
 * 只在 test/runner.html 里用，Node 下不会加载。不定义全局 module，免得规则模块误以为在 Node 里。
 */
(function (root) {
  'use strict';
  const tests = [];

  class AssertionError extends Error {
    constructor(message) { super(message); this.name = 'AssertionError'; }
  }

  const show = v => {
    try { return JSON.stringify(v); } catch (e) { return String(v); }
  };
  const fail = (msg, fallback) => {
    if (msg instanceof Error) throw msg;
    throw new AssertionError(msg || fallback);
  };

  function deepEq(a, b) {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (a instanceof Set || a instanceof Map) {
      if (a.size !== b.size) return false;
      return deepEq([...a].sort(), [...b].sort());
    }
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEq(a[k], b[k]));
  }

  function matchesExpected(err, expected) {
    if (expected === undefined) return true;
    if (expected instanceof RegExp) return expected.test(String(err && err.message !== undefined ? err.message : err));
    if (typeof expected === 'function') {
      if (expected.prototype !== undefined && err instanceof expected) return true;
      if (Error.isPrototypeOf(expected) || expected === Error) return false;
      return expected(err) === true;
    }
    if (typeof expected === 'object') {
      return Object.keys(expected).every(k => (expected[k] instanceof RegExp ? expected[k].test(err[k]) : deepEq(err[k], expected[k])));
    }
    return false;
  }

  const assert = {
    AssertionError,
    ok(v, msg) { if (!v) fail(msg, `期望为真，实际 ${show(v)}`); },
    equal(a, b, msg) { if (!Object.is(a, b)) fail(msg, `期望 ${show(b)}，实际 ${show(a)}`); },
    notEqual(a, b, msg) { if (Object.is(a, b)) fail(msg, `不应等于 ${show(b)}`); },
    deepEqual(a, b, msg) { if (!deepEq(a, b)) fail(msg, `期望 ${show(b)}，实际 ${show(a)}`); },
    notDeepEqual(a, b, msg) { if (deepEq(a, b)) fail(msg, `不应等于 ${show(b)}`); },
    match(s, re, msg) { if (!re.test(s)) fail(msg, `${show(s)} 不匹配 ${re}`); },
    throws(fn, expected, msg) {
      if (typeof expected === 'string') { msg = expected; expected = undefined; }
      try { fn(); } catch (err) {
        if (!matchesExpected(err, expected)) fail(msg, `抛出的错误不符合预期：${err && err.message}`);
        return;
      }
      fail(msg, '期望抛出错误，实际没有');
    },
  };
  assert.strictEqual = assert.equal;
  assert.deepStrictEqual = assert.deepEqual;

  function test(name, opts, fn) {
    if (typeof opts === 'function') fn = opts;
    tests.push({ name, fn });
  }

  const MODULES = {
    'tiles.js': 'SCTiles', 'winCheck.js': 'SCWinCheck', 'scoring.js': 'SCScoring', 'fourJoker.js': 'SCFourJoker',
    'wall.js': 'SCWall', 'game.js': 'SCGame', 'ai.js': 'SCAI', 'trainer.js': 'SCTrainer',
  };

  root.require = function (name) {
    if (name === 'node:test') return test;
    if (name === 'node:assert/strict' || name === 'node:assert') return assert;
    const file = name.split('/').pop();
    if (MODULES[file] && root[MODULES[file]]) return root[MODULES[file]];
    throw new Error(`浏览器测试不支持 require('${name}')`);
  };

  /** 依次运行已登记的测试，返回 [{name, ok, ms, error}]。 */
  root.SCTestShim = {
    async run() {
      const results = [];
      for (const t of tests) {
        const start = performance.now();
        try {
          await t.fn();
          results.push({ name: t.name, ok: true, ms: performance.now() - start });
        } catch (err) {
          results.push({ name: t.name, ok: false, ms: performance.now() - start, error: String(err && (err.stack || err.message) || err) });
        }
      }
      return results;
    },
  };
})(typeof self !== 'undefined' ? self : globalThis);
