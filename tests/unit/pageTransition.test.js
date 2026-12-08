import { describe, it, expect, vi } from 'vitest'
import { getTransitionType, playPageEnter } from '../../src/js/pageTransition.js'

describe('getTransitionType', () => {
    it('首次載入或同頁：不播放', () => {
        expect(getTransitionType(null, 'home')).toBe('none')
        expect(getTransitionType('home', 'home')).toBe('none')
    })

    it('分頁之間：淡入', () => {
        expect(getTransitionType('home', 'stats')).toBe('fade')
        expect(getTransitionType('settings', 'home')).toBe('fade')
    })

    it('分頁 → 子頁：push；子頁 → 分頁：pop', () => {
        expect(getTransitionType('settings', 'accounts')).toBe('push')
        expect(getTransitionType('accounts', 'settings')).toBe('pop')
        expect(getTransitionType('preferences', 'accounts')).toBe('push')
    })

    it('含 fixed 元素的新增頁與明細頁一律只淡入', () => {
        expect(getTransitionType('home', 'add')).toBe('fade')
        expect(getTransitionType('accounts', 'records')).toBe('fade')
        expect(getTransitionType('add', 'home')).toBe('fade')
        expect(getTransitionType('records', 'home')).toBe('fade')
    })
})

describe('playPageEnter', () => {
    it('加上對應 class，animationend 後移除', () => {
        const el = document.createElement('div')
        playPageEnter(el, 'push')
        expect(el.classList.contains('page-enter-push')).toBe(true)
        el.dispatchEvent(new Event('animationend'))
        expect(el.classList.contains('page-enter-push')).toBe(false)
    })

    it('沒有 animationend 時也會在逾時後移除', () => {
        vi.useFakeTimers()
        const el = document.createElement('div')
        playPageEnter(el, 'fade')
        vi.advanceTimersByTime(700)
        expect(el.classList.contains('page-enter-fade')).toBe(false)
        vi.useRealTimers()
    })

    it('none 或沒有元素時什麼都不做', () => {
        const el = document.createElement('div')
        playPageEnter(el, 'none')
        expect(el.className).toBe('')
        expect(() => playPageEnter(null, 'fade')).not.toThrow()
    })
})
