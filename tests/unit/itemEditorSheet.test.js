import { describe, it, expect, vi, afterEach } from 'vitest'
import { computeCardTop, openItemEditor, pickRecentItems } from '../../src/js/itemEditorSheet.js'

describe('pickRecentItems', () => {
    const records = [
        { id: 1, date: '2026-12-01', category: 'food', type: 'expense', description: '早餐' },
        { id: 2, date: '2026-12-05', category: 'transport', type: 'expense', description: '捷運' },
        { id: 3, date: '2026-12-06', category: 'food', type: 'expense', description: '午餐便當' },
        { id: 4, date: '2026-12-07', category: 'food', type: 'expense', description: '午餐便當' },
        { id: 5, date: '2026-12-07', category: 'salary', type: 'income', description: '薪水' },
        { id: 6, date: '2026-12-08', category: 'food', type: 'expense', description: '  ' },
    ]
    it('不重複、由新到舊、同分類優先、排除空白', () => {
        expect(pickRecentItems(records, { category: 'food', type: 'expense' })).toEqual([
            '午餐便當',
            '早餐',
            '捷運',
        ])
    })
    it('依收支類型過濾、限制數量', () => {
        expect(pickRecentItems(records, { type: 'income' })).toEqual(['薪水'])
        expect(pickRecentItems(records, { limit: 2 })).toHaveLength(2)
        expect(pickRecentItems(null)).toEqual([])
    })
})

describe('computeCardTop', () => {
    it('鍵盤開啟 → 貼在鍵盤上方', () => {
        expect(computeCardTop({ offsetTop: 0, height: 500 }, 900, 150)).toBe(340)
    })
    it('iOS 捲動了可見區域 → 計入 offsetTop', () => {
        expect(computeCardTop({ offsetTop: 100, height: 500 }, 900, 150)).toBe(440)
    })
    it('鍵盤未開 → 放在預估鍵盤頂端上方（輸入框不會被鍵盤蓋住，iOS 不推動背景頁）', () => {
        // 900 * (1 - 0.42) - 150 - 10 = 362
        expect(computeCardTop({ offsetTop: 0, height: 900 }, 900, 150)).toBe(362)
    })
})

describe('openItemEditor', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('開啟時帶入目前值並聚焦', () => {
        const { input } = openItemEditor({ value: '午餐', onSave: vi.fn() })
        expect(input.value).toBe('午餐')
        expect(document.activeElement).toBe(input)
    })

    it('儲存 → 回傳去除空白的值並關閉', () => {
        const onSave = vi.fn()
        const onClose = vi.fn()
        const { input, el } = openItemEditor({ onSave, onClose })
        input.value = ' 咖啡 '
        el.querySelector('.item-editor__save').click()
        expect(onSave).toHaveBeenCalledWith('咖啡')
        expect(onClose).toHaveBeenCalled()
        expect(document.querySelector('.item-editor')).toBeNull()
    })

    it('Enter 儲存；取消不儲存', () => {
        const onSave = vi.fn()
        let ed = openItemEditor({ onSave })
        ed.input.value = 'A'
        ed.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
        expect(onSave).toHaveBeenCalledWith('A')

        onSave.mockClear()
        ed = openItemEditor({ onSave })
        ed.el.querySelector('.item-editor__cancel').click()
        expect(onSave).not.toHaveBeenCalled()
        expect(document.querySelector('.item-editor')).toBeNull()
    })

    it('點背景保留輸入內容（視同儲存）', () => {
        const onSave = vi.fn()
        const { input, el } = openItemEditor({ onSave })
        input.value = '晚餐'
        el.querySelector('.item-editor__backdrop').click()
        expect(onSave).toHaveBeenCalledWith('晚餐')
    })

    it('歷史項目快選：點一下直接填入並儲存（含特殊字元）', async () => {
        const onSave = vi.fn()
        const { el } = openItemEditor({
            onSave,
            loadSuggestions: async () => ['釜山 BIG 5', '<b>"x"</b>'],
        })
        await new Promise((r) => setTimeout(r, 0))
        const chips = el.querySelectorAll('.item-editor__chip')
        expect(chips).toHaveLength(2)
        expect(chips[1].textContent).toBe('<b>"x"</b>')
        chips[1].click()
        expect(onSave).toHaveBeenCalledWith('<b>"x"</b>')
    })
})

describe('openItemEditor 收合動畫', () => {
    it('可播動畫時先加 is-closing，200ms 後才移除；onSave 立即呼叫', async () => {
        const { vi } = await import('vitest')
        const { openItemEditor, CLOSE_ANIMATION_MS } = await import('../../src/js/itemEditorSheet.js')
        vi.useFakeTimers()
        const orig = window.matchMedia
        window.matchMedia = () => ({ matches: false })
        try {
            const onSave = vi.fn()
            const ed = openItemEditor({ value: '午餐', onSave })
            ed.el.querySelector('.item-editor__save').click()
            expect(onSave).toHaveBeenCalledWith('午餐')
            expect(ed.el.classList.contains('is-closing')).toBe(true)
            expect(document.body.contains(ed.el)).toBe(true)
            vi.advanceTimersByTime(CLOSE_ANIMATION_MS)
            expect(document.body.contains(ed.el)).toBe(false)
        } finally {
            window.matchMedia = orig
            vi.useRealTimers()
        }
    })
})
