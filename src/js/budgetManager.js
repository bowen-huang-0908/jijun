// 預算管理模組
import {
    formatCurrency,
    getDateRange,
    getMonthRange,
    showToast,
    escapeHTML,
    getSafeIconClass,
    getSafeBgColorStyle,
    safeJsonParse,
} from './utils.js'
import Sortable from 'sortablejs'

const DANGEROUS_BUDGET_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export class BudgetManager {
    constructor(dataService) {
        this.dataService = dataService
        this.currentBudget = 0
        this.categoryBudgets = {}
        this.categoryBudgetOrder = []
        this.excludedBudgetCategories = []
        // #AB4：月預算目前選擇的月份偏移（0 = 本月，1 = 下月，可選未來月份預覽）
        this.budgetMonthOffset = 0
        this._budgetSortable = null
    }

    async loadBudget() {
        try {
            let ledgerSuffix = ''
            if (this.dataService && this.dataService.activeLedgerId) {
                ledgerSuffix = `_${this.dataService.activeLedgerId}`
            }

            // #BUDGET-KEY-H5：主帳本判定（lazy 快取，多處共用）。
            // 只有「主帳本」或「單帳本 legacy（無後綴）」才准許讀取無帳本後綴的
            // 全域預算來源；尚未設定過預算的非主帳本若撿到全域預算，
            // 使用者一回存檔就會把別的帳本的預算固化成自己的正式預算。
            let primaryLedgerCache = null
            const isPrimaryLedger = async () => {
                if (primaryLedgerCache !== null) return primaryLedgerCache
                let primary = ledgerSuffix === '' || ledgerSuffix === '_1'
                if (
                    !primary &&
                    this.dataService &&
                    typeof this.dataService.getLedgers === 'function'
                ) {
                    try {
                        const ledgers = await this.dataService.getLedgers()
                        if (
                            ledgers &&
                            ledgers.length > 0 &&
                            ledgers[0].id === this.dataService.activeLedgerId
                        ) {
                            primary = true
                        }
                    } catch (_) {
                        // 保守：帳本清單查詢失敗一律視為非主帳本，不做全域 fallback
                        primary = false
                    }
                }
                primaryLedgerCache = primary
                return primary
            }

            if (this.dataService) {
                let budgetSettings = await this.dataService.getSetting(
                    `budget_settings${ledgerSuffix}`
                )

                // Fallback for migration from single-ledger to multi-ledger
                if (!budgetSettings && ledgerSuffix !== '') {
                    if (await isPrimaryLedger()) {
                        budgetSettings =
                            await this.dataService.getSetting('budget_settings')
                    }
                }

                if (budgetSettings && budgetSettings.value) {
                    const {
                        monthlyBudget,
                        categoryBudgets,
                        categoryBudgetOrder,
                        excludedBudgetCategories,
                    } = budgetSettings.value
                    
                    const parsedBudget = parseFloat(monthlyBudget)
                    this.currentBudget = isNaN(parsedBudget) ? 0 : parsedBudget

                    const rawCategoryBudgets =
                        categoryBudgets && typeof categoryBudgets === 'object'
                            ? categoryBudgets
                            : {}
                    this.categoryBudgets = {}
                    for (const [catId, val] of Object.entries(rawCategoryBudgets)) {
                        if (DANGEROUS_BUDGET_KEYS.has(catId)) continue
                        const parsedVal = parseFloat(val)
                        this.categoryBudgets[catId] = isNaN(parsedVal) ? 0 : parsedVal
                    }

                    this.categoryBudgetOrder = Array.isArray(categoryBudgetOrder)
                        ? categoryBudgetOrder.filter(
                              id =>
                                  typeof id === 'string' &&
                                  !DANGEROUS_BUDGET_KEYS.has(id)
                          )
                        : Object.keys(this.categoryBudgets)

                    const rawExcluded = Array.isArray(excludedBudgetCategories)
                        ? excludedBudgetCategories.filter(
                              id =>
                                  typeof id === 'string' &&
                                  !DANGEROUS_BUDGET_KEYS.has(id)
                          )
                        : []
                    this.excludedBudgetCategories = [...new Set(rawExcluded)]

                    try {
                        localStorage.setItem(
                            `monthlyBudget${ledgerSuffix}`,
                            this.currentBudget.toString()
                        )
                        localStorage.setItem(
                            `categoryBudgets${ledgerSuffix}`,
                            JSON.stringify(this.categoryBudgets)
                        )
                        localStorage.setItem(
                            `categoryBudgetOrder${ledgerSuffix}`,
                            JSON.stringify(this.categoryBudgetOrder)
                        )
                        localStorage.setItem(
                            `excludedBudgetCategories${ledgerSuffix}`,
                            JSON.stringify(this.excludedBudgetCategories)
                        )
                    } catch (_) {}

                    return
                }
            }

            // Fallback to local storage (legacy or non-indexedDB)
            // #BUDGET-KEY-H5：非主帳本只准讀自己 `_<id>` 後綴的鍵；
            // 無後綴的全域 legacy 鍵是單帳本時代遺留，直接退回會讓新帳本
            // 繼承別的帳本的預算（存一次就固化成該帳本的正式預算）。
            const allowGlobalFallback = await isPrimaryLedger()
            const readBudgetItem = baseKey => {
                const own = localStorage.getItem(`${baseKey}${ledgerSuffix}`)
                if (own !== null) return own
                return allowGlobalFallback ? localStorage.getItem(baseKey) : null
            }

            const budget = readBudgetItem('monthlyBudget')
            const parsedBudget = budget ? parseFloat(budget) : 0
            this.currentBudget = isNaN(parsedBudget) ? 0 : parsedBudget

            const parseJsonField = (raw, fallback) => {
                if (!raw) return fallback
                try {
                    return safeJsonParse(raw) ?? fallback
                } catch (e) {
                    console.warn('解析本機預算設定欄位失敗，改用預設值:', e)
                    return fallback
                }
            }

            const categoryBudgetsRaw = readBudgetItem('categoryBudgets')
            const parsedCats = parseJsonField(categoryBudgetsRaw, {})
            this.categoryBudgets = {}
            if (parsedCats && typeof parsedCats === 'object' && !Array.isArray(parsedCats)) {
                for (const [catId, val] of Object.entries(parsedCats)) {
                    if (DANGEROUS_BUDGET_KEYS.has(catId)) continue
                    const parsedVal = parseFloat(val)
                    this.categoryBudgets[catId] = isNaN(parsedVal) ? 0 : parsedVal
                }
            }

            const categoryBudgetOrderRaw = readBudgetItem('categoryBudgetOrder')
            const parsedOrder = parseJsonField(categoryBudgetOrderRaw, null)
            this.categoryBudgetOrder = Array.isArray(parsedOrder)
                ? parsedOrder.filter(
                      id =>
                          typeof id === 'string' &&
                          !DANGEROUS_BUDGET_KEYS.has(id)
                  )
                : Object.keys(this.categoryBudgets)

            const excludedBudgetCategoriesRaw = readBudgetItem(
                'excludedBudgetCategories'
            )
            const parsedExcluded = parseJsonField(excludedBudgetCategoriesRaw, [])
            const rawExcluded = Array.isArray(parsedExcluded)
                ? parsedExcluded.filter(
                      id =>
                          typeof id === 'string' &&
                          !DANGEROUS_BUDGET_KEYS.has(id)
                  )
                : []
            this.excludedBudgetCategories = [...new Set(rawExcluded)]

            // Migrate from local storage to IndexedDB
            if (
                this.dataService &&
                (this.currentBudget > 0 ||
                    Object.keys(this.categoryBudgets).length > 0)
            ) {
                await this.saveBudget(
                    this.currentBudget,
                    this.categoryBudgets,
                    this.categoryBudgetOrder,
                    this.excludedBudgetCategories
                )
            }
        } catch (error) {
            console.error('載入預算失敗:', error)
            this.currentBudget = 0
            this.categoryBudgets = {}
            this.categoryBudgetOrder = []
            this.excludedBudgetCategories = []
        }
    }

    async saveBudget(
        amount,
        categoryBudgets = null,
        categoryBudgetOrder = null,
        excludedBudgetCategories = null,
        skipLog = false
    ) {
        try {
            const parsedAmount = parseFloat(amount)
            this.currentBudget = isNaN(parsedAmount) ? 0 : parsedAmount
            if (categoryBudgets !== null && typeof categoryBudgets === 'object') {
                this.categoryBudgets = {}
                for (const [catId, val] of Object.entries(categoryBudgets)) {
                    if (DANGEROUS_BUDGET_KEYS.has(catId)) continue
                    const parsedVal = parseFloat(val)
                    this.categoryBudgets[catId] = isNaN(parsedVal) ? 0 : parsedVal
                }
            }
            if (Array.isArray(categoryBudgetOrder)) {
                this.categoryBudgetOrder = categoryBudgetOrder.filter(
                    id =>
                        typeof id === 'string' && !DANGEROUS_BUDGET_KEYS.has(id)
                )
            }
            if (Array.isArray(excludedBudgetCategories)) {
                this.excludedBudgetCategories = [
                    ...new Set(
                        excludedBudgetCategories.filter(
                            id =>
                                typeof id === 'string' &&
                                !DANGEROUS_BUDGET_KEYS.has(id)
                        )
                    ),
                ]
            }

            let ledgerSuffix = ''
            if (this.dataService && this.dataService.activeLedgerId) {
                ledgerSuffix = `_${this.dataService.activeLedgerId}`
            }

            // Update local storage as a quick backup with try-catch wrapper
            try {
                localStorage.setItem(
                    `monthlyBudget${ledgerSuffix}`,
                    this.currentBudget.toString()
                )
                localStorage.setItem(
                    `categoryBudgets${ledgerSuffix}`,
                    JSON.stringify(this.categoryBudgets)
                )
                localStorage.setItem(
                    `categoryBudgetOrder${ledgerSuffix}`,
                    JSON.stringify(this.categoryBudgetOrder)
                )
                localStorage.setItem(
                    `excludedBudgetCategories${ledgerSuffix}`,
                    JSON.stringify(this.excludedBudgetCategories)
                )
            } catch (e) {
                console.warn('LocalStorage backup failed:', e)
            }

            if (this.dataService) {
                const payload = {
                    monthlyBudget: this.currentBudget,
                    categoryBudgets: this.categoryBudgets,
                    categoryBudgetOrder: this.categoryBudgetOrder,
                    excludedBudgetCategories: this.excludedBudgetCategories,
                }
                await this.dataService.saveSetting({
                    key: `budget_settings${ledgerSuffix}`,
                    value: payload,
                })

                if (!skipLog) {
                    this.dataService.logChange(
                        'update',
                        `budget_settings${ledgerSuffix}`,
                        'all',
                        payload
                    )
                }
            }
            return true
        } catch (error) {
            console.error('儲存預算失敗:', error)
            return false
        }
    }

    async getBudgetStatus(targetMonthOrOffset = 0) {
        let startDate, endDate, isPreview, monthLabel, offsetMonths
        const now = new Date()
        const currentYear = now.getFullYear()
        const currentMonth = now.getMonth() + 1
        const currentMonthStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}`

        if (
            typeof targetMonthOrOffset === 'string' &&
            /^\d{4}-\d{2}$/.test(targetMonthOrOffset)
        ) {
            const [y, m] = targetMonthOrOffset.split('-').map(Number)
            const range = getMonthRange(y, m - 1)
            startDate = range.startDate
            endDate = range.endDate
            isPreview = targetMonthOrOffset > currentMonthStr
            monthLabel =
                targetMonthOrOffset === currentMonthStr ? '本月' : `${y}年${m}月`
            offsetMonths = (y - currentYear) * 12 + (m - currentMonth)
        } else {
            offsetMonths =
                typeof targetMonthOrOffset === 'number' ? targetMonthOrOffset : 0
            const dateRange = getDateRange('monthOffset', offsetMonths)
            startDate = dateRange.startDate
            endDate = dateRange.endDate
            isPreview = offsetMonths > 0
            if (offsetMonths === 0) {
                monthLabel = '本月'
            } else {
                const target = new Date(
                    currentYear,
                    currentMonth - 1 + offsetMonths,
                    1
                )
                monthLabel = `${target.getFullYear()}年${target.getMonth() + 1}月`
            }
        }

        // Budget should not include transfers, so offset them
        const stats = await this.dataService.getStatistics(
            startDate,
            endDate,
            null,
            true
        )

        // Subtract excluded categories from total spent (with de-duplication)
        let excludedAmount = 0
        const uniqueExcluded = new Set(this.excludedBudgetCategories)
        for (const catId of uniqueExcluded) {
            excludedAmount += stats.expenseByCategory[catId] || 0
        }
        const spent = Math.max(0, stats.totalExpense - excludedAmount)
        const remaining = Math.max(0, this.currentBudget - spent)
        const percentage =
            this.currentBudget > 0 ? (spent / this.currentBudget) * 100 : 0

        const categoryStatuses = []
        for (const [categoryId, budgetAmount] of Object.entries(
            this.categoryBudgets
        )) {
            if (budgetAmount <= 0) continue
            const catSpent = stats.expenseByCategory[categoryId] || 0
            const catRemaining = Math.max(0, budgetAmount - catSpent)
            const catPercentage =
                budgetAmount > 0 ? (catSpent / budgetAmount) * 100 : 0
            
            const categoryManager = window.app && window.app.categoryManager
            const catObj = categoryManager
                ? categoryManager.getCategoryById('expense', categoryId)
                : null

            categoryStatuses.push({
                categoryId,
                name: catObj?.name || categoryId,
                // #SEC04：圖示在源頭即過白名單（渲染面另有防呆，雙重防護）
                icon: getSafeIconClass(catObj?.icon, 'fa-solid fa-circle-question'),
                budget: budgetAmount,
                spent: catSpent,
                remaining: catRemaining,
                percentage: Math.min(100, catPercentage),
                isOverBudget: catSpent > budgetAmount,
                isExcluded: this.excludedBudgetCategories.includes(categoryId),
            })
        }

        // Sort category statuses by custom order, otherwise fall back to percentage descending then alphabetical
        if (this.categoryBudgetOrder && this.categoryBudgetOrder.length > 0) {
            categoryStatuses.sort((a, b) => {
                let idxA = this.categoryBudgetOrder.indexOf(a.categoryId)
                let idxB = this.categoryBudgetOrder.indexOf(b.categoryId)
                if (idxA === -1) idxA = 999
                if (idxB === -1) idxB = 999
                if (idxA !== idxB) return idxA - idxB
                if (b.percentage !== a.percentage) return b.percentage - a.percentage
                return a.categoryId.localeCompare(b.categoryId)
            })
        } else {
            categoryStatuses.sort((a, b) => {
                if (b.percentage !== a.percentage) return b.percentage - a.percentage
                return a.categoryId.localeCompare(b.categoryId)
            })
        }

        return {
            budget: this.currentBudget,
            spent: spent,
            remaining: remaining,
            percentage: Math.min(100, percentage),
            isOverBudget: spent > this.currentBudget,
            categoryStatuses: categoryStatuses,
            offsetMonths: offsetMonths,
            isPreview: isPreview,
            monthLabel: monthLabel,
        }
    }

    renderBudgetWidget(targetMonthOrOffset) {
        let monthParam = targetMonthOrOffset
        if (monthParam === undefined || monthParam === null) {
            const homeMonthEl =
                typeof document !== 'undefined'
                    ? document.getElementById('home-month-display')
                    : null
            if (homeMonthEl && homeMonthEl.textContent) {
                const cleaned = homeMonthEl.textContent
                    .replace(/\s+/g, '')
                    .replace('/', '-')
                if (/^\d{4}-\d{2}$/.test(cleaned)) {
                    monthParam = cleaned
                }
            }
        }
        if (monthParam === undefined || monthParam === null) {
            monthParam = this.budgetMonthOffset || 0
        }

        return this.getBudgetStatus(monthParam).then(status => {
            const isOverBudget = status.isOverBudget
            const percentage = Math.min(100, status.percentage)
            let waterLevel = 100 - percentage
            if (percentage >= 100) {
                waterLevel = -15
            } else if (percentage <= 0) {
                waterLevel = 105
            }

            // 未來月份預覽提示（本月與過去月份不顯示）
            const previewHint = status.isPreview
                ? '<div class="text-xs text-wabi-text-secondary mt-1">尚未來臨的月份，實際支出將隨時間累積</div>'
                : ''

            const widgetHtml = `
        <div class="bg-wabi-surface p-4 rounded-lg shadow-sm border border-wabi-border mb-6">
          <div class="flex items-center justify-between mb-3">
            <h3 class="text-lg font-semibold text-wabi-primary">預算</h3>
            <button id="edit-budget-btn" class="text-wabi-accent hover:underline text-sm">
              ${status.budget > 0 ? '編輯' : '設定'}
            </button>
          </div>
          
          ${
              status.budget > 0
                  ? `
            <div class="budget-wave-container${isOverBudget ? ' is-over' : ''}">
              <div class="budget-wave" style="top: ${waterLevel}%;"></div>
              <div class="budget-info">
                  <div class="text-wabi-text-secondary text-sm">${isOverBudget ? '超出預算' : '剩餘預算'}</div>
                  <div class="font-bold text-3xl ${isOverBudget ? 'text-wabi-expense' : 'text-wabi-primary'}">
                    ${formatCurrency(isOverBudget ? status.spent - status.budget : status.remaining)}
                  </div>
                  <div class="text-xs text-wabi mt-1">${formatCurrency(status.spent)} / ${formatCurrency(status.budget)}</div>
                  ${previewHint}
              </div>
            </div>
            ${
                status.categoryStatuses && status.categoryStatuses.length > 0
                    ? `
              <div class="mt-4 pt-3 border-t border-wabi-border/50">
                <div class="text-sm font-medium text-wabi-text-secondary mb-2">分類預算</div>
                <div class="space-y-3">
                  ${status.categoryStatuses
                      .map(
                          catStat => `
                    <div class="category-budget-item ${catStat.isExcluded ? 'opacity-50' : ''}">
                      <div class="flex justify-between items-end mb-1">
                        <div class="flex items-center gap-1.5 min-w-0">
                          <i class="${getSafeIconClass(catStat.icon, 'fa-solid fa-circle-question')} text-wabi-text-secondary"></i>
                          <span class="text-sm text-wabi-text-primary truncate">${escapeHTML(catStat.name)}${catStat.isExcluded ? ' <span class="text-[0.65rem] text-wabi-text-secondary">(排除)</span>' : ''}</span>
                        </div>
                        <div class="text-right flex-shrink-0">
                          <div class="text-sm font-medium ${catStat.isOverBudget ? 'text-wabi-expense' : 'text-wabi-text-primary'}">
                            ${formatCurrency(catStat.spent)} <span class="text-[0.65rem] text-wabi-text-secondary font-normal">/ ${formatCurrency(catStat.budget)}</span>
                          </div>
                        </div>
                      </div>
                      <div class="h-1.5 w-full bg-wabi-border/50 rounded-full overflow-hidden flex">
                        <div class="h-full rounded-full transition-all duration-500 ease-out ${catStat.isOverBudget ? 'bg-wabi-expense' : catStat.percentage > 80 ? 'bg-wabi-expense/80' : 'bg-wabi-primary'}" style="width: ${catStat.percentage}%"></div>
                      </div>
                    </div>
                  `
                      )
                      .join('')}
                </div>
              </div>
            `
                    : ''
            }
          `
                  : `
            <div class="text-center py-8">
              <div class="text-4xl mb-3 text-wabi-accent"><i class="fa-solid fa-wallet" aria-hidden="true"></i></div>
              <p class="text-wabi-text-secondary mb-4">設定每月預算來追蹤支出</p>
              <button id="set-budget-btn" class="bg-wabi-accent hover:bg-wabi-accent/90 text-wabi-primary font-bold px-6 py-2 rounded-full transition-colors">
                設定預算
              </button>
            </div>
          `
          }
        </div>
      `
            return widgetHtml
        })
    }

    // #AB4：月份選擇彈窗（本月 + 未來 11 個月）
    showBudgetMonthPickerModal(onSelect) {
        // 確保每次只存在一個月份選擇彈窗
        this.closeBudgetMonthPickerModal()

        const modal = document.createElement('div')
        modal.id = 'budget-month-picker-modal'
        modal.className =
            'fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4'

        // 選項：本月（offset 0）+ 之後 11 個月（offset 1..11），跨年正確
        const now = new Date()
        const options = []
        for (let offset = 0; offset <= 11; offset++) {
            const target = new Date(
                now.getFullYear(),
                now.getMonth() + offset,
                1
            )
            const label =
                offset === 0
                    ? '本月'
                    : `${target.getFullYear()}年${target.getMonth() + 1}月`
            options.push(
                `<option value="${offset}" ${offset === this.budgetMonthOffset ? 'selected' : ''}>${escapeHTML(label)}</option>`
            )
        }

        modal.innerHTML = `
      <div class="bg-wabi-bg rounded-[32px] max-w-xs w-full p-6" role="dialog" aria-modal="true" aria-labelledby="budget-month-picker-title">
        <h3 id="budget-month-picker-title" class="text-lg font-semibold mb-4 text-wabi-primary">選擇月份</h3>
        <p class="text-xs text-wabi-text-secondary mb-3">選擇要查看的月份，可預覽未來月份的預算</p>
        <select id="budget-month-select" class="w-full p-3 bg-transparent border border-wabi-border rounded-2xl focus:ring-2 focus:ring-wabi-accent focus:border-transparent text-wabi-text-primary mb-5 wabi-scrollbar">
          ${options.join('')}
        </select>
        <div class="flex space-x-3">
          <button id="confirm-budget-month-btn" class="flex-1 bg-wabi-accent hover:bg-wabi-accent/90 text-wabi-primary font-bold py-2.5 rounded-full transition-colors">
            確定
          </button>
          <button id="cancel-budget-month-btn" class="px-6 bg-wabi-border hover:bg-wabi-border text-wabi-text-primary py-2.5 rounded-full transition-colors">
            取消
          </button>
        </div>
      </div>
    `

        document.body.appendChild(modal)

        modal
            .querySelector('#confirm-budget-month-btn')
            .addEventListener('click', () => {
                const selectEl = modal.querySelector('#budget-month-select')
                const offset = parseInt(selectEl.value, 10)
                if (!isNaN(offset) && offset >= 0) {
                    this.budgetMonthOffset = offset
                    this.closeBudgetMonthPickerModal()
                    if (typeof onSelect === 'function') {
                        onSelect(this.budgetMonthOffset)
                    }
                }
            })

        modal
            .querySelector('#cancel-budget-month-btn')
            .addEventListener('click', () => {
                this.closeBudgetMonthPickerModal()
            })

        // 點擊背景關閉（不做任何變更）
        modal.addEventListener('click', e => {
            if (e.target === modal) {
                this.closeBudgetMonthPickerModal()
            }
        })
    }

    closeBudgetMonthPickerModal() {
        const modal = document.getElementById('budget-month-picker-modal')
        if (modal) {
            modal.remove()
        }
    }

    showBudgetModal() {
        // 確保每次只存在一個預算設定彈窗
        this.closeBudgetModal()

        const modal = document.createElement('div')
        modal.id = 'budget-modal'
        modal.className =
            'app-sheet fixed inset-0 bg-black/40 z-50 flex items-end justify-center animate-fade-in'

        let categoryOptions =
            '<option value="" disabled selected>選擇分類...</option>'
        if (window.app && window.app.categoryManager) {
            const expenseCategories =
                window.app.categoryManager.getAllCategories('expense')
            categoryOptions += expenseCategories
                .map(
                    c =>
                        `<option value="${escapeHTML(String(c.id))}">${escapeHTML(c.name)}</option>`
                )
                .join('')
        }

        modal.innerHTML = `
      <div class="app-sheet__panel animate-slide-up" role="dialog" aria-modal="true" aria-labelledby="budget-modal-title">
        <div class="app-sheet__header">
          <button type="button" id="cancel-budget-btn" class="app-sheet__btn" aria-label="取消"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
          <h3 id="budget-modal-title" class="app-sheet__title">每月預算</h3>
          <button type="button" id="save-budget-btn" class="app-sheet__btn app-sheet__btn--primary" aria-label="儲存"><i class="fa-solid fa-check" aria-hidden="true"></i></button>
        </div>

        <div class="app-sheet__body">
          <section>
            <div class="ios-group">
              <label class="ios-row">
                <span class="app-sheet__label">每月總預算</span>
                <input type="number" inputmode="decimal" id="budget-input" step="100" min="0"
                       value="${this.currentBudget}" placeholder="0" class="app-sheet__amount">
              </label>
            </div>
            <p id="budget-warning-msg" class="app-sheet__footnote text-wabi-expense hidden"><i class="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true"></i>分類預算總和已超過每月總預算！</p>
          </section>

          <section>
            <h4 class="ios-section-header">分類預算（選填）</h4>
            <div class="ios-group">
              <div id="category-budgets-list"></div>
              <button type="button" id="add-category-budget-btn" class="ios-row app-sheet__add-row">
                <i class="fa-solid fa-plus" aria-hidden="true"></i>新增分類預算
              </button>
            </div>
          </section>

          <section>
            <h4 class="ios-section-header">不計入總預算的分類</h4>
            <div id="exclude-categories-list" class="ios-group"></div>
            <p class="app-sheet__footnote">打勾的分類，支出不會算進每月總預算。</p>
          </section>
        </div>
      </div>
    `

        document.body.appendChild(modal)

        const categoryBudgetsList = modal.querySelector(
            '#category-budgets-list'
        )
        const excludeCategoriesList = modal.querySelector(
            '#exclude-categories-list'
        )
        const workingCategoryBudgets = { ...this.categoryBudgets }
        let workingCategoryBudgetOrder = [
            ...(this.categoryBudgetOrder || Object.keys(this.categoryBudgets)),
        ]
        let workingExcludedCategories = [...this.excludedBudgetCategories]
        if (this._budgetSortable) {
            this._budgetSortable.destroy()
            this._budgetSortable = null
        }

        // Render exclude categories list
        const renderExcludeCategoriesList = () => {
            excludeCategoriesList.innerHTML = ''
            if (window.app && window.app.categoryManager) {
                const expenseCategories =
                    window.app.categoryManager.getAllCategories('expense')
                if (expenseCategories.length === 0) {
                    excludeCategoriesList.innerHTML =
                        '<div class="app-sheet__empty">無可用支出分類</div>'
                    return
                }
                expenseCategories.forEach(cat => {
                    const isChecked = workingExcludedCategories.includes(cat.id)
                    const item = document.createElement('label')
                    item.className = 'ios-row app-sheet__option'
                    item.innerHTML = `
            ${this._categoryIconHtml(cat)}
            <span class="app-sheet__label truncate">${escapeHTML(cat.name)}</span>
            <input type="checkbox" value="${escapeHTML(String(cat.id))}" ${isChecked ? 'checked' : ''} class="exclude-cat-checkbox">
            <i class="fa-solid fa-check app-sheet__check" aria-hidden="true"></i>
          `
                    excludeCategoriesList.appendChild(item)
                })

                // Bind change events
                excludeCategoriesList
                    .querySelectorAll('.exclude-cat-checkbox')
                    .forEach(el => {
                        el.addEventListener('change', e => {
                            const catId = e.target.value
                            if (e.target.checked) {
                                if (
                                    !workingExcludedCategories.includes(catId)
                                ) {
                                    workingExcludedCategories.push(catId)
                                }
                            } else {
                                workingExcludedCategories =
                                    workingExcludedCategories.filter(
                                        id => id !== catId
                                    )
                            }
                            checkBudgetWarning()
                        })
                    })
            } else {
                excludeCategoriesList.innerHTML =
                    '<div class="app-sheet__empty">無法載入分類資料</div>'
            }
        }

        renderExcludeCategoriesList()

        const renderCategoryBudgetList = (fullRebuild = true) => {
            if (fullRebuild) {
                categoryBudgetsList.innerHTML = ''
            }

            if (Object.keys(workingCategoryBudgets).length === 0) {
                categoryBudgetsList.innerHTML = ''
                if (this._budgetSortable) {
                    this._budgetSortable.destroy()
                    this._budgetSortable = null
                }
                return
            }

            const findBudgetRow = targetId =>
                Array.from(
                    categoryBudgetsList.querySelectorAll('.cat-budget-item-row')
                ).find(el => el.dataset.id === String(targetId))

            // Incremental mode: update only changed items, preserve SortableJS
            if (!fullRebuild) {
                const currentIds = new Set(Array.from(categoryBudgetsList.querySelectorAll('.cat-budget-item-row')).map(el => el.dataset.id))
                const targetIds = new Set(Object.keys(workingCategoryBudgets))

                // Remove items no longer in workingCategoryBudgets
                currentIds.forEach(id => {
                    if (!targetIds.has(id)) {
                        const row = findBudgetRow(id)
                        if (row) row.remove()
                    }
                })

                // Update or add items
                workingCategoryBudgetOrder.forEach(catId => {
                    if (workingCategoryBudgets[catId] === undefined) return
                    let row = findBudgetRow(catId)
                    if (row) {
                        row.querySelector('.cat-budget-amt').value = workingCategoryBudgets[catId]
                        return
                    }

                    row = this._createCategoryBudgetRow(catId, workingCategoryBudgets[catId])
                    // Find insertion index to respect custom order
                    const existing = Array.from(categoryBudgetsList.querySelectorAll('.cat-budget-item-row'))
                    let inserted = false
                    for (const existingRow of existing) {
                        const existingId = existingRow.dataset.id
                        const existingIdx = workingCategoryBudgetOrder.indexOf(existingId)
                        if (existingIdx > workingCategoryBudgetOrder.indexOf(catId)) {
                            categoryBudgetsList.insertBefore(row, existingRow)
                            inserted = true
                            break
                        }
                    }
                    if (!inserted) categoryBudgetsList.appendChild(row)
                })

                // Bind events for new elements only
                categoryBudgetsList.querySelectorAll('.cat-budget-amt:not([data-bound])').forEach(el => {
                    el.setAttribute('data-bound', '1')
                    el.addEventListener('change', e => {
                        const id = e.target.getAttribute('data-id')
                        const val = parseFloat(e.target.value)
                        if (!isNaN(val) && val >= 0) {
                            workingCategoryBudgets[id] = val
                            checkBudgetWarning()
                        }
                    })
                })

                categoryBudgetsList.querySelectorAll('.remove-cat-budget:not([data-bound])').forEach(el => {
                    el.setAttribute('data-bound', '1')
                    el.addEventListener('click', e => {
                        const id = e.currentTarget.getAttribute('data-id')
                        delete workingCategoryBudgets[id]
                        workingCategoryBudgetOrder = workingCategoryBudgetOrder.filter(catId => catId !== id)
                        renderCategoryBudgetList(false)
                        checkBudgetWarning()
                    })
                })

                return
            }

            // Full rebuild path (initial render or explicit rebuild)
            categoryBudgetsList.innerHTML = ''

            const itemsToRender = workingCategoryBudgetOrder.filter(
                id => workingCategoryBudgets[id] !== undefined
            )
            Object.keys(workingCategoryBudgets).forEach(id => {
                if (!itemsToRender.includes(id)) itemsToRender.push(id)
            })

            itemsToRender.forEach(catId => {
                const item = this._createCategoryBudgetRow(
                    catId,
                    workingCategoryBudgets[catId]
                )
                categoryBudgetsList.appendChild(item)
            })

            // Bind events for dynamically added elements
            categoryBudgetsList
                .querySelectorAll('.cat-budget-amt')
                .forEach(el => {
                    el.addEventListener('change', e => {
                        const id = e.target.getAttribute('data-id')
                        const val = parseFloat(e.target.value)
                        if (!isNaN(val) && val >= 0) {
                            workingCategoryBudgets[id] = val
                            checkBudgetWarning()
                        }
                    })
                })

            categoryBudgetsList
                .querySelectorAll('.remove-cat-budget')
                .forEach(el => {
                    el.addEventListener('click', e => {
                        const id = e.currentTarget.getAttribute('data-id')
                        delete workingCategoryBudgets[id]
                        workingCategoryBudgetOrder =
                            workingCategoryBudgetOrder.filter(
                                catId => catId !== id
                            )
                        renderCategoryBudgetList(false)
                        checkBudgetWarning()
                    })
                })

            // Initialize SortableJS
            if (this._budgetSortable) {
                this._budgetSortable.destroy()
            }
            this._budgetSortable = new Sortable(categoryBudgetsList, {
                handle: '.sort-handle',
                animation: 150,
                ghostClass: 'opacity-50',
                onEnd: () => {
                    const newOrder = Array.from(categoryBudgetsList.children)
                        .map(row => row.dataset.id)
                        .filter(id => id)
                    workingCategoryBudgetOrder = newOrder
                },
            })
        }

        const checkBudgetWarning = () => {
            const budgetInput = modal.querySelector('#budget-input')
            const warningEl = modal.querySelector('#budget-warning-msg')
            if (!budgetInput || !warningEl) return
            const budget = parseFloat(budgetInput.value) || 0
            
            const isWarning = this.checkBudgetWarning(budget, workingCategoryBudgets)
            if (isWarning) {
                warningEl.classList.remove('hidden')
            } else {
                warningEl.classList.add('hidden')
            }
        }

        // Add event listener to the main budget input to also trigger checking the warning
        modal
            .querySelector('#budget-input')
            .addEventListener('input', checkBudgetWarning)

        renderCategoryBudgetList()

        // 新增分類預算邏輯
        modal
            .querySelector('#add-category-budget-btn')
            .addEventListener('click', () => {
                const addRow = document.createElement('div')
                addRow.className = 'ios-row'
                addRow.innerHTML = `
        <select class="app-sheet__select" aria-label="選擇分類">
          ${categoryOptions}
        </select>
        <button type="button" class="cancel-add-cat app-sheet__icon-btn" aria-label="取消">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
        <button type="button" class="confirm-add-cat app-sheet__icon-btn text-wabi-accent" aria-label="加入">
          <i class="fa-solid fa-check" aria-hidden="true"></i>
        </button>
      `
                categoryBudgetsList.appendChild(addRow)

                const selectEl = addRow.querySelector('select')

                addRow
                    .querySelector('.confirm-add-cat')
                    .addEventListener('click', () => {
                        const selectedId = selectEl.value
                        if (
                            selectedId &&
                            !workingCategoryBudgets[selectedId] &&
                            workingCategoryBudgets[selectedId] !== 0
                        ) {
                            workingCategoryBudgets[selectedId] = 0 // Default to 0, user will edit
                            if (
                                !workingCategoryBudgetOrder.includes(selectedId)
                            ) {
                                workingCategoryBudgetOrder.push(selectedId)
                            }
                            renderCategoryBudgetList()
                        } else if (
                            workingCategoryBudgets[selectedId] !== undefined
                        ) {
                            renderCategoryBudgetList() // Just re-render to discard
                        }
                    })

                addRow
                    .querySelector('.cancel-add-cat')
                    .addEventListener('click', () => {
                        renderCategoryBudgetList()
                    })
            })

        // 事件監聽
        modal
            .querySelector('#save-budget-btn')
            .addEventListener('click', async () => {
                const amount = parseFloat(
                    modal.querySelector('#budget-input').value
                )
                if (!isNaN(amount) && amount >= 0) {
                    // Update any changed amounts that didn't trigger 'change' event yet
                    let totalCategoryBudget = 0
                    categoryBudgetsList
                        .querySelectorAll('.cat-budget-amt')
                        .forEach(el => {
                            const id = el.getAttribute('data-id')
                            const val = parseFloat(el.value)
                            if (!isNaN(val) && val >= 0) {
                                workingCategoryBudgets[id] = val
                            }
                        })

                    for (const amnt of Object.values(workingCategoryBudgets)) {
                        totalCategoryBudget += amnt
                    }

                    // Re-collect excluded categories from checkboxes
                    const finalExcludedCategories = []
                    excludeCategoriesList
                        .querySelectorAll('.exclude-cat-checkbox:checked')
                        .forEach(el => {
                            finalExcludedCategories.push(el.value)
                        })

                    if (totalCategoryBudget > amount && amount > 0) {
                        showToast(
                            '注意：分類預算總和已超過每月總預算！',
                            'warning'
                        )
                    } else {
                        showToast('預算設定已儲存', 'success')
                    }

                    await this.saveBudget(
                        amount,
                        workingCategoryBudgets,
                        workingCategoryBudgetOrder,
                        finalExcludedCategories
                    )
                    this.closeBudgetModal()
                    if (
                        window.app &&
                        window.app.router &&
                        window.app.router.routes['home']
                    ) {
                        window.app.router.routes['home'].loadBudgetWidget()
                    }
                }
            })

        modal
            .querySelector('#cancel-budget-btn')
            .addEventListener('click', () => {
                this.closeBudgetModal()
            })

        // 點擊背景關閉
        modal.addEventListener('click', e => {
            if (e.target === modal) {
                this.closeBudgetModal()
            }
        })
    }

    /** 分類圖示方塊（與明細、首頁的列一致） */
    _categoryIconHtml(cat) {
        const { style, className } = getSafeBgColorStyle(cat?.color || 'bg-gray-400')
        return `<span class="ios-row-icon ${className}" ${style ? `style="${style}"` : ''}><i class="${getSafeIconClass(cat?.icon, 'fa-solid fa-circle-question')}" aria-hidden="true"></i></span>`
    }

    /** 預算設定面板的一列分類預算 */
    _createCategoryBudgetRow(catId, amount) {
        const cat = window.app?.categoryManager?.getCategoryById('expense', catId)
        const name = escapeHTML(cat?.name || String(catId))
        const safeCatId = escapeHTML(String(catId))
        const row = document.createElement('div')
        row.className = 'ios-row cat-budget-item-row'
        row.dataset.id = catId
        row.innerHTML = `
          ${this._categoryIconHtml(cat)}
          <span class="app-sheet__label truncate">${name}</span>
          <input type="number" inputmode="decimal" data-id="${safeCatId}" value="${amount}" min="0" step="100" class="cat-budget-amt app-sheet__amount" aria-label="${name}預算">
          <button type="button" class="remove-cat-budget app-sheet__icon-btn" data-id="${safeCatId}" aria-label="移除${name}預算">
            <i class="fa-solid fa-circle-minus text-wabi-expense" aria-hidden="true"></i>
          </button>
          <span class="sort-handle app-sheet__handle" aria-hidden="true"><i class="fa-solid fa-bars"></i></span>
        `
        return row
    }

    checkBudgetWarning(budgetAmount, categoryBudgets) {
        let totalCategoryBudget = 0
        for (const amount of Object.values(categoryBudgets)) {
            totalCategoryBudget += amount
        }
        return totalCategoryBudget > budgetAmount && budgetAmount > 0
    }

    closeBudgetModal() {
        if (this._budgetSortable) {
            this._budgetSortable.destroy()
            this._budgetSortable = null
        }
        const modal = document.getElementById('budget-modal')
        if (modal) {
            modal.remove()
        }
    }
}
