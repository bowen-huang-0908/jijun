import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    AiQuickBar,
    buildAiAddHash,
    shouldShowAiBar,
} from '../../src/js/aiQuickBar.js'

describe('shouldShowAiBar', () => {
    it('只在 AI 開啟時的首頁／明細顯示', () => {
        expect(shouldShowAiBar('home', true)).toBe(true)
        expect(shouldShowAiBar('records', true)).toBe(true)
        expect(shouldShowAiBar('add', true)).toBe(false)
        expect(shouldShowAiBar('settings', true)).toBe(false)
        expect(shouldShowAiBar('home', false)).toBe(false)
    })
})

describe('buildAiAddHash', () => {
    it('去除空白並編碼', () => {
        expect(buildAiAddHash('  午餐 150，咖啡 80 ')).toBe(
            `#add?ai=${encodeURIComponent('午餐 150，咖啡 80')}`
        )
        expect(new URLSearchParams(buildAiAddHash('a&b=1').split('?')[1]).get('ai')).toBe('a&b=1')
    })
    it('空白回傳空字串', () => {
        expect(buildAiAddHash('   ')).toBe('')
        expect(buildAiAddHash(null)).toBe('')
    })
})

describe('AiQuickBar', () => {
    let bar
    afterEach(() => {
        bar?.destroy()
        bar = null
        document.body.innerHTML = ''
        document.body.className = ''
    })

    function setup({ aiEnabled = true } = {}) {
        const navigate = vi.fn()
        bar = new AiQuickBar({
            isAiEnabled: () => aiEnabled,
            navigate,
        })
        bar.mount()
        return { navigate, el: bar.el, input: bar.input, send: bar.sendBtn }
    }

    it('依頁面切換顯示並標記 body', () => {
        const { el } = setup()
        bar.update('home')
        expect(el.hidden).toBe(false)
        expect(document.body.classList.contains('has-ai-bar')).toBe(true)
        bar.update('stats')
        expect(el.hidden).toBe(true)
        expect(document.body.classList.contains('has-ai-bar')).toBe(false)
    })

    it('不含麥克風按鈕（改用系統鍵盤聽寫）', () => {
        const { el } = setup()
        expect(el.querySelector('.fa-microphone')).toBeNull()
    })

    it('AI 關閉時首頁也不顯示', () => {
        const { el } = setup({ aiEnabled: false })
        bar.update('home')
        expect(el.hidden).toBe(true)
    })

    it('有文字才能送出；送出前往新增頁並清空', () => {
        const { navigate, input, send, el } = setup()
        expect(send.disabled).toBe(true)
        input.value = '午餐 150'
        input.dispatchEvent(new Event('input'))
        expect(send.disabled).toBe(false)
        el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))
        expect(navigate).toHaveBeenCalledWith(`#add?ai=${encodeURIComponent('午餐 150')}`)
        expect(input.value).toBe('')
        expect(send.disabled).toBe(true)
    })

    it('空白送出不動作', () => {
        const { navigate } = setup()
        bar.input.value = '   '
        bar.submit()
        expect(navigate).not.toHaveBeenCalled()
    })


})
