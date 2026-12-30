// ==================== 訂閱管理頁面 ====================
// 訂閱沿用週期性交易（recurring_transactions）與其自動入帳引擎，
// 只以選填欄位 isSubscription 區分，不新增 store、不改匯入匯出格式。
import {
    MAX_ITERATIONS,
    calculateNextDueDate,
    closeModalWithAnimation,
    customConfirm,
    escapeHTML,
    formatCurrency,
    formatDateToString,
    getSafeBgColorStyle,
    getSafeIconClass,
    showToast,
} from '../utils.js'

import {
    BASE_CURRENCY,
    buildFxFields,
    convertToTwd,
    ensureRates,
    formatForeignAmount,
    formatRate,
    formatRateDate,
    getCachedRates,
    getCurrencyName,
    pushRecentCurrency,
} from '../currencyService.js'
import { openCurrencyPicker } from '../currencyPicker.js'

const FREQUENCY_LABELS = { monthly: '每月', yearly: '每年' }

const isForeign = sub =>
    !!sub?.originalCurrency && sub.originalCurrency !== BASE_CURRENCY

/** 訂閱每期的台幣金額；外幣以手邊最新匯率估算 */
export function getTwdAmount(sub) {
    if (!isForeign(sub)) return Number(sub.amount) || 0
    const rate = getCachedRates()?.rates?.[sub.originalCurrency]
    return rate ? convertToTwd(sub.originalAmount, rate) : Number(sub.amount) || 0
}

/** 訂閱換算成每月平均金額 */
export function getMonthlyCost(sub) {
    const interval = Number(sub.interval) || 1
    const amount = getTwdAmount(sub)
    return sub.frequency === 'yearly'
        ? amount / (12 * interval)
        : amount / interval
}

/** 從 date 起到 today（含）共有幾期已到期，即儲存後會立即入帳的筆數 */
export function countDuePeriods(date, frequency, today) {
    if (!date) return 0
    const anchorDay = parseInt(date.split('-')[2], 10)
    let count = 0
    let due = date
    while (due <= today && count < MAX_ITERATIONS) {
        count++
        due = calculateNextDueDate(due, frequency, 1, anchorDay)
    }
    return count
}

/** 'YYYY-MM-DD' → '1月15日'；不同年才加上年份 */
export function formatDueDate(date, today) {
    const [year, month, day] = String(date || '').split('-')
    if (!day) return '未設定'
    const label = `${Number(month)}月${Number(day)}日`
    return year === today.slice(0, 4) ? label : `${year}年${label}`
}

export class SubscriptionsPage {
    constructor(app) {
        this.app = app
    }

    destroy() {
        document.getElementById('subscription-modal')?.remove()
    }

    async render() {
        const subs = (await this.app.dataService.getRecurringTransactions())
            .filter(tx => tx.isSubscription)
            .sort(
                (a, b) =>
                    (a.nextDueDate || '').localeCompare(b.nextDueDate || '') ||
                    a.id - b.id
            )
        const today = formatDateToString(new Date())
        const monthly = subs.reduce((sum, sub) => sum + getMonthlyCost(sub), 0)

        this.app.appContainer.innerHTML = `
            <div class="page active ios-grouped-page subscriptions-page px-4 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <div class="flex items-center justify-between mb-6">
                    <a href="#settings" class="app-sheet__btn" aria-label="返回設定"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
                    <h1 class="app-sheet__title">訂閱</h1>
                    <button type="button" id="add-subscription-btn" class="app-sheet__btn" aria-label="新增訂閱"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
                </div>
                ${
                    subs.length === 0
                        ? `<div class="ios-group subscriptions-empty">
                            <p class="subscriptions-empty__title">還沒有訂閱</p>
                            <p class="subscriptions-empty__text">加入串流、雲端空間等固定扣款，到期日會自動記一筆支出。</p>
                        </div>`
                        : `<div class="ios-group subscriptions-summary">
                            <p class="subscriptions-summary__label">平均每月</p>
                            <p id="subscriptions-monthly-total" class="subscriptions-summary__amount ios-tabular">${formatCurrency(Math.round(monthly))}</p>
                            <p class="subscriptions-summary__label">${subs.length} 項訂閱，一年約 ${formatCurrency(Math.round(monthly * 12))}</p>
                        </div>
                        <h2 class="ios-section-header">依扣款日排序</h2>
                        <div id="subscriptions-list" class="ios-group">
                            ${subs.map(sub => this._rowHtml(sub, today)).join('')}
                        </div>`
                }
                <p class="ios-section-footer">到扣款日後，下次打開 App 就會自動記帳，日期仍記在扣款日當天。${subs.some(isForeign) ? '外幣以扣款日匯率換算，這裡顯示的是估計金額。' : ''}</p>
            </div>
        `

        const page = this.app.appContainer
        page.querySelector('#add-subscription-btn').addEventListener(
            'click',
            () => this.showSubscriptionModal()
        )
        page.querySelectorAll('.subscription-row').forEach(row => {
            row.addEventListener('click', () => {
                const sub = subs.find(s => String(s.id) === row.dataset.id)
                if (sub) this.showSubscriptionModal(sub)
            })
        })
    }

