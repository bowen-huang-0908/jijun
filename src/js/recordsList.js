import { navigateTo } from './navigation.js'
import { formatOriginalLine } from './currencyService.js'
import {
    formatCurrency,
    formatDate,
    formatDateToString,
    getDateRange,
    escapeHTML,
    getSafeIconClass,
    getSafeBgColorStyle,
    calculateEffectiveRecordAmount,
    buildDebtLookupMaps,
    findDebtForRecord,
    isDebtSettlementRecord,
} from './utils.js'
import { createDateRangeModal } from './datePickerModal.js'
import { attachSwipeToDelete } from './swipeActions.js'
import { deleteRecordWithConfirm } from './recordActions.js'
import { openAppSheet } from './appSheet.js'
import {
    NO_GROUP,
    groupReportRowHtml,
    isAutoGroupPeriod,
    isSingleGroup,
    loadFilterGroups,
    matchesGroup,
    switchGroup,
} from './groupFilter.js'

let isAppFirstLoaded = true

export function resetAppFirstLoaded(val = true) {
    isAppFirstLoaded = val
}

/** 明細頁可顯示/隱藏的欄位 id 清單（分類與金額為核心欄位，永遠顯示、不在此列） */
export const RECORD_FIELD_IDS = ['description', 'debtStatus', 'account']

/** 欄位管理器 UI 定義（標籤 + 提示文字） */
export const RECORD_FIELD_DEFS = [
    { id: 'description', label: '備註', hint: '顯示紀錄的備註文字' },
    { id: 'debtStatus', label: '欠款狀態', hint: '顯示欠款紀錄的待收/待還/已結清方向與對象' },
    { id: 'account', label: '帳戶', hint: '僅多帳戶模式下可用' },
]

/**
 * 建置明細列欠款狀態標籤的文案、方向樣式與連結目標（純函數）
 * 依欠款方向區分：
 * - receivable（別人欠我／應收）：待收 {對方} / 待收 {對方}·部分 / 已收 {對方}
 * - payable（我欠別人／應付）：待還 {對方} / 待還 {對方}·部分 / 已還 {對方}
 * @param {Object} params
 * @param {Object|null} params.debt - 關聯欠款物件
 * @param {Object} params.record - 記帳紀錄
 * @param {Object} [params.contactsMap] - 聯絡人快取表
 * @param {boolean} [params.isDebtSettled=false] - 是否已結清
 * @param {boolean} [params.isPartialRepaid=false] - 是否部分還款中
 * @returns {{ label: string, badgeClass: string, title: string, direction: 'receivable'|'payable'|null, resolvedDebtId: string|number|null }}
 */
export function buildDebtBadgeInfo({
    debt,
    record,
    contactsMap = {},
    isDebtSettled = false,
    isPartialRepaid = false,
}) {
    let direction = null
    if (debt?.type === 'receivable') {
        direction = 'receivable'
    } else if (debt?.type === 'payable') {
        direction = 'payable'
    } else if (record?.category === 'debt_collection') {
        direction = 'receivable'
    } else if (record?.category === 'debt_repayment') {
        direction = 'payable'
    }

    const contactId = debt?.contactId ?? record?.contactId
    const contactName =
        (contactId !== undefined &&
            contactId !== null &&
            contactsMap?.[contactId]?.name) ||
        debt?.contactName ||
        ''

    const resolvedDebtId = debt?.id ?? record?.debtId ?? null

    let label
    if (direction === 'receivable') {
        if (isDebtSettled) {
            label = contactName ? `已收 ${contactName}` : '已收回'
        } else if (isPartialRepaid) {
            label = contactName ? `待收 ${contactName}·部分` : '待收·部分'
        } else {
            label = contactName ? `待收 ${contactName}` : '待收款'
        }
    } else if (direction === 'payable') {
        if (isDebtSettled) {
            label = contactName ? `已還 ${contactName}` : '已還清'
        } else if (isPartialRepaid) {
            label = contactName ? `待還 ${contactName}·部分` : '待還·部分'
        } else {
            label = contactName ? `待還 ${contactName}` : '待還款'
        }
    } else if (isDebtSettled) {
        label = contactName ? `已結清 ${contactName}` : '已結清'
    } else if (isPartialRepaid) {
        label = contactName ? `部分還款 ${contactName}` : '部分還款'
    } else {
        label = contactName ? `待結清 ${contactName}` : '待結清'
    }

    // 已結清用中性灰（不搶眼）；未結清沿用「別人欠我綠、我欠別人紅」
    let badgeClass = 'is-settled'
    let title
    if (isDebtSettled) {
        title =
            direction === 'receivable'
                ? '應收款項已收回 — 點擊查看關聯欠款'
                : direction === 'payable'
                  ? '應付款項已還清 — 點擊查看關聯欠款'
                  : '已結清'
    } else if (direction === 'receivable') {
        badgeClass = 'is-receivable'
        title = isPartialRepaid
            ? '別人欠我（應收・部分已收回）— 點擊查看關聯欠款'
            : '別人欠我（應收款項）— 點擊查看關聯欠款'
    } else if (direction === 'payable') {
        badgeClass = 'is-payable'
        title = isPartialRepaid
            ? '我欠別人（應付・部分已償還）— 點擊查看關聯欠款'
            : '我欠別人（應付款項）— 點擊查看關聯欠款'
    } else {
        badgeClass = 'is-payable'
        title = '查看關聯欠款'
    }

    return {
        label,
        badgeClass,
        title,
        direction,
        resolvedDebtId,
    }
}

/** 依起訖日判斷是否為完整的一週／月／年；都不是則為 'custom' */
export function detectPeriod(startDate, endDate) {
    if (!startDate || !endDate) return 'custom'
    const [y, m, d] = startDate.split('-').map(Number)
    const sameAs = date => formatDateToString(date) === endDate
    if (m === 1 && d === 1 && sameAs(new Date(y, 11, 31))) return 'year'
    if (d === 1 && sameAs(new Date(y, m, 0))) return 'month'
    if (new Date(y, m - 1, d).getDay() === 0 && sameAs(new Date(y, m - 1, d + 6)))
        return 'week'
    return 'custom'
}

/** 每日標題：今天／昨天／12月31日 週四（期間跨年時才加年份） */
export function dayTitle(date, { showYear = false, today = new Date() } = {}) {
    const [y, m, d] = String(date).split('-').map(Number)
    if (!y || !m || !d) return formatDate(date, 'long')
    const weekday = formatDate(date, 'weekday')
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
    if (date === formatDateToString(today)) return `今天 ${weekday}`
    if (date === formatDateToString(yesterday)) return `昨天 ${weekday}`
    return `${showYear ? `${y}年` : ''}${m}月${d}日 ${weekday}`
}

/**
 * 計算實際可見的明細欄位（純函數，可獨立測試）
 * @param {Array<string>} savedFields 使用者保存的欄位陣列（null/非陣列時回預設全顯示）
 * @param {boolean} advancedModeEnabled 多帳戶模式開關（false 時停用 account）
 * @returns {Array<string>} 過濾後的可見欄位 id 陣列
 */
export function getEffectiveVisibleFields(
    savedFields,
    advancedModeEnabled = false
) {
    let base
    if (Array.isArray(savedFields)) {
        base = savedFields.filter(id =>
            RECORD_FIELD_IDS.includes(id)
        )
    } else {
        base = [...RECORD_FIELD_IDS]
    }
    return base.filter(id => {
        if (id === 'account' && !advancedModeEnabled) return false
        return true
    })
}

export class RecordsListManager {
    constructor(dataService, categoryManager, container) {
        this.dataService = dataService
        this.categoryManager = categoryManager
        this.container = container
        this.records = []
        this.accounts = [] // Store accounts for display
        this.debtsMap = {} // Store debts for display
        this.debtMaps = buildDebtLookupMaps([])
        this.advancedModeEnabled = false
        this.filters = {
            period: 'month',
            type: 'all',
            categories: new Set(),
            accounts: new Set(), // Add accounts filter
            groupId: null,
            groupPeriod: null,
            customStartDate: null,
            customEndDate: null,
            searchQuery: '',
        }

        this.highlightGroupId = null
        this.groups = []

        // 明細欄位管理器：目前可見欄位（init 時從 per-ledger setting 載入）
        this.visibleFields = [...RECORD_FIELD_IDS]

        // Bind save method to call on page leave
        this._saveSessionFilters = this._saveSessionFilters.bind(this)
        window.addEventListener('beforeunload', this._saveSessionFilters)
    }

