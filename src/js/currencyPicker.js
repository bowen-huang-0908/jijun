/**
 * 新增頁的幣別清單（底部 sheet）：最近使用 + 全部幣別 + 搜尋，右側顯示 1 單位 = ? TWD。
 */
import {
    CURRENCIES,
    BASE_CURRENCY,
    formatRate,
    getRecentCurrencies,
} from './currencyService.js'
import { escapeHTML } from './utils.js'

/** 依關鍵字（代碼或中文名稱）過濾幣別 */
export function filterCurrencies(query, list = CURRENCIES) {
    const q = String(query || '').trim().toLowerCase()
    if (!q) return list
    return list.filter((c) => c.code.toLowerCase().includes(q) || c.name.includes(q))
}

/**
 * @param {object} opts
 * @param {string} opts.current 目前幣別
 * @param {{date:string, rates:Record<string,number>, stale?:boolean}|null} opts.rates
 * @param {(code:string) => void} opts.onSelect
 * @param {() => Promise<object|null>} [opts.onRefresh] 重新抓匯率，回傳新的 rates
 * @returns {{ close: () => void, el: HTMLElement }}
 */
export function openCurrencyPicker({ current = BASE_CURRENCY, rates = null, onSelect, onRefresh } = {}) {
    let currentRates = rates
    const overlay = document.createElement('div')
    overlay.className = 'currency-picker'
    overlay.innerHTML = `
        <div class="currency-picker__backdrop"></div>
        <div class="currency-picker__sheet" role="dialog" aria-label="選擇幣別">
            <div class="currency-picker__header">
                <button type="button" class="currency-picker__cancel">取消</button>
                <span class="currency-picker__title">幣別</span>
                <span class="currency-picker__spacer"></span>
            </div>
            <label class="currency-picker__search">
                <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                <input type="search" placeholder="搜尋幣別或國家" aria-label="搜尋幣別" autocomplete="off">
            </label>
            <div class="currency-picker__list"></div>
            <div class="currency-picker__footer">
                <span class="currency-picker__date"></span>
                <button type="button" class="currency-picker__refresh"><i class="fa-solid fa-rotate-right"></i> 更新</button>
            </div>
        </div>`
    document.body.appendChild(overlay)

    const list = overlay.querySelector('.currency-picker__list')
    const search = overlay.querySelector('input')
    const dateEl = overlay.querySelector('.currency-picker__date')
    const refreshBtn = overlay.querySelector('.currency-picker__refresh')

    const rateText = (code) => {
        if (code === BASE_CURRENCY) return '1'
        const r = currentRates?.rates?.[code]
        return r ? formatRate(r) : '—'
    }
    const row = (c) => `
        <button type="button" class="currency-picker__row${c.code === current ? ' is-current' : ''}" data-code="${escapeHTML(c.code)}">
            <span class="currency-picker__code">${escapeHTML(c.code)}</span>
            <span class="currency-picker__name">${escapeHTML(c.name)}</span>
            <span class="currency-picker__rate">${c.code === current ? '<i class="fa-solid fa-check"></i> ' : ''}${rateText(c.code)}</span>
        </button>`

    const render = () => {
        const q = search.value
        if (q.trim()) {
            const found = filterCurrencies(q)
            list.innerHTML = found.length
                ? found.map(row).join('')
                : '<p class="currency-picker__empty">找不到符合的幣別</p>'
        } else {
            const recentCodes = getRecentCurrencies()
            const recent = recentCodes.map((code) => CURRENCIES.find((c) => c.code === code)).filter(Boolean)
            const rest = CURRENCIES.filter((c) => !recentCodes.includes(c.code))
            list.innerHTML = `
                <p class="currency-picker__section">最近使用</p>${recent.map(row).join('')}
                <p class="currency-picker__section">全部幣別</p>${rest.map(row).join('')}`
        }
        dateEl.textContent = currentRates?.date
            ? `匯率日期 ${String(currentRates.date).replace(/-/g, '/')}${currentRates.stale ? '（離線，使用上次的匯率）' : ''}`
            : '尚未取得匯率（需要網路）'
    }

    let closed = false
    const close = () => {
        if (closed) return
        closed = true
        overlay.remove()
    }
    overlay.querySelector('.currency-picker__cancel').addEventListener('click', close)
    overlay.querySelector('.currency-picker__backdrop').addEventListener('click', close)
    search.addEventListener('input', render)
    list.addEventListener('click', (e) => {
        const btn = e.target.closest('.currency-picker__row')
        if (!btn) return
        close()
        onSelect?.(btn.dataset.code)
    })
    refreshBtn.addEventListener('click', async () => {
        if (!onRefresh) return
        refreshBtn.disabled = true
        try {
            const next = await onRefresh()
            if (next) currentRates = next
        } finally {
            refreshBtn.disabled = false
            if (!closed) render()
        }
    })

    render()
    return {
        close,
        el: overlay,
        /** 匯率晚到時補上 */
        refresh(next) {
            if (next) currentRates = next
            if (!closed) render()
        },
    }
}
