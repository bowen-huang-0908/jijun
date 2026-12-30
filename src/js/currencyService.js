/**
 * 外幣記帳：幣別清單、即時匯率（快取／離線）、換算與顯示格式。
 *
 * 匯率來源：@fawazahmed0/currency-api（免金鑰、每日更新、允許 CORS），
 * 一次請求取得「1 TWD = ? 外幣」，換算為「1 外幣 = ? TWD」。
 * ECB（Frankfurter）不提供 TWD，所以不用它。
 * 主要來源 jsDelivr，失敗改用 Cloudflare Pages 鏡像；都失敗時沿用上次快取。
 *
 * 紀錄欄位（皆為選填，舊資料／舊版本忽略即可）：
 *   amount（台幣，四捨五入到整數）、originalCurrency、originalAmount、exchangeRate、exchangeRateDate
 * 與 scripts/import-fortunecity.mjs 寫入的欄位相同。
 */

export const BASE_CURRENCY = 'TWD'

export const CURRENCIES = [
    { code: 'TWD', name: '新台幣' },
    { code: 'USD', name: '美元' },
    { code: 'EUR', name: '歐元' },
    { code: 'JPY', name: '日圓' },
    { code: 'KRW', name: '韓元' },
    { code: 'CNY', name: '人民幣' },
    { code: 'HKD', name: '港幣' },
    { code: 'MOP', name: '澳門幣' },
    { code: 'SGD', name: '新加坡幣' },
    { code: 'MYR', name: '馬來西亞令吉' },
    { code: 'THB', name: '泰銖' },
    { code: 'VND', name: '越南盾' },
    { code: 'PHP', name: '菲律賓披索' },
    { code: 'IDR', name: '印尼盾' },
    { code: 'INR', name: '印度盧比' },
    { code: 'AUD', name: '澳幣' },
    { code: 'NZD', name: '紐西蘭幣' },
    { code: 'CAD', name: '加幣' },
    { code: 'GBP', name: '英鎊' },
    { code: 'CHF', name: '瑞士法郎' },
    { code: 'CZK', name: '捷克克朗' },
    { code: 'HUF', name: '匈牙利福林' },
    { code: 'PLN', name: '波蘭茲羅提' },
    { code: 'SEK', name: '瑞典克朗' },
    { code: 'NOK', name: '挪威克朗' },
    { code: 'DKK', name: '丹麥克朗' },
    { code: 'ISK', name: '冰島克朗' },
    { code: 'TRY', name: '土耳其里拉' },
    { code: 'AED', name: '阿聯酋迪拉姆' },
    { code: 'ZAR', name: '南非蘭特' },
    { code: 'MXN', name: '墨西哥披索' },
    { code: 'BRL', name: '巴西雷亞爾' },
]

const CODES = new Set(CURRENCIES.map((c) => c.code))
export const RATE_SOURCES = [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/twd.json',
    'https://latest.currency-api.pages.dev/v1/currencies/twd.json',
]
/** 指定日期（YYYY-MM-DD）的匯率來源 */
export const historicalRateSources = (date) => [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/twd.json`,
    `https://${date}.currency-api.pages.dev/v1/currencies/twd.json`,
]
export const RATES_CACHE_KEY = 'fx_rates_twd_v1'
export const RECENT_KEY = 'fx_recent_currencies'
const DEFAULT_MAX_AGE_MS = 6 * 60 * 60 * 1000
const RECENT_LIMIT = 5

export function getCurrencyName(code) {
    return CURRENCIES.find((c) => c.code === code)?.name || code
}

/**
 * API 回傳 { date, twd: { usd: 0.0303, ... } } → { date, rates: { USD: 33.0, ... } }（1 外幣 = ? TWD）
 * @returns {{date:string, rates:Record<string, number>}|null}
 */
export function parseRatesPayload(json) {
    const table = json?.twd
    if (!json?.date || !table || typeof table !== 'object') return null
    const rates = { [BASE_CURRENCY]: 1 }
    for (const code of CODES) {
        if (code === BASE_CURRENCY) continue
        const perTwd = Number(table[code.toLowerCase()])
        if (Number.isFinite(perTwd) && perTwd > 0) rates[code] = 1 / perTwd
    }
    return Object.keys(rates).length > 1 ? { date: String(json.date), rates } : null
}

function storage() {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null
    } catch {
        return null
    }
}

/** @returns {{date:string, fetchedAt:number, rates:Record<string,number>}|null} */
export function getCachedRates() {
    try {
        const raw = storage()?.getItem(RATES_CACHE_KEY)
        const data = raw ? JSON.parse(raw) : null
        return data?.rates && data?.date ? data : null
    } catch {
        return null
    }
}

function saveCachedRates(data) {
    try {
        storage()?.setItem(RATES_CACHE_KEY, JSON.stringify(data))
    } catch {
        /* 空間不足等：不影響本次使用 */
    }
}

/** 依序嘗試各來源，回傳第一個成功的結果 */
async function fetchRatesFrom(urls, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
    let lastError = null
    for (const url of urls) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
        try {
            const res = await fetchImpl(url, { cache: 'no-store', signal: ctrl?.signal })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const parsed = parseRatesPayload(await res.json())
            if (!parsed) throw new Error('匯率資料格式不符')
            return parsed
        } catch (e) {
            lastError = e
        } finally {
            if (timer) clearTimeout(timer)
        }
    }
    throw lastError || new Error('無法取得匯率')
}