    async init() {
        // Restore session filters before setting up defaults ONLY if navigating within same app session (not fresh F5 reload)
        let sessionFilters = null
        if (isAppFirstLoaded) {
            sessionStorage.removeItem('jijun_records_filters')
            isAppFirstLoaded = false
        } else {
            sessionFilters = this._loadSessionFilters()
        }

        if (sessionFilters) {
            this.filters = sessionFilters
        } else {
            // Apply default records period setting
            try {
                const defaultPeriodSetting = await this.dataService.getSetting(
                    'defaultRecordsPeriod'
                )
                const defaultPeriod = defaultPeriodSetting?.value || 'month'

                if (defaultPeriod === 'last') {
                    const lastStateSetting = await this.dataService.getSetting(
                        'lastRecordsPeriodState'
                    )
                    if (lastStateSetting?.value) {
                        this.filters.period =
                            lastStateSetting.value.period || 'month'
                        this.filters.customStartDate =
                            lastStateSetting.value.customStartDate || null
                        this.filters.customEndDate =
                            lastStateSetting.value.customEndDate || null
                    }
                } else {
                    this.filters.period = defaultPeriod
                    const range = getDateRange(defaultPeriod)
                    this.filters.customStartDate = range.startDate
                    this.filters.customEndDate = range.endDate
                }
            } catch (err) {
                console.error(
                    'Failed to load default records period setting:',
                    err
                )
            }
        }

        const advancedMode = await this.dataService.getSetting(
            'advancedAccountModeEnabled'
        )
        this.advancedModeEnabled = !!advancedMode?.value

        // 載入明細欄位顯示設定（per-ledger）
        try {
            const fieldsSetting = await this.dataService.getSetting(
                this._recordFieldsSettingKey()
            )
            if (
                fieldsSetting &&
                Array.isArray(fieldsSetting.value)
            ) {
                this.visibleFields = fieldsSetting.value
            }
        } catch (err) {
            console.error(
                'Failed to load record display fields setting:',
                err
            )
        }

        if (this.advancedModeEnabled) {
            this.accounts = await this.dataService.getAccounts()
            this.container
                .querySelector('#records-account-filter-btn')
                .classList.remove('hidden')
        }

        try {
            this.groups = await loadFilterGroups(this.dataService)
        } catch (err) {
            console.warn('Failed to load groups for records filter:', err)
        }
        // 篩選中的群組已被刪除或換了帳本：取消篩選
        if (
            this.filters.groupId &&
            !this.groups.some(g => g.id === this.filters.groupId) &&
            !(this.filters.groupId === NO_GROUP && this.groups.length)
        ) {
            await switchGroup(this.dataService, this.filters, null)
        }

        this.modalsContainer = this.container.querySelector(
            '#records-modals-container'
        )
        this.setupEventListeners()
        this._restoreFilterUI()
        await this.loadAndRenderRecords()

        // Save initial state so "last" option works on next visit
        await this._saveLastPeriodState()
    }

    /** Save current filters to sessionStorage (persists across navigation within same tab) */
    _saveSessionFilters() {
        try {
            sessionStorage.setItem(
                'jijun_records_filters',
                JSON.stringify({
                    period: this.filters.period,
                    type: this.filters.type,
                    categories: Array.from(this.filters.categories),
                    accounts: Array.from(this.filters.accounts),
                    groupId: this.filters.groupId,
                    groupPeriod: this.filters.groupPeriod,
                    customStartDate: this.filters.customStartDate,
                    customEndDate: this.filters.customEndDate,
                    searchQuery: this.filters.searchQuery,
                })
            )
        } catch (error) {
            console.error('Failed to save session filters:', error)
        }
    }

    /** Restore filters from sessionStorage, or null if none */
    _loadSessionFilters() {
        try {
            const raw = sessionStorage.getItem('jijun_records_filters')
            if (!raw) return null
            const data = JSON.parse(raw)
            return {
                period: data.period || 'month',
                type: data.type || 'all',
                categories: new Set(data.categories || []),
                accounts: new Set(data.accounts || []),
                groupId: data.groupId || null,
                groupPeriod: data.groupPeriod || null,
                customStartDate: data.customStartDate || null,
                customEndDate: data.customEndDate || null,
                searchQuery: data.searchQuery || '',
            }
        } catch (error) {
            console.error('Failed to load session filters:', error)
            return null
        }
    }

    /** Restore UI state from current filters */
    _restoreFilterUI() {
        this.updatePeriodButtons()
        this.updateTypeButtons()
        this._updateGroupButton()
        this.updateHeaderTitle()
        // Restore search input
        const searchInput = this.container.querySelector(
            '#records-search-input'
        )
        const clearBtn = this.container.querySelector(
            '#records-clear-search-btn'
        )
        if (searchInput) {
            if (this.filters.searchQuery) {
                searchInput.value = this.filters.searchQuery
            }
            if (clearBtn) {
                clearBtn.classList.toggle('hidden', !searchInput.value.trim())
            }
        }
    }

    async _saveLastPeriodState() {
        // 選群組自動帶入的日期不算使用者選的期間
        const state = isAutoGroupPeriod(this.filters)
            ? this.filters.groupPeriod.previous
            : this.filters
        try {
            await this.dataService.saveSetting({
                key: 'lastRecordsPeriodState',
                value: {
                    period: state.period,
                    customStartDate: state.customStartDate,
                    customEndDate: state.customEndDate,
                },
            })
        } catch (error) {
            console.error('Failed to save last records period state:', error)
        }
    }

    /**
     * 明細欄位顯示設定的 per-ledger setting key
     * （suffix 規則與 pinnedAccounts / recurringOrder 相同）
     * @returns {string}
     */
    _recordFieldsSettingKey() {
        const suffix = this.dataService.activeLedgerId
            ? `_${this.dataService.activeLedgerId}`
            : ''
        return `recordDisplayFields${suffix}`
    }

    /** 目前實際可見的明細欄位（savedFields ∩ 依多帳戶模式可用性） */
    _getEffectiveVisibleFields() {
        return getEffectiveVisibleFields(
            this.visibleFields,
            this.advancedModeEnabled
        )
    }

    /**
     * 判斷欄位在目前模式下是否「可用」（可被使用者顯示/隱藏）
     * account 僅多帳戶模式可用，其餘恆可用
     * @param {string} fieldId RECORD_FIELD_IDS 之一的欄位 id
     * @returns {boolean}
     */
    _isFieldAvailable(fieldId) {
        if (fieldId === 'account') return this.advancedModeEnabled
        return true
    }

