import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import {
    computeKeyboardInset,
    fitToVisualViewport,
    handoffKeyboard,
    installAddKeyboardPrimer,
    isNewRecordHref,
    keepFocusWhileTapping,
    primeKeyboard,
} from '../../src/js/keyboardAssist.js'

function setCoarsePointer(coarse) {
    window.matchMedia = vi.fn(q => ({ matches: coarse && q.includes('coarse') }))
}

afterEach(() => {
    document.body.innerHTML = ''
    window.location.hash = ''
    vi.restoreAllMocks()
})

describe('isNewRecordHref', () => {
    it.each([
        ['#add', true],
        ['#add?category=food', true],
        ['#add?id=3', false],
        ['#add?type=expense&id=3', false],
        ['#address', false],
        ['#records', false],
        [null, false],
    ])('%s → %s', (href, expected) => {
        expect(isNewRecordHref(href)).toBe(expected)
    })
})

describe('primeKeyboard / handoffKeyboard', () => {
    it('觸控裝置：先 focus 隱藏輸入框（16px 避免 iOS 放大），再把焦點交給項目欄', () => {
        setCoarsePointer(true)
        expect(primeKeyboard()).toBe(true)
        const proxy = document.activeElement
        expect(proxy.classList.contains('keyboard-primer')).toBe(true)
        expect(proxy.style.fontSize).toBe('16px')

        const note = document.createElement('input')
        document.body.appendChild(note)
        expect(handoffKeyboard(note)).toBe(true)
        expect(document.activeElement).toBe(note)
    })

    it('桌機（非觸控）不叫鍵盤', () => {
        setCoarsePointer(false)
        expect(primeKeyboard()).toBe(false)
    })
})

describe('installAddKeyboardPrimer', () => {
    beforeEach(() => setCoarsePointer(true))

    it('點新增連結時（尚未在新增頁）同步叫出鍵盤；點編輯連結或已在新增頁則不叫', () => {
        installAddKeyboardPrimer()
        document.body.innerHTML = `
            <a id="new" href="#add"><i id="icon"></i></a>
            <a id="edit" href="#add?id=3">edit</a>`
        // 阻止 jsdom 真的導航
        document.addEventListener('click', e => e.preventDefault())

        document.getElementById('edit').click()
        expect(document.activeElement?.classList.contains('keyboard-primer')).toBeFalsy()

        document.getElementById('icon').click() // 點到連結內的圖示也算
        expect(document.activeElement.classList.contains('keyboard-primer')).toBe(true)

        document.activeElement.blur()
        window.location.hash = '#add'
        document.getElementById('new').click()
        expect(document.activeElement?.classList.contains('keyboard-primer')).toBeFalsy()
    })
})

describe('computeKeyboardInset', () => {
    it('鍵盤收起（差距小於門檻）→ null', () => {
        expect(computeKeyboardInset({ height: 900, offsetTop: 0 }, 932)).toBeNull()
    })

    it('鍵盤開啟 → 頂端跟隨捲動位移、底部讓出鍵盤高度', () => {
        expect(computeKeyboardInset({ height: 560, offsetTop: 0 }, 932)).toEqual({ top: 0, bottom: 372 })
        // iOS 聚焦時可能把版面往上捲（offsetTop > 0）
        expect(computeKeyboardInset({ height: 560, offsetTop: 40 }, 932)).toEqual({ top: 40, bottom: 332 })
    })
})

describe('fitToVisualViewport', () => {
    it('鍵盤開啟時套用 top/bottom，收起與清除時還原', () => {
        const listeners = {}
        const vv = {
            height: 932,
            offsetTop: 0,
            addEventListener: (t, fn) => (listeners[t] = fn),
            removeEventListener: vi.fn(),
        }
        Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
        Object.defineProperty(window, 'innerHeight', { value: 932, configurable: true })
        const el = document.createElement('div')

        const cleanup = fitToVisualViewport(el)
        expect(el.style.bottom).toBe('')

        vv.height = 560
        listeners.resize()
        expect(el.style.top).toBe('0px')
        expect(el.style.bottom).toBe('372px')
        expect(el.classList.contains('is-keyboard-open')).toBe(true)

        vv.height = 932
        listeners.resize()
        expect(el.style.bottom).toBe('')

        vv.height = 560
        listeners.resize()
        cleanup()
        expect(el.style.bottom).toBe('')
        expect(vv.removeEventListener).toHaveBeenCalledTimes(2)
    })
})

describe('keepFocusWhileTapping', () => {
    function setup() {
        document.body.innerHTML = `
            <input id="note">
            <div id="grid"><button class="keypad-btn" data-key="5"><span id="label">5</span></button></div>`
        const note = document.getElementById('note')
        const grid = document.getElementById('grid')
        const btn = grid.querySelector('.keypad-btn')
        const onPress = vi.fn()
        const cleanup = keepFocusWhileTapping(grid, note, onPress)
        return { note, grid, btn, onPress, cleanup }
    }

    function touch(type, target, point = { clientX: 1, clientY: 1 }) {
        const ev = new Event(type, { bubbles: true, cancelable: true })
        ev.changedTouches = [point]
        target.dispatchEvent(ev)
        return ev
    }

    it('項目欄有焦點：攔下 touchstart（保留焦點）、在 touchend 觸發按鍵', () => {
        const { note, btn, onPress } = setup()
        note.focus()
        document.elementFromPoint = () => document.getElementById('label')

        const start = touch('touchstart', document.getElementById('label'))
        expect(start.defaultPrevented).toBe(true)
        expect(btn.classList.contains('is-pressed')).toBe(true)

        touch('touchend', btn)
        expect(onPress).toHaveBeenCalledWith(btn)
        expect(btn.classList.contains('is-pressed')).toBe(false)
        expect(document.activeElement).toBe(note)
    })

    it('手指滑出按鍵才放開 → 不觸發', () => {
        const { note, btn, onPress } = setup()
        note.focus()
        document.elementFromPoint = () => document.body
        touch('touchstart', btn)
        touch('touchend', btn)
        expect(onPress).not.toHaveBeenCalled()
    })

    it('項目欄沒有焦點：不攔截（交給原本的 click）', () => {
        const { btn, onPress } = setup()
        const start = touch('touchstart', btn)
        expect(start.defaultPrevented).toBe(false)
        touch('touchend', btn)
        expect(onPress).not.toHaveBeenCalled()
    })

    it('滑鼠：項目欄有焦點時 mousedown 被攔下以保留焦點', () => {
        const { note, btn } = setup()
        note.focus()
        const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
        btn.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(true)
    })

    it('清除後不再攔截', () => {
        const { note, btn, cleanup } = setup()
        cleanup()
        note.focus()
        expect(touch('touchstart', btn).defaultPrevented).toBe(false)
    })
})
