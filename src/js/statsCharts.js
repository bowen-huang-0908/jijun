// 收支分析的期間計算與圖表（純 HTML/CSS，跟著主題色走）
import {
    escapeHTML,
    formatCurrency,
    formatDateToString,
    getDateRange,
    getSafeBgColorStyle,
    getSafeIconClass,
    roundMoney,
} from './utils.js'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** 'YYYY-MM-DD' → 當地時間的 Date，避免 UTC 解析差一天 */
export function parseDate(text) {
    const [y, m, d] = text.split('-').map(Number)
    return new Date(y, m - 1, d)
}

const addDays = (date, days) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

const toRange = (start, end) => ({
    startDate: formatDateToString(start),
    endDate: formatDateToString(end),
})

export const countDays = ({ startDate, endDate }) =>
    Math.round((parseDate(endDate) - parseDate(startDate)) / 86400000) + 1

/** 週／月／年往前（負數）或往後移動幾期 */
export function getPeriodRange(period, offset = 0) {
    const base = getDateRange(period)
    if (offset === 0) return base
    const start = parseDate(base.startDate)
    const y = start.getFullYear()
    const m = start.getMonth()
    if (period === 'week') {
        const first = addDays(start, offset * 7)
        return toRange(first, addDays(first, 6))
    }
    if (period === 'year')
        return toRange(new Date(y + offset, 0, 1), new Date(y + offset, 11, 31))
    return toRange(new Date(y, m + offset, 1), new Date(y, m + offset + 1, 0))
}

/** 前一期的比較範圍；本期還沒過完時，只比到同樣的進度 */
export function getCompareRange(period, offset, now = new Date()) {
    const previous = getPeriodRange(period, offset - 1)
    if (offset < 0) return previous
    const start = parseDate(previous.startDate)
    const last = parseDate(previous.endDate)
    let end
    if (period === 'week') end = addDays(start, now.getDay())
    else {
        const month = period === 'year' ? now.getMonth() : start.getMonth()
        const monthEnd = new Date(start.getFullYear(), month + 1, 0).getDate()
        end = new Date(
            start.getFullYear(),
            month,
            Math.min(now.getDate(), monthEnd)
        )
    }
    return toRange(start, end < last ? end : last)
}

export function periodLabel(period, { startDate, endDate }) {
    const start = parseDate(startDate)
    const end = parseDate(endDate)
    if (period === 'year') return `${start.getFullYear()} 年`
    if (period === 'month')
        return `${start.getFullYear()} 年 ${start.getMonth() + 1} 月`
    const short = d => `${d.getMonth() + 1}/${d.getDate()}`
    const sameYear = start.getFullYear() === end.getFullYear()
    return `${start.getFullYear()}/${short(start)}–${sameYear ? '' : `${end.getFullYear()}/`}${short(end)}`
}

/** 依範圍長短分成每日、每週或每月，沒有紀錄的日子也補 0 */
export function buildBuckets(dailyTotals, range, type) {
    const days = countDays(range)
    const unit = days <= 31 ? 'day' : days <= 182 ? 'week' : 'month'
    const start = parseDate(range.startDate)
    const end = parseDate(range.endDate)
    const multiYear = start.getFullYear() !== end.getFullYear()
    const buckets = []
    let current = null
    for (let i = 0; i < days; i++) {
        const date = addDays(start, i)
        const m = date.getMonth() + 1
        const d = date.getDate()
        if (
            !current ||
            unit === 'day' ||
            (unit === 'week' && i % 7 === 0) ||
            (unit === 'month' && d === 1)
        ) {
            const label = {
                day: days <= 7 ? WEEKDAYS[date.getDay()] : String(d),
                week: `${m}/${d}`,
                month: multiYear
                    ? `${String(date.getFullYear()).slice(2)}/${m}`
                    : String(m),
            }[unit]
            const name = {
                day: `${m}月${d}日（${WEEKDAYS[date.getDay()]}）`,
                week: `${m}/${d} 起一週`,
                month: `${date.getFullYear()}年${m}月`,
            }[unit]
            current = { label, name, value: 0 }
            buckets.push(current)
        }
        const amount = dailyTotals[formatDateToString(date)]?.[type] || 0
        current.value = roundMoney(current.value + amount)
    }
    return { unit, buckets }
}

