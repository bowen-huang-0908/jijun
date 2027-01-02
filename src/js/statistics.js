import {
    escapeHTML,
    formatCurrency,
    formatDateToString,
    getSafeBgColorStyle,
    getSafeIconClass,
    roundMoney,
} from './utils.js'
import { createDateRangeModal } from './datePickerModal.js'
import { computeNetCashflowBalance } from './dataService.js'
import {
    NO_GROUP,
    groupReportRowHtml,
    isAutoGroupPeriod,
    isSingleGroup,
    loadFilterGroups,
    switchGroup,
} from './groupFilter.js'
import {
    buildBuckets,
    countDays,
    getCompareRange,
    getPeriodRange,
    parseDate,
    periodLabel,
    renderBars,
    renderCategories,
    renderHeatmap,
} from './statsCharts.js'

const TYPE_NAMES = { expense: '支出', income: '收入' }
const UNIT_NAMES = { day: '每日', week: '每週', month: '每月' }

export class StatisticsManager {
    /** onViewChange：期間或篩選改變時通知頁面，同步花費步調與月曆 */
    constructor(dataService, categoryManager, onViewChange = null) {
        this.dataService = dataService
        this.categoryManager = categoryManager
        this.onViewChange = onViewChange
        this.container = null
        this.modalsContainer = null
        this.periodOffset = 0 // 0 為本期，-1 為前一期
        this.type = 'expense'
        this.stats = null
        this._loadId = 0
        this.accounts = []
        this.advancedModeEnabled = false
        this.contacts = []
        this.debtModeEnabled = false
        this.groups = []
        this.filters = {
            period: 'month',
            customStartDate: null,
            customEndDate: null,
            selectedAccountId: null, // null means all accounts
            selectedContactId: null, // null means all contacts (#MOZE-TGT)
            groupId: null,
            groupPeriod: null,
        }
    }

