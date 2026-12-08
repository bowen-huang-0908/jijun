import { describe, it, expect, vi, afterEach } from 'vitest'
import { filterCurrencies, openCurrencyPicker } from '../../src/js/currencyPicker.js'

afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
})

const rates = { date: '2026-12-07', rates: { TWD: 1, CZK: 1.524, EUR: 35.85 } }

describe('filterCurrencies', () => {
    it('代碼（不分大小寫）或中文名稱', () => {
        expect(filterCurrencies('czk').map((c) => c.code)).toEqual(['CZK'])
        expect(filterCurrencies('日圓').map((c) => c.code)).toEqual(['JPY'])
        expect(filterCurrencies('').length).toBeGreaterThan(20)
    })
})

describe('openCurrencyPicker', () => {
    it('顯示最近使用、匯率與日期；目前幣別打勾', () => {
        const { el } = openCurrencyPicker({ current: 'CZK', rates, onSelect: vi.fn() })
        const czk = el.querySelector('[data-code="CZK"]')
        expect(czk.classList.contains('is-current')).toBe(true)
        expect(czk.textContent).toContain('1.524')
        expect(el.querySelector('[data-code="USD"]').textContent).toContain('—')
        expect(el.textContent).toContain('匯率日期 2026/12/07')
        expect(el.textContent).toContain('最近使用')
    })
    it('點選幣別 → 回呼並關閉', () => {
        const onSelect = vi.fn()
        const { el } = openCurrencyPicker({ rates, onSelect })
        el.querySelector('[data-code="EUR"]').click()
        expect(onSelect).toHaveBeenCalledWith('EUR')
        expect(document.querySelector('.currency-picker')).toBeNull()
    })
    it('搜尋過濾；找不到時提示', () => {
        const { el } = openCurrencyPicker({ rates, onSelect: vi.fn() })
        const input = el.querySelector('input')
        input.value = '歐元'
        input.dispatchEvent(new Event('input'))
        expect(el.querySelectorAll('.currency-picker__row')).toHaveLength(1)
        input.value = 'zzz'
        input.dispatchEvent(new Event('input'))
        expect(el.textContent).toContain('找不到符合的幣別')
    })
    it('沒有匯率時提示需要網路；refresh 後補上；離線標示', () => {
        const picker = openCurrencyPicker({ rates: null, onSelect: vi.fn() })
        expect(picker.el.textContent).toContain('尚未取得匯率')
        picker.refresh({ ...rates, stale: true })
        expect(picker.el.textContent).toContain('離線')
        expect(picker.el.querySelector('[data-code="CZK"]').textContent).toContain('1.524')
    })
    it('取消／點背景關閉，不回呼', () => {
        const onSelect = vi.fn()
        openCurrencyPicker({ rates, onSelect }).el.querySelector('.currency-picker__cancel').click()
        expect(document.querySelector('.currency-picker')).toBeNull()
        expect(onSelect).not.toHaveBeenCalled()
    })
})
