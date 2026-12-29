import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildEnginePrewarmUrls,
  prewarmWasmEngine,
  prewarmWorkerBundle,
  scheduleEnginePrewarm,
  resetEnginePrewarmForTests,
} from '../enginePrewarm.js';
import { getGlueUrlCandidates, loadWasmEngine } from '../wasmEngineLoader.js';

const RESPONSE = { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };

function createWasmStub({ compileStreamingResult = Promise.resolve({}) } = {}) {
  return {
    compile: vi.fn(async () => {}),
    compileStreaming: vi.fn(() => compileStreamingResult),
  };
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pkgDir = resolve(root, 'engine', 'pkg');
const gluePath = resolve(pkgDir, 'mwi_combat_engine.js');
const wasmPath = resolve(pkgDir, 'mwi_combat_engine_bg.wasm');
const wasmPackageBuilt = existsSync(gluePath) && existsSync(wasmPath);

describe('wasmEngineLoader', () => {
  it('warns and returns null when the wasm package is unavailable', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const engine = await loadWasmEngine({ glueUrl: new URL('./missing-wasm-package.js', import.meta.url).href });
      expect(engine).toBeNull();
      // 失败原因必须落日志（此前静默导致 engine_unavailable 雪崩无从定位）。
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing-wasm-package.js'), expect.anything());
    } finally {
      warnSpy.mockRestore();
    }
  });

  it.runIf(wasmPackageBuilt)('loads the built wasm package and exposes the bridge probe', async () => {
    const engine = await loadWasmEngine({
      glueUrl: pathToFileURL(gluePath).href,
      // Node 无法 fetch file:// URL，直接注入 wasm 字节；浏览器端可用默认路径。
      moduleOrPath: await readFile(wasmPath),
    });
    expect(engine).not.toBeNull();
    expect(engine.bridge_probe(2, 3)).toContain('2+3=5');
  });
});

// 预热必须命中 worker 的首选 URL，否则无法复用浏览器缓存。
describe('buildEnginePrewarmUrls', () => {
  it.each([
    {
      dev: true,
      page: 'http://localhost:5173/src/services/enginePrewarm.js',
      worker: 'http://localhost:5173/src/services/wasmEngineLoader.js',
      base: 'http://localhost:5173/',
      fallback: 'http://localhost:5173/src/',
    },
    {
      dev: false,
      page: 'https://user.github.io/mwisim/assets/index-B123.js',
      worker: 'https://user.github.io/mwisim/assets/worker-abc123.js',
      base: 'https://user.github.io/mwisim/',
      fallback: 'https://user.github.io/',
    },
  ])('prewarms the preferred worker URL under $base', ({ dev, page, worker, base, fallback }) => {
    const urls = buildEnginePrewarmUrls({ moduleUrl: page, dev });
    expect(urls.glueUrl).toBe(base + 'engine/pkg/mwi_combat_engine.js');
    expect(urls.wasmUrl).toBe(base + 'engine/pkg/mwi_combat_engine_bg.wasm');
    expect(getGlueUrlCandidates({ dev, moduleUrl: worker })).toEqual([
      urls.glueUrl,
      fallback + 'engine/pkg/mwi_combat_engine.js',
    ]);
  });
});

describe('prewarmWasmEngine', () => {
  const URLS = buildEnginePrewarmUrls({ moduleUrl: 'https://a.com/assets/enginePrewarm.js', dev: false });

  it('compileStreaming 成功：ok=true、wasmCompiled=true、glueFetched=true', async () => {
    const fetchImpl = vi.fn(async () => RESPONSE);
    const wasm = createWasmStub();
    const result = await prewarmWasmEngine({ fetchImpl, wasm, urls: URLS });
    expect(result).toEqual({ ok: true, glueFetched: true, wasmCompiled: true, reason: '' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(wasm.compileStreaming).toHaveBeenCalledTimes(1);
    expect(wasm.compile).not.toHaveBeenCalled();
  });

  it('compileStreaming 失败时用非流式 compile 兜底（第二次 fetch 命中 HTTP 缓存）', async () => {
    const fetchImpl = vi.fn(async () => RESPONSE);
    const wasm = createWasmStub({ compileStreamingResult: Promise.reject(new TypeError('mime')) });
    const result = await prewarmWasmEngine({ fetchImpl, wasm, urls: URLS });
    expect(result.ok).toBe(true);
    expect(wasm.compile).toHaveBeenCalledTimes(1);
  });

  it('compileStreaming 缺失时直接走 compile 分支', async () => {
    const fetchImpl = vi.fn(async () => RESPONSE);
    const wasm = { compile: vi.fn(async () => {}) };
    const result = await prewarmWasmEngine({ fetchImpl, wasm, urls: URLS });
    expect(result.ok).toBe(true);
    expect(wasm.compile).toHaveBeenCalledTimes(1);
  });

  it('wasm HTTP 失败：ok=false 且 reason 带 http 状态', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }));
    const result = await prewarmWasmEngine({ fetchImpl, wasm: createWasmStub(), urls: URLS });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('wasm_http_404');
  });

  it('glue 拉取失败不阻塞 wasm 预热', async () => {
    const fetchImpl = vi.fn(async (url) => (url.endsWith('.wasm') ? RESPONSE : Promise.reject(new Error('glue down'))));
    const result = await prewarmWasmEngine({ fetchImpl, wasm: createWasmStub(), urls: URLS });
    expect(result).toEqual({ ok: true, glueFetched: false, wasmCompiled: true, reason: '' });
  });

  it('缺 fetch/WebAssembly 时静默返回 unsupported', async () => {
    // 显式传 null（而非 undefined，undefined 会触发解构默认值拿到 Node 自带实现）。
    const result = await prewarmWasmEngine({ fetchImpl: null, wasm: null, urls: {} });
    expect(result).toEqual({ ok: false, glueFetched: false, wasmCompiled: false, reason: 'unsupported' });
  });

  it('wasm 编译抛错时返回带原因的对象而非抛出', async () => {
    const fetchImpl = vi.fn(async () => RESPONSE);
    const wasm = {
      compile: vi.fn(async () => {
        throw new Error('x');
      }),
      compileStreaming: vi.fn(() => Promise.reject(new RangeError('bad module'))),
    };
    const result = await prewarmWasmEngine({ fetchImpl, wasm, urls: URLS });
    expect(result.ok).toBe(false);
    // compileStreaming 的 RangeError 被捕获后走 compile 兜底，最终记录的是 compile 的错误。
    expect(result.reason).toBe('wasm_Error');
  });
});

