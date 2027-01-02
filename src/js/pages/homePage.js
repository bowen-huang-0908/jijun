import {
    formatCurrency,
    formatDateToString,
    getMonthRange,
    escapeHTML,
    getSafeIconClass,
    getSafeBgColorStyle,
    getSafeHexColor,
    roundMoney,
    showToast,
    customConfirm,
} from '../utils.js'
import Sortable from 'sortablejs'
import { setupLargeTitle } from '../iosNavBar.js'
import { openAppSheet } from '../appSheet.js'
import { getCompareRange } from '../statsCharts.js'
import {
    backupWithUI,
    getLastBackupAt,
    getSnoozeUntil,
    isBackupDue,
    daysSince,
    snoozeBackupReminder,
} from '../backupService.js'

/** 距離本月幾個月，過去為負數 */
function monthsFromNow(month, now = new Date()) {
    const [y, m] = month.split('-').map(Number)
    return (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth())
}

export class HomePage {
    constructor(app) {
        this.app = app
        this._loadToken = 0
        this._budgetToken = 0
    }

    async render() {
        const activeLedger = this.app.ledgerManager.getActiveLedger()
        const ledgerCount = this.app.ledgerManager.getAllLedgers().length

        this.app.appContainer.innerHTML = `
            <div class="page active ios-grouped-page p-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <!-- iOS 收合小標題列（大標題捲出後淡入） -->
                <div id="home-navbar-anchor" class="ios-navbar-anchor -mt-4" aria-hidden="true">
                    <div class="ios-navbar"><button type="button" class="ios-navbar-title" tabindex="-1"><span></span><i class="fa-solid fa-chevron-down text-xs text-wabi-primary"></i></button></div>
                </div>
                <!-- Header：iOS 大標題 -->
                <div class="flex items-center justify-between mt-6 mb-5">
                    <button id="home-month-selector-btn" class="ios-large-title ios-tabular bg-transparent border-0 focus:ring-0 flex items-center gap-2">
                        <span id="home-month-display"></span>
                        <i class="fa-solid fa-chevron-down text-base text-wabi-primary"></i>
                    </button>
                    <div class="flex items-center gap-2">
                        ${
                            ledgerCount > 1
                                ? `
                        <button id="home-ledger-btn" class="flex items-center gap-2 px-2.5 py-1.5 bg-wabi-primary/5 rounded-full border border-wabi-border hover:bg-wabi-primary/10 transition-colors md:hidden" title="切換帳本">
                            <div class="flex items-center justify-center rounded text-white shrink-0 size-6 text-xs" style="background-color: ${getSafeHexColor(activeLedger?.color)}">
                                <i class="${getSafeIconClass(activeLedger?.icon, 'fa-solid fa-book')} text-[10px]"></i>
                            </div>
                            <span class="text-xs font-medium text-wabi-text-primary max-w-[60px] truncate">${escapeHTML(activeLedger?.name || '預設帳本')}</span>
                        </button>`
                                : ''
                        }
                        <div class="home-month-nav">
                            <button type="button" id="home-prev-month" aria-label="上個月"><i class="fa-solid fa-chevron-left"></i></button>
                            <button type="button" id="home-next-month" aria-label="下個月"><i class="fa-solid fa-chevron-right"></i></button>
                        </div>
                    </div>
                </div>

                <!-- 備份提醒（超過 7 天未備份才顯示） -->
                <div id="home-backup-reminder" class="hidden"></div>

                <!-- 本月總覽：點一下看該月的收支分析 -->
                <a id="home-summary" href="#stats" class="ios-group stats-summary home-summary">
                    <span class="home-summary__head"><span id="home-summary-title" class="pace__title">本月支出</span><i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i></span>
                    <span id="home-expense" class="pace__amount ios-tabular">$0</span>
                    <span id="home-compare" class="pace__sub"></span>
                    <span class="home-summary__cells">
                        <span><span class="home-debt__label">收入</span><span id="home-income" class="home-summary__value ios-tabular text-wabi-income">$0</span></span>
                        <span><span class="home-debt__label">結餘</span><span id="home-balance" class="home-summary__value ios-tabular">$0</span></span>
                    </span>
                </a>

                <!-- Budget Widget -->
                <div id="budget-widget-container"></div>

                <!-- Recent Transactions -->
                <div class="mb-6">
                    <div class="flex justify-between items-end">
                        <h3 class="home-section-title">今日紀錄</h3>
                        <span id="home-today-total" class="ios-tabular text-[17px] text-wabi-text-secondary px-4 pb-1.5"></span>
                    </div>
                    <div id="recent-records-container" class="ios-group"></div>
                </div>

                <!-- Debt Summary Widget -->
                <div id="debt-summary-container"></div>

                <!-- Group Balance Widget -->
                <div id="group-balance-container"></div>

                <!-- Plugin Widgets -->
                <div class="flex items-end justify-between mt-6">
                     <h3 class="home-section-title">小工具</h3>
                     <button id="manage-widgets-btn" class="text-[15px] text-wabi-primary px-4 pb-1.5">
                        調整順序
                     </button>
                </div>
                <div id="plugin-home-widgets" class="mb-12"></div>

                <!-- Footer (Privacy Policy Link for Google OAuth review) -->
                <div class="pt-8 border-t border-wabi-border/50 text-center text-xs text-wabi-text-secondary opacity-60">
                    <div class="flex justify-center gap-3 mb-1.5">
                        <a href="#privacy" class="hover:underline">隱私權政策</a>
                        <span>•</span>
                        <a href="#license" class="hover:underline">授權條款</a>
                    </div>
                    <p>&copy; 2025 The walking fish 步行魚. All rights reserved.</p>
                </div>
            </div>
        `
        this.setupEventListeners()
        await this.populateHomeMonthFilter()

        // iOS 大標題捲動收合
        const monthBtn = document.getElementById('home-month-selector-btn')
        setupLargeTitle({
            anchor: document.getElementById('home-navbar-anchor'),
            largeTitle: monthBtn,
            getTitle: () =>
                document.getElementById('home-month-display')?.textContent,
            onTitleClick: () => monthBtn?.click(),
        })
        this.app.pluginManager.renderHomeWidgets(
            document.getElementById('plugin-home-widgets')
        )

        // Manage Widgets Handler
        const manageWidgetsBtn = document.getElementById('manage-widgets-btn')
        if (manageWidgetsBtn) {
            manageWidgetsBtn.addEventListener('click', () =>
                this.showWidgetOrderModal()
            )
        }

        await this.loadHomePageData()
    }

