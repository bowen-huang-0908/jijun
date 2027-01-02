import {
    formatCurrency,
    escapeHTML,
    formatDateToString,
    closeModalWithAnimation,
    getSafeIconClass,
    calculateEffectiveRecordAmount,
    buildDebtLookupMaps,
    findDebtForRecord,
    isDebtSettlementRecord,
} from './utils.js'
import { matchesGroup } from './groupFilter.js'

export class CalendarCashFlow {
    constructor(dataService, categoryManager, container, debtManager) {
        this.dataService = dataService
        this.categoryManager = categoryManager
        this.container = container
        this.debtManager = debtManager
        this.currentDate = new Date()
        this.filters = {}
        this.records = []
        this.debtsMap = {}
        // 繳款/出帳日標記：{ 'YYYY-MM-DD': { due: [卡名...], statement: [卡名...] } }
        this._dueDateMap = {}
        this.debtMaps = buildDebtLookupMaps([])
        this._grouped = null
        this._prevHandler = null
        this._nextHandler = null
        this._cellHandler = null
        this._todayHandler = null
        // Cache getCategoryById reference once
        this._getCategory = typeof categoryManager?.getCategoryById === 'function'
            ? categoryManager.getCategoryById.bind(categoryManager)
            : () => null
    }

    async render() {
        if (!this.container) return

        const year = this.currentDate.getFullYear()
        const month = this.currentDate.getMonth() + 1

        const startDate = `${year}-${String(month).padStart(2, '0')}-01`
        const lastDay = this.getDaysInMonth(year, month)
        const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`

        const { groupId, selectedAccountId, selectedContactId } = this.filters
        try {
            const rawRecords = await this.dataService.getRecords({ startDate, endDate })
            this.records = rawRecords.filter(
                r =>
                    r.category !== 'debt_collection' &&
                    r.category !== 'debt_repayment' &&
                    r.category !== 'balance_adjustment' &&
                    matchesGroup(r, groupId) &&
                    (!selectedAccountId || r.accountId === selectedAccountId)
            )
        } catch (e) {
            console.error('Failed to fetch records for calendar:', e)
            this.records = []
        }

        // Load debts unconditionally to populate full lookup maps
        try {
            const allDebts = (await this.dataService.getDebts({ allLedgers: true })) || []
            this.debtMaps = buildDebtLookupMaps(allDebts)
            this.debtsMap = this.debtMaps.byId
        } catch (e) {
            console.warn('Failed to load debts for calendar:', e)
            this.debtMaps = buildDebtLookupMaps([])
            this.debtsMap = {}
        }

        if (selectedContactId)
            this.records = this.records.filter(r => {
                const debt = findDebtForRecord(r, this.debtMaps)
                return (
                    String(debt ? debt.contactId : r.contactId) ===
                    String(selectedContactId)
                )
            })

        this._grouped = this.groupByDate(this.records)
        const grouped = this._grouped

        // 載入本月信用卡出帳日/繳款日標記（圓點）
        await this.loadBillMarkers(year, month)

        let totalIncome = 0
        let totalExpense = 0
        for (const dateRecords of Object.values(grouped)) {
            for (const r of dateRecords) {
                if (r.category === 'transfer' || isDebtSettlementRecord(r)) continue
                const debt = findDebtForRecord(r, this.debtMaps)
                const isGroupSettled = r.groupStatus === 'settled'
                const effAmt = calculateEffectiveRecordAmount(r, debt, { isGroupSettled })
                if (r.type === 'income') totalIncome += effAmt
                else if (r.type === 'expense') totalExpense += effAmt
            }
        }
        const netBalance = totalIncome - totalExpense

        const firstDayOfWeek = this.getFirstDayOfMonth(year, month)
        const todayStr = formatDateToString(new Date())

        // Build grid
        let gridHTML = ''
        const weekdays = ['日', '一', '二', '三', '四', '五', '六']
        for (const wd of weekdays) {
            gridHTML += `<div class="text-center text-[11px] font-semibold text-wabi-text-secondary uppercase tracking-wider py-1.5">${wd}</div>`
        }

        for (let i = 0; i < firstDayOfWeek; i++) {
            gridHTML += `<div></div>`
        }

        for (let day = 1; day <= lastDay; day++) {
            const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            const dayRecords = grouped[dayStr] || []
            gridHTML += this.renderCell(year, month, day, dayRecords, todayStr)
        }

        // 圓點圖例：僅在本月存在出帳/繳款日標記時顯示
        let legendHTML = ''
        const hasDue = Object.values(this._dueDateMap).some(e => e.due.length > 0)
        const hasStatement = Object.values(this._dueDateMap).some(e => e.statement.length > 0)
        if (hasDue || hasStatement) {
            legendHTML = `<div class="flex items-center gap-3 px-3 py-1.5 border-t border-wabi-border/40 text-[10px] text-wabi-text-secondary bg-wabi-bg/30">
                ${hasDue ? '<span class="flex items-center gap-1"><span class="size-1.5 rounded-full bg-red-500 inline-block"></span>繳款日</span>' : ''}
                ${hasStatement ? '<span class="flex items-center gap-1"><span class="size-1.5 rounded-full bg-sky-500 inline-block"></span>出帳日</span>' : ''}
            </div>`
        }

        this.container.innerHTML = `
            <div class="ios-group">
                <!-- Month Nav -->
                <div class="cal-nav flex items-center justify-between px-3 py-2 border-b border-wabi-border/50">
                    <button id="cal-prev-btn" class="size-8 flex items-center justify-center rounded-full hover:bg-wabi-accent/10 text-wabi-text-secondary transition-colors">
                        <i class="fa-solid fa-chevron-left text-sm"></i>
                    </button>
                    <button id="cal-today-btn" class="text-sm font-semibold text-wabi-primary hover:text-wabi-accent transition-colors">
                        ${year} 年 ${month} 月
                    </button>
                    <button id="cal-next-btn" class="size-8 flex items-center justify-center rounded-full hover:bg-wabi-accent/10 text-wabi-text-secondary transition-colors">
                        <i class="fa-solid fa-chevron-right text-sm"></i>
                    </button>
                </div>

                <!-- Grid -->
                <div class="grid grid-cols-7 divide-x divide-y divide-wabi-border/30">
                    ${gridHTML}
                </div>

                ${legendHTML}

                <!-- Month Summary Bar -->
                <div class="cal-summary flex items-center gap-3 px-3 py-2 border-t border-wabi-border text-xs text-wabi-text-secondary bg-wabi-bg/50">
                    <span class="flex items-center gap-1">
                        <span class="size-2 rounded-full bg-wabi-income inline-block"></span>
                        收入 <strong class="text-wabi-text-primary">${escapeHTML(formatCurrency(totalIncome))}</strong>
                    </span>
                    <span class="flex items-center gap-1">
                        <span class="size-2 rounded-full bg-wabi-expense inline-block"></span>
                        支出 <strong class="text-wabi-text-primary">${escapeHTML(formatCurrency(totalExpense))}</strong>
                    </span>
                    <span class="ml-auto flex items-center gap-1">
                        結餘 <strong class="${netBalance >= 0 ? 'text-wabi-income' : 'text-wabi-expense'}">${escapeHTML(formatCurrency(netBalance))}</strong>
                    </span>
                </div>
            </div>

            <div id="cal-modal-container"></div>
        `

        this.setupEventListeners()
    }

    setupEventListeners() {
        this._prevHandler = this._prevHandler || this.changeMonth.bind(this, -1)
        this._nextHandler = this._nextHandler || this.changeMonth.bind(this, 1)
        this._cellHandler = this._cellHandler || this._onCellClick.bind(this)
        this._todayHandler = this._todayHandler || (() => {
            this.currentDate = new Date()
            this.render()
        })

        const prevBtn = this.container.querySelector('#cal-prev-btn')
        const nextBtn = this.container.querySelector('#cal-next-btn')
        const todayBtn = this.container.querySelector('#cal-today-btn')

        if (prevBtn) prevBtn.addEventListener('click', this._prevHandler)
        if (nextBtn) nextBtn.addEventListener('click', this._nextHandler)
        if (todayBtn) todayBtn.addEventListener('click', this._todayHandler)

        this.container.querySelectorAll('.calendar-cell').forEach(cell => {
            cell.addEventListener('click', this._cellHandler)
        })
    }

    _onCellClick(e) {
        const cell = e.currentTarget
        const dateStr = cell.dataset.date
        const dayRecords = this._grouped?.[dateStr] || []
        this.showDayDetails(dateStr, dayRecords)
    }

    /** 切到指定月份（YYYY-MM）並套用統計頁的篩選；沒有變化就不重畫 */
    async showMonth(month, filters = {}) {
        const [y, m] = month.split('-').map(Number)
        const isSame =
            this.currentDate.getFullYear() === y &&
            this.currentDate.getMonth() === m - 1 &&
            ['groupId', 'selectedAccountId', 'selectedContactId'].every(
                key => (this.filters[key] ?? null) === (filters[key] ?? null)
            )
        if (isSame) return
        this.currentDate = new Date(y, m - 1, 1)
        this.filters = { ...filters }
        await this.render()
    }

    async changeMonth(delta) {
        const newMonth = this.currentDate.getMonth() + delta
        this.currentDate = new Date(this.currentDate.getFullYear(), newMonth, 1)
        await this.render()
    }

    getFirstDayOfMonth(year, month) {
        return new Date(year, month - 1, 1).getDay()
    }

    getDaysInMonth(year, month) {
        return new Date(year, month, 0).getDate()
    }

    /**
     * 載入本月信用卡出帳日/繳款日圓點標記 (參考 MOZE 首頁月曆繳款圓點)
     * 僅在多帳戶模式啟用時顯示（信用卡帳戶依附該模式）；
     * calendarBillDotsEnabled 可單獨關閉（預設啟用）。
     * 結果存於 this._dueDateMap: { 'YYYY-MM-DD': { due: [卡名...], statement: [卡名...] } }
     */
    async loadBillMarkers(year, month) {
        this._dueDateMap = {}
        try {
            const advanced = await this.dataService.getSetting('advancedAccountModeEnabled')
            if (!advanced?.value) return
            const dotsSetting = await this.dataService.getSetting('calendarBillDotsEnabled')
            if (dotsSetting && dotsSetting.value === false) return

            const accounts = (await this.dataService.getAccounts()) || []
            const cards = accounts.filter(a => a && a.type === 'credit_card')
            if (cards.length === 0) return

            const lastDay = this.getDaysInMonth(year, month)
            const monthStr = `${year}-${String(month).padStart(2, '0')}`
            for (const card of cards) {
                const name = card.name || '信用卡'
                // statementDay/dueDay 為 1-31；超過本月天數（如 2 月遇 31 日）以月底日顯示
                const dueDay = Number(card.dueDay)
                if (Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31) {
                    const day = Math.min(dueDay, lastDay)
                    const key = `${monthStr}-${String(day).padStart(2, '0')}`
                    const entry = this._dueDateMap[key] || { due: [], statement: [] }
                    entry.due.push(name)
                    this._dueDateMap[key] = entry
                }
                const stDay = Number(card.statementDay)
                if (Number.isInteger(stDay) && stDay >= 1 && stDay <= 31) {
                    const day = Math.min(stDay, lastDay)
                    const key = `${monthStr}-${String(day).padStart(2, '0')}`
                    const entry = this._dueDateMap[key] || { due: [], statement: [] }
                    entry.statement.push(name)
                    this._dueDateMap[key] = entry
                }
            }
        } catch (e) {
            console.warn('Failed to load bill day markers for calendar:', e)
            this._dueDateMap = {}
        }
    }

    groupByDate(records) {
        const grouped = {}
        for (const r of records) {
            if (!r.date) continue
            if (!grouped[r.date]) {
                grouped[r.date] = []
            }
            grouped[r.date].push(r)
        }
        return grouped
    }

    renderCell(year, month, day, dayRecords, todayStr) {
        const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
        const isToday = dayStr === todayStr

        // 格子很窄，只放當日總額；細項點進去看
        const sum = { income: 0, expense: 0 }
        for (const r of dayRecords) {
            if (r.category === 'transfer' || isDebtSettlementRecord(r)) continue
            const debt = findDebtForRecord(r, this.debtMaps)
            const isGroupSettled = r.groupStatus === 'settled'
            const effAmt = calculateEffectiveRecordAmount(r, debt, { isGroupSettled })
            if (r.type in sum) sum[r.type] += effAmt
        }
        const amountHTML = (value, sign, color) =>
            value > 0
                ? `<span class="ios-tabular text-[11px] leading-[14px] font-medium text-right whitespace-nowrap ${color}">${sign}$${this._formatShort(value)}</span>`
                : ''
        const totalsHTML =
            amountHTML(sum.income, '+', 'text-wabi-income') +
            amountHTML(sum.expense, '', 'text-wabi-expense')

        const todayClass = isToday
            ? 'bg-wabi-accent/5 border-l-[3px] border-wabi-accent'
            : 'hover:bg-wabi-bg/60'

        // 繳款日/出帳日圓點標記（左上角，與右上角日期數字並列）
        const billEntry = this._dueDateMap?.[dayStr]
        let billDotsHTML = ''
        if (billEntry) {
            if (billEntry.due.length > 0) {
                billDotsHTML += `<span class="size-1.5 rounded-full bg-red-500 inline-block shrink-0" title="繳款日：${escapeHTML(billEntry.due.join('、'))}"></span>`
            }
            if (billEntry.statement.length > 0) {
                billDotsHTML += `<span class="size-1.5 rounded-full bg-sky-500 inline-block shrink-0" title="出帳日：${escapeHTML(billEntry.statement.join('、'))}"></span>`
            }
            if (billDotsHTML) {
                billDotsHTML = `<div class="flex items-center gap-1 absolute top-1 left-1.5">${billDotsHTML}</div>`
            }
        }

        return `
            <div data-date="${dayStr}" class="calendar-cell relative min-h-[56px] sm:min-h-[72px] px-1.5 py-1 flex flex-col cursor-pointer transition-colors ${todayClass}">
                ${billDotsHTML}
                <div class="flex justify-end">
                    <span class="text-[11px] font-medium ${isToday ? 'text-wabi-accent font-bold' : 'text-wabi-text-secondary'}">${day}</span>
                </div>
                <div class="flex flex-col gap-[2px] mt-auto pb-0.5">
                    ${totalsHTML}
                </div>
            </div>
        `
    }

    /**
     * Build the icon + label HTML for a record, matching recordsList.js style.
     * Uses CategoryManager.getCategoryById(type, id) for icon, color, and display name.
     */
    _buildRecordHTML(r) {
        const isInc = r.type === 'income'
        const sign = isInc ? '+' : '-'
        const colorClass = isInc ? 'text-wabi-income' : 'text-wabi-expense'

        // Get category info via cached reference
        const category = this._getCategory(r.type, r.category)

        const isTransfer = r.category === 'transfer'
        const isBalanceAdj = r.category === 'balance_adjustment'

        let displayName
        let iconHTML

        if (isTransfer) {
            displayName = '帳戶間轉帳'
            iconHTML = `<span class="size-8 flex items-center justify-center rounded-lg shrink-0 bg-yellow-500 bg-opacity-20"><i class="fa-solid fa-right-left text-sm text-yellow-500"></i></span>`
        } else if (isBalanceAdj) {
            displayName = '帳務差額'
            iconHTML = `<span class="size-8 flex items-center justify-center rounded-lg shrink-0 bg-purple-500 bg-opacity-20"><i class="fa-solid fa-scale-balanced text-sm text-purple-500"></i></span>`
        } else if (category) {
            displayName = category.name || r.category
            // Sanitize color and icon to prevent XSS from custom categories
            // Color: allow only safe CSS class patterns (letters, digits, hyphens, underscores)
            const catColor = (category.color || 'bg-gray-400').replace(/[^a-zA-Z0-9_-]/g, '')
            // Icon: #SEC04 統一白名單（原寬鬆字元過濾一律改走全站真相源）
            const catIcon = getSafeIconClass(category.icon, 'fa-solid fa-question')
            iconHTML = `<span class="size-8 flex items-center justify-center rounded-lg shrink-0 ${catColor} bg-opacity-20"><i class="${catIcon} text-sm"></i></span>`
        } else {
            // Fallback: no category found
            displayName = r.category
            iconHTML = `<span class="size-8 flex items-center justify-center rounded-lg bg-wabi-bg shrink-0 text-wabi-text-secondary"><i class="fa-solid ${isInc ? 'fa-sack-dollar' : 'fa-bag-shopping'} text-sm"></i></span>`
        }

        return `
            <div class="flex items-center justify-between py-2.5 border-b border-wabi-border last:border-none">
                <div class="flex items-center gap-2.5 overflow-hidden">
                    ${iconHTML}
                    <div class="overflow-hidden">
                        <p class="text-sm font-medium text-wabi-text-primary truncate">${escapeHTML(displayName)}</p>
                        ${r.description ? `<p class="text-xs text-wabi-text-secondary truncate">${escapeHTML(r.description)}</p>` : ''}
                    </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    ${r.debtId && this.debtsMap[r.debtId]
                        ? (this.debtsMap[r.debtId].settled
                            ? '<span class="inline-flex text-[10px] leading-none rounded px-1 py-0.5 bg-emerald-500/20 text-emerald-600 font-medium" title="已清償欠款">已清償</span>'
                            : '<span class="inline-flex text-[10px] leading-none rounded px-1 py-0.5 bg-amber-500/20 text-amber-600 font-medium" title="未清償欠款">未還款</span>'
                          )
                        : ''
                    }
                    <span class="text-sm font-semibold ${colorClass}">${sign}${this._formatAmount(r.amount)}</span>
                </div>
            </div>
        `
    }

    showDayDetails(dateStr, records) {
        const modalContainer = this.container.querySelector('#cal-modal-container')
        if (!modalContainer) return

        const [y, m, d] = dateStr.split('-')
        const formattedDateTitle = `${y} 年 ${parseInt(m, 10)} 月 ${parseInt(d, 10)} 日`

        let totalIncome = 0
        let totalExpense = 0

        let recordsHTML
        if (records.length === 0) {
            recordsHTML = `
                <div class="text-center py-8 text-wabi-text-secondary text-sm">
                    <i class="fa-solid fa-receipt text-2xl mb-2 opacity-40"></i>
                    <p>當日無記帳紀錄</p>
                </div>
            `
        } else {
            recordsHTML = records
                .map(r => {
                    if (r.type === 'income') totalIncome += r.amount
                    else totalExpense += r.amount
                    return this._buildRecordHTML(r)
                })
                .join('')
        }

        const net = totalIncome - totalExpense
        const netDisplay = net === 0
            ? formatCurrency(0)
            : `${net >= 0 ? '+' : '-'}${formatCurrency(Math.abs(net))}`
        const netColor = net >= 0 ? 'text-wabi-income' : 'text-wabi-expense'

        modalContainer.innerHTML = `
            <div id="cal-details-modal" class="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in">
                <div class="bg-wabi-surface w-full sm:max-w-md rounded-t-[38px] sm:rounded-3xl max-h-[80vh] flex flex-col shadow-xl overflow-hidden animate-slide-up">
                    <div class="flex items-center justify-between px-4 py-3 border-b border-wabi-border shrink-0">
                        <h3 class="text-base font-semibold text-wabi-primary">${escapeHTML(formattedDateTitle)}</h3>
                        <button id="cal-modal-close" class="size-7 flex items-center justify-center rounded-full hover:bg-wabi-border/40 text-wabi-text-secondary transition-colors">
                            <i class="fa-solid fa-xmark text-base"></i>
                        </button>
                    </div>
                    <div class="px-4 py-2 overflow-y-auto flex-1">
                        ${recordsHTML}
                    </div>
                    ${records.length > 0 ? `
                        <div class="px-4 py-2.5 border-t border-wabi-border flex items-center justify-between shrink-0 bg-wabi-bg/50">
                            <span class="text-xs font-medium text-wabi-text-secondary">當日淨收支</span>
                            <span class="text-sm font-bold ${netColor}">${netDisplay}</span>
                        </div>
                    ` : ''}
                </div>
            </div>
        `

        const modal = modalContainer.querySelector('#cal-details-modal')
        const closeBtn = modalContainer.querySelector('#cal-modal-close')
        const card = modal?.querySelector('.animate-slide-up')

        const closeModal = () => {
            if (modal) closeModalWithAnimation(modal, card)
        }

        // Keyboard support: Escape to close modal
        const onEscape = (e) => {
            if (e.key === 'Escape') {
                closeModal()
                document.removeEventListener('keydown', onEscape)
            }
        }
        document.addEventListener('keydown', onEscape)

        if (closeBtn) closeBtn.addEventListener('click', closeModal)
        if (modal) {
            modal.addEventListener('click', e => {
                if (e.target === modal) closeModal()
            })
        }
    }

    destroy() {
        const prevBtn = this.container?.querySelector('#cal-prev-btn')
        const nextBtn = this.container?.querySelector('#cal-next-btn')
        const todayBtn = this.container?.querySelector('#cal-today-btn')
        if (prevBtn && this._prevHandler) prevBtn.removeEventListener('click', this._prevHandler)
        if (nextBtn && this._nextHandler) nextBtn.removeEventListener('click', this._nextHandler)
        if (todayBtn && this._todayHandler) todayBtn.removeEventListener('click', this._todayHandler)
        if (this._cellHandler && this.container) {
            this.container.querySelectorAll('.calendar-cell').forEach(cell => {
                cell.removeEventListener('click', this._cellHandler)
            })
        }
        const modal = this.container?.querySelector('#cal-details-modal')
        if (modal) modal.remove()
        this._grouped = null
        this._prevHandler = null
        this._nextHandler = null
        this._cellHandler = null
        this._todayHandler = null
        this.debtsMap = {}
        this._dueDateMap = {}
    }

    _formatAmount(amount) {
        return formatCurrency(amount).replace(/^[^\d\-.]+/, '')
    }

    /** Short amount for compact cell display: 150→"150", 15000→"15k" */
    _formatShort(amount) {
        if (!Number.isFinite(amount) || amount <= 0) return '0'
        if (amount >= 10000) return `${(amount / 1000).toFixed(1).replace(/\.0$/, '')}k`
        return Math.round(amount).toString()
    }
}