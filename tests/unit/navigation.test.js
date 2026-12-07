import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { navigateTo } from '../../src/js/navigation.js'

describe('navigateTo（iOS 主畫面模式不整頁重載的切頁）', () => {
    let events

    const onHash = e => events.push(e)

    beforeEach(() => {
        window.history.replaceState(null, '', '/#home')
        events = []
        window.addEventListener('hashchange', onHash)
    })

    afterEach(() => {
        window.removeEventListener('hashchange', onHash)
        vi.restoreAllMocks()
    })

    it('用 pushState 換網址並同步派發 hashchange', () => {
        const pushSpy = vi.spyOn(window.history, 'pushState')
        navigateTo('#records')
        expect(pushSpy).toHaveBeenCalledWith(null, '', '#records')
        expect(window.location.hash).toBe('#records')
        expect(events).toHaveLength(1)
        expect(events[0].newURL).toContain('#records')
        expect(events[0].oldURL).toContain('#home')
    })

    it('沒有 # 前綴也能用', () => {
        navigateTo('stats')
        expect(window.location.hash).toBe('#stats')
        expect(events).toHaveLength(1)
    })

    it('帶查詢參數的 hash 照樣保留', () => {
        navigateTo('#add?id=3')
        expect(window.location.hash).toBe('#add?id=3')
    })

    it('目標與目前相同時不做事（與原生 location.hash 指定相同行為）', () => {
        const pushSpy = vi.spyOn(window.history, 'pushState')
        navigateTo('#home')
        expect(pushSpy).not.toHaveBeenCalled()
        expect(events).toHaveLength(0)
    })
})
