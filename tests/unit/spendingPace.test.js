import { describe, it, expect, vi } from 'vitest'
import { describePace, loadPace, renderPace } from '../../src/js/spendingPace.js'

const service = byMonth => ({
    getStatistics: vi.fn(async start => ({ records: byMonth[start.slice(0, 7)] || [] })),
})
const spend = (date, amount, category = 'food') => ({ type: 'expense', date, amount, category })

describe('花費步調', () => {
    it('累計本月與上月，扣掉不列入預算的分類，跨年也正確', async () => {
        const pace = await loadPace(
            service({
                '2027-01': [spend('2027-01-02', 100), spend('2027-01-10', 50), spend('2027-01-03', 999, 'rent')],
                '2026-12': [spend('2026-12-05', 300)],
            }),
            { loadBudget: vi.fn(), currentBudget: 1000, excludedBudgetCategories: ['rent'] },
            new Date(2027, 0, 11)
        )
        expect(pace.thisMonth[10]).toBe(150)
        expect(pace.thisMonth).toHaveLength(31)
        expect(describePace(pace)).toEqual({
            spent: 150,
            compare: '比上月同一天少 $150',
            budgetText: '預算還剩 $850 · 每天可花 $42',
            isOver: false,
        })
    })

    it('沒有上月與預算時只畫本月；超支會標示；31 號對上短月份不出錯', () => {
        const host = document.createElement('div')
        const thisMonth = new Array(31).fill(500)
        const base = { today: 31, thisMonth, lastMonth: new Array(28).fill(0), budget: 0 }
        renderPace(host, base)
        expect(host.querySelector('.pace__last')).toBeNull()
        expect(host.querySelector('.pace__budget')).toBeNull()
        expect(host.innerHTML).not.toContain('NaN')
        expect(describePace({ ...base, lastMonth: new Array(28).fill(400), budget: 300 })).toMatchObject({
            compare: '比上月同一天多 $100',
            budgetText: '已超出預算 $200',
            isOver: true,
        })
    })
})