    setupEventListeners() {
        const monthSelectorBtn = document.getElementById(
            'home-month-selector-btn'
        )
        monthSelectorBtn?.addEventListener('click', () =>
            this.showMonthPicker()
        )
        const step = (id, delta) =>
            document.getElementById(id)?.addEventListener('click', () => {
                const [y, m] = this._month().split('-').map(Number)
                this._showMonth(
                    formatDateToString(new Date(y, m - 1 + delta, 1)).slice(0, 7)
                )
            })
        step('home-prev-month', -1)
        step('home-next-month', 1)
        const homeLedgerBtn = document.getElementById('home-ledger-btn')
        if (homeLedgerBtn) {
            homeLedgerBtn.addEventListener('click', () =>
                this.app.showLedgerSwitcherPopup()
            )
        }
    }

    /** 目前選的月份（YYYY-MM） */
    _month() {
        return document
            .getElementById('home-month-display')
            .textContent.replace(' / ', '-')
    }

    _showMonth(month) {
        document.getElementById('home-month-display').textContent =
            month.replace('-', ' / ')
        return this.loadHomePageData(month)
    }

    async populateHomeMonthFilter() {
        const currentMonth = formatDateToString(new Date()).slice(0, 7)

        // Update the display for the new button
        const monthDisplay = document.getElementById('home-month-display')
        if (monthDisplay) {
            monthDisplay.textContent = currentMonth.replace('-', ' / ')
        }
    }