    _categoryIconHtml(categoryId) {
        const cat = this.app.categoryManager.getCategoryById(
            'expense',
            categoryId
        )
        const { style, className } = getSafeBgColorStyle(
            cat?.color || 'bg-gray-400'
        )
        return `<span class="ios-row-icon ${className}" ${style ? `style="${style}"` : ''}><i class="${getSafeIconClass(cat?.icon, 'fa-solid fa-circle-question')}" aria-hidden="true"></i></span>`
    }

    _rowHtml(sub, today) {
        const frequency = FREQUENCY_LABELS[sub.frequency] || ''
        return `
            <button type="button" class="ios-row ios-settings-link subscription-row w-full text-left" data-id="${escapeHTML(String(sub.id))}">
                ${this._categoryIconHtml(sub.category)}
                <span class="flex-1 min-w-0">
                    <span class="subscription-row__name truncate">${escapeHTML(sub.description)}</span>
                    <span class="subscription-row__due">${frequency} · 下次 ${escapeHTML(formatDueDate(sub.nextDueDate, today))}</span>
                </span>
                <span class="subscription-row__amount ios-tabular">
                    <span>${formatCurrency(getTwdAmount(sub))}</span>
                    ${isForeign(sub) ? `<span class="subscription-row__due">${escapeHTML(sub.originalCurrency)} ${formatForeignAmount(sub.originalAmount)}</span>` : ''}
                </span>
                <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
            </button>`
    }

