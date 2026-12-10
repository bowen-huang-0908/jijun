import {
    formatCurrency,
    formatDate,
    formatDateToString,
    getMonthRange,
    escapeHTML,
    getSafeIconClass,
    getSafeBgColorStyle,
    getSafeHexColor,
    showToast,
    customConfirm,
} from '../utils.js'
import Sortable from 'sortablejs'
import { setupLargeTitle } from '../iosNavBar.js'
import {
    backupWithUI,
    getLastBackupAt,
    getSnoozeUntil,
    isBackupDue,
    daysSince,
    snoozeBackupReminder,
} from '../backupService.js'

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
                        <a href="#settings" class="flex items-center justify-center size-9 rounded-full bg-wabi-surface text-wabi-primary" aria-label="設定">
                            <i class="fa-solid fa-gear text-base"></i>
                        </a>
                    </div>
                </div>

                <!-- 備份提醒（超過 7 天未備份才顯示） -->
                <div id="home-backup-reminder" class="hidden"></div>

                <!-- Balance Card -->
                <div class="ios-group p-5 mb-8">
                    <p class="text-center text-wabi-text-secondary text-[15px]">本月結餘</p>
                    <p id="home-balance" class="ios-tabular text-center text-wabi-text-primary text-4xl font-bold tracking-tight mt-1">$0</p>
                    <div class="flex pt-4 mt-4 border-t-[0.5px] border-wabi-text-primary/15">
                        <div class="flex-1 text-center">
                            <p class="text-[13px] text-wabi-text-secondary">總收入</p>
                            <p id="home-income" class="ios-tabular text-[17px] font-semibold text-wabi-income">$0</p>
                        </div>
                        <div class="w-px bg-wabi-text-primary/10"></div>
                        <div class="flex-1 text-center">
                            <p class="text-[13px] text-wabi-text-secondary">總支出</p>
                            <p id="home-expense" class="ios-tabular text-[17px] font-semibold text-wabi-expense">$0</p>
                        </div>
                    </div>
                </div>

                <!-- Budget Widget -->
                <div id="budget-widget-container"></div>

                <!-- Debt Summary Widget -->
                <div id="debt-summary-container"></div>

                <!-- Group Balance Widget -->
                <div id="group-balance-container"></div>

                <!-- Plugin Widgets -->
                <div class="flex items-end justify-between mt-6">
                     <h3 class="ios-section-header">小工具</h3>
                     <button id="manage-widgets-btn" class="text-[15px] text-wabi-primary px-4 pb-1.5">
                        調整順序
                     </button>
                </div>
                <div id="plugin-home-widgets" class="mb-6"></div>

                <!-- Recent Transactions -->
                <div class="mb-12">
                    <div class="flex justify-between items-end">
                        <h3 class="ios-section-header !text-[20px] !leading-[25px] !font-bold !text-wabi-text-primary">今日紀錄</h3>
                        <span id="home-today-total" class="ios-tabular text-[17px] text-wabi-text-secondary px-4 pb-1.5"></span>
                    </div>
                    <div id="recent-records-container" class="ios-group"></div>
                </div>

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
        if (monthSelectorBtn) {
            monthSelectorBtn.addEventListener('click', () => {
                const currentMonthDisplay =
                    document.getElementById('home-month-display').textContent
                const [year, month] = currentMonthDisplay
                    .split(' / ')
                    .map(Number)
                this.showMonthYearPickerModal(
                    year,
                    month - 1,
                    newMonthString => {
                        this.loadHomePageData(newMonthString)
                    }
                )
            })
        }
        const homeLedgerBtn = document.getElementById('home-ledger-btn')
        if (homeLedgerBtn) {
            homeLedgerBtn.addEventListener('click', () =>
                this.app.showLedgerSwitcherPopup()
            )
        }
    }

    async populateHomeMonthFilter() {
        const allRecords = await this.app.dataService.getRecords()
        const months = [...new Set(allRecords.map(r => r.date.slice(0, 7)))]
            .sort()
            .reverse()

        const currentMonth = formatDateToString(new Date()).slice(0, 7)
        if (!months.includes(currentMonth)) {
            months.unshift(currentMonth)
        }

        // Update the display for the new button
        const monthDisplay = document.getElementById('home-month-display')
        if (monthDisplay) {
            monthDisplay.textContent = currentMonth.replace('-', ' / ')
        }
    }

    async loadHomePageData(selectedMonthString = null) {
        const token = ++this._loadToken
        const selectedMonth =
            selectedMonthString ||
            document
                .getElementById('home-month-display')
                .textContent.replace(' / ', '-')

        const year = parseInt(selectedMonth.split('-')[0], 10)
        const month = parseInt(selectedMonth.split('-')[1], 10) - 1
        const { startDate, endDate } = getMonthRange(year, month)

        const [stats, allRecords] = await Promise.all([
            this.app.dataService.getStatistics(startDate, endDate, null, true), // Exclude transfers from totals
            this.app.dataService.getRecords(),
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

        const balanceCardTitle = document.querySelector(
            '.page.active .bg-wabi-surface p:first-child'
        )
        if (balanceCardTitle) {
            balanceCardTitle.textContent = `${selectedMonth.replace('-', ' / ')} 結餘`
        }

        const balanceEl = document.getElementById('home-balance')
        if (!balanceEl) return

        balanceEl.textContent = formatCurrency(
            stats.totalIncome - stats.totalExpense
        )
        document.getElementById('home-income').textContent = formatCurrency(
            stats.totalIncome
        )
        document.getElementById('home-expense').textContent = formatCurrency(
            stats.totalExpense
        )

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

                    return `
                    <div class="ios-row">
                        <div class="ios-row-icon ios-row-icon--lg ${colorClass}" ${colorStyle} role="img" aria-label="${escapeHTML(name)}" title="${escapeHTML(name)}">
                            <i class="${icon}"></i>
                        </div>
                        <div class="flex-1 min-w-0">
                            <p class="text-[17px] leading-[22px] text-wabi-text-primary line-clamp-2 break-all">${escapeHTML(record.description?.trim() || name)}</p>
                        </div>
                        <div class="text-right shrink-0">
                            <p class="ios-tabular text-[17px] leading-[22px] ${amountColor}">${amountPrefix}${formatCurrency(record.amount)}</p>
                            <p class="text-[13px] leading-[18px] text-wabi-text-secondary">${formatDate(record.date, 'short')}</p>
                        </div>
                    </div>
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
            const sign = grandTotal >= 0 ? '+' : '-'
            const absTotal = Math.abs(grandTotal)

            let html = `
                <a href="#debts" class="bg-wabi-surface rounded-3xl shadow-sm border border-wabi-border p-4 mb-6 flex items-center justify-between hover:border-emerald-500/30 transition-colors block">
                    <div class="flex items-center gap-3">
                        <div class="flex items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 shrink-0 size-10">
                            <i class="fa-solid fa-layer-group text-lg"></i>
                        </div>
                        <div>
                            <p class="text-sm font-medium text-wabi-text-secondary">未結清群組</p>
                            <p class="text-xs text-wabi-text-secondary">${unsettled.length} 筆 · 點擊管理</p>
                        </div>
                    </div>
                    <div class="flex items-center gap-4 text-right">
                        <div>
                            <p class="text-xs text-wabi-text-secondary">群組淨額總計</p>
                            <p class="text-sm font-bold ${grandTotal >= 0 ? 'text-wabi-income' : 'text-wabi-expense'}">${sign}${formatCurrency(absTotal)}</p>
                        </div>
                    </div>
                </a>
            `

            // 顯示最多前 5 筆未結清群組列表
            const displayGroups = unsettled.slice(0, 5)
            if (displayGroups.length > 0) {
                html += `
                    <div class="bg-wabi-surface rounded-3xl shadow-sm border border-wabi-border p-4 mb-6">
                        <div class="space-y-2">
                            ${displayGroups.map(g => {
                                const netSign = g.netAmount >= 0 ? '+' : '-'
                                const netClass = g.netAmount >= 0 ? 'text-wabi-income' : 'text-wabi-expense'
                                const dateInfo = g.dateFrom && g.dateTo ? `${g.dateFrom} ~ ${g.dateTo}` : (g.dateFrom || '尚無紀錄')
                                return `
                                    <a href="#records?groupId=${g.id}" class="flex items-center justify-between py-2 border-b border-wabi-border last:border-0 hover:bg-wabi-bg rounded px-2 transition-colors">
                                        <div class="flex-1 min-w-0">
                                            <p class="text-sm font-medium text-wabi-text-primary truncate">${escapeHTML(g.name)}</p>
                                            <p class="text-xs text-wabi-text-secondary">${g.recordCount}筆 · ${dateInfo}</p>
                                        </div>
                                        <div class="text-right shrink-0 ml-3">
                                            <p class="text-sm font-bold ${netClass}">${netSign}${formatCurrency(Math.abs(g.netAmount))}</p>
                                        </div>
                                    </a>
                                `
                            }).join('')}
                        </div>
                    </div>
                `
            }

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

            // Hide if no debts exist
            if (totalReceivable === 0 && totalPayable === 0) {
                container.innerHTML = ''
                return
            }

            container.innerHTML = `
                <a href="#debts" class="bg-wabi-surface rounded-3xl shadow-sm border border-wabi-border p-4 mb-6 flex items-center justify-between hover:border-wabi-primary/30 transition-colors block">
                    <div class="flex items-center gap-3">
                        <div class="flex items-center justify-center rounded-lg bg-amber-100 text-amber-600 shrink-0 size-10">
                            <i class="fa-solid fa-hand-holding-dollar text-lg"></i>
                        </div>
                        <div>
                            <p class="text-sm font-medium text-wabi-text-secondary">欠款總覽</p>
                            <p class="text-xs text-wabi-text-secondary">點擊管理</p>
                        </div>
                    </div>
                    <div class="flex items-center gap-4 text-right">
                        <div>
                            <p class="text-xs text-wabi-text-secondary">他人欠我</p>
                            <p class="text-sm font-bold text-wabi-income">${formatCurrency(totalReceivable)}</p>
                        </div>
                        <div class="w-px h-8 bg-wabi-border"></div>
                        <div>
                            <p class="text-xs text-wabi-text-secondary">我欠他人</p>
                            <p class="text-sm font-bold text-wabi-expense">${formatCurrency(totalPayable)}</p>
                        </div>
                    </div>
                </a>
            `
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

    showMonthYearPickerModal(initialYear, initialMonthIndex, onApply) {
        const modal = document.createElement('div')
        modal.id = 'month-year-picker-modal'
        modal.className =
            'fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4'

        let selectedYear = initialYear
        let selectedMonth = initialMonthIndex + 1 // 1-indexed month

        const renderModalContent = () => {
            modal.innerHTML = `
                <div class="bg-wabi-bg rounded-[32px] max-w-xs w-full p-6">
                    <h3 class="text-lg font-semibold mb-4 text-wabi-primary text-center">選擇月份</h3>
                    <!-- Year Navigation -->
                    <div class="flex items-center justify-between mb-6">
                        <button id="prev-year" class="p-2 rounded-full hover:bg-wabi-bg/50 text-wabi-primary">
                            <i class="fa-solid fa-chevron-left"></i>
                        </button>
                        <span id="current-year" class="text-xl font-bold text-wabi-primary">${selectedYear}年</span>
                        <button id="next-year" class="p-2 rounded-full hover:bg-wabi-bg/50 text-wabi-primary">
                            <i class="fa-solid fa-chevron-right"></i>
                        </button>
                    </div>
                    <!-- Month Grid -->
                    <div id="month-grid" class="grid grid-cols-3 gap-3 mb-6">
                        ${Array.from({ length: 12 }, (_, i) => {
                            const monthNum = i + 1
                            const isActive =
                                monthNum === selectedMonth
                                    ? 'bg-wabi-accent text-wabi-primary'
                                    : 'bg-wabi-surface text-wabi-text-primary'
                            return `<button data-month="${monthNum}" class="month-btn p-3 rounded-full font-medium ${isActive}">${monthNum}月</button>`
                        }).join('')}
                    </div>
                    <div class="flex justify-end">
                        <button id="cancel-month-year" class="px-6 bg-wabi-border hover:bg-wabi-border text-wabi-text-primary py-3 rounded-full transition-colors">取消</button>
                    </div>
                </div>
            `

            // Attach event listeners after rendering content
            modal.querySelector('#prev-year').addEventListener('click', () => {
                selectedYear--
                renderModalContent()
            })
            modal.querySelector('#next-year').addEventListener('click', () => {
                selectedYear++
                renderModalContent()
            })
            modal.querySelectorAll('.month-btn').forEach(button => {
                button.addEventListener('click', e => {
                    selectedMonth = parseInt(e.target.dataset.month)
                    const newMonthString = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`

                    // Update the display and call the callback
                    document.getElementById('home-month-display').textContent =
                        newMonthString.replace('-', ' / ')
                    if (onApply) {
                        onApply(newMonthString)
                    }
                    modal.remove()
                })
            })
            modal
                .querySelector('#cancel-month-year')
                .addEventListener('click', () => {
                    modal.remove()
                })
        }

        renderModalContent() // Initial render
        document.body.appendChild(modal)

        modal.addEventListener('click', e => {
            if (e.target === modal) {
                modal.remove()
            }
        })
    }

    showWidgetOrderModal() {
        const modal = document.createElement('div')
        modal.className =
            'fixed inset-0 bg-black bg-opacity-50 z-[60] flex items-center justify-center p-4 animation-fade-in'

        const renderList = () => {
            const order = this.app.pluginManager.widgetOrder
            const activeWidgets = order.filter(id =>
                this.app.pluginManager.homeWidgets.has(id)
            )
            const hiddenWidgets = this.app.pluginManager.hiddenWidgets

            if (activeWidgets.length === 0)
                return '<p class="text-center text-wabi-text-secondary py-4">無可用的小工具</p>'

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
                   <div class="sortable-item flex items-center justify-between p-3 bg-wabi-bg rounded-2xl border border-wabi-border mb-2 transition-all ${opacityClass}" data-id="${safeId}">
                       <div class="flex items-center gap-2">
                           <div class="drag-handle cursor-grab text-wabi-text-secondary px-1 touch-none shrink-0">
                                <i class="fa-solid fa-grip-vertical"></i>
                           </div>
                           <span class="font-medium text-wabi-text-primary">${safeName}</span>
                       </div>
                       <button class="toggle-hide-btn p-2 hover:bg-wabi-surface rounded-md transition-colors ${eyeColor}" data-id="${safeId}">
                           <i class="fa-solid ${eyeIcon}"></i>
                       </button>
                   </div>
                `
                })
                .join('')
        }

        modal.innerHTML = `
            <div class="bg-wabi-surface rounded-[32px] max-w-sm w-full p-6 shadow-xl transform transition-all scale-100 flex flex-col max-h-[80vh]">
                <div class="flex items-center justify-between mb-4">
                    <h3 class="text-xl font-bold text-wabi-text-primary">調整顯示與順序</h3>
                    <button id="close-widget-modal" class="text-wabi-text-secondary hover:text-wabi-text-primary">
                        <i class="fa-solid fa-times text-xl"></i>
                    </button>
                </div>
                <div id="widget-order-list" class="overflow-y-auto flex-1 mb-4 space-y-2">
                    ${renderList()}
                </div>
                <div class="mt-auto pt-2 border-t border-wabi-border">
                     <p class="text-xs text-center text-wabi-text-secondary">拖曳調整順序，點擊眼睛圖示切換顯示</p>
                </div>
            </div>
        `
        document.body.appendChild(modal)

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

        const close = () => {
            modal.remove()
            // Re-render home widgets to reflect changes immediately
            this.app.pluginManager.renderHomeWidgets(
                document.getElementById('plugin-home-widgets')
            )
        }

        modal
            .querySelector('#close-widget-modal')
            .addEventListener('click', close)
    }
}
