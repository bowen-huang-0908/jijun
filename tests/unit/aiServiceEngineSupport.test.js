import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    AIService,
    getLlmEngineMode,
    isLlmEngineSupported,
    MODEL_LOAD_TIMEOUT_MS,
    COMPAT_LOAD_TIMEOUT_MS,
    COMPAT_CACHE_NAME,
    COMPAT_WORKER_URL,
    COMPAT_WASM_URL,
    ENGINE_FORCE_COMPAT_KEY,
} from '../../src/js/aiService.js'

const originalSuspending = WebAssembly.Suspending
const originalMemory = WebAssembly.Memory

function setEngineSupport(supported) {
    if (supported) {
        WebAssembly.Suspending = function Suspending() {}
        WebAssembly.Memory = function Memory() {}
    } else {
        delete WebAssembly.Suspending
        WebAssembly.Memory = function Memory(desc) {
            if (desc?.address === 'i64') throw new TypeError('memory64 unsupported')
        }
    }
}

afterEach(() => {
    vi.unstubAllGlobals()
    if (originalSuspending) WebAssembly.Suspending = originalSuspending
    else delete WebAssembly.Suspending
    WebAssembly.Memory = originalMemory
    localStorage.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('getLlmEngineMode / isLlmEngineSupported', () => {
    it('缺 JSPI 或 Memory64 → compat（iPhone Safari 情境），仍視為支援', () => {
        setEngineSupport(false)
        expect(getLlmEngineMode()).toBe('compat')
        expect(isLlmEngineSupported()).toBe(true)
    })

    it('JSPI 與 Memory64 都有 → native', () => {
        setEngineSupport(true)
        expect(getLlmEngineMode()).toBe('native')
    })

    it('有 JSPI 但缺 Memory64 → compat', () => {
        setEngineSupport(false)
        WebAssembly.Suspending = function Suspending() {}
        expect(getLlmEngineMode()).toBe('compat')
    })

    it('沒有 WebAssembly → unsupported', () => {
        vi.stubGlobal('WebAssembly', undefined)
        expect(getLlmEngineMode()).toBe('unsupported')
        expect(isLlmEngineSupported()).toBe(false)
    })
})

describe('AIService：沒有 WebAssembly 時不再卡在 100%', () => {
    it('downloadModel 在下載前就以 unsupported 失敗，不建立引擎', async () => {
        vi.stubGlobal('WebAssembly', undefined)
        const ai = new AIService({})
        const createSpy = vi.spyOn(ai, '_createWllama')
        await expect(ai.downloadModel('q4_0', () => {})).rejects.toMatchObject({
            code: 'unsupported',
        })
        expect(createSpy).not.toHaveBeenCalled()
    })

    it('initModel 立即失敗（讓 parseRecord 降級為規則解析）', async () => {
        vi.stubGlobal('WebAssembly', undefined)
        localStorage.setItem('ai_model_downloaded_q4_0', 'true')
        const ai = new AIService({})
        const createSpy = vi.spyOn(ai, '_createWllama')
        await expect(ai.initModel()).rejects.toThrow('不支援')
        expect(createSpy).not.toHaveBeenCalled()
    })
})

/** 最小 Cache Storage 替身 */
function makeCaches(initial = {}) {
    const buckets = new Map(
        Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))])
    )
    return {
        buckets,
        open: vi.fn(async name => {
            if (!buckets.has(name)) buckets.set(name, new Map())
            const b = buckets.get(name)
            return {
                match: vi.fn(async url => b.get(url)?.clone()),
                put: vi.fn(async (url, res) => {
                    b.set(url, res)
                }),
            }
        }),
        keys: vi.fn(async () => [...buckets.keys()]),
        delete: vi.fn(async name => buckets.delete(name)),
    }
}

