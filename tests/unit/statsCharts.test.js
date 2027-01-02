import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    buildBuckets,
    chartScale,
    getCompareRange,
    getPeriodRange,
    heatLevels,
    niceCeil,
    periodLabel,
    renderBars,
} from '../../src/js/statsCharts.js'

const range = (startDate, endDate) => ({ startDate, endDate })

describe('期間計算', () => {
    afterEach(() => vi.useRealTimers())
    const at = (...args) =>
        vi.useFakeTimers({ now: new Date(...args), toFake: ['Date'] })

    it('週、月、年往前都能跨年', () => {
        at(2027, 0, 2)
        expect(getPeriodRange('week', -1)).toEqual(range('2026-12-20', '2026-12-26'))
        expect(getPeriodRange('month', -11)).toEqual(range('2026-02-01', '2026-02-28'))
        expect(getPeriodRange('year', -1)).toEqual(range('2026-01-01', '2026-12-31'))
    })

    it('本期只比到同樣進度，31 號對上短月份不會超出；過去的期間比整期', () => {
        at(2026, 2, 31)
        expect(getCompareRange('month', 0)).toEqual(range('2026-02-01', '2026-02-28'))
        expect(getCompareRange('month', -1)).toEqual(range('2026-01-01', '2026-01-31'))
        expect(getCompareRange('year', 0)).toEqual(range('2025-01-01', '2025-03-31'))
        // 2026-03-31 是星期二
        expect(getCompareRange('week', 0)).toEqual(range('2026-03-22', '2026-03-24'))
    })

    it('期間名稱', () => {
        expect(periodLabel('week', range('2026-12-27', '2027-01-02'))).toBe('2026/12/27–2027/1/2')
        expect(periodLabel('custom', range('2026-06-01', '2026-06-15'))).toBe('2026/6/1–6/15')
    })
})

describe('長條圖', () => {
    it('依長短分成日、週、月，沒有紀錄的日子補 0，總和不變', () => {
        const totals = {
            '2026-01-31': { income: 0, expense: 10 },
            '2026-02-01': { income: 5, expense: 20 },
        }
        const get = (from, to) => buildBuckets(totals, range(from, to), 'expense')
        expect(get('2026-01-01', '2026-01-31')).toMatchObject({ unit: 'day' })
        expect(get('2026-01-01', '2026-01-31').buckets).toHaveLength(31)
        expect(get('2026-01-01', '2026-03-31').unit).toBe('week')
        const year = get('2026-01-01', '2026-12-31')
        expect(year.unit).toBe('month')
        expect(year.buckets.map(b => b.value).slice(0, 3)).toEqual([10, 20, 0])
        expect(year.buckets).toHaveLength(12)
    })

    it('單一極端值不會把其他長條壓扁，並有說明', () => {
        expect(niceCeil(1234)).toBe(2000)
        expect(chartScale([9500, 1000, 800, 200])).toBe(2000)
        expect(chartScale([1500, 1000, 800, 200])).toBe(2000)
        expect(chartScale([9500, 100])).toBe(10000)
        const el = document.createElement('div')
        const buckets = [9500, 1000, 800, 200].map((value, i) => ({ value, label: `${i}`, name: `第${i}天` }))
        renderBars(el, { buckets }, 'expense')
        expect(el.querySelectorAll('.is-clipped')).toHaveLength(1)
        expect(el.textContent).toContain('第0天的 $9,500 太高')
    })
})

describe('熱力圖分級', () => {
    it('沒花錢是 0，其餘依排名分成 1–4 級，不受極端值影響', () => {
        const level = heatLevels([0, 10, 20, 30, 40, 99999])
        expect([0, 10, 20, 30, 40, 99999].map(level)).toEqual([0, 1, 1, 2, 3, 4])
    })
})