    async loadHomePageData(selectedMonthString = null) {
        const token = ++this._loadToken
        const selectedMonth = selectedMonthString || this._month()
        const year = parseInt(selectedMonth.split('-')[0], 10)
        const month = parseInt(selectedMonth.split('-')[1], 10) - 1
        const { startDate, endDate } = getMonthRange(year, month)

        const offset = monthsFromNow(selectedMonth)
        const compareRange =
            offset <= 0 ? getCompareRange('month', offset) : null
        const [stats, allRecords, previous] = await Promise.all([
            this.app.dataService.getStatistics(startDate, endDate, null, true), // Exclude transfers from totals
            this.app.dataService.getRecords(),
            compareRange &&
                this.app.dataService.getStatistics(
                    compareRange.startDate,
                    compareRange.endDate,
                    null,
                    true
                ),
        ])
        if (token !== this._loadToken) return
        this.renderBackupReminder(allRecords.length > 0)
        // 首頁只顯示「今日紀錄」，並在標題右側顯示今日支出總額
        const todayStr = formatDateToString(new Date())
        const recentRecords = allRecords.filter(r => r.date === todayStr)
        const NON_SPENDING = new Set([
            'transfer',
            'balance_adjustment',
            'debt_collection',
            'debt_repayment',
        ])
        const todayExpense = recentRecords
            .filter(
                r =>
                    r.type === 'expense' &&
                    !NON_SPENDING.has(r.category) &&
                    !r.description?.startsWith('[卡費扣繳]') &&
                    !r.description?.startsWith('[自動扣款]')
            )
            .reduce((sum, r) => sum + (Number(r.amount) || 0), 0)

        const balanceEl = document.getElementById('home-balance')
        if (!balanceEl) return

        const balance = roundMoney(stats.totalIncome - stats.totalExpense)
        balanceEl.textContent = formatCurrency(balance)
        balanceEl.classList.toggle('text-wabi-expense', balance < 0)
        document.getElementById('home-income').textContent = formatCurrency(
            stats.totalIncome
        )
        document.getElementById('home-expense').textContent = formatCurrency(
            stats.totalExpense
        )
        this._renderSummaryNotes(selectedMonth, offset, stats, previous)

        const todayTotalEl = document.getElementById('home-today-total')
        if (todayTotalEl) todayTotalEl.textContent = formatCurrency(todayExpense)

        const container = document.getElementById('recent-records-container')
        if (!container) return

        if (recentRecords.length === 0) {
            container.innerHTML = `<p class="text-center text-wabi-text-secondary py-6">今天還沒有紀錄</p>`
        } else {
            container.innerHTML = recentRecords
                .map(record => {
                    const isIncome = record.type === 'income'
                    let icon, name, color

                    if (record.category === 'transfer') {
                        icon = 'fa-solid fa-money-bill-transfer'
                        name = '帳戶間轉帳'
                        color = 'bg-gray-400'
                    } else if (record.category === 'balance_adjustment') {
                        icon = 'fa-solid fa-scale-balanced'
                        name = '帳務差額'
                        color = 'bg-purple-500'
                    } else {
                        const category =
                            this.app.categoryManager.getCategoryById(
                                record.type,
                                record.category
                            )
                        icon = getSafeIconClass(category?.icon, 'fa-solid fa-question')
                        name = category?.name || '未分類'
                        color = category?.color || 'bg-gray-400'
                    }

                    // #SEC05：歷史髒 color 走全站白名單（hex 或 bg-* class，髒值雙空→不輸出屬性）
                    const safeBg = getSafeBgColorStyle(color)
                    const colorStyle = safeBg.style
                        ? `style="${safeBg.style}"`
                        : ''
                    const colorClass = safeBg.className

                    const isTransfer =
                        record.category === 'transfer' ||
                        record.type === 'transfer'
                    const amountColor = isTransfer
                        ? 'text-wabi-text-secondary'
                        : isIncome
                          ? 'text-wabi-income'
                          : 'text-wabi-expense'
                    const amountPrefix = isTransfer ? '' : isIncome ? '+' : '-'

                    // 轉帳與餘額調整不能在編輯頁打開
                    const isLink =
                        !isTransfer && record.category !== 'balance_adjustment'
                    const tag = isLink ? 'a' : 'div'

                    return `
                    <${tag} class="ios-row"${isLink ? ` href="#add?id=${encodeURIComponent(record.id)}"` : ''}>
                        <div class="ios-row-icon ios-row-icon--lg ${colorClass}" ${colorStyle} role="img" aria-label="${escapeHTML(name)}" title="${escapeHTML(name)}">
                            <i class="${icon}"></i>
                        </div>
                        <div class="flex-1 min-w-0">
                            <p class="text-[17px] leading-[22px] text-wabi-text-primary line-clamp-2 break-all">${escapeHTML(record.description?.trim() || name)}</p>
                        </div>
                        <p class="shrink-0 ios-tabular text-[17px] leading-[22px] ${amountColor}">${amountPrefix}${formatCurrency(record.amount)}</p>
                    </${tag}>
                `
                })
                .join('')
        }

        await Promise.all([
            this.loadBudgetWidget(selectedMonth).catch(e =>
                console.warn('Failed to load budget widget:', e)
            ),
            this.loadDebtSummary().catch(e =>
                console.warn('Failed to load debt summary:', e)
            ),
            this.loadGroupBalance().catch(e =>
                console.warn('Failed to load group balance:', e)
            ),
        ])
    }