describe('AIService：相容版引擎（缺 JSPI / Memory64）', () => {
    function fakeEngine() {
        const instances = []
        class FakeWllama {
            constructor() {
                this.setCompat = vi.fn()
                instances.push(this)
            }
        }
        return { FakeWllama, instances }
    }

    it('首次：以 no-store 取本機檔、寫入專屬快取、setCompat 收到 worker 程式碼與 wasm blob URL', async () => {
        setEngineSupport(false)
        const cachesMock = makeCaches({ 'wllama-compat-v0.0.1': {} })
        vi.stubGlobal('caches', cachesMock)
        const fetchMock = vi.fn(async url =>
            url === COMPAT_WORKER_URL
                ? new Response('/* worker */', { status: 200 })
                : new Response(new Uint8Array([0, 97, 115, 109]), { status: 200 })
        )
        vi.stubGlobal('fetch', fetchMock)
        const createObjectURL = vi.fn(() => 'blob:compat-wasm')
        vi.stubGlobal('URL', Object.assign(function () {}, { createObjectURL }))

        const ai = new AIService({})
        const { FakeWllama, instances } = fakeEngine()
        vi.spyOn(ai, '_loadEngine').mockResolvedValue(FakeWllama)
        const stages = []
        await ai._createWllama(s => stages.push(s))

        expect(fetchMock).toHaveBeenCalledWith(COMPAT_WORKER_URL, { cache: 'no-store' })
        expect(fetchMock).toHaveBeenCalledWith(COMPAT_WASM_URL, { cache: 'no-store' })
        expect(instances[0].setCompat).toHaveBeenCalledWith(
            { worker: { code: '/* worker */' }, wasm: 'blob:compat-wasm' },
            'all'
        )
        const bucket = cachesMock.buckets.get(COMPAT_CACHE_NAME)
        expect([...bucket.keys()].sort()).toEqual([COMPAT_WASM_URL, COMPAT_WORKER_URL].sort())
        expect(cachesMock.buckets.has('wllama-compat-v0.0.1')).toBe(false) // 舊版清掉
        expect(stages).toContain('engine')
        expect(createObjectURL.mock.calls[0][0].type).toBe('application/wasm')
    })

    it('已快取：不連網、不顯示 engine 階段（可離線）', async () => {
        setEngineSupport(false)
        vi.stubGlobal(
            'caches',
            makeCaches({
                [COMPAT_CACHE_NAME]: {
                    [COMPAT_WORKER_URL]: new Response('/* cached worker */'),
                    [COMPAT_WASM_URL]: new Response(new Uint8Array([0, 97, 115, 109])),
                },
            })
        )
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        vi.stubGlobal('URL', Object.assign(function () {}, { createObjectURL: () => 'blob:x' }))

        const ai = new AIService({})
        const { FakeWllama, instances } = fakeEngine()
        vi.spyOn(ai, '_loadEngine').mockResolvedValue(FakeWllama)
        const stages = []
        await ai._createWllama(s => stages.push(s))

        expect(fetchMock).not.toHaveBeenCalled()
        expect(stages).toEqual([])
        expect(instances[0].setCompat.mock.calls[0][0].worker.code).toBe('/* cached worker */')
    })

    it('支援 JSPI + Memory64 → 關閉 compat，不抓相容版檔案', async () => {
        setEngineSupport(true)
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        const ai = new AIService({})
        const { FakeWllama, instances } = fakeEngine()
        vi.spyOn(ai, '_loadEngine').mockResolvedValue(FakeWllama)
        await ai._createWllama()
        expect(instances[0].setCompat).toHaveBeenCalledWith(null)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('相容版的載入看門狗較寬鬆', async () => {
        setEngineSupport(false)
        vi.useFakeTimers()
        const ai = new AIService({})
        ai._engineMode = 'compat'
        ai.wllama = {
            loadModelFromUrl: (url, { progressCallback }) => {
                progressCallback({ loaded: 100, total: 100 })
                return new Promise(() => {})
            },
        }
        let settled = false
        const p = ai._loadWithWatchdog('u').catch(e => {
            settled = e.code
        })
        await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS + 10)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(COMPAT_LOAD_TIMEOUT_MS)
        await p
        expect(settled).toBe('load_timeout')
    })
})

describe('AIService：下載到 100% 後的載入逾時看門狗', () => {
    it('Worker 卡住（Promise 永不結束）→ 逾時後以 load_timeout 失敗並丟棄實例', async () => {
        setEngineSupport(true)
        vi.useFakeTimers()
        const ai = new AIService({})
        const stages = []
        ai.wllama = {
            // 模擬：進度回報到 100% 後，載入永遠不完成
            loadModelFromUrl: (url, { progressCallback }) => {
                progressCallback({ loaded: 50, total: 100 })
                progressCallback({ loaded: 100, total: 100 })
                return new Promise(() => {})
            },
        }
        const p = ai._loadWithWatchdog('u', () => {}, s => stages.push(s))
        const assertion = expect(p).rejects.toMatchObject({ code: 'load_timeout' })
        await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS + 10)
        await assertion
        expect(stages).toEqual(['loading'])
        expect(ai.wllama).toBeNull()
    })

    it('下載中（未達 100%）不啟動逾時，正常完成即成功', async () => {
        vi.useFakeTimers()
        const ai = new AIService({})
        let finish
        ai.wllama = {
            loadModelFromUrl: (url, { progressCallback }) => {
                progressCallback({ loaded: 10, total: 100 })
                return new Promise(r => {
                    finish = r
                })
            },
        }
        const p = ai._loadWithWatchdog('u')
        await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS * 3)
        finish()
        await expect(p).resolves.toBeUndefined()
    })
})