    async showSubscriptionModal(sub = null) {
        const { dataService, categoryManager } = this.app
        const advancedMode = !!(
            await dataService.getSetting('advancedAccountModeEnabled')
        )?.value
        const accounts = advancedMode ? await dataService.getAccounts() : []
        const categories = categoryManager.getAllCategories('expense')
        const today = formatDateToString(new Date())

        document.getElementById('subscription-modal')?.remove()

        const options = (items, selected) =>
            items
                .map(
                    item =>
                        `<option value="${escapeHTML(String(item.id))}" ${String(item.id) === String(selected) ? 'selected' : ''}>${escapeHTML(item.name)}</option>`
                )
                .join('')
        const frequencies = Object.entries(FREQUENCY_LABELS).map(
            ([id, name]) => ({ id, name })
        )
        const selectedCategory = sub?.category ?? categories[0]?.id

        const modal = document.createElement('div')
        modal.id = 'subscription-modal'
        modal.className =
            'app-sheet fixed inset-0 bg-black/40 z-50 flex items-end justify-center animate-fade-in'
        modal.innerHTML = `
            <div class="app-sheet__panel animate-slide-up" role="dialog" aria-modal="true" aria-labelledby="subscription-modal-title">
                <div class="app-sheet__header">
                    <button type="button" id="cancel-subscription-btn" class="app-sheet__btn" aria-label="取消"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    <h3 id="subscription-modal-title" class="app-sheet__title">${sub ? '編輯訂閱' : '新增訂閱'}</h3>
                    <button type="button" id="save-subscription-btn" class="app-sheet__btn app-sheet__btn--primary" aria-label="儲存"><i class="fa-solid fa-check" aria-hidden="true"></i></button>
                </div>
                <div class="app-sheet__body">
                    <section>
                        <div class="ios-group app-sheet__fields">
                            <label class="ios-row">
                                <span>名稱</span>
                                <input type="text" id="subscription-name" class="app-sheet__field" placeholder="例如 Netflix" autocomplete="off" value="${escapeHTML(sub?.description ?? '')}">
                            </label>
                            <button type="button" id="subscription-currency" class="ios-row">
                                <span>幣別</span>
                                <span class="app-sheet__field"></span>
                                <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
                            </button>
                            <label class="ios-row">
                                <span>金額</span>
                                <input type="number" inputmode="decimal" min="0" step="any" id="subscription-amount" class="app-sheet__field" placeholder="0" value="${escapeHTML(String((isForeign(sub) ? sub.originalAmount : sub?.amount) ?? ''))}">
                            </label>
                        </div>
                        <p id="subscription-fx-hint" class="app-sheet__footnote hidden" aria-live="polite"></p>
                    </section>
                    <section>
                        <div class="ios-group app-sheet__fields">
                            <label class="ios-row">
                                <span>週期</span>
                                <select id="subscription-frequency" class="app-sheet__field">${options(frequencies, sub?.frequency ?? 'monthly')}</select>
                            </label>
                            <label class="ios-row">
                                <span>下次扣款日</span>
                                <input type="date" id="subscription-date" class="app-sheet__field" value="${escapeHTML(sub?.nextDueDate ?? today)}">
                            </label>
                        </div>
                        <p id="subscription-date-hint" class="app-sheet__footnote" aria-live="polite"></p>
                    </section>
                    <section>
                        <div class="ios-group app-sheet__fields">
                            <label class="ios-row">
                                <span>分類</span>
                                <select id="subscription-category" class="app-sheet__field">${options(categories, selectedCategory)}</select>
                            </label>
                            ${
                                advancedMode
                                    ? `<label class="ios-row">
                                <span>帳戶</span>
                                <select id="subscription-account" class="app-sheet__field">${options(accounts, sub?.accountId ?? accounts[0]?.id)}</select>
                            </label>`
                                    : ''
                            }
                        </div>
                    </section>
                    ${
                        sub
                            ? `<section>
                        <div class="ios-group">
                            <button type="button" id="delete-subscription-btn" class="ios-row justify-center"><span class="text-wabi-expense">刪除訂閱</span></button>
                        </div>
                        <p class="app-sheet__footnote">刪除後不再自動記帳，已記下的紀錄會保留。</p>
                    </section>`
                            : ''
                    }
                </div>
            </div>
        `
        document.body.appendChild(modal)

        const field = name => modal.querySelector(`#subscription-${name}`)
        const close = () => closeModalWithAnimation(modal)

        // 幣別與匯率：先用上次存下的匯率，抓到最新的再更新
        let currency = isForeign(sub) ? sub.originalCurrency : BASE_CURRENCY
        let fx = isForeign(sub)
            ? { rate: sub.exchangeRate, date: sub.exchangeRateDate }
            : null
        const updateCurrencyUI = () => {
            field('currency').querySelector('.app-sheet__field').textContent =
                currency === BASE_CURRENCY
                    ? getCurrencyName(currency)
                    : `${currency} ${getCurrencyName(currency)}`
            const hint = field('fx-hint')
            hint.classList.toggle('hidden', !fx)
            if (!fx) return
            const twd = convertToTwd(field('amount').value, fx.rate)
            hint.textContent = `${twd > 0 ? `約 ${formatCurrency(twd)}，` : ''}1 ${currency} = ${formatRate(fx.rate)}（${formatRateDate(fx.date)}）。每次扣款依當天匯率換算。`
        }
        updateCurrencyUI()
        field('amount').addEventListener('input', updateCurrencyUI)
        if (fx) {
            ensureRates().then(rates => {
                const rate = rates?.rates?.[currency]
                if (!rate || currency === BASE_CURRENCY) return
                fx = { rate, date: rates.date }
                updateCurrencyUI()
            })
        }
        field('currency').addEventListener('click', async () => {
            const picker = openCurrencyPicker({
                current: currency,
                rates: getCachedRates(),
                onRefresh: () => ensureRates({ force: true }),
                onSelect: async code => {
                    let nextFx = null
                    if (code !== BASE_CURRENCY) {
                        const rates = await ensureRates()
                        const rate = rates?.rates?.[code]
                        if (!rate) {
                            showToast('無法取得匯率，請連線後再試', 'error')
                            return
                        }
                        nextFx = { rate, date: rates.date }
                    }
                    pushRecentCurrency(code)
                    currency = code
                    fx = nextFx
                    updateCurrencyUI()
                },
            })
            const rates = await ensureRates()
            if (rates) picker.refresh(rates)
        })

        const updateDateHint = () => {
            const date = field('date').value
            const due =
                sub && date === sub.nextDueDate
                    ? 0
                    : countDuePeriods(date, field('frequency').value, today)
            field('date-hint').textContent =
                due > 0
                    ? `儲存後會立即記下 ${due} 筆已到期的支出。`
                    : '到扣款日會自動記一筆支出。'
        }
        updateDateHint()
        field('date').addEventListener('change', updateDateHint)
        field('frequency').addEventListener('change', updateDateHint)

        modal
            .querySelector('#cancel-subscription-btn')
            .addEventListener('click', close)
        modal.addEventListener('click', e => {
            if (e.target === modal) close()
        })

        modal
            .querySelector('#delete-subscription-btn')
            ?.addEventListener('click', async () => {
                const confirmed = await customConfirm(
                    `確定要刪除「${sub.description}」嗎？已記下的紀錄會保留。`,
                    '刪除訂閱'
                )
                if (!confirmed) return
                await dataService.deleteRecurringTransaction(sub.id)
                close()
                showToast('已刪除訂閱')
                await this.render()
            })

        const saveBtn = modal.querySelector('#save-subscription-btn')
        saveBtn.addEventListener('click', async () => {
            const description = field('name').value.trim()
            const originalAmount = parseFloat(field('amount').value)
            const amount = fx
                ? convertToTwd(originalAmount, fx.rate)
                : originalAmount
            const date = field('date').value
            if (!description) return showToast('請輸入名稱', 'error')
            if (!(originalAmount > 0)) return showToast('請輸入金額', 'error')
            if (!(amount > 0)) {
                return showToast('換算後不到 1 元，請確認金額與幣別', 'error')
            }
            if (!date) return showToast('請選擇下次扣款日', 'error')

            const data = {
                description,
                amount,
                type: 'expense',
                category: field('category').value,
                frequency: field('frequency').value,
                interval: 1,
                isSubscription: true,
                ...buildFxFields({
                    currency,
                    originalAmount,
                    rate: fx?.rate,
                    rateDate: fx?.date,
                    clear: isForeign(sub),
                }),
            }
            const accountId = parseInt(field('account')?.value, 10)
            if (accountId) data.accountId = accountId
            else if (!sub) data.accountId = null
            // 日期沒改就不動 startDate：它是月底收斂的錨定日（31 日 → 2/28 → 3/31）
            if (!sub || date !== sub.nextDueDate) {
                data.startDate = date
                data.nextDueDate = date
            }

            saveBtn.disabled = true
            try {
                if (sub) {
                    await dataService.updateRecurringTransaction(sub.id, data)
                } else {
                    await dataService.addRecurringTransaction({
                        ...data,
                        skipRules: null,
                    })
                }
                const recorded = await this.app.processRecurringTransactions()
                close()
                showToast(
                    `${sub ? '已更新訂閱' : '已新增訂閱'}${recorded ? `，並記下 ${recorded} 筆支出` : ''}`
                )
                await this.render()
            } catch (error) {
                console.error('儲存訂閱失敗:', error)
                showToast('儲存失敗，請再試一次', 'error')
                saveBtn.disabled = false
            }
        })
    }
}