describe('prewarmWorkerBundle', () => {
  function createHandshakeWorker() {
    const worker = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((message) => {
        if (message?.type === 'prewarm_ping') {
          queueMicrotask(() => worker.onmessage?.({ data: { type: 'prewarm_pong' } }));
        }
      }),
      terminate: vi.fn(),
    };
    return worker;
  }

  it('pong 握手成功：ok=true 并 terminate', async () => {
    const worker = createHandshakeWorker();
    const result = await prewarmWorkerBundle({ createWorker: () => worker, timeoutMs: 1000 });
    expect(result).toEqual({ ok: true, reason: 'pong' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('worker error：ok=false 且仍 terminate', async () => {
    const worker = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn(() => queueMicrotask(() => worker.onerror?.(new Error('boom')))),
      terminate: vi.fn(),
    };
    const result = await prewarmWorkerBundle({ createWorker: () => worker, timeoutMs: 1000 });
    expect(result).toEqual({ ok: false, reason: 'worker_error' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('超时：ok=false 且仍 terminate', async () => {
    vi.useFakeTimers();
    try {
      const worker = { onmessage: null, onerror: null, postMessage: vi.fn(), terminate: vi.fn() };
      const pending = prewarmWorkerBundle({ createWorker: () => worker, timeoutMs: 50 });
      await vi.advanceTimersByTimeAsync(51);
      const result = await pending;
      expect(result).toEqual({ ok: false, reason: 'timeout' });
      expect(worker.terminate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('createWorker 缺失时返回 unsupported', async () => {
    // 显式传 null：undefined 会触发解构默认值拿到真实工厂函数。
    const result = await prewarmWorkerBundle({ createWorker: null, timeoutMs: 10 });
    expect(result).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('createWorker 抛错时返回 worker_spawn_failed', async () => {
    const result = await prewarmWorkerBundle({
      createWorker: () => {
        throw new Error('no worker');
      },
      timeoutMs: 10,
    });
    expect(result).toEqual({ ok: false, reason: 'worker_spawn_failed' });
  });
});

describe('scheduleEnginePrewarm', () => {
  beforeEach(() => {
    resetEnginePrewarmForTests();
  });

  afterEach(() => {
    resetEnginePrewarmForTests();
  });

  function createOptions(overrides = {}) {
    return {
      fetchImpl: vi.fn(async () => RESPONSE),
      wasm: createWasmStub(),
      createWorker: vi.fn(() => {
        throw new Error('no worker');
      }),
      requestIdleCallback: vi.fn((cb) => cb()),
      document: { readyState: 'complete' },
      window: undefined,
      ...overrides,
    };
  }

  it('document complete 时直接调度 idle 回调并触发两路预热', async () => {
    const options = createOptions();
    expect(scheduleEnginePrewarm(options)).toBe(true);
    expect(options.requestIdleCallback).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(options.fetchImpl).toHaveBeenCalled());
    expect(options.createWorker).toHaveBeenCalled();
  });

  it('window 未加载完成时挂 load 监听（不与首屏资源竞争带宽）', () => {
    const listeners = [];
    const fakeWindow = { addEventListener: vi.fn((_, handler) => listeners.push(handler)) };
    const options = createOptions({ document: { readyState: 'loading' }, window: fakeWindow });
    expect(scheduleEnginePrewarm(options)).toBe(true);
    expect(options.requestIdleCallback).not.toHaveBeenCalled();
    expect(fakeWindow.addEventListener).toHaveBeenCalledWith('load', expect.any(Function), { once: true });
    listeners[0]();
    expect(options.requestIdleCallback).toHaveBeenCalledTimes(1);
  });

  it('幂等：第二次调用直接返回 false，不重复预热', () => {
    const options = createOptions();
    expect(scheduleEnginePrewarm(options)).toBe(true);
    expect(scheduleEnginePrewarm(options)).toBe(false);
    expect(options.requestIdleCallback).toHaveBeenCalledTimes(1);
  });

  it('无 requestIdleCallback 时退化为 setTimeout 调度', () => {
    vi.useFakeTimers();
    try {
      const options = createOptions({ requestIdleCallback: undefined });
      expect(scheduleEnginePrewarm(options)).toBe(true);
      expect(options.fetchImpl).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1600);
      expect(options.fetchImpl).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