/** 抓最新匯率，成功即寫入快取 */
export async function fetchLatestRates({ fetchImpl, timeoutMs, now = Date.now } = {}) {
    const parsed = await fetchRatesFrom(RATE_SOURCES, { fetchImpl, timeoutMs })
    const data = { ...parsed, fetchedAt: now() }
    saveCachedRates(data)
    return data
}

/**
 * 取得匯率：快取夠新就用快取；否則抓新的，抓不到時退回舊快取（stale: true）。
 * @returns {Promise<{date:string, fetchedAt:number, rates:Record<string,number>, stale?:boolean}|null>}
 */
export async function ensureRates({ force = false, maxAgeMs = DEFAULT_MAX_AGE_MS, fetchImpl, now = Date.now } = {}) {
    const cached = getCachedRates()
    if (!force && cached && now() - (cached.fetchedAt || 0) < maxAgeMs) return cached
    try {
        return await fetchLatestRates({ fetchImpl, now })
    } catch {
        return cached ? { ...cached, stale: true } : null
    }
}

/**
 * 自動入帳用：建立「某日某幣別匯率」的查詢函式，同一次處理內共用結果。
 * 過去日期查當日匯率，今天查最新匯率；查不到改用最新（或快取）匯率。
 * 歷史匯率失敗一次後就不再嘗試，避免離線時每一期都等逾時。
 * @returns {(currency:string, date:string) => Promise<{rate:number, date:string}|null>}
 */
export function createRateResolver({ today, fetchImpl } = {}) {
    const byDate = new Map()
    let latest = null
    let historicalAvailable = true
    const getLatest = () => (latest ??= ensureRates({ fetchImpl }))

    return async (currency, date) => {
        let data = null
        if (date < today && historicalAvailable) {
            if (!byDate.has(date)) {
                try {
                    byDate.set(date, await fetchRatesFrom(historicalRateSources(date), { fetchImpl }))
                } catch {
                    historicalAvailable = false
                }
            }
            data = byDate.get(date)
        }
        if (!data?.rates?.[currency]) data = await getLatest()
        const rate = data?.rates?.[currency]
        return rate ? { rate, date: data.date } : null
    }
}

/** 外幣金額換算台幣（四捨五入到整數，與匯入一致） */
export function convertToTwd(amount, rate) {
    const a = Number(amount)
    const r = Number(rate)
    if (!Number.isFinite(a) || !Number.isFinite(r)) return 0
    return Math.round(a * r)
}

/** 匯率顯示：≥10 兩位小數、≥1 三位、<1 四位有效數字 */
export function formatRate(rate) {
    const r = Number(rate)
    if (!Number.isFinite(r) || r <= 0) return '-'
    if (r >= 10) return r.toFixed(2)
    if (r >= 1) return r.toFixed(3)
    return String(Number(r.toPrecision(4)))
}

/** 清單上的精簡匯率：≥1 兩位小數，<1 三位有效數字 */
export function formatRateShort(rate) {
    const r = Number(rate)
    if (!Number.isFinite(r) || r <= 0) return '-'
    return r >= 1 ? r.toFixed(2) : String(Number(r.toPrecision(3)))
}

/** 外幣原始金額：千分位，最多兩位小數 */
export function formatForeignAmount(amount) {
    const n = Number(amount)
    if (!Number.isFinite(n)) return '0'
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/** 「2026-12-07」→「12/07」 */
export function formatRateDate(date) {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(date || ''))
    return m ? `${m[1]}/${m[2]}` : String(date || '')
}

/** 明細列表的原幣小字，例如「CZK 179 · 1.52」；非外幣紀錄回傳空字串 */
export function formatOriginalLine(record) {
    if (!record?.originalCurrency || record.originalCurrency === BASE_CURRENCY) return ''
    const amount = formatForeignAmount(record.originalAmount)
    const rate = record.exchangeRate ? ` · ${formatRateShort(record.exchangeRate)}` : ''
    return `${record.originalCurrency} ${amount}${rate}`
}

/**
 * 儲存時要寫入紀錄的外幣欄位。
 * 台幣：新增時不寫；編輯時（clear=true）寫 null 清掉舊的外幣資訊。
 */
export function buildFxFields({ currency, originalAmount, rate, rateDate, clear = false }) {
    if (!currency || currency === BASE_CURRENCY) {
        return clear
            ? { originalCurrency: null, originalAmount: null, exchangeRate: null, exchangeRateDate: null }
            : {}
    }
    return {
        originalCurrency: currency,
        originalAmount: Number(originalAmount),
        exchangeRate: Number(Number(rate).toFixed(6)),
        exchangeRateDate: rateDate || null,
    }
}

export function getRecentCurrencies() {
    try {
        const list = JSON.parse(storage()?.getItem(RECENT_KEY) || '[]')
        const valid = Array.isArray(list) ? list.filter((c) => CODES.has(c)) : []
        return [BASE_CURRENCY, ...valid.filter((c) => c !== BASE_CURRENCY)].slice(0, RECENT_LIMIT)
    } catch {
        return [BASE_CURRENCY]
    }
}

export function pushRecentCurrency(code) {
    if (!CODES.has(code)) return
    const list = [code, ...getRecentCurrencies().filter((c) => c !== code)].slice(0, RECENT_LIMIT)
    try {
        storage()?.setItem(RECENT_KEY, JSON.stringify(list))
    } catch {
        /* ignore */
    }
}
