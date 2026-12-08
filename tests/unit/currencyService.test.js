import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
    BASE_CURRENCY,
    RATES_CACHE_KEY,
    buildFxFields,
    convertToTwd,
    ensureRates,
    fetchLatestRates,
    formatOriginalLine,
    formatRate,
    formatRateDate,
    formatRateShort,
    getCachedRates,
    getRecentCurrencies,
    parseRatesPayload,
    pushRecentCurrency,
} from '../../src/js/currencyService.js'

const payload = { date: '2026-12-07', twd: { usd: 0.0303, czk: 0.6824, eur: 0.02797, xyz: 5 } }
const okFetch = (body = payload) =>
    vi.fn(async () => ({ ok: true, status: 200, json: async () => body }))

beforeEach(() => localStorage.clear())

describe('parseRatesPayload', () => {
    it('把「1 TWD = ? 外幣」轉成「1 外幣 = ? TWD」，只保留支援的幣別', () => {
        const r = parseRatesPayload(payload)
        expect(r.date).toBe('2026-12-07')
        expect(r.rates.TWD).toBe(1)
        expect(r.rates.USD).toBeCloseTo(33.0033, 3)
        expect(r.rates.CZK).toBeCloseTo(1.4654, 3)
        expect(r.rates.XYZ).toBeUndefined()
    })
    it('格式不符回傳 null', () => {
        expect(parseRatesPayload(null)).toBeNull()
        expect(parseRatesPayload({ date: 'x' })).toBeNull()
        expect(parseRatesPayload({ date: 'x', twd: {} })).toBeNull()
    })
})

describe('fetchLatestRates / ensureRates', () => {
    it('成功即寫入快取', async () => {
        const data = await fetchLatestRates({ fetchImpl: okFetch(), now: () => 1000 })
        expect(data.fetchedAt).toBe(1000)
        expect(getCachedRates().rates.USD).toBeCloseTo(33.0033, 3)
    })
    it('主要來源失敗改用鏡像', async () => {
        const fetchImpl = vi
            .fn()
            .mockRejectedValueOnce(new Error('down'))
            .mockResolvedValueOnce({ ok: true, json: async () => payload })
        const data = await fetchLatestRates({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
        expect(fetchImpl.mock.calls[1][0]).toContain('currency-api.pages.dev')
        expect(data.date).toBe('2026-12-07')
    })
    it('快取夠新就不連網', async () => {
        localStorage.setItem(RATES_CACHE_KEY, JSON.stringify({ date: 'd', fetchedAt: 1000, rates: { USD: 30 } }))
        const fetchImpl = okFetch()
        const r = await ensureRates({ fetchImpl, now: () => 2000 })
        expect(fetchImpl).not.toHaveBeenCalled()
        expect(r.rates.USD).toBe(30)
    })
    it('離線時退回舊快取並標記 stale；完全沒有快取回傳 null', async () => {
        const fail = vi.fn(async () => {
            throw new Error('offline')
        })
        expect(await ensureRates({ fetchImpl: fail })).toBeNull()
        localStorage.setItem(RATES_CACHE_KEY, JSON.stringify({ date: 'd', fetchedAt: 0, rates: { USD: 30 } }))
        const r = await ensureRates({ fetchImpl: fail, now: () => 10 ** 12 })
        expect(r).toMatchObject({ stale: true, rates: { USD: 30 } })
    })
    it('force 一定重抓', async () => {
        localStorage.setItem(RATES_CACHE_KEY, JSON.stringify({ date: 'd', fetchedAt: 1000, rates: { USD: 30 } }))
        const r = await ensureRates({ force: true, fetchImpl: okFetch(), now: () => 1001 })
        expect(r.date).toBe('2026-12-07')
    })
})

describe('換算與格式', () => {
    it('換算台幣四捨五入到整數', () => {
        expect(convertToTwd(179, 1.524)).toBe(273)
        expect(convertToTwd('81.7', 1.524)).toBe(125)
        expect(convertToTwd('x', 1)).toBe(0)
    })
    it('匯率顯示位數', () => {
        expect(formatRate(33.0033)).toBe('33.00')
        expect(formatRate(1.5240013)).toBe('1.524')
        expect(formatRate(0.20541)).toBe('0.2054')
        expect(formatRate(0)).toBe('-')
        expect(formatRateShort(1.5240013)).toBe('1.52')
        expect(formatRateShort(0.0251234)).toBe('0.0251')
        expect(formatRateDate('2026-12-07')).toBe('12/07')
    })
    it('明細原幣小字', () => {
        expect(formatOriginalLine({ originalCurrency: 'CZK', originalAmount: 179, exchangeRate: 1.524 })).toBe(
            'CZK 179 · 1.52'
        )
        expect(formatOriginalLine({ originalCurrency: 'JPY', originalAmount: 12800, exchangeRate: 0.2054 })).toBe(
            'JPY 12,800 · 0.205'
        )
        expect(formatOriginalLine({ amount: 100 })).toBe('')
        expect(formatOriginalLine({ originalCurrency: 'TWD', originalAmount: 1 })).toBe('')
    })
})

describe('buildFxFields', () => {
    it('外幣：寫入四個欄位', () => {
        expect(buildFxFields({ currency: 'CZK', originalAmount: '179', rate: 1.52400127, rateDate: '2026-12-07' })).toEqual({
            originalCurrency: 'CZK',
            originalAmount: 179,
            exchangeRate: 1.524001,
            exchangeRateDate: '2026-12-07',
        })
    })
    it('台幣：新增不寫；編輯時清掉舊外幣資訊', () => {
        expect(buildFxFields({ currency: BASE_CURRENCY })).toEqual({})
        expect(buildFxFields({ currency: BASE_CURRENCY, clear: true })).toEqual({
            originalCurrency: null,
            originalAmount: null,
            exchangeRate: null,
            exchangeRateDate: null,
        })
    })
})

describe('最近使用幣別', () => {
    it('台幣固定第一，最新的在前，去重、上限 5、忽略不支援的幣別', () => {
        expect(getRecentCurrencies()).toEqual(['TWD'])
        for (const c of ['CZK', 'EUR', 'JPY', 'USD', 'KRW', 'EUR', 'XYZ']) pushRecentCurrency(c)
        expect(getRecentCurrencies()).toEqual(['TWD', 'EUR', 'KRW', 'USD', 'JPY'])
    })
})
