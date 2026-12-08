import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    AIService,
    isLlmEngineSupported,
    MODEL_LOAD_TIMEOUT_MS,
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
    if (originalSuspending) WebAssembly.Suspending = originalSuspending
    else delete WebAssembly.Suspending
    WebAssembly.Memory = originalMemory
    localStorage.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('isLlmEngineSupported', () => {
    it('缺 JSPI 或 Memory64 → 不支援（iPhone Safari 情境）', () => {
        setEngineSupport(false)
        expect(isLlmEngineSupported()).toBe(false)
    })

    it('JSPI 與 Memory64 都有 → 支援', () => {
        setEngineSupport(true)
        expect(isLlmEngineSupported()).toBe(true)
    })
})

describe('AIService：不支援時不再卡在 100%', () => {
    it('downloadModel 在下載前就以 unsupported 失敗，不建立引擎', async () => {
        setEngineSupport(false)
        const ai = new AIService({})
        const createSpy = vi.spyOn(ai, '_createWllama')
        await expect(ai.downloadModel('q4_0', () => {})).rejects.toMatchObject({
            code: 'unsupported',
        })
        expect(createSpy).not.toHaveBeenCalled()
    })

    it('initModel 立即失敗（讓 parseRecord 降級為規則解析）', async () => {
        setEngineSupport(false)
        localStorage.setItem('ai_model_downloaded_q4_0', 'true')
        const ai = new AIService({})
        const createSpy = vi.spyOn(ai, '_createWllama')
        await expect(ai.initModel()).rejects.toThrow('不支援')
        expect(createSpy).not.toHaveBeenCalled()
    })
})

describe('AIService：下載到 100% 後的載入逾時看門狗', () => {
    it('Worker 卡住（Promise 永不結束）→ 逾時後以 load_timeout 失敗並丟棄實例', async () => {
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
