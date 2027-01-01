// 花費步調：本月累計支出對照上月與預算
import { formatCurrency, getMonthRange, roundMoney } from './utils.js'

/** 把「日期 → 金額」累加成每天的累計，長度為 days */
function cumulative(records, days) {
    const daily = new Array(days).fill(0)
    for (const r of records) {
        const day = Number(String(r.date).slice(8, 10))
        if (day >= 1 && day <= days) daily[day - 1] += Number(r.amount) || 0
    }
    let sum = 0
    return daily.map(amount => (sum = roundMoney(sum + amount)))
}

/** 讀取本月與上月支出；有預算時比照預算頁扣掉「不列入預算」的分類 */
export async function loadPace(dataService, budgetManager, now = new Date()) {
    await budgetManager?.loadBudget?.()
    const budget = Number(budgetManager?.currentBudget) || 0
    const excluded = new Set(
        budget > 0 ? budgetManager.excludedBudgetCategories || [] : []
    )
    const load = async monthOffset => {
        const first = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
        const range = getMonthRange(first.getFullYear(), first.getMonth())
        const stats = await dataService.getStatistics(
            range.startDate,
            range.endDate,
            null,
            true
        )
        return cumulative(
            stats.records.filter(
                r => r.type === 'expense' && !excluded.has(r.category)
            ),
            Number(range.endDate.slice(8, 10))
        )
    }
    const [thisMonth, lastMonth] = await Promise.all([load(0), load(-1)])
    return {
        today: now.getDate(),
        thisMonth,
        lastMonth,
        budget,
        hasExcluded: excluded.size > 0,
    }
}

/** 圖表上方的兩行說明 */
export function describePace({ today, thisMonth, lastMonth, budget }) {
    const spent = thisMonth[today - 1]
    const lastTotal = lastMonth[lastMonth.length - 1]
    let compare = ''
    if (lastTotal > 0) {
        const diff = roundMoney(
            spent - lastMonth[Math.min(today, lastMonth.length) - 1]
        )
        compare =
            diff === 0
                ? '和上月同一天一樣'
                : `比上月同一天${diff > 0 ? '多' : '少'} ${formatCurrency(Math.abs(diff))}`
    }
    let budgetText = ''
    if (budget > 0) {
        const left = roundMoney(budget - spent)
        const daysLeft = thisMonth.length - today
        if (left < 0) budgetText = `已超出預算 ${formatCurrency(-left)}`
        else if (daysLeft === 0)
            budgetText = `預算還剩 ${formatCurrency(left)}`
        else
            budgetText = `預算還剩 ${formatCurrency(left)} · 每天可花 ${formatCurrency(Math.floor(left / daysLeft))}`
    }
    return { spent, compare, budgetText, isOver: budget > 0 && spent > budget }
}

export function renderPace(container, pace) {
    const { today, thisMonth, lastMonth, budget, hasExcluded } = pace
    const { spent, compare, budgetText, isOver } = describePace(pace)
    const hasLast = lastMonth[lastMonth.length - 1] > 0
    const W = 340
    const H = 170
    const TOP = 22
    const BOTTOM = 146
    const maxDay = Math.max(thisMonth.length, lastMonth.length)
    const max = Math.max(
        budget,
        spent,
        hasLast ? lastMonth[lastMonth.length - 1] : 0,
        1
    )
    const x = day => 6 + ((day - 1) / (maxDay - 1)) * (W - 12)
    const y = value => BOTTOM - (value / max) * (BOTTOM - TOP)
    const points = values =>
        values.map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
    const label = [
        `本月到 ${today} 日花了 ${formatCurrency(spent)}`,
        compare,
        budgetText,
    ]
        .filter(Boolean)
        .join('，')

    container.innerHTML = `
      <section class="ios-group pace">
        <p class="pace__title">本月已花</p>
        <p class="pace__amount ios-tabular">${formatCurrency(spent)}</p>
        ${compare ? `<p class="pace__sub">${compare}</p>` : ''}
        ${budgetText ? `<p class="pace__sub ${isOver ? 'is-over' : ''}">${budgetText}</p>` : ''}
        <svg class="pace__chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
          <line class="pace__axis" x1="0" y1="${BOTTOM}" x2="${W}" y2="${BOTTOM}"/>
          ${budget > 0 ? `<line class="pace__budget" x1="0" y1="${y(budget)}" x2="${W}" y2="${y(budget)}"/><text x="0" y="${y(budget) - 7}">預算 ${formatCurrency(budget)}</text>` : ''}
          ${hasLast ? `<polyline class="pace__last" points="${points(lastMonth)}"/>` : ''}
          <polyline class="pace__this" points="${points(thisMonth.slice(0, today))}"/>
          <circle class="pace__dot" cx="${x(today)}" cy="${y(spent)}" r="5"/>
          <text x="0" y="${H - 6}">1 日</text>
          <text x="${W}" y="${H - 6}" text-anchor="end">${maxDay} 日</text>
        </svg>
        <div class="pace__legend">
          <span><i></i>本月</span>
          ${hasLast ? '<span><i class="is-last"></i>上月</span>' : ''}
          ${budget > 0 ? '<span><i class="is-budget"></i>預算</span>' : ''}
        </div>
        ${hasExcluded ? '<p class="pace__legend">不含「不列入預算」的分類</p>' : ''}
      </section>`
}