    /** 標題、與上個月的比較、連到該月的收支分析，以及「下個月」能不能按 */
    _renderSummaryNotes(month, offset, stats, previous) {
        const title = document.getElementById('home-summary-title')
        if (!title) return
        const [y, m] = month.split('-').map(Number)
        title.textContent = offset === 0 ? '本月支出' : `${y} 年 ${m} 月支出`
        document.getElementById('home-summary').href = `#stats?month=${month}`
        document.getElementById('home-next-month').disabled = offset >= 0

        let text = ''
        if (previous?.totalExpense > 0) {
            const diff = roundMoney(stats.totalExpense - previous.totalExpense)
            const name = offset === 0 ? '上個月同期' : '前一個月'
            text =
                diff === 0
                    ? `和${name}一樣`
                    : `比${name}${diff > 0 ? '多' : '少'} ${formatCurrency(Math.abs(diff))}`
        }
        document.getElementById('home-compare').textContent = text
    }

    async loadGroupBalance() {
        const container = document.getElementById('group-balance-container')
        if (!container) return

        // 檢查功能開關（支援 debtManagementEnabled 或 groupManagementEnabled）
        const debtEnabledSetting = await this.app.dataService.getSetting(
            'debtManagementEnabled'
        )
        const groupEnabledSetting = await this.app.dataService.getSetting(
            'groupManagementEnabled'
        )
        const isEnabled =
            (groupEnabledSetting?.value ?? true) ||
            (debtEnabledSetting?.value ?? true)
        if (!isEnabled) {
            container.innerHTML = ''
            return
        }

        try {
            const groups = await this.app.dataService.getGroups()
            const unsettled = groups.filter(g => !g.settled && g.netAmount !== 0)
            if (unsettled.length === 0) {
                container.innerHTML = ''
                return
            }

            const grandTotal = unsettled.reduce((s, g) => s + g.netAmount, 0)
            const money = (amount, extra = '') =>
                `<span class="ios-tabular shrink-0 ${extra} ${amount >= 0 ? 'text-wabi-income' : 'text-wabi-expense'}">${amount >= 0 ? '+' : '-'}${formatCurrency(Math.abs(amount))}</span>`
            // 最多顯示 5 個，其餘到群組頁看
            const html = `
                <div class="mb-6 home-groups">
                    <div class="flex justify-between items-end">
                        <h3 class="home-section-title">未結清群組</h3>
                        <span class="px-4 pb-1.5 text-[17px]">${money(grandTotal)}</span>
                    </div>
                    <div class="ios-group">
                        ${unsettled
                            .slice(0, 5)
                            .map(g => {
                                const dates =
                                    g.dateFrom && g.dateTo
                                        ? `${g.dateFrom} ~ ${g.dateTo}`
                                        : g.dateFrom || '尚無紀錄'
                                return `
                        <a href="#group?id=${encodeURIComponent(g.id)}" class="ios-row">
                            <span class="stats-row__name">
                                <span class="block truncate">${escapeHTML(g.name)}</span>
                                <span class="block stats-row__sub">${g.recordCount}筆 · ${dates}</span>
                            </span>
                            ${money(g.netAmount)}
                            <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
                        </a>`
                            })
                            .join('')}
                        ${unsettled.length > 5 ? `<a href="#groups" class="ios-row text-wabi-primary">查看全部 ${unsettled.length} 個群組</a>` : ''}
                    </div>
                </div>
            `

            container.innerHTML = html
        } catch (e) {
            console.warn('Failed to load group balance:', e)
            container.innerHTML = ''
        }
    }