    setupEventListeners() {
        // Listen for hash changes to save filters when navigating away
        this._hashChangeHandler = () => this._saveSessionFilters()
        window.addEventListener('hashchange', this._hashChangeHandler)

        // 明細列左滑刪除（事件委派在列表容器上，重繪不需重綁）
        const swipeContainer = this.container.querySelector('#records-list-container')
        if (swipeContainer) {
            this._detachSwipe = attachSwipeToDelete(swipeContainer, {
                onDelete: (id, row) => this._deleteFromSwipe(id, row),
            })
        }

        this.container
            .querySelector('#records-period-filter')
            .addEventListener('click', e => {
                if (e.target.tagName === 'BUTTON') {
                    const period = e.target.dataset.period
                    if (period === 'custom') {
                        this.showDateRangeModal()
                    } else {
                        this.filters.period = period
                        const newRange = getDateRange(period)
                        this.filters.customStartDate = newRange.startDate
                        this.filters.customEndDate = newRange.endDate
                        this._saveLastPeriodState()
                        this.updatePeriodButtons()
                        this._saveSessionFilters()
                        this.loadAndRenderRecords()
                    }
                }
            })

        const prevBtn = this.container.querySelector('#prev-period-btn')
        const nextBtn = this.container.querySelector('#next-period-btn')
        const headerTitle = this.container.querySelector(
            '#records-header-title'
        )

        if (prevBtn)
            prevBtn.addEventListener('click', () => this.shiftDateRange(-1))
        if (nextBtn)
            nextBtn.addEventListener('click', () => this.shiftDateRange(1))
        if (headerTitle)
            headerTitle.addEventListener('click', () =>
                this.showDateRangeModal()
            )

        this.container
            .querySelector('#records-type-filter')
            .addEventListener('click', e => {
                const btn = e.target.closest('.type-btn')
                if (btn) {
                    this.filters.type = btn.dataset.type
                    this.updateTypeButtons()
                    this._saveSessionFilters()
                    this.applyFiltersAndRender() // Re-apply filters on existing data
                }
            })

        this.container
            .querySelector('#records-category-filter-btn')
            .addEventListener('click', () => {
                this.showCategoryFilterModal()
            })

        if (this.advancedModeEnabled) {
            this.container
                .querySelector('#records-account-filter-btn')
                .addEventListener('click', () => {
                    this.showAccountFilterModal()
                })
        }

        this.container
            .querySelector('#records-group-filter-btn')
            ?.addEventListener('click', () => this.showGroupFilterSheet())

        this.container
            .querySelector('#records-clear-filters')
            ?.addEventListener('click', () => this.clearFilters())

        const fieldsBtn = this.container.querySelector('#records-fields-btn')
        if (fieldsBtn)
            fieldsBtn.addEventListener('click', () =>
                this.showFieldsModal()
            )

        const searchInput = this.container.querySelector(
            '#records-search-input'
        )
        const clearBtn = this.container.querySelector(
            '#records-clear-search-btn'
        )

        const updateClearBtn = () => {
            if (clearBtn && searchInput) {
                clearBtn.classList.toggle('hidden', !searchInput.value.trim())
            }
        }

        if (searchInput) {
            searchInput.addEventListener('input', e => {
                this.filters.searchQuery = e.target.value.trim().toLowerCase()
                updateClearBtn()
                this._saveSessionFilters()
                this.applyFiltersAndRender()
            })
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (searchInput) {
                    searchInput.value = ''
                    searchInput.focus()
                }
                this.filters.searchQuery = ''
                updateClearBtn()
                this._saveSessionFilters()
                this.applyFiltersAndRender()
            })
        }
    }

    /** 目前期間的單位：用箭頭切換後 period 是 'custom'，改由起訖日判斷 */
    _periodUnit() {
        const { period, customStartDate, customEndDate } = this.filters
        if (['week', 'month', 'year'].includes(period)) return period
        if (period !== 'custom') return 'custom'
        return detectPeriod(customStartDate, customEndDate)
    }

    updatePeriodButtons() {
        const unit = this._periodUnit()
        this.container.querySelectorAll('.period-btn').forEach(btn => {
            const isMatch = btn.dataset.period === unit
            if (isMatch) {
                btn.classList.add(
                    'bg-wabi-surface',
                    'text-wabi-primary',
                    'shadow-sm'
                )
                btn.classList.remove('text-wabi-text-secondary')
            } else {
                btn.classList.remove(
                    'bg-wabi-surface',
                    'text-wabi-primary',
                    'shadow-sm'
                )
                btn.classList.add('text-wabi-text-secondary')
            }
        })
    }

    updateTypeButtons() {
        this.container.querySelectorAll('.type-btn').forEach(btn => {
            const selected = btn.dataset.type === this.filters.type
            btn.classList.toggle('bg-wabi-surface', selected)
            btn.setAttribute('aria-pressed', String(selected))
        })
    }

    shiftDateRange(direction) {
        // Shift month by direction (-1 or 1)
        if (!this.filters.customStartDate) {
            const range = getDateRange('month')
            this.filters.customStartDate = range.startDate
            this.filters.customEndDate = range.endDate
        }

        const unit = this._periodUnit()
        const [year, month, day] = this.filters.customStartDate
            .split('-')
            .map(Number)
        const currentStart = new Date(year, month - 1, day)

        let newStart, newEnd
        if (unit === 'year') {
            newStart = new Date(currentStart.getFullYear() + direction, 0, 1)
            newEnd = new Date(currentStart.getFullYear() + direction, 11, 31)
        } else if (unit === 'week') {
            newStart = new Date(currentStart)
            newStart.setDate(newStart.getDate() + direction * 7)
            newEnd = new Date(newStart)
            newEnd.setDate(newStart.getDate() + 6)
        } else {
            // Default to month shifting for 'month' or 'custom'
            newStart = new Date(
                currentStart.getFullYear(),
                currentStart.getMonth() + direction,
                1
            )
            newEnd = new Date(
                currentStart.getFullYear(),
                currentStart.getMonth() + direction + 1,
                0
            )
        }

        this.filters.customStartDate = formatDateToString(newStart)
        this.filters.customEndDate = formatDateToString(newEnd)

        // 儲存為固定日期（custom）；畫面上的週／月／年由 _periodUnit() 判斷
        this.filters.period = 'custom'
        this._saveLastPeriodState()
        this.updatePeriodButtons()
        this._saveSessionFilters()

        this.loadAndRenderRecords()
    }

    updateHeaderTitle() {
        const titleEl = this.container.querySelector('#records-header-title')
        if (!titleEl) return

        const startStr = this.filters.customStartDate
        const endStr = this.filters.customEndDate
        if (!startStr || !endStr) {
            titleEl.textContent = '記帳紀錄'
            return
        }

        const start = new Date(startStr)
        const end = new Date(endStr)
        const today = new Date()
        const startY = start.getFullYear()
        const startM = start.getMonth() + 1
        const startD = start.getDate()
        const endY = end.getFullYear()
        const endM = end.getMonth() + 1
        const endD = end.getDate()

        // 判斷是否為「某個月的月初到月底」或是「某個月的月初到該月今日(如果是當月的話)」
        const isFirstDay = startD === 1
        const isLastDay = endD === new Date(endY, endM, 0).getDate()
        const isToday =
            endY === today.getFullYear() &&
            endM === today.getMonth() + 1 &&
            endD === today.getDate()

        if (
            startY === endY &&
            startM === endM &&
            isFirstDay &&
            (isLastDay || isToday)
        ) {
            // 顯示該月份
            titleEl.textContent = `${startY}年${startM}月`
        } else {
            // 顯示完整範圍
            if (startY === endY && startM === endM) {
                titleEl.textContent = `${startY}年${startM}月${startD}日 ~ ${endD}日`
            } else if (startY === endY) {
                titleEl.textContent = `${startY}年${startM}月${startD}日 ~ ${endM}月${endD}日`
            } else {
                titleEl.textContent = `${startY}年${startM}月${startD}日 ~ ${endY}年${endM}月${endD}日`
            }
        }
    }

    async loadAndRenderRecords() {
        const listContainer = this.container.querySelector(
            '#records-list-container'
        )
        listContainer.innerHTML =
            '<p class="text-center text-wabi-text-secondary py-8">載入中...</p>'

        const dateRange =
            this.filters.period === 'custom' && this.filters.customStartDate
                ? {
                      startDate: this.filters.customStartDate,
                      endDate: this.filters.customEndDate,
                  }
                : getDateRange(this.filters.period)

        // Ensure custom dates are synced back if period isn't custom
        if (this.filters.period !== 'custom') {
            this.filters.customStartDate = dateRange.startDate
            this.filters.customEndDate = dateRange.endDate
        }

        this.updateHeaderTitle()

        const records = await this.dataService.getRecords({
            startDate: this.filters.customStartDate,
            endDate: this.filters.customEndDate,
        })
        this.records = records // Store all records for the period

        // Batch load all debts unconditionally to populate full lookup maps
        // (handles record.debtId, debt.recordId, UUIDs across all ledgers)
        try {
            const allDebts = (await this.dataService.getDebts({ allLedgers: true })) || []
            this.debtMaps = buildDebtLookupMaps(allDebts)
            this.debtsMap = this.debtMaps.byId
        } catch (e) {
            console.warn('Failed to load debts for records list:', e)
            this.debtMaps = buildDebtLookupMaps([])
            this.debtsMap = {}
        }

        // Load contacts to display the counterparty name on debt labels
        this.contactsMap = {}
        try {
            if (typeof this.dataService.getContacts === 'function') {
                const contacts = await this.dataService.getContacts({
                    allLedgers: true,
                })
                for (const c of contacts) {
                    this.contactsMap[c.id] = c
                }
            }
        } catch (e) {
            console.warn('Failed to load contacts for records list:', e)
        }

        // Load groupMeta cache for grouped records display
        this.groupMetaCache = {}
        try {
            const groupIds = [...new Set(records.filter(r => r.groupId).map(r => r.groupId))]
            if (groupIds.length > 0 && typeof this.dataService.getAllGroupMeta === 'function') {
                const allGroupMeta = await this.dataService.getAllGroupMeta()
                const groupIdSet = new Set(groupIds.map(id => String(id)))
                for (const gm of allGroupMeta) {
                    if (groupIdSet.has(String(gm.id))) {
                        this.groupMetaCache[gm.id] = gm
                        this.groupMetaCache[String(gm.id)] = gm
                    }
                }
            }
        } catch (e) {
            console.warn('Failed to load groupMeta for records list:', e)
        }

        this.applyFiltersAndRender()
    }

    applyFiltersAndRender() {
        // 1. Apply all filters EXCEPT type to the master list for the period
        let baseFilteredRecords = this.records

        if (this.filters.categories.size > 0) {
            baseFilteredRecords = baseFilteredRecords.filter(r => {
                const scopedKey = `${r.type}:${r.category}`
                return (
                    this.filters.categories.has(scopedKey) ||
                    this.filters.categories.has(r.category)
                )
            })
        }

        if (this.advancedModeEnabled && this.filters.accounts.size > 0) {
            baseFilteredRecords = baseFilteredRecords.filter(r =>
                this.filters.accounts.has(String(r.accountId))
            )
        }

        const inGroup = r => matchesGroup(r, this.filters.groupId)
        baseFilteredRecords = baseFilteredRecords.filter(inGroup)

        if (this.filters.searchQuery) {
            const query = this.filters.searchQuery
            // Check if any group names match the search query
            const matchedGroupIds = new Set()
            if (this.groupMetaCache) {
                for (const meta of Object.values(this.groupMetaCache)) {
                    if (meta.name && meta.name.toLowerCase().includes(query)) {
                        matchedGroupIds.add(meta.id)
                    }
                }
            }
            baseFilteredRecords = baseFilteredRecords.filter(r => {
                const descriptionMatch =
                    r.description && r.description.toLowerCase().includes(query)
                const amountMatch = r.amount.toString().includes(query)
                // Include records if they belong to a matched group
                const groupMatch = r.groupId && matchedGroupIds.has(r.groupId)
                return descriptionMatch || amountMatch || groupMatch
            })
            // If group names matched, also include ALL records from matched groups
            if (matchedGroupIds.size > 0) {
                const matchedRecords = baseFilteredRecords.filter(
                    r => r.groupId && matchedGroupIds.has(r.groupId)
                )
                const matchedIds = new Set(matchedRecords.map(r => r.id))
                // Add any records from matched groups that weren't already included
                this.records.forEach(r => {
                    if (r.groupId && matchedGroupIds.has(r.groupId) && !matchedIds.has(r.id) && inGroup(r)) {
                        baseFilteredRecords.push(r)
                    }
                })
            }
        }

        // 2. Perform transfer offsetting on this base list to get records for summary calculation
        // 排除卡費扣繳/自動扣款平帳紀錄（這些屬於平帳性質，不計入轉帳對沖也不計入日常收支）
        const isCardPaymentRecord = r =>
            r.description?.startsWith('[卡費扣繳]') ||
            r.description?.startsWith('[自動扣款]')

        const transferRecords = baseFilteredRecords.filter(
            r => r.category === 'transfer' && !isCardPaymentRecord(r)
        )
        const normalRecords = baseFilteredRecords.filter(
            r => r.category !== 'transfer'
        )
        const excludedTransferIds = new Set()

        if (transferRecords.length > 1) {
            const expenseTransfers = transferRecords.filter(
                r => r.type === 'expense'
            )
            const incomeTransfers = [
                ...transferRecords.filter(r => r.type === 'income'),
            ] // Mutable copy

            expenseTransfers.forEach(expense => {
                const matchingIncomeIndex = incomeTransfers.findIndex(
                    income =>
                        income.amount === expense.amount &&
                        income.date === expense.date
                )
                if (matchingIncomeIndex !== -1) {
                    excludedTransferIds.add(expense.id)
                    excludedTransferIds.add(
                        incomeTransfers[matchingIncomeIndex].id
                    )
                    incomeTransfers.splice(matchingIncomeIndex, 1)
                }
            })
        }

        const recordsForSummary = normalRecords.concat(
            transferRecords.filter(r => !excludedTransferIds.has(r.id))
        )

        // 3. Calculate summary from the offset list and update UI
        // Need to consider debt status for correct calculation
        const summary = recordsForSummary.reduce(
            (acc, r) => {
                // Exclude debt collection, repayment, balance adjustment, and card repayments from summary calculation
                if (
                    r.category === 'debt_collection' ||
                    r.category === 'debt_repayment' ||
                    r.category === 'balance_adjustment' ||
                    isCardPaymentRecord(r)
                ) {
                    return acc
                }

                const debt = findDebtForRecord(r, this.debtMaps)
                const isGroupSettled = r.groupId && r.groupStatus !== 'project'
                    ? r.groupStatus === 'settled' ||
                      this.groupMetaCache?.[r.groupId]?.settled === true ||
                      this.groupMetaCache?.[String(r.groupId)]?.settled === true
                    : false
                const effectiveAmount = calculateEffectiveRecordAmount(r, debt, { isGroupSettled })

                if (r.type === 'income') acc.income += effectiveAmount
                else {
                    acc.expense += effectiveAmount
                    // 各天支出小計（與上方「支出」同一套計算規則，加總即等於總支出）
                    acc.expenseByDate[r.date] =
                        (acc.expenseByDate[r.date] || 0) + effectiveAmount
                }
                return acc
            },
            { income: 0, expense: 0, expenseByDate: {} }
        )
        this.dailyExpense = summary.expenseByDate

        this.container.querySelector('#total-income').textContent =
            formatCurrency(summary.income)
        this.container.querySelector('#total-expense').textContent =
            formatCurrency(summary.expense)

        // 4. Now, apply the final type filter to the summary list to get the records for DISPLAY
        let displayRecords = recordsForSummary
        if (this.filters.type !== 'all') {
            displayRecords = displayRecords.filter(
                r => r.type === this.filters.type
            )
        }

        // 5. 列表依收支類型顯示；筆數在「全部」鈕上，固定為全部筆數
        this.renderRecords(displayRecords)
        this.container.querySelector('#record-count').textContent =
            recordsForSummary.length
        this._updateFilterButtons()
    }

    renderRecords(records) {
        const listContainer = this.container.querySelector(
            '#records-list-container'
        )
        if (records.length === 0) {
            listContainer.innerHTML = `
                <div class="flex flex-col items-center justify-center pt-16 text-center">
                    <i class="fa-regular fa-folder-open text-wabi-text-secondary text-5xl"></i>
                    <p class="mt-4 text-base font-medium text-wabi-text-primary">${this._hasActiveFilters() ? '沒有符合條件的紀錄' : '此期間沒有紀錄'}</p>
                    ${
                        this._hasActiveFilters()
                            ? '<button type="button" class="records-empty__clear">清除篩選與搜尋</button>'
                            : ''
                    }
                </div>
            `
            listContainer
                .querySelector('.records-empty__clear')
                ?.addEventListener('click', () => this.clearFilters())
            return
        }

        const showYear =
            this.filters.customStartDate?.slice(0, 4) !==
            this.filters.customEndDate?.slice(0, 4)

        // Load groupMeta cache for display
        const groupMetaCache = this.groupMetaCache || {}

        // Group records by date, then by groupId within each date
        const groupedByDate = records.reduce((acc, record) => {
            const date = record.date
            if (!acc[date]) acc[date] = []
            acc[date].push(record)
            return acc
        }, {})

        listContainer.innerHTML = Object.keys(groupedByDate)
            .sort((a, b) => new Date(b) - new Date(a))
            .map(date => {
                const recordsOnDate = groupedByDate[date]

                // Separate grouped and non-grouped records
                // 已篩選單一群組時，不必每天重複顯示群組名稱
                const showGroupBlocks = this.filters.groupId === null
                const groupedRecords = recordsOnDate.filter(r => showGroupBlocks && r.groupId)
                const standaloneRecords = recordsOnDate.filter(r => !showGroupBlocks || !r.groupId)

                // Group by groupId
                const byGroupId = groupedRecords.reduce((acc, r) => {
                    if (!acc[r.groupId]) acc[r.groupId] = []
                    acc[r.groupId].push(r)
                    return acc
                }, {})

                // iOS inset grouped：日期為分組標題，當天紀錄放在同一張圓角卡片內
                const dayExpense = this.dailyExpense?.[date] || 0
                const dateHeader = `<h3 class="ios-section-header records-day flex items-baseline justify-between gap-3"><span>${escapeHTML(dayTitle(date, { showYear }))}</span>${dayExpense > 0 ? `<span class="day-expense-total ios-tabular shrink-0">${formatCurrency(dayExpense)}</span>` : ''}</h3>`

                // Render group blocks
                let groupsHtml = ''
                for (const [groupId, groupRecs] of Object.entries(byGroupId)) {
                    const meta = groupMetaCache[groupId] || {}
                    const groupName = meta.name || `群組 ${groupId.slice(0, 8)}`
                    // 總額（含所有紀錄）
                    const totalExpense = groupRecs.filter(r => r.type === 'expense').reduce((s, r) => s + (r.amount || 0), 0)
                    const totalIncome = groupRecs.filter(r => r.type === 'income').reduce((s, r) => s + (r.amount || 0), 0)
                    const netAmount = totalIncome - totalExpense
                    const isSettled = meta.settled === true

                    const netLabel = netAmount > 0 ? '+' : ''

                    groupsHtml += `
                    <div class="group-block" data-group-id="${groupId}">
                        <button type="button" class="group-header records-group" aria-expanded="true">
                            <i class="fa-solid fa-layer-group records-group__icon" aria-hidden="true"></i>
                            <span class="records-group__name truncate">${escapeHTML(groupName)}</span>
                            <span class="records-group__count">${groupRecs.length} 筆${isSettled ? ' · 已結清' : ''}</span>
                            <span class="records-group__net ios-tabular">${netLabel}${formatCurrency(netAmount)}</span>
                            <i class="fa-solid fa-chevron-down group-chevron records-group__chevron" style="transform: rotate(180deg)" aria-hidden="true"></i>
                        </button>
                        <div class="group-body border-l-2 border-wabi-primary/30 ml-4">
                    `
                    // Render each record within the group with inGroupContext = true
                    groupsHtml += groupRecs.map(record => this._renderSingleRecord(record, true)).join('')
                    groupsHtml += `</div></div>`
                }

                // Render standalone records
                const standaloneHtml = standaloneRecords
                    .map(record => this._renderSingleRecord(record))
                    .join('')

                return `${dateHeader}<div class="ios-group">${groupsHtml}${standaloneHtml}</div>`
            })
            .join('')

        // Group expand/collapse toggle
        listContainer.querySelectorAll('.group-header').forEach(header => {
            header.addEventListener('click', () => {
                const groupBlock = header.closest('.group-block')
                const body = groupBlock.querySelector('.group-body')
                const chevrons = header.querySelectorAll('.group-chevron')
                body.classList.toggle('hidden')
                const isHidden = body.classList.contains('hidden')
                header.setAttribute('aria-expanded', String(!isHidden))
                chevrons.forEach(c => {
                    c.style.transform = isHidden ? '' : 'rotate(180deg)'
                })
            })
        })

        // 分期圖標點擊跳轉
        listContainer.querySelectorAll('.amort-link-icon').forEach(icon => {
            icon.addEventListener('click', e => {
                e.preventDefault()
                e.stopPropagation()
                navigateTo('#amortizations')
            })
        })

        // 欠款按鈕點擊跳轉
        listContainer.querySelectorAll('.debt-link-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const debtId = btn.dataset.debtId;
                const groupId = btn.dataset.groupId;
                if (debtId) {
                    navigateTo(`#debts?debtId=${encodeURIComponent(debtId)}`)
                } else if (groupId) {
                    navigateTo(`#group?id=${encodeURIComponent(groupId)}`)
                }
            });
        });

        // Auto-expand and scroll to highlighted group
        if (this.highlightGroupId) {
            const groupBlock = listContainer.querySelector(`.group-block[data-group-id="${this.highlightGroupId}"]`)
            if (groupBlock) {
                const body = groupBlock.querySelector('.group-body')
                const chevrons = groupBlock.querySelectorAll('.group-chevron')
                if (body) {
                    body.classList.remove('hidden')
                    chevrons.forEach(c => {
                        c.style.transform = 'rotate(180deg)'
                    })
                }
                setTimeout(() => {
                    groupBlock.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }, 300)
            }
            this.highlightGroupId = null
        }
    }

    _renderSingleRecord(record, inGroupContext = false) {
        const isIncome = record.type === 'income'
        // 欄位管理器：目前可見欄位
        const visibleFields = this._getEffectiveVisibleFields()
        const showDescription = visibleFields.includes('description')
        const showDebtStatus = visibleFields.includes('debtStatus')
        const showAccount = visibleFields.includes('account')
        const category = this.categoryManager.getCategoryById(
            record.type,
            record.category
        )
        const isTransfer = record.category === 'transfer'
        const isBalanceAdjustment =
            record.category === 'balance_adjustment'
        const icon = isBalanceAdjustment
            ? 'fa-solid fa-scale-balanced'
            : getSafeIconClass(category?.icon, 'fa-solid fa-question')
        const name = isTransfer
            ? '帳戶間轉帳'
            : isBalanceAdjustment
              ? '帳務差額'
              : category?.name || '未分類'
        const color = isBalanceAdjustment
            ? 'bg-purple-500'
            : category?.color || 'bg-gray-400'
        const debt = findDebtForRecord(record, this.debtMaps)
        const isGroupSettled = record.groupId && record.groupStatus !== 'project'
            ? record.groupStatus === 'settled' ||
              this.groupMetaCache?.[record.groupId]?.settled === true ||
              this.groupMetaCache?.[String(record.groupId)]?.settled === true
            : false
        const hasDebt = Boolean(debt || record.debtId || isGroupSettled)
        const hasAmortization = !!record.amortizationId

        // Check debt status and calculate display
        const isDebtSettled = Boolean(
            debt?.settled === true ||
            debt?.status === 'settled' ||
            debt?.isSettled === true ||
            Boolean(debt?.settledAt) ||
            isGroupSettled ||
            (debt?.remainingAmount !== undefined && Number(debt?.remainingAmount) <= 0) ||
            (debt?.amount !== undefined && Number(debt?.amount) <= 0 && (debt?.remainingAmount === undefined || Number(debt?.remainingAmount) <= 0))
        )
        const isReceivable = debt?.type === 'receivable' // 別人欠我
        const isDebtSettlement = isDebtSettlementRecord(record)

        const effectiveAmount = calculateEffectiveRecordAmount(record, debt, { isGroupSettled })

        const paidFromPayments = Array.isArray(debt?.payments)
            ? debt.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
            : 0
        let originalDebt = Number(
            debt?.originalAmount ??
            (paidFromPayments > 0 ? (Number(debt?.amount || 0) + paidFromPayments) : null) ??
            debt?.amount ??
            0
        )
        if (originalDebt <= 0 && record.amount > 0 && debt) {
            originalDebt = Number(record.amount)
        }
        const remainingDebt = isDebtSettled
            ? 0
            : Number(debt?.remainingAmount ?? Math.max(0, originalDebt - paidFromPayments))
        const isPartialRepaid = Boolean(debt && !isDebtSettled && remainingDebt < originalDebt && remainingDebt >= 0)

        // Calculate display amount based on debt type and status
        let showArrow = false
        let strikethroughAmount = 0
        let arrowAmount = 0
        let arrowColor = 'text-wabi-income'

        if (hasDebt && !isDebtSettlement) {
            if (isGroupSettled && !debt && record.amount > 0) {
                showArrow = true
                strikethroughAmount = record.amount
                arrowAmount = 0
                arrowColor = 'text-wabi-income'
            } else if (!isIncome && isReceivable) {
                // 代墊支出：已還清或部分還款時顯示劃掉原額與箭頭指向實質/剩餘金額
                if (isDebtSettled || isPartialRepaid) {
                    showArrow = true
                    strikethroughAmount = record.amount
                    arrowAmount = effectiveAmount
                    arrowColor = effectiveAmount === 0 ? 'text-wabi-income' : 'text-wabi-expense'
                }
            } else if (isIncome && isReceivable) {
                // 別人欠我而產生的收入紀錄
                if (isDebtSettled || isPartialRepaid) {
                    showArrow = true
                    strikethroughAmount = 0
                    arrowAmount = effectiveAmount
                    arrowColor = 'text-wabi-income'
                }
            } else if (!isIncome && !isReceivable) {
                // 還別人錢
                if (isDebtSettled || isPartialRepaid) {
                    showArrow = true
                    strikethroughAmount = 0
                    arrowAmount = effectiveAmount
                    arrowColor = 'text-wabi-expense'
                }
            } else if (isIncome && !isReceivable) {
                // 先收別人的錢：還款時減少實質收入
                if (isDebtSettled || isPartialRepaid) {
                    showArrow = true
                    strikethroughAmount = record.amount
                    arrowAmount = effectiveAmount
                    arrowColor = 'text-wabi-income'
                }
            }
        }

        // #SEC05：歷史髒 color 走全站白名單（hex 或 bg-* class，髒值雙空→不輸出屬性）
        const safeBg = getSafeBgColorStyle(color)
        const colorStyle = safeBg.style ? `style="${safeBg.style}"` : ''
        const colorClass = safeBg.className

        let accountName = ''
        if (this.advancedModeEnabled) {
            if (record.accountId) {
                const account = this.accounts.find(
                    a => a.id === record.accountId
                )
                accountName = account
                    ? account.name
                    : '未指定帳戶'
            } else {
                accountName = '現金'
            }
        }

        const mainAmount = record.amount
        const debtBadge = hasDebt
            ? buildDebtBadgeInfo({
                  debt,
                  record,
                  contactsMap: this.contactsMap,
                  isDebtSettled,
                  isPartialRepaid,
              })
            : null

        const shouldDim =
            hasDebt && isDebtSettled && effectiveAmount === 0

        // Group badge (若已處於群組展開方框內則隱藏重複標籤)
        let groupBadgeHtml = ''
        if (record.groupId && !inGroupContext) {
            const meta = this.groupMetaCache?.[record.groupId] || {}
            const gName = meta.name || `群組`
            groupBadgeHtml = `<span class="record-tag is-settled"><span class="truncate">${escapeHTML(gName)}</span></span>`
        }

        const hasDescription = record.description && record.description.trim() !== ''
        // 只顯示「圖示＋項目」：分類名稱改由圖示表示；沒有項目（或欄位設定隱藏項目）時才顯示分類名稱
        // 舊的收款／還款紀錄在欠款沒寫備註時，標題會留下多餘的「 -」
        const description = isDebtSettlement
            ? (record.description || '').trim().replace(/\s+-$/, '')
            : (record.description || '').trim()
        const primaryText = hasDescription && showDescription ? description : name

        const debtLinkAttr =
            debtBadge &&
            debtBadge.resolvedDebtId !== null &&
            debtBadge.resolvedDebtId !== ''
                ? `data-debt-id="${escapeHTML(String(debtBadge.resolvedDebtId))}"`
                : record.groupId
                  ? `data-group-id="${escapeHTML(String(record.groupId))}"`
                  : ''

        const debtBadgeHtml =
            debtBadge && showDebtStatus
                ? `<button type="button" class="debt-link-btn record-tag ${debtBadge.badgeClass}" ${debtLinkAttr} title="${escapeHTML(debtBadge.title)}"><span class="truncate">${escapeHTML(debtBadge.label || '欠款')}</span></button>`
                : ''

        const swipeable = !(isTransfer || isBalanceAdjustment)
        return `
            <div class="swipe-row" ${swipeable ? `data-swipeable data-record-id="${escapeHTML(String(record.id))}"` : ''}>
            ${swipeable ? '<div class="swipe-actions" aria-hidden="true"><button type="button" class="swipe-delete-btn" tabindex="-1"><i class="fa-solid fa-trash-can"></i><span>刪除</span></button></div>' : ''}
            <a ${isTransfer || isBalanceAdjustment ? '' : `href="#add?id=${record.id}"`} class="record-item ios-row justify-between ${isTransfer || isBalanceAdjustment ? '' : 'active:bg-wabi-text-primary/5 transition-colors'} ${shouldDim ? 'opacity-60' : ''}">
            <div class="flex items-center gap-3 flex-1 min-w-0">
                <div class="ios-row-icon ios-row-icon--lg ${isTransfer ? 'bg-gray-400' : colorClass}" ${isTransfer ? '' : colorStyle} role="img" aria-label="${escapeHTML(name)}" title="${escapeHTML(name)}">
                    <i class="${isTransfer ? 'fa-solid fa-money-bill-transfer' : icon}"></i>
                </div>
                <div class="flex flex-col justify-center min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <p class="text-wabi-text-primary text-[17px] leading-[22px] line-clamp-2 break-all">${escapeHTML(primaryText)}</p>
                        ${hasAmortization ? '<i class="fa-solid fa-credit-card text-blue-500 text-xs cursor-pointer amort-link-icon" title="分期計畫"></i>' : ''}
                    </div>
                    ${
                        debtBadgeHtml || groupBadgeHtml
                            ? `<div class="record-tags">${debtBadgeHtml}${groupBadgeHtml}</div>`
                            : ''
                    }
                </div>
            </div>
                <div class="shrink-0 text-right">
                    ${
                        showArrow
                            ? `
                                <p class="ios-tabular text-wabi-text-secondary text-[13px] line-through">
                                    ${isIncome ? '+' : '-'}${formatCurrency(strikethroughAmount)}
                                </p>
                                <p class="ios-tabular text-[15px] font-medium ${arrowColor}">
                                    → ${isIncome ? '+' : '-'}${formatCurrency(arrowAmount)}
                                </p>
                            `
                            : `
                                <p class="ios-tabular ${isIncome ? 'text-wabi-income' : 'text-wabi-expense'} text-[16px] leading-[21px] font-medium">
                                    ${isIncome ? '+' : '-'}${formatCurrency(mainAmount)}
                                </p>
                            `
                    }
                    ${formatOriginalLine(record) ? `<p class="record-fx-line ios-tabular text-[12px] leading-[16px] text-wabi-text-secondary">${escapeHTML(formatOriginalLine(record))}</p>` : ''}
                    ${showAccount ? `<p class="text-[13px] leading-[18px] text-wabi-text-secondary">${escapeHTML(accountName)}</p>` : ''}
                </div>
            </a>
            </div>
        `
    }

    showCategoryFilterModal() {
        const validRecords = this.records.filter(
            r =>
                r.category !== 'transfer' &&
                !isDebtSettlementRecord(r)
        )

        const expenseCategoryTotals = Object.create(null)
        const incomeCategoryTotals = Object.create(null)

        validRecords.forEach(record => {
            const debt = findDebtForRecord(record, this.debtMaps)
            const isGroupSettled = record.groupId && record.groupStatus !== 'project'
                ? record.groupStatus === 'settled' ||
                  this.groupMetaCache?.[record.groupId]?.settled === true ||
                  this.groupMetaCache?.[String(record.groupId)]?.settled === true
                : false
            const effectiveAmount = calculateEffectiveRecordAmount(record, debt, { isGroupSettled })
            const cat = record.category

            if (record.type === 'expense') {
                expenseCategoryTotals[cat] = (expenseCategoryTotals[cat] || 0) + effectiveAmount
            } else if (record.type === 'income') {
                incomeCategoryTotals[cat] = (incomeCategoryTotals[cat] || 0) + effectiveAmount
            }
        })

        // 收集支出與收入分類 ID
        const expenseCatIds = new Set(
            validRecords.filter(r => r.type === 'expense').map(r => r.category)
        )
        const incomeCatIds = new Set(
            validRecords.filter(r => r.type === 'income').map(r => r.category)
        )

        for (const key of this.filters.categories) {
            if (key.startsWith('expense:')) {
                expenseCatIds.add(key.slice('expense:'.length))
            } else if (key.startsWith('income:')) {
                incomeCatIds.add(key.slice('income:'.length))
            } else {
                if (this.categoryManager.getCategoryById('expense', key)) {
                    expenseCatIds.add(key)
                }
                if (this.categoryManager.getCategoryById('income', key)) {
                    incomeCatIds.add(key)
                }
            }
        }

        const renderCategoryItem = (type, catId) => {
            const category =
                this.categoryManager.getCategoryById(type, catId) ||
                { id: catId, name: catId }
            const catKey = `${type}:${catId}`
            const isChecked =
                this.filters.categories.has(catKey) ||
                this.filters.categories.has(catId)

            const total = type === 'expense'
                ? (expenseCategoryTotals[catId] || 0)
                : (incomeCategoryTotals[catId] || 0)

            const isIncome = type === 'income'
            const safeBg = getSafeBgColorStyle(category.color || 'bg-gray-400')

            // 在「全部」檢視下，若分類為 other/another，特別標示區分
            let displayName = category.name
            if (this.filters.type === 'all' && (catId === 'another' || catId === 'other')) {
                displayName = `${category.name} (${isIncome ? '收入' : '支出'})`
            }

            return `
                <label class="ios-row app-sheet__option">
                    <span class="ios-row-icon ${safeBg.className}" ${safeBg.style ? `style="${safeBg.style}"` : ''}><i class="${getSafeIconClass(category.icon, 'fa-solid fa-question')}" aria-hidden="true"></i></span>
                    <span class="app-sheet__label truncate">${escapeHTML(displayName)}</span>
                    <span class="records-sheet__amount ios-tabular">${formatCurrency(total)}</span>
                    <input type="checkbox" data-cat-key="${escapeHTML(catKey)}" data-cat-id="${escapeHTML(catId)}" data-cat-type="${type}" ${isChecked ? 'checked' : ''}>
                    <i class="fa-solid fa-check app-sheet__check" aria-hidden="true"></i>
                </label>
            `
        }

        const showTypes =
            this.filters.type === 'all'
                ? ['expense', 'income']
                : [this.filters.type]
        const sections = showTypes
            .map(type => {
                const totals = type === 'expense' ? expenseCategoryTotals : incomeCategoryTotals
                const ids = [...(type === 'expense' ? expenseCatIds : incomeCatIds)]
                    .sort((a, b) => (totals[b] || 0) - (totals[a] || 0))
                if (!ids.length) return ''
                return `
                    <section>
                        <h4 class="ios-section-header">${type === 'expense' ? '支出類別' : '收入類別'}</h4>
                        <div class="ios-group">${ids.map(id => renderCategoryItem(type, id)).join('')}</div>
                    </section>`
            })
            .join('')

        const { modal, close } = openAppSheet({
            id: 'category-filter-modal',
            title: '篩選類別',
            cancelId: 'close-cat-modal',
            confirmId: 'apply-cat-filter',
            confirmLabel: '套用',
            body: sections
                ? `${sections}<button type="button" id="toggle-all-cat-btn" class="records-sheet__toggle">全選</button>`
                : '<p class="app-sheet__empty">此期間沒有任何類別紀錄</p>',
        })

        const checkboxes = [...modal.querySelectorAll('input[type="checkbox"]')]
        const toggleBtn = modal.querySelector('#toggle-all-cat-btn')
        const syncToggle = () => {
            if (toggleBtn)
                toggleBtn.textContent = checkboxes.every(cb => cb.checked)
                    ? '取消全選'
                    : '全選'
        }
        syncToggle()
        modal.addEventListener('change', syncToggle)
        toggleBtn?.addEventListener('click', () => {
            const anyUnchecked = checkboxes.some(cb => !cb.checked)
            checkboxes.forEach(cb => {
                cb.checked = anyUnchecked
            })
            syncToggle()
        })

        modal.querySelector('#apply-cat-filter').addEventListener('click', () => {
            this.filters.categories = new Set(
                checkboxes.filter(cb => cb.checked).map(cb => cb.dataset.catKey)
            )
            this._saveSessionFilters()
            this.applyFiltersAndRender()
            close()
        })
    }

    showAccountFilterModal() {
        const { modal, close } = openAppSheet({
            id: 'account-filter-modal',
            title: '篩選帳戶',
            cancelId: 'close-acc-modal',
            confirmId: 'apply-acc-filter',
            confirmLabel: '套用',
            body: `<div class="ios-group records-sheet__plain">${this.accounts
                .map(
                    account => `
                <label class="ios-row app-sheet__option">
                    <span class="app-sheet__label truncate">${escapeHTML(account.name)}</span>
                    <input type="checkbox" data-acc-id="${escapeHTML(String(account.id))}" ${this.filters.accounts.has(String(account.id)) ? 'checked' : ''}>
                    <i class="fa-solid fa-check app-sheet__check" aria-hidden="true"></i>
                </label>`
                )
                .join('')}</div>`,
        })
        modal.querySelector('#apply-acc-filter').addEventListener('click', () => {
            this.filters.accounts = new Set(
                [...modal.querySelectorAll('input[type="checkbox"]:checked')].map(
                    el => el.dataset.accId
                )
            )
            this._saveSessionFilters()
            this.applyFiltersAndRender()
            close()
        })
    }

    /** 是否有類別／帳戶／群組／收支／搜尋條件（期間不算） */
    _hasActiveFilters() {
        const { type, categories, accounts, groupId, searchQuery } = this.filters
        return (
            type !== 'all' ||
            categories.size > 0 ||
            (this.advancedModeEnabled && accounts.size > 0) ||
            groupId !== null ||
            !!searchQuery
        )
    }

    /** 類別與帳戶膠囊：篩選中變藍，選一個顯示名稱、多個顯示數量 */
    _updateFilterButtons() {
        const { categories, accounts, groupId } = this.filters
        const update = (selector, label, selected, nameOf) => {
            const btn = this.container.querySelector(selector)
            if (!btn) return
            btn.classList.toggle('is-filtering', selected.size > 0)
            const text = btn.querySelector('p')
            if (!text) return
            text.textContent =
                selected.size === 0
                    ? label
                    : selected.size === 1
                      ? nameOf([...selected][0]) || `${label} 1`
                      : `${label} ${selected.size}`
        }
        update('#records-category-filter-btn', '類別', categories, key => {
            const [type, id] = key.includes(':')
                ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
                : ['expense', key]
            return this.categoryManager.getCategoryById(type, id)?.name
        })
        update('#records-account-filter-btn', '帳戶', accounts, id =>
            this.accounts.find(a => String(a.id) === id)?.name
        )
        this.container
            .querySelector('#records-clear-filters')
            ?.classList.toggle(
                'hidden',
                !categories.size && !accounts.size && groupId === null
            )
    }

    /** 清除所有篩選與搜尋；期間保留（群組自動帶入的日期會還原） */
    async clearFilters() {
        if (this.filters.groupId !== null)
            await switchGroup(this.dataService, this.filters, null)
        Object.assign(this.filters, {
            type: 'all',
            categories: new Set(),
            accounts: new Set(),
            searchQuery: '',
        })
        const searchInput = this.container.querySelector('#records-search-input')
        if (searchInput) searchInput.value = ''
        this._saveSessionFilters()
        this._restoreFilterUI()
        await this.loadAndRenderRecords()
    }

    /** 群組膠囊：沒有群組時隱藏，篩選中顯示群組名稱 */
    _updateGroupButton() {
        const btn = this.container.querySelector('#records-group-filter-btn')
        if (!btn) return
        const { groupId } = this.filters
        btn.classList.toggle('hidden', this.groups.length === 0)
        btn.classList.toggle('is-filtering', groupId !== null)
        btn.querySelector('p').textContent =
            groupId === null
                ? '群組'
                : groupId === NO_GROUP
                  ? '不含群組'
                  : this.groups.find(g => g.id === groupId)?.name || '群組'
        const report = this.container.querySelector('#records-group-report')
        if (report) {
            const show = isSingleGroup(groupId)
            report.classList.toggle('hidden', !show)
            report.innerHTML = show ? groupReportRowHtml(groupId, 'records') : ''
        }
    }

    showGroupFilterSheet() {
        const options = [
            { id: null, name: '全部紀錄' },
            { id: NO_GROUP, name: '不含群組' },
        ]
        const row = ({ id, name }) => `
            <button type="button" class="ios-row ios-settings-link group-filter-option" data-group-id="${escapeHTML(id ?? '')}" aria-pressed="${id === this.filters.groupId}">
                <span class="truncate">${escapeHTML(name)}</span>
                ${id === this.filters.groupId ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}
            </button>`
        const { modal, close } = openAppSheet({
            id: 'group-filter-modal',
            title: '篩選群組',
            cancelId: 'close-group-filter',
            body: `
                <div class="ios-group">${options.map(row).join('')}</div>
                <h4 class="ios-section-header">群組</h4>
                <div class="ios-group">${this.groups.map(row).join('')}</div>
                <p class="app-sheet__footnote">選了群組，會改看它從第一筆到最後一筆的整段日期。</p>`,
        })
        modal.querySelectorAll('.group-filter-option').forEach(btn =>
            btn.addEventListener('click', async () => {
                close()
                await switchGroup(
                    this.dataService,
                    this.filters,
                    btn.dataset.groupId || null
                )
                this._saveSessionFilters()
                this.updatePeriodButtons()
                this._updateGroupButton()
                await this.loadAndRenderRecords()
            })
        )
    }

    /**
     * 明細欄位管理器彈窗（顯示/隱藏各欄位）
     * 參考 Actual Budget v26.9.0 交易表格欄位管理器
     */
    showFieldsModal() {
        const rowsHtml = RECORD_FIELD_DEFS.map(def => {
            // 勾選狀態以「已保存」為準：available 欄位等同顯示狀態；
            // unavailable 欄位（disabled）保留原設定，避免「套用」時
            // 把使用者看不見的欄位偏好清掉（切回該模式時才生效）
            const checked = this.visibleFields.includes(def.id)
            // 可用性：非多帳戶模式下 account 停用
            const fieldAvailable = this._isFieldAvailable(def.id)
            const hint = fieldAvailable ? def.hint : '需開啟多帳戶模式'
            return `
            <label class="ios-row app-sheet__option ${fieldAvailable ? '' : 'opacity-50'}">
                <span class="app-sheet__label">
                    <span class="block">${escapeHTML(def.label)}</span>
                    <span class="records-sheet__hint">${escapeHTML(hint)}</span>
                </span>
                <input type="checkbox" data-field-id="${def.id}" ${checked ? 'checked' : ''} ${fieldAvailable ? '' : 'disabled'}>
                <i class="fa-solid fa-check app-sheet__check" aria-hidden="true"></i>
            </label>
        `
        }).join('')

        const { modal, close } = openAppSheet({
            id: 'fields-modal',
            title: '顯示欄位',
            cancelId: 'close-fields-modal',
            confirmId: 'apply-fields-btn',
            confirmLabel: '套用',
            body: `<div class="ios-group records-sheet__plain">${rowsHtml}</div>
                <p class="app-sheet__footnote">圖示與金額永遠顯示。</p>`,
        })

        modal
            .querySelector('#apply-fields-btn')
            .addEventListener('click', async () => {
                // 只改動「可用」（非 disabled）欄位：available 欄位依勾選狀態，
                // unavailable 欄位保留原設定——disabled checkbox 無法被使用者
                // 切換，若跟著寫入會把預設值（visibleFields 含全 id）清掉，
                // 造成切回該模式時欄位意外消失
                const availableIds = RECORD_FIELD_IDS.filter(id =>
                    this._isFieldAvailable(id)
                )
                const checkedAvailable = new Set()
                modal
                    .querySelectorAll('input[data-field-id]:checked')
                    .forEach(el => {
                        if (availableIds.includes(el.dataset.fieldId))
                            checkedAvailable.add(el.dataset.fieldId)
                    })
                // available 欄位：以勾選狀態為準（可重新加回已隱藏的欄位）；
                // unavailable 欄位：保留原設定（disabled checkbox 無法被切換）。
                // 注意：不能用 this.visibleFields.filter(...) —— 已隱藏的欄位
                // 不在 visibleFields 中，filter 永遠無法把它們加回，造成不可逆
                const next = RECORD_FIELD_IDS.filter(id => {
                    if (!availableIds.includes(id))
                        return this.visibleFields.includes(id)
                    return checkedAvailable.has(id)
                })
                try {
                    await this.dataService.saveSetting({
                        key: this._recordFieldsSettingKey(),
                        value: next,
                    })
                    this.visibleFields = next
                    this.applyFiltersAndRender()
                } catch (error) {
                    console.error('Failed to save record display fields:', error)
                } finally {
                    close()
                }
            })
    }

    showDateRangeModal() {
        const modal = createDateRangeModal({
            initialStartDate: this.filters.customStartDate,
            initialEndDate: this.filters.customEndDate,
            onApply: (start, end) => {
                this.filters.period = 'custom'
                this.filters.customStartDate = start
                this.filters.customEndDate = end
                this._saveLastPeriodState()
                this._saveSessionFilters()
                this.updatePeriodButtons()
                this.loadAndRenderRecords()
            },
        })
        this.modalsContainer.appendChild(modal)
    }

    /** 左滑刪除：沿用編輯頁的確認與欠款處理，成功後收合該列並就地重繪（不重新載入、不跳回頂端） */
    async _deleteFromSwipe(id, row) {
        const deleted = await deleteRecordWithConfirm(this.dataService, id)
        if (!deleted) return false

        const reduced =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (row && !reduced) {
            row.style.height = `${row.offsetHeight}px`
            row.classList.add('is-removing')
            // 下一幀再設 0，讓高度轉場生效
            await new Promise(r => requestAnimationFrame(() => {
                row.style.height = '0px'
                setTimeout(r, 260)
            }))
        }

        this.records = (this.records || []).filter(
            r => String(r.id) !== String(id)
        )
        // 關聯欠款可能已刪除或解除連結：重抓欠款對照表，標籤才不會過期
        try {
            const allDebts =
                (await this.dataService.getDebts({ allLedgers: true })) || []
            this.debtMaps = buildDebtLookupMaps(allDebts)
            this.debtsMap = this.debtMaps.byId
        } catch (e) {
            console.warn('Failed to refresh debts after delete:', e)
        }
        this.applyFiltersAndRender()
        return true
    }

    /** Clean up event listeners to prevent memory leaks when navigating away */
    destroy() {
        if (this._detachSwipe) {
            this._detachSwipe()
            this._detachSwipe = null
        }
        window.removeEventListener('beforeunload', this._saveSessionFilters)
        if (this._hashChangeHandler) {
            window.removeEventListener('hashchange', this._hashChangeHandler)
        }
    }
}