describe('AIService：引擎錯誤立即失敗、主版失敗自動改用相容版', () => {
    it('Worker 錯誤事件（wllama 只記錄不拋出）→ 立即以 engine_error 失敗並終止 Worker', async () => {
        const ai = new AIService({})
        ai._engineMode = 'native'
        const terminate = vi.fn()
        ai.wllama = {
            proxy: { worker: { terminate } },
            loadModelFromUrl: () => {
                // 模擬 wllama 的 worker.onerror = logger.error
                queueMicrotask(() =>
                    ai._onEngineError([{ type: 'error', message: 'RangeError: Out of memory' }])
                )
                return new Promise(() => {})
            },
        }
        await expect(ai._loadWithWatchdog('u')).rejects.toMatchObject({
            code: 'engine_error',
            message: expect.stringContaining('Out of memory'),
        })
        expect(terminate).toHaveBeenCalled()
        expect(ai.wllama).toBeNull()
    })

    it('非 Worker 層級的 logger.error 不中斷載入', async () => {
        const ai = new AIService({})
        ai._engineMode = 'native'
        ai.wllama = {
            loadModelFromUrl: async () => {
                ai._onEngineError(['Cannot find waiting task with callbackId = 3'])
            },
        }
        await expect(ai._loadWithWatchdog('u')).resolves.toBeUndefined()
    })

    it('immediate（模型已在快取、不會有進度）→ 沒有進度也會逾時', async () => {
        vi.useFakeTimers()
        const ai = new AIService({})
        ai._engineMode = 'native'
        ai.wllama = { loadModelFromUrl: () => new Promise(() => {}) }
        const p = ai._loadWithWatchdog('u', undefined, undefined, { immediate: true })
        const assertion = expect(p).rejects.toMatchObject({ code: 'load_timeout' })
        await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS + 10)
        await assertion
    })

    it('immediate 但快取被清掉而重新下載：下載中有進度就重新計時，不誤判逾時', async () => {
        vi.useFakeTimers()
        const ai = new AIService({})
        ai._engineMode = 'native'
        let cb
        let finish
        ai.wllama = {
            loadModelFromUrl: (url, { progressCallback }) => {
                cb = progressCallback
                return new Promise(r => {
                    finish = r
                })
            },
        }
        let failed = false
        const p = ai._loadWithWatchdog('u', undefined, undefined, { immediate: true }).catch(() => {
            failed = true
        })
        for (let i = 1; i <= 5; i++) {
            await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS - 1000)
            cb({ loaded: i, total: 10 })
        }
        expect(failed).toBe(false)
        finish()
        await p
        expect(failed).toBe(false)
    })

    it('主版逾時 → 記住改用相容版、以相容版重試成功，並回報 fallback 階段', async () => {
        vi.useFakeTimers()
        setEngineSupport(true)
        const ai = new AIService({})
        const nativeTerminate = vi.fn()
        ai._engineMode = 'native'
        ai.wllama = {
            proxy: { worker: { terminate: nativeTerminate } },
            loadModelFromUrl: (url, { progressCallback }) => {
                progressCallback({ loaded: 100, total: 100 })
                return new Promise(() => {})
            },
        }
        const compatLoad = vi.fn().mockResolvedValue(undefined)
        const createSpy = vi.spyOn(ai, '_createWllama').mockImplementation(async (_s, mode) => {
            ai._engineMode = mode
            return { loadModelFromUrl: compatLoad }
        })
        const stages = []
        const p = ai._loadWithFallback('u', undefined, s => stages.push(s))
        await vi.advanceTimersByTimeAsync(MODEL_LOAD_TIMEOUT_MS + 10)
        await expect(p).resolves.toBeUndefined()

        expect(nativeTerminate).toHaveBeenCalled()
        expect(createSpy).toHaveBeenCalledWith(expect.any(Function), 'compat')
        expect(compatLoad).toHaveBeenCalledTimes(1)
        expect(localStorage.getItem(ENGINE_FORCE_COMPAT_KEY)).toBe('1')
        expect(stages).toEqual(['loading', 'fallback'])
        // 之後此裝置直接使用相容版
        expect(ai._resolveEngineMode()).toBe('compat')
    })

    it('相容版也失敗 → 錯誤訊息附上診斷（引擎、JSPI、Memory64）與主版的失敗原因', async () => {
        setEngineSupport(true)
        const ai = new AIService({})
        ai._engineMode = 'native'
        ai.wllama = {
            loadModelFromUrl: () => {
                queueMicrotask(() => ai._onEngineError([{ type: 'error', message: 'native boom' }]))
                return new Promise(() => {})
            },
        }
        vi.spyOn(ai, '_createWllama').mockImplementation(async (_s, mode) => {
            ai._engineMode = mode
            return {
                loadModelFromUrl: () => {
                    queueMicrotask(() => ai._onEngineError([{ type: 'error', message: 'compat boom' }]))
                    return new Promise(() => {})
                },
            }
        })
        const err = await ai._loadWithFallback('u').catch(e => e)
        expect(err.code).toBe('engine_error')
        expect(err.message).toContain('compat boom')
        expect(err.message).toContain('引擎：相容版')
        expect(err.message).toContain('JSPI：有')
        expect(err.message).toContain('native boom')
    })

    it('相容版本身失敗 → 不再重試，附上診斷', async () => {
        setEngineSupport(false)
        const ai = new AIService({})
        ai._engineMode = 'compat'
        ai.wllama = {
            loadModelFromUrl: () => {
                queueMicrotask(() => ai._onEngineError([{ type: 'error', message: 'boom' }]))
                return new Promise(() => {})
            },
        }
        const createSpy = vi.spyOn(ai, '_createWllama')
        const err = await ai._loadWithFallback('u').catch(e => e)
        expect(createSpy).not.toHaveBeenCalled()
        expect(err.message).toContain('引擎：相容版')
        expect(err.message).toContain('JSPI：無')
    })
})