    async loadDebtSummary() {
        const container = document.getElementById('debt-summary-container')
        if (!container) return

        // Only show if debt feature is enabled
        const debtEnabledSetting = await this.app.dataService.getSetting(
            'debtManagementEnabled'
        )
        const debtEnabled = !!debtEnabledSetting?.value
        if (!debtEnabled) {
            container.innerHTML = ''
            return
        }

        try {
            const summary = await this.app.dataService.getDebtSummary()
            const { totalReceivable, totalPayable } = summary

            const hasDebts = totalReceivable > 0 || totalPayable > 0
            const cell = (label, amount, colorClass) => `
                <span class="home-debt__cell">
                    <span class="home-debt__label">${label}</span>
                    <span class="home-debt__amount ios-tabular ${amount > 0 ? colorClass : 'text-wabi-text-secondary'}">${formatCurrency(amount)}</span>
                </span>`

            container.innerHTML = `
                <div class="home-debt ios-group">
                    <a href="#debts" class="home-debt__link" aria-label="查看欠款">
                        ${
                            hasDebts
                                ? cell('別人欠我', totalReceivable, 'text-wabi-income') +
                                  cell('我欠別人', totalPayable, 'text-wabi-expense')
                                : `<span class="home-debt__cell">
                            <span class="home-debt__title">欠款</span>
                            <span class="home-debt__label">沒有未結清的欠款</span>
                        </span>`
                        }
                    </a>
                    <button type="button" id="home-add-debt-btn" class="home-debt__add" aria-label="新增欠款"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
                </div>
            `
            container
                .querySelector('#home-add-debt-btn')
                .addEventListener('click', () => {
                    const dm = this.app.debtManager
                    dm.onChange = () => this.loadHomePageData()
                    dm.showAddDebtModal()
                })
        } catch (e) {
            console.warn('Failed to load debt summary:', e)
            container.innerHTML = ''
        }
    }