    async renderStatisticsPage(container) {
        this.container = container

        const advancedMode = await this.dataService.getSetting(
            'advancedAccountModeEnabled'
        )
        this.advancedModeEnabled = !!advancedMode?.value

        if (this.advancedModeEnabled) {
            this.accounts = await this.dataService.getAccounts()
        }

        // 對象（聯絡人）篩選（#MOZE-TGT）：依附欠款管理功能開關，
        // 紀錄只透過 debtId → debt.contactId 取得對象歸屬
        const debtMode = await this.dataService.getSetting(
            'debtManagementEnabled'
        )
        this.debtModeEnabled = !!debtMode?.value
        if (this.debtModeEnabled && this.dataService.getContacts) {
            try {
                this.contacts = await this.dataService.getContacts()
            } catch (e) {
                console.warn('Failed to load contacts for stats:', e)
                this.contacts = []
            }
        } else {
            this.contacts = []
        }
        // 既選的聯絡人已不存在（被刪除）時重置篩選，避免幽靈篩選
        if (
            this.filters.selectedContactId !== null &&
            !this.contacts.some(c => c.id === this.filters.selectedContactId)
        ) {
            this.filters.selectedContactId = null
        }

        const accountFilterOptions = this.accounts
            .map(
                acc =>
                    `<option value="${acc.id}">${escapeHTML(acc.name)}</option>`
            )
            .join('')

        const contactFilterOptions = this.contacts
            .map(
                c =>
                    `<option value="${c.id}">${escapeHTML(c.name)}</option>`
            )
            .join('')

        try {
            this.groups = await loadFilterGroups(this.dataService)
        } catch (e) {
            console.warn('Failed to load groups for stats:', e)
            this.groups = []
        }
        // 已選的群組被刪除時取消篩選
        if (
            isSingleGroup(this.filters.groupId) &&
            !this.groups.some(g => g.id === this.filters.groupId)
        )
            await switchGroup(this.dataService, this.filters, null)

        const filterRow = (id, label, allLabel, options) => `
            <label class="ios-row">
                <span>${label}</span>
                <select id="${id}" class="app-sheet__field">
                    <option value="all">${allLabel}</option>
                    ${options}
                </select>
            </label>`
        const filterRows = [
            this.advancedModeEnabled &&
                filterRow(
                    'stats-account-filter',
                    '帳戶',
                    '所有帳戶',
                    accountFilterOptions
                ),
            this.debtModeEnabled &&
                this.contacts.length > 0 &&
                filterRow(
                    'stats-contact-filter',
                    '對象',
                    '所有對象',
                    contactFilterOptions
                ),
            this.groups.length > 0 &&
                filterRow(
                    'stats-group-filter',
                    '群組',
                    '所有紀錄',
                    `<option value="${NO_GROUP}">不含群組</option>` +
                        this.groups
                            .map(
                                g =>
                                    `<option value="${escapeHTML(g.id)}">${escapeHTML(g.name)}</option>`
                            )
                            .join('')
                ),
        ].filter(Boolean)
        const filtersHTML = filterRows.length
            ? `<div class="stats-filters">
                <div class="ios-group app-sheet__fields">${filterRows.join('')}</div>
                <p id="stats-filter-note" class="app-sheet__footnote hidden"></p>
            </div>`
            : ''

        this.container.innerHTML = `
            <div class="flex h-10 w-full items-center justify-center rounded-full segment-track bg-gray-200/50 p-1 ">
                <button type="button" data-period="week" class="period-btn flex-1 h-full rounded-full px-2 text-sm font-medium text-wabi-text-secondary">週</button>
                <button type="button" data-period="month" class="period-btn flex-1 h-full rounded-full px-2 text-sm font-medium bg-wabi-surface text-wabi-primary shadow-sm">月</button>
                <button type="button" data-period="year" class="period-btn flex-1 h-full rounded-full px-2 text-sm font-medium text-wabi-text-secondary">年</button>
                <button type="button" data-period="custom" class="period-btn flex-1 h-full rounded-full px-2 text-sm font-medium text-wabi-text-secondary">自訂</button>
            </div>
            <div class="stats-nav">
                <button type="button" id="stats-prev" aria-label="前一期"><i class="fa-solid fa-chevron-left"></i></button>
                <button type="button" id="stats-period-label" class="ios-tabular"></button>
                <button type="button" id="stats-next" aria-label="後一期"><i class="fa-solid fa-chevron-right"></i></button>
            </div>

            ${filtersHTML}

            <section class="ios-group stats-summary">
                <p class="pace__title">總支出</p>
                <p id="stats-total-expense" class="pace__amount ios-tabular">$0</p>
                <p id="stats-average" class="pace__sub"></p>
                <p id="stats-compare" class="pace__sub"></p>
                <dl class="stats-summary__rows">
                    <div><dt>總收入</dt><dd id="stats-total-income" class="ios-tabular">$0</dd></div>
                    <div><dt>結餘</dt><dd id="stats-net-balance" class="ios-tabular">$0</dd></div>
                    <div id="stats-account-balance-card" class="hidden"><dt>帳戶餘額</dt><dd id="stats-account-balance" class="ios-tabular">$0</dd></div>
                </dl>
            </section>

            <div id="stats-pace-container"></div>

            <div class="flex h-10 w-full items-center justify-center rounded-full segment-track bg-gray-200/50 p-1 stats-type-track">
                    <button type="button" data-stats-type="expense" class="stats-type-btn flex-1 h-full rounded-full px-2 text-sm font-medium bg-wabi-surface text-wabi-primary shadow-sm">支出</button>
                    <button type="button" data-stats-type="income" class="stats-type-btn flex-1 h-full rounded-full px-2 text-sm font-medium text-wabi-text-secondary">收入</button>
            </div>
            <div id="stats-empty" class="ios-group stats-empty hidden"></div>
            <div id="stats-details">
                <p id="stats-trend-title" class="ios-section-header"></p>
                <section id="stats-trend" class="ios-group stats-card"></section>
                <p class="ios-section-header">分類占比</p>
                <section id="stats-categories" class="ios-group"></section>
                <p id="stats-top-title" class="ios-section-header"></p>
                <section id="stats-top-list" class="ios-group"></section>
            </div>

            <div id="stats-heatmap-section" class="hidden">
                <p id="stats-heatmap-title" class="ios-section-header"></p>
                <section id="stats-heatmap" class="ios-group stats-card"></section>
            </div>

            <!-- Modals container -->
            <div id="stats-modals-container"></div>
        `
        this.modalsContainer = this.container.querySelector(
            '#stats-modals-container'
        )
        this.setupEventListeners()
        await this.loadStatisticsData()
    }