/** 取大於等於 value 的整齊刻度，且一半也是好讀的數字 */
export function niceCeil(value) {
    if (!(value > 0)) return 1
    const power = 10 ** Math.floor(Math.log10(value))
    return [1, 2, 3, 4, 5, 6, 8, 10].find(n => n * power >= value) * power
}

/**
 * 圖表上限。單一長條遠高於其他（例如房租）時，以第二高的為準，
 * 否則其他日子會全部壓成一條線；超出的長條另外標示金額。
 */
export function chartScale(values) {
    const sorted = values.filter(v => v > 0).sort((a, b) => b - a)
    const [first = 0, second = 0] = sorted
    return sorted.length >= 4 && first > second * 2.5
        ? niceCeil(second * 1.3)
        : niceCeil(first)
}

export function renderBars(container, { buckets }, type) {
    const values = buckets.map(b => b.value)
    const top = chartScale(values)
    const peak = values.indexOf(Math.max(...values))
    const clipped = values[peak] > top
    const step = buckets.length <= 12 ? 1 : Math.ceil(buckets.length / 5)
    const readout = i =>
        `<span>${buckets[i].name}</span><strong class="ios-tabular">${formatCurrency(buckets[i].value)}</strong>`

    container.innerHTML = `
        <div class="stats-readout" aria-live="polite"></div>
        <div class="stats-bars is-${type}" role="img" aria-label="最高是${buckets[peak].name}，${formatCurrency(values[peak])}">
            <div class="stats-bars__grid"><span>${formatCurrency(top)}</span><span>${formatCurrency(top / 2)}</span><span></span></div>
            <div class="stats-bars__plot">
                ${buckets
                    .map(
                        (b, i) => `<div class="stats-bar${b.value > top ? ' is-clipped' : ''}">
                    <i style="height:${Math.min(100, (b.value / top) * 100).toFixed(1)}%"${b.value > 0 ? '' : ' hidden'}></i>
                    ${i % step === 0 ? `<span>${b.label}</span>` : ''}
                </div>`
                    )
                    .join('')}
            </div>
        </div>
        ${clipped ? `<p class="stats-card__note">${buckets[peak].name}的 ${formatCurrency(values[peak])} 太高，長條只畫一部分。</p>` : ''}`

    const plot = container.querySelector('.stats-bars__plot')
    const line = container.querySelector('.stats-readout')
    const bars = [...plot.children]
    const select = index => {
        bars.forEach((bar, i) => bar.classList.toggle('is-active', i === index))
        line.innerHTML = readout(index)
    }
    select(peak)
    attachScrub(plot, event => {
        const box = plot.getBoundingClientRect()
        const at = Math.floor(
            ((event.clientX - box.left) / box.width) * bars.length
        )
        select(Math.max(0, Math.min(bars.length - 1, at)))
    })
}

/** 點一下或左右滑動都能看數字；上下滑動仍是捲動頁面 */
function attachScrub(element, onMove) {
    let active = false
    element.addEventListener('pointerdown', e => {
        active = true
        onMove(e)
    })
    element.addEventListener('pointermove', e => {
        if (active || e.pointerType === 'mouse') onMove(e)
    })
    for (const name of ['pointerup', 'pointercancel', 'pointerleave'])
        element.addEventListener(name, () => (active = false))
}