    renderBackupReminder(hasRecords) {
        const box = document.getElementById('home-backup-reminder')
        if (!box) return
        const lastBackupAt = getLastBackupAt()
        const due = isBackupDue({
            lastBackupAt,
            snoozeUntil: getSnoozeUntil(),
            hasRecords,
        })
        if (!due) {
            box.className = 'hidden'
            box.innerHTML = ''
            return
        }
        const d = daysSince(lastBackupAt)
        const text = d === null ? '還沒有備份過記帳資料' : `已經 ${d} 天沒有備份`
        box.className = 'ios-group flex items-center gap-3 p-4 mb-6'
        box.innerHTML = `
            <div class="ios-row-icon bg-blue-500 shrink-0"><i class="fa-solid fa-cloud-arrow-up"></i></div>
            <div class="flex-1 min-w-0">
                <p class="text-[15px] font-semibold text-wabi-text-primary">${text}</p>
                <p class="text-[13px] text-wabi-text-secondary">刪除 App 可能會連資料一起刪除</p>
            </div>
            <button type="button" id="home-backup-now" class="shrink-0 rounded-full bg-wabi-primary text-white text-[15px] font-semibold px-4 py-1.5">備份</button>
            <button type="button" id="home-backup-later" class="shrink-0 text-wabi-text-secondary px-1" aria-label="明天再提醒"><i class="fa-solid fa-xmark"></i></button>
        `
        box.querySelector('#home-backup-now').addEventListener('click', async () => {
            const ok = await backupWithUI(this.app.dataService, {
                showToast,
                customConfirm,
            })
            if (ok) this.renderBackupReminder(hasRecords)
        })
        box.querySelector('#home-backup-later').addEventListener('click', () => {
            snoozeBackupReminder()
            this.renderBackupReminder(hasRecords)
        })
    }

    async loadBudgetWidget(targetMonth = null) {
        const token = ++this._budgetToken
        const container = document.getElementById('budget-widget-container')
        if (!container) return
        const selectedMonth =
            targetMonth ||
            document
                .getElementById('home-month-display')
                ?.textContent?.replace(/\s+/g, '')
                ?.replace('/', '-')
                ?.trim() ||
            null
        const html =
            await this.app.budgetManager.renderBudgetWidget(selectedMonth)
        if (token !== this._budgetToken || !container.isConnected) return
        container.innerHTML = html
        // Re-bind events for the new widget content
        const editBudgetBtn = document.getElementById('edit-budget-btn')
        if (editBudgetBtn) {
            editBudgetBtn.addEventListener('click', () =>
                this.app.budgetManager.showBudgetModal()
            )
        }
        const setBudgetBtn = document.getElementById('set-budget-btn')
        if (setBudgetBtn) {
            setBudgetBtn.addEventListener('click', () =>
                this.app.budgetManager.showBudgetModal()
            )
        }
    }

    showMonthPicker() {
        const current = this._month()
        const thisMonth = formatDateToString(new Date()).slice(0, 7)
        let year = Number(current.slice(0, 4))
        const { modal, close } = openAppSheet({
            id: 'month-picker-modal',
            title: '選擇月份',
            cancelId: 'close-month-picker',
            body: '<div id="month-picker-body"></div>',
        })
        const body = modal.querySelector('#month-picker-body')
        const draw = () => {
            body.innerHTML = `
                <div class="stats-nav">
                    <button type="button" data-year="-1" aria-label="前一年"><i class="fa-solid fa-chevron-left"></i></button>
                    <strong class="ios-tabular">${year} 年</strong>
                    <button type="button" data-year="1" aria-label="後一年"><i class="fa-solid fa-chevron-right"></i></button>
                </div>
                <div class="date-range-chips">
                    ${Array.from({ length: 12 }, (_, i) => {
                        const month = `${year}-${String(i + 1).padStart(2, '0')}`
                        return `<button type="button" data-month="${month}" class="debt-chip${month === current ? ' is-selected' : ''}" aria-pressed="${month === current}">${i + 1}月</button>`
                    }).join('')}
                </div>
                ${current === thisMonth ? '' : `<button type="button" data-month="${thisMonth}" class="month-picker__today">回到本月</button>`}`
        }
        draw()
        body.addEventListener('click', e => {
            const button = e.target.closest('button')
            if (button?.dataset.year) {
                year += Number(button.dataset.year)
                draw()
            } else if (button?.dataset.month) {
                close()
                this._showMonth(button.dataset.month)
            }
        })
    }

