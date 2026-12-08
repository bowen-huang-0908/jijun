import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    attachFloatingInputBar,
    computeRowShift,
    isKeyboardOpen,
} from '../../src/js/floatingInputBar.js'

describe('isKeyboardOpen', () => {
    it('可見區域明顯變矮才算鍵盤開啟', () => {
        expect(isKeyboardOpen({ height: 900 }, 932)).toBe(false)
        expect(isKeyboardOpen({ height: 560 }, 932)).toBe(true)
        expect(isKeyboardOpen(null, 932)).toBe(false)
    })
})

describe('computeRowShift', () => {
    it('把項目列移到可見區域底部、離鍵盤 8px', () => {
        // 列原本在 y=700（高 60），可見區域 0~560 → 目標 top = 560-60-8 = 492
        expect(computeRowShift({ offsetTop: 0, height: 560 }, 700, 60)).toBe(-208)
    })
    it('iOS 捲動了可見區域（offsetTop>0）時一併計入', () => {
        expect(computeRowShift({ offsetTop: 300, height: 560 }, 700, 60)).toBe(92)
    })
})

describe('attachFloatingInputBar', () => {
    let cleanup
    afterEach(() => {
        cleanup?.()
        document.body.innerHTML = ''
        document.body.className = ''
        vi.restoreAllMocks()
    })

    function setup({ innerWidth = 430, innerHeight = 932 } = {}) {
        Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true })
        Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true })
        document.body.innerHTML = `
            <div id="wrapper"><div id="row"><input id="note"></div></div>
            <input id="other">`
        const wrapper = document.getElementById('wrapper')
        const row = document.getElementById('row')
        const input = document.getElementById('note')
        const listeners = {}
        const vv = {
            height: innerHeight,
            offsetTop: 0,
            addEventListener: (t, fn) => (listeners[t] = fn),
            removeEventListener: vi.fn(),
        }
        // 項目列原位：y=760、高 60
        row.getBoundingClientRect = () => ({ top: 760, height: 60 })
        cleanup = attachFloatingInputBar({ wrapper, row, input, viewport: vv })
        const openKeyboard = (height = 560, offsetTop = 0) => {
            vv.height = height
            vv.offsetTop = offsetTop
            listeners.resize()
        }
        const closeKeyboard = () => {
            vv.height = innerHeight
            vv.offsetTop = 0
            listeners.resize()
        }
        return { wrapper, row, input, vv, listeners, openKeyboard, closeKeyboard }
    }

    it('聚焦項目並開啟鍵盤：頁面抵銷 iOS 捲動、項目列貼到鍵盤上方、標記打字狀態', () => {
        const { wrapper, row, input, openKeyboard } = setup()
        input.focus()
        openKeyboard(560, 300)
        expect(wrapper.style.transform).toBe('translateY(300px)')
        // 目標 top = 300 + 560 - 60 - 8 = 792 → 792 - 760 = 32
        expect(row.style.transform).toBe('translateY(32px)')
        expect(wrapper.classList.contains('is-typing-item')).toBe(true)
        expect(document.body.classList.contains('is-typing-item')).toBe(true)
    })

    it('iOS：window.innerHeight 跟著鍵盤變矮時仍能偵測（以鍵盤出現前的高度為基準）', () => {
        const { wrapper, row, input, openKeyboard } = setup()
        input.focus()
        Object.defineProperty(window, 'innerHeight', { value: 560, configurable: true })
        openKeyboard(560, 300)
        expect(wrapper.classList.contains('is-typing-item')).toBe(true)
        expect(row.style.transform).toBe('translateY(32px)')
    })

    it('iOS 沒有捲動（offsetTop=0）時頁面不位移', () => {
        const { wrapper, input, openKeyboard } = setup()
        input.focus()
        openKeyboard(560, 0)
        expect(wrapper.style.transform).toBe('')
    })

    it('鍵盤收起 → 全部還原', () => {
        const { wrapper, row, input, openKeyboard, closeKeyboard } = setup()
        input.focus()
        openKeyboard(560, 300)
        closeKeyboard()
        expect(wrapper.style.transform).toBe('')
        expect(row.style.transform).toBe('')
        expect(wrapper.classList.contains('is-typing-item')).toBe(false)
        expect(document.body.classList.contains('is-typing-item')).toBe(false)
    })

    it('離開項目欄（blur）→ 還原', () => {
        const { wrapper, input, openKeyboard } = setup()
        input.focus()
        openKeyboard()
        input.blur()
        expect(wrapper.classList.contains('is-typing-item')).toBe(false)
    })

    it('鍵盤是別的輸入框叫出來的 → 不動作', () => {
        const { wrapper, openKeyboard } = setup()
        document.getElementById('other').focus()
        openKeyboard()
        expect(wrapper.classList.contains('is-typing-item')).toBe(false)
    })

    it('寬螢幕（平板／桌機版面）→ 不動作', () => {
        const { wrapper, input, openKeyboard } = setup({ innerWidth: 1024 })
        input.focus()
        openKeyboard()
        expect(wrapper.classList.contains('is-typing-item')).toBe(false)
    })

    it('不傳 wrapper（底部 AI 記帳列）：只移動輸入列', () => {
        Object.defineProperty(window, 'innerWidth', { value: 430, configurable: true })
        Object.defineProperty(window, 'innerHeight', { value: 932, configurable: true })
        document.body.innerHTML = '<div id="bar"><input id="q"></div>'
        const row = document.getElementById('bar')
        const input = document.getElementById('q')
        row.getBoundingClientRect = () => ({ top: 760, height: 60 })
        const listeners = {}
        const vv = {
            height: 560,
            offsetTop: 300,
            addEventListener: (t, fn) => (listeners[t] = fn),
            removeEventListener: vi.fn(),
        }
        cleanup = attachFloatingInputBar({ row, input, viewport: vv })
        input.focus()
        listeners.resize()
        expect(row.style.transform).toBe('translateY(32px)')
        expect(document.body.classList.contains('is-typing-item')).toBe(true)
    })

    it('清除後移除監聽並還原', () => {
        const { wrapper, input, vv, openKeyboard } = setup()
        input.focus()
        openKeyboard()
        cleanup()
        cleanup = null
        expect(wrapper.classList.contains('is-typing-item')).toBe(false)
        expect(vv.removeEventListener).toHaveBeenCalledTimes(2)
    })
})