/** 分類占比：一條分段長條，下面是由大到小的清單 */
export function renderCategories(container, totals, getCategory, expanded) {
    const sum = Object.values(totals).reduce((a, b) => a + b, 0)
    const items = Object.entries(totals)
        .map(([id, value]) => {
            const category = getCategory(id)
            const safe = getSafeBgColorStyle(category?.color)
            return {
                name: category?.name || '其他',
                icon: getSafeIconClass(category?.icon, 'fa-solid fa-question'),
                className: safe.className || (safe.style ? '' : 'bg-gray-400'),
                style: safe.style,
                value,
            }
        })
        .sort((a, b) => b.value - a.value)
    const percent = value => {
        const p = (value / sum) * 100
        return p < 1 ? '<1%' : `${Math.round(p)}%`
    }
    const LIMIT = 5
    const shown = expanded || items.length <= LIMIT + 1 ? items : items.slice(0, LIMIT)
    container.innerHTML = `
        <div class="stats-share" aria-hidden="true">
            ${items.map(c => `<i class="${c.className}" style="flex-grow:${c.value / sum};${c.style}"></i>`).join('')}
        </div>
        ${shown
            .map(
                c => `<div class="ios-row">
            <div class="ios-row-icon ${c.className}" style="${c.style}" aria-hidden="true"><i class="${c.icon}"></i></div>
            <span class="stats-row__name">${escapeHTML(c.name)}</span>
            <span class="stats-row__percent ios-tabular">${percent(c.value)}</span>
            <span class="stats-row__amount ios-tabular">${formatCurrency(c.value)}</span>
        </div>`
            )
            .join('')}
        ${shown.length < items.length ? `<button type="button" class="ios-row stats-more">顯示全部 ${items.length} 個分類</button>` : ''}`
}

/** 每天落在當年的哪一級（1–4）。用排名分級，才不會被一筆大額壓淡 */
export function heatLevels(amounts) {
    const sorted = amounts.filter(a => a > 0).sort((a, b) => a - b)
    const cut = q => sorted[Math.floor((sorted.length - 1) * q)]
    const cuts = [cut(0.25), cut(0.5), cut(0.75)]
    return amount => (amount > 0 ? 1 + cuts.filter(c => amount > c).length : 0)
}

/** 年度熱力圖：一列一個月、一欄一天，手機寬度不用左右捲 */
export function renderHeatmap(container, dailyTotals, year) {
    const amountOf = date => dailyTotals[date]?.expense || 0
    const level = heatLevels(Object.keys(dailyTotals).map(amountOf))
    let rows = ''
    let best = null
    for (let m = 1; m <= 12; m++) {
        const days = new Date(year, m, 0).getDate()
        let cells = ''
        for (let d = 1; d <= days; d++) {
            const date = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            const amount = amountOf(date)
            if (amount > (best?.amount || 0)) best = { date, amount }
            cells += `<i data-date="${date}" data-level="${level(amount)}"></i>`
        }
        rows += `<span>${m}月</span><div class="stats-heat__row">${cells}</div>`
    }
    container.innerHTML = `
        <div class="stats-readout" aria-live="polite"></div>
        <div class="stats-heat" role="img" aria-label="${year} 年每天的支出，顏色越深花越多">
            ${rows}
            <span></span>
            <div class="stats-heat__row stats-heat__days"><b>1</b><b style="grid-column:10">10</b><b style="grid-column:20">20</b><b style="grid-column:30">30</b></div>
        </div>
        <div class="stats-heat__legend"><span>少</span>${[1, 2, 3, 4].map(l => `<i data-level="${l}"></i>`).join('')}<span>多</span></div>`

    const grid = container.querySelector('.stats-heat')
    const line = container.querySelector('.stats-readout')
    const select = date => {
        grid.querySelector('.is-active')?.classList.remove('is-active')
        grid.querySelector(`[data-date="${date}"]`).classList.add('is-active')
        const day = parseDate(date)
        line.innerHTML = `<span>${day.getMonth() + 1}月${day.getDate()}日（${WEEKDAYS[day.getDay()]}）</span><strong class="ios-tabular">${formatCurrency(amountOf(date))}</strong>`
    }
    if (best) select(best.date)
    attachScrub(grid, event => {
        const cell = document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest('[data-date]')
        if (cell && grid.contains(cell)) select(cell.dataset.date)
    })
}