    setupEventListeners() {
        this.container.querySelectorAll('.period-btn').forEach(btn => {
            btn.addEventListener('click', e => {
                const period = e.target.dataset.period
                if (period === 'custom') {
                    this.showDateRangeModal()
                } else {
                    this.filters.period = period
                    this.periodOffset = 0
                    this.updatePeriodButtons()
                    this.loadStatisticsData()
                }
            })
        })
        const on = (id, handler) =>
            this.container.querySelector(id).addEventListener('click', handler)
        const move = step => {
            this.periodOffset += step
            this.loadStatisticsData()
        }
        on('#stats-prev', () => move(-1))
        on('#stats-next', () => move(1))
        // 點期間名稱：自訂時改日期，其餘回到本期
        on('#stats-period-label', () => {
            if (this.filters.period === 'custom') this.showDateRangeModal()
            else if (this.periodOffset !== 0) move(-this.periodOffset)
        })
        this.container.querySelectorAll('.stats-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.type = btn.dataset.statsType
                this.renderDetails()
            })
        })

        if (this.advancedModeEnabled) {
            const accountFilter = this.container.querySelector(
                '#stats-account-filter'
            )
            if (accountFilter) {
                accountFilter.addEventListener('change', e => {
                    this.filters.selectedAccountId =
                        e.target.value === 'all'
                            ? null
                            : parseInt(e.target.value, 10)
                    this.loadStatisticsData()
                })
            }
        }

        const groupFilter = this.container.querySelector('#stats-group-filter')
        if (groupFilter) {
            groupFilter.value = this.filters.groupId ?? 'all'
            this.updatePeriodButtons()
            groupFilter.addEventListener('change', async e => {
                await switchGroup(
                    this.dataService,
                    this.filters,
                    e.target.value === 'all' ? null : e.target.value
                )
                this.updatePeriodButtons()
                await this.loadStatisticsData()
            })
        }

        if (this.debtModeEnabled && this.contacts.length > 0) {
            const contactFilter = this.container.querySelector(
                '#stats-contact-filter'
            )
            if (contactFilter) {
                // 還原已選定的聯絡人（render 後 DOM 重建）
                if (this.filters.selectedContactId !== null) {
                    contactFilter.value = String(this.filters.selectedContactId)
                }
                contactFilter.addEventListener('change', e => {
                    this.filters.selectedContactId =
                        e.target.value === 'all'
                            ? null
                            : parseInt(e.target.value, 10)
                    this.loadStatisticsData()
                })
            }
        }
    }

    /** 說明目前的篩選實際看的範圍 */
    _updateFilterNote() {
        const note = this.container.querySelector('#stats-filter-note')
        if (!note) return
        const { selectedContactId, customStartDate, customEndDate, groupId } =
            this.filters
        const rows = this.container.querySelector('.stats-filters .ios-group')
        rows.querySelector('.group-report-link')?.remove()
        if (isSingleGroup(groupId))
            rows.insertAdjacentHTML(
                'beforeend',
                groupReportRowHtml(groupId, 'stats')
            )
        const lines = []
        if (selectedContactId !== null)
            lines.push('只統計與該對象欠款相關的紀錄。')
        if (isAutoGroupPeriod(this.filters))
            lines.push(
                `群組整段日期：${customStartDate.replaceAll('-', '/')}–${customEndDate.replaceAll('-', '/')}`
            )
        note.innerHTML = lines.join('<br>')
        note.classList.toggle('hidden', lines.length === 0)
    }

    updatePeriodButtons() {
        this._updateSegment(
            '.period-btn',
            btn => btn.dataset.period === this.filters.period
        )
    }

    _updateSegment(selector, isActive) {
        this.container.querySelectorAll(selector).forEach(btn => {
            const active = isActive(btn)
            for (const name of ['bg-wabi-surface', 'text-wabi-primary', 'shadow-sm'])
                btn.classList.toggle(name, active)
            btn.classList.toggle('text-wabi-text-secondary', !active)
        })
    }

    /** 改看指定月份（YYYY-MM） */
    setMonth(month) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return
        const [y, m] = month.split('-').map(Number)
        const now = new Date()
        this.filters.period = 'month'
        this.periodOffset =
            (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth())
    }

    _currentRange() {
        const { period, customStartDate, customEndDate } = this.filters
        return period === 'custom' && customStartDate
            ? { startDate: customStartDate, endDate: customEndDate }
            : getPeriodRange(period, this.periodOffset)
    }

    _fetchStats({ startDate, endDate }) {
        const { selectedAccountId, selectedContactId, groupId } = this.filters
        return this.dataService.getStatistics(
            startDate,
            endDate,
            selectedAccountId,
            selectedAccountId === null,
            selectedContactId ?? null,
            groupId ?? null
        )
    }

    async loadStatisticsData() {
        const loadId = ++this._loadId
        this._updateFilterNote()
        const range = this._currentRange()
        this._updateNav(range)
        const stats = await this._fetchStats(range)
        // 連續切換時，只畫最後一次選的期間
        if (loadId !== this._loadId) return

        // Handle Account Balance display (#BAL-DRY：統一委派全站帳戶餘額單一真相源，與帳戶管理頁語意一致)
        const accountBalanceCard = this.container.querySelector(
            '#stats-account-balance-card'
        )
        if (
            this.advancedModeEnabled &&
            this.filters.selectedAccountId !== null
        ) {
            const account = this.accounts.find(
                a => a.id === this.filters.selectedAccountId
            )
            if (account) {
                let currentBalance
                if (
                    typeof this.dataService.calculateAccountCurrentBalance ===
                    'function'
                ) {
                    currentBalance =
                        await this.dataService.calculateAccountCurrentBalance(
                            account.id
                        )
                } else {
                    const allRecordsForAccount =
                        await this.dataService.getRecords({
                            accountId: this.filters.selectedAccountId,
                        })
                    const debts =
                        typeof this.dataService.getDebts === 'function'
                            ? await this.dataService.getDebts()
                            : []
                    currentBalance = computeNetCashflowBalance(
                        account.balance,
                        allRecordsForAccount,
                        debts
                    )
                }

                const accountBalanceEl = accountBalanceCard.querySelector(
                    '#stats-account-balance'
                )
                accountBalanceEl.textContent = formatCurrency(currentBalance)
                accountBalanceCard.classList.remove('hidden')
            }
        } else {
            accountBalanceCard.classList.add('hidden')
        }

        if (loadId !== this._loadId) return

        this.stats = stats
        this.range = range
        const view = this._describeView(range)
        this.updateSummaryCards(stats)
        this.renderDetails()
        this.onViewChange?.(view)
        await Promise.all([
            this._renderSummaryNotes(stats, range, view.showPace, loadId),
            this._renderYear(stats, range, view.calendarMonth, loadId),
        ])
    }

    _updateNav(range) {
        const isCustom = this.filters.period === 'custom'
        const prev = this.container.querySelector('#stats-prev')
        const next = this.container.querySelector('#stats-next')
        prev.style.visibility = next.style.visibility = isCustom
            ? 'hidden'
            : ''
        next.disabled = this.periodOffset >= 0
        this.container.querySelector('#stats-period-label').textContent =
            periodLabel(this.filters.period, range)
    }

    /** 月曆只在看一個月左右時有意義，更長的期間改用年度熱力圖 */
    _describeView(range) {
        const { period, selectedAccountId, selectedContactId, groupId } =
            this.filters
        const isMonth = period === 'month'
        const showCalendar =
            isMonth || (period === 'custom' && countDays(range) <= 62)
        return {
            calendarMonth: showCalendar ? range.startDate.slice(0, 7) : null,
            isCalendarSynced: isMonth,
            filters: { selectedAccountId, selectedContactId, groupId },
            // 花費步調固定是本月的全部支出，看別的期間或有篩選時不顯示
            showPace:
                isMonth &&
                this.periodOffset === 0 &&
                selectedAccountId === null &&
                selectedContactId === null &&
                !groupId,
        }
    }

    /** 平均與前一期比較；花費步調已經寫了比較，就不重複 */
    async _renderSummaryNotes(stats, range, showPace, loadId) {
        const { period } = this.filters
        const today = new Date()
        const end = parseDate(range.endDate)
        const elapsed = countDays({
            startDate: range.startDate,
            endDate:
                today < end && today >= parseDate(range.startDate)
                    ? formatDateToString(today)
                    : range.endDate,
        })
        this.container.querySelector('#stats-average').textContent =
            stats.totalExpense > 0 && elapsed > 1
                ? `平均每天 ${formatCurrency(Math.round(stats.totalExpense / elapsed))}`
                : ''
        const compareEl = this.container.querySelector('#stats-compare')
        compareEl.textContent = ''
        if (showPace || period === 'custom') return

        const previous = await this._fetchStats(
            getCompareRange(period, this.periodOffset)
        )
        if (loadId !== this._loadId || !(previous.totalExpense > 0)) return
        const name = {
            week: ['上週同期', '前一週'],
            month: ['上個月同期', '前一個月'],
            year: ['去年同期', '前一年'],
        }[period][this.periodOffset < 0 ? 1 : 0]
        const diff = roundMoney(stats.totalExpense - previous.totalExpense)
        compareEl.textContent =
            diff === 0
                ? `和${name}一樣`
                : `比${name}${diff > 0 ? '多' : '少'} ${formatCurrency(Math.abs(diff))}`
    }

    async _renderYear(stats, range, calendarMonth, loadId) {
        const section = this.container.querySelector('#stats-heatmap-section')
        const show = !calendarMonth && this.filters.period !== 'week'
        section.classList.toggle('hidden', !show)
        if (!show) return
        const year = Number(range.startDate.slice(0, 4))
        const yearRange = {
            startDate: `${year}-01-01`,
            endDate: `${year}-12-31`,
        }
        const { dailyTotals } =
            this.filters.period === 'year'
                ? stats
                : await this._fetchStats(yearRange)
        if (loadId !== this._loadId) return
        section.querySelector('#stats-heatmap-title').textContent =
            `${year} 年每天的支出`
        renderHeatmap(
            section.querySelector('#stats-heatmap'),
            dailyTotals,
            year
        )
    }

    /** 趨勢、分類與最大筆，依「支出／收入」切換 */
    renderDetails(expanded = false) {
        if (!this.stats) return
        const { type, stats, range, container } = this
        this._updateSegment(
            '.stats-type-btn',
            btn => btn.dataset.statsType === type
        )
        const name = TYPE_NAMES[type]
        const total = type === 'income' ? stats.totalIncome : stats.totalExpense
        const empty = container.querySelector('#stats-empty')
        empty.textContent = `這段期間沒有${name}紀錄`
        empty.classList.toggle('hidden', total > 0)
        container
            .querySelector('#stats-details')
            .classList.toggle('hidden', !(total > 0))
        if (!(total > 0)) return

        const trend = buildBuckets(stats.dailyTotals, range, type)
        container.querySelector('#stats-trend-title').textContent =
            `${UNIT_NAMES[trend.unit]}${name}`
        renderBars(container.querySelector('#stats-trend'), trend, type)

        const categories = container.querySelector('#stats-categories')
        renderCategories(
            categories,
            type === 'income' ? stats.incomeByCategory : stats.expenseByCategory,
            id => this.categoryManager.getCategoryById(type, id),
            expanded
        )
        categories
            .querySelector('.stats-more')
            ?.addEventListener('click', () => this.renderDetails(true))

        this.renderTopRecords(stats.records, type)
    }

    renderTopRecords(records, type = 'expense') {
        const top = records
            .filter(r => r.type === type)
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 5)
        this.container.querySelector('#stats-top-title').textContent =
            `金額最高的${TYPE_NAMES[type]}`
        this.container.querySelector('#stats-top-list').innerHTML = top
            .map(r => {
                const category = this.categoryManager.getCategoryById(
                    type,
                    r.category
                )
                const name =
                    category?.name ||
                    (r.category === 'others' ? '其他' : r.category)
                const icon = getSafeIconClass(
                    category?.icon,
                    'fa-solid fa-question'
                )
                const color = getSafeBgColorStyle(category?.color)
                const colorClass =
                    color.className || (color.style ? '' : 'bg-gray-400')
                // 轉帳與餘額調整不能在編輯頁打開
                const isLink =
                    r.id !== undefined &&
                    !['transfer', 'balance_adjustment'].includes(r.category)
                const tag = isLink ? 'a' : 'div'
                return `<${tag} class="ios-row"${isLink ? ` href="#add?id=${encodeURIComponent(r.id)}"` : ''}>
                <div class="ios-row-icon ${colorClass}" style="${color.style}" aria-hidden="true"><i class="${icon}"></i></div>
                <div class="stats-row__name">
                    <p class="truncate">${escapeHTML(r.description?.trim() || name)}</p>
                    <p class="stats-row__sub">${escapeHTML(String(r.date).slice(5).replace('-', '/'))} · ${escapeHTML(name)}</p>
                </div>
                <span class="stats-row__amount ios-tabular">${formatCurrency(r.amount)}</span>
            </${tag}>`
            })
            .join('')
    }

    updateSummaryCards({ totalIncome, totalExpense }) {
        const net = roundMoney(totalIncome - totalExpense)
        const set = (id, value) => {
            const el = this.container.querySelector(id)
            el.textContent = formatCurrency(value)
            return el
        }
        set('#stats-total-income', totalIncome)
        set('#stats-total-expense', totalExpense)
        set('#stats-net-balance', net).className =
            `ios-tabular ${net >= 0 ? 'text-wabi-income' : 'text-wabi-expense'}`
    }

    showDateRangeModal() {
        const modal = createDateRangeModal({
            initialStartDate: this.filters.customStartDate,
            initialEndDate: this.filters.customEndDate,
            onApply: (start, end) => {
                this.filters.period = 'custom'
                this.filters.customStartDate = start
                this.filters.customEndDate = end
                this.updatePeriodButtons()
                this.loadStatisticsData()
            },
        })
        this.modalsContainer.appendChild(modal)
    }

    /** 離開頁面後，讀取中的資料不再畫上去 */
    destroy() {
        this._loadId++
    }
}