    showWidgetOrderModal() {
        const renderList = () => {
            const order = this.app.pluginManager.widgetOrder
            const activeWidgets = order.filter(id =>
                this.app.pluginManager.homeWidgets.has(id)
            )
            const hiddenWidgets = this.app.pluginManager.hiddenWidgets

            if (activeWidgets.length === 0)
                return '<p class="app-sheet__empty">沒有可用的小工具</p>'

            return activeWidgets
                .map((id, _index) => {
                    const name =
                        this.app.pluginManager.getPluginName(id) || '未知小工具'
                    const isHidden = hiddenWidgets.includes(id)
                    const eyeIcon = isHidden ? 'fa-eye-slash' : 'fa-eye'
                    const eyeColor = isHidden
                        ? 'text-wabi-text-secondary'
                        : 'text-wabi-primary'
                    const opacityClass = isHidden ? 'opacity-50' : ''

                    const safeId = escapeHTML(String(id))
                    const safeName = escapeHTML(String(name))

                    return `
                   <div class="sortable-item ios-row ${opacityClass}" data-id="${safeId}">
                       <span class="drag-handle cursor-grab text-wabi-text-secondary px-1 touch-none shrink-0"><i class="fa-solid fa-grip-vertical" aria-hidden="true"></i></span>
                       <span class="stats-row__name truncate">${safeName}</span>
                       <button type="button" class="toggle-hide-btn size-11 shrink-0 ${eyeColor}" data-id="${safeId}" aria-label="顯示或隱藏">
                           <i class="fa-solid ${eyeIcon}"></i>
                       </button>
                   </div>
                `
                })
                .join('')
        }

        const { modal } = openAppSheet({
            id: 'widget-order-modal',
            title: '調整小工具',
            cancelId: 'close-widget-modal',
            zClass: 'z-[60]',
            body: `<div id="widget-order-list" class="ios-group">${renderList()}</div>
                <p class="app-sheet__footnote">拖曳調整順序，點眼睛切換顯示。</p>`,
            // 關閉後立刻反映在首頁
            onClose: () =>
                this.app.pluginManager.renderHomeWidgets(
                    document.getElementById('plugin-home-widgets')
                ),
        })

        const listEl = modal.querySelector('#widget-order-list')

        const _sortableInstance = new Sortable(listEl, {
            animation: 150,
            handle: '.drag-handle',
            ghostClass: 'opacity-50',
            onEnd: async () => {
                const items = listEl.querySelectorAll('.sortable-item')
                const newOrder = Array.from(items).map(item => item.dataset.id)
                this.app.pluginManager.widgetOrder = newOrder
                await this.app.pluginManager.saveWidgetOrder()
            },
        })

        const bindEvents = () => {
            modal.querySelectorAll('.toggle-hide-btn').forEach(btn => {
                btn.addEventListener('click', async _e => {
                    const id = btn.dataset.id
                    const hiddenWidgets = this.app.pluginManager.hiddenWidgets

                    if (hiddenWidgets.includes(id)) {
                        this.app.pluginManager.hiddenWidgets =
                            hiddenWidgets.filter(wId => wId !== id)
                    } else {
                        this.app.pluginManager.hiddenWidgets.push(id)
                    }

                    await this.app.pluginManager.saveHiddenWidgets()

                    // Update UI for the specific item without re-rendering the whole list (to avoid interrupting sortable)
                    const itemEl = btn.closest('.sortable-item')
                    const icon = btn.querySelector('i')

                    if (this.app.pluginManager.hiddenWidgets.includes(id)) {
                        icon.classList.remove('fa-eye')
                        icon.classList.add('fa-eye-slash')
                        btn.classList.remove('text-wabi-primary')
                        btn.classList.add('text-wabi-text-secondary')
                        itemEl.classList.add('opacity-50')
                    } else {
                        icon.classList.remove('fa-eye-slash')
                        icon.classList.add('fa-eye')
                        btn.classList.remove('text-wabi-text-secondary')
                        btn.classList.add('text-wabi-primary')
                        itemEl.classList.remove('opacity-50')
                    }
                })
            })
        }
        bindEvents()
    }
}
