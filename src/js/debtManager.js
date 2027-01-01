import { navigateTo } from './navigation.js'
// 欠款管理模組
import {
    formatCurrency,
    formatDate,
    formatDateToString,
    showToast,
    customConfirm,
    customAlert,
    escapeHTML,
    roundMoney,
    getSafeIconClass,
    getSafeBgColorStyle,
} from './utils.js'
import { CATEGORIES, getCategoryById } from './categories.js'
import {
    deleteDebtWithPayments,
    describePaymentRecords,
    findDebtPaymentRecords,
} from './recordActions.js'
import { openAppSheet } from './appSheet.js'
import { renderContactField } from './contactField.js'

export class DebtManager {
    constructor(dataService, app = null) {
        this.dataService = dataService
        this.app = app
        this.appRef = app
        this.container = null
        this.currentFilter = 'unsettled' // 'unsettled' | 'settled' | 'all'
        this.currentContactFilter = null // null means all contacts
        this.currentPage = 1
        this.pageSize = 10
        this.showGroups = true // Whether to show group entries in debt list
        this.onChange = null // 從首頁／記帳頁開啟面板時，欠款變動後要重整的畫面
    }

    // 渲染欠款管理頁面
    async renderDebtsPage(container, params = null) {
        if (typeof this.dataService.deduplicateContacts === 'function') {
            await this.dataService.deduplicateContacts()
        }
        this.container = container
        this.onChange = null

        // Reset filters on page load
        this.currentContactFilter = null
        this.currentFilter = 'unsettled'
        this.currentPage = 1
        this.highlightDebtId = null
        this.highlightGroupId = null

        if (params) {
            const contactIdParam = params.get('contactId')
            if (contactIdParam) {
                this.currentContactFilter = parseInt(contactIdParam)
            }
            const filterParam = params.get('filter')
            if (filterParam) {
                this.currentFilter = filterParam
            }
            const debtIdParam = params.get('debtId')
            if (debtIdParam) {
                const debtId = parseInt(debtIdParam)
                const debt = await this.dataService.getDebt(debtId)
                if (debt) {
                    this.currentFilter = debt.settled ? 'settled' : 'unsettled'
                    this.currentContactFilter = debt.contactId
                    this.highlightDebtId = debt.id
                }
            }
            const groupIdParam = params.get('groupId')
            if (groupIdParam) {
                this.highlightGroupId = groupIdParam
                const groupMeta =
                    await this.dataService.getGroupMeta(groupIdParam)
                if (groupMeta) {
                    this.currentFilter = groupMeta.settled
                        ? 'settled'
                        : 'unsettled'
                }
            }
        }

        const contacts = await this.dataService.getContacts()

        container.innerHTML = `
      <div class="page active ios-grouped-page debts-page px-4 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
        <div class="flex items-center justify-between mb-6">
          <a href="#settings" class="app-sheet__btn" aria-label="返回設定"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
          <h1 class="app-sheet__title">欠款</h1>
          <button type="button" id="add-debt-btn" class="app-sheet__btn" aria-label="新增欠款"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
        </div>

        <div id="summary-cards-container" class="ios-group debt-summary"></div>

        <div class="ios-segmented w-full mt-5" role="group" aria-label="欠款狀態">
          ${[
              ['unsettled', '未結清'],
              ['settled', '已結清'],
              ['all', '全部'],
          ]
              .map(
                  ([value, label]) =>
                      `<button type="button" data-filter="${value}" class="debt-filter-btn ${this.currentFilter === value ? 'is-selected' : ''}" aria-pressed="${this.currentFilter === value}">${label}</button>`
              )
              .join('')}
        </div>

        <div class="ios-group app-sheet__fields debt-contact-filter mt-3 ${contacts.length === 0 ? 'hidden' : ''}">
          <label class="ios-row">
            <span>對象</span>
            <select id="contact-filter-select" class="app-sheet__field">
              <option value="">所有人</option>
              ${contacts.map(c => `<option value="${c.id}" ${this.currentContactFilter === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`).join('')}
            </select>
          </label>
        </div>

        <div id="debt-list-container"></div>

        <h2 class="ios-section-header debt-section-header">聯絡人</h2>
        <div class="ios-group">
          <button type="button" id="show-summary-table-btn" class="ios-row ios-settings-link debt-link-row">
            <span>每個人的總計</span>
            <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
          </button>
          <a href="#contacts" class="ios-row ios-settings-link debt-link-row">
            <span>管理聯絡人</span>
            <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
          </a>
        </div>
      </div>
    `

        this.setupEventListeners()
        await this._refreshSummaryAndList()
    }

    // 單次預取共用快照，供摘要卡與欠款列表重用，消除重複全表讀取
    async _refreshSummaryAndList() {
        const [allDebtsAllLedgers, allRecords, contacts, allGroups] =
            await Promise.all([
                this.dataService.getDebts({ allLedgers: true }),
                this.dataService.getRecords(),
                this.dataService.getContacts(),
                typeof this.dataService.getGroups === 'function'
                    ? this.dataService.getGroups().catch(() => [])
                    : Promise.resolve([]),
            ])
        const prefetched = {
            allDebtsAllLedgers,
            allRecords,
            contacts,
            allGroups,
        }
        await this.updateSummaryCards(prefetched)
        await this.loadDebtList(prefetched)
    }

    // Update summary cards based on current contact filter
    async updateSummaryCards(prefetched = null) {
        if (!this.container) return
        const container = this.container.querySelector(
            '#summary-cards-container'
        )
        if (!container) return

        // 全帳本：與 loadDebtList / getGroups（netAmount 由 allLedgers debts 計算）
        // 保持一致。群組欠款無 ledgerId，限當前帳本會被過濾掉 → 群組欠款從
        // 個人卡與群組卡同時消失；多帳本時上下金額也不一致（agy M1）。
        // v2.1.8.0 起群組欠款一律計入統計（不再過濾），與雲端修復語意對齊。
        const allDebts = prefetched?.allDebtsAllLedgers
            ? prefetched.allDebtsAllLedgers.filter(d => !d.settled)
            : await this.dataService.getDebts({
                  allLedgers: true,
                  settled: false,
              })
        const allRecords =
            prefetched?.allRecords || (await this.dataService.getRecords())
        const recordsMap = new Map(allRecords.map(r => [r.id, r]))

        let filteredDebts = allDebts
        if (this.currentContactFilter) {
            filteredDebts = allDebts.filter(
                d => String(d.contactId) === String(this.currentContactFilter)
            )
        }

        let totalReceivable = 0
        let totalPayable = 0

        filteredDebts.forEach(debt => {
            const amount =
                debt.remainingAmount ?? debt.originalAmount ?? debt.amount ?? 0
            if (debt.type === 'receivable') {
                totalReceivable += amount
            } else {
                totalPayable += amount
            }
        })

        const contacts =
            prefetched?.contacts || (await this.dataService.getContacts())
        const selectedContact = this.currentContactFilter
            ? contacts.find(c => c.id === this.currentContactFilter)?.name ||
              '聯絡人'
            : null

        // Load group summary (filtered by contact if contact filter is active)
        let groupCardHtml = ''
        try {
            const groups =
                prefetched?.allGroups || (await this.dataService.getGroups())
            let unsettledGroups = groups.filter(
                g => !g.settled && g.netAmount !== 0
            )

            if (this.currentContactFilter) {
                const contactGroupIds = new Set()
                allDebts.forEach(d => {
                    if (
                        String(d.contactId) ===
                            String(this.currentContactFilter) &&
                        !d.settled
                    ) {
                        if (d.groupId) contactGroupIds.add(d.groupId)
                        if (d.recordId) {
                            const rec = recordsMap.get(d.recordId)
                            if (rec && rec.groupId)
                                contactGroupIds.add(rec.groupId)
                        }
                    }
                })
                allRecords.forEach(r => {
                    if (
                        r.groupId &&
                        String(r.contactId) ===
                            String(this.currentContactFilter) &&
                        r.groupStatus !== 'settled'
                    ) {
                        contactGroupIds.add(r.groupId)
                    }
                })
                unsettledGroups = unsettledGroups.filter(g =>
                    contactGroupIds.has(g.id)
                )
            }

            const totalGroupNet = unsettledGroups.reduce(
                (s, g) => s + g.netAmount,
                0
            )
            // 有聯絡人篩選時：群組金額只算該聯絡人的分擔（debt.contactId 歸屬），
            // 而非整個群組淨額，避免「選擇個別欠款人時總金額不正確」
            let groupNetAmount = totalGroupNet
            let groupCardSubLabel = '未結清群組'
            if (this.currentContactFilter && unsettledGroups.length > 0) {
                const shares = await this._getContactGroupShares(
                    allDebts,
                    this.currentContactFilter,
                    recordsMap
                )
                groupNetAmount = unsettledGroups.reduce((s, g) => {
                    const share = shares[g.id]
                    return s + (share ? share.net : 0)
                }, 0)
                groupCardSubLabel = `未結清群組（${escapeHTML(selectedContact || '此聯絡人')}的部分）`
            }
            groupCardHtml = `
        <div class="debt-summary__group ${unsettledGroups.length === 0 ? 'hidden' : ''}">
          <span>${groupCardSubLabel} · ${unsettledGroups.length} 個</span>
          <span class="ios-tabular">${formatCurrency(groupNetAmount)}</span>
        </div>
      `
        } catch (e) {
            console.warn('Failed to load group summary:', e)
        }

        const who = selectedContact ? escapeHTML(selectedContact) : ''
        container.innerHTML = `
      <div class="debt-summary__cell">
        <p class="debt-summary__label">${who ? `${who}欠我` : '別人欠我'}</p>
        <p class="debt-summary__amount ios-tabular text-wabi-income">${formatCurrency(totalReceivable)}</p>
      </div>
      <div class="debt-summary__cell">
        <p class="debt-summary__label">${who ? `我欠${who}` : '我欠別人'}</p>
        <p class="debt-summary__amount ios-tabular text-wabi-expense">${formatCurrency(totalPayable)}</p>
      </div>
      ${groupCardHtml}
    `
    }

    // 計算單一聯絡人在各群組中的分擔金額（未結清欠款）
    // 群組內的欠款以 debt 的 contactId 歸屬；群組歸屬走 debt.groupId
    // 或 debt.recordId → record.groupId（與既有過濾邏輯一致，addDebt 正規路徑不存 groupId）
    // 回傳 { [groupId]: { receivable, payable, net } }
    // 讓「選擇個別欠款人」時，群組金額只算該聯絡人的部分，而非整個群組淨額
    async _getContactGroupShares(allDebts, contactId, recordsMap = new Map()) {
        const shares = {}
        if (!contactId) return shares
        allDebts.forEach(d => {
            if (d.settled || d.contactId !== contactId) return
            let groupId = d.groupId
            if (!groupId && d.recordId) {
                const rec = recordsMap.get(d.recordId)
                if (rec && rec.groupId) groupId = rec.groupId
            }
            if (!groupId) return
            if (!shares[groupId])
                shares[groupId] = { receivable: 0, payable: 0, net: 0 }
            const rem = d.remainingAmount ?? d.originalAmount ?? d.amount ?? 0
            if (d.type === 'receivable') {
                shares[groupId].receivable += rem
                shares[groupId].net += rem
            } else {
                shares[groupId].payable += rem
                shares[groupId].net -= rem
            }
        })
        return shares
    }

    // Show contact summary table as modal
    async showContactSummaryModal() {
        const allDebts = await this.dataService.getDebts({ settled: false })
        const contacts = await this.dataService.getContacts()

        // Build summary per contact (包含所有未結清欠款，即便加入群組亦計入聯絡人欠款)
        const contactSummary = {}
        allDebts.forEach(debt => {
            const contactId = debt.contactId
            if (!contactSummary[contactId]) {
                contactSummary[contactId] = { receivable: 0, payable: 0 }
            }
            const amount =
                debt.remainingAmount ?? debt.originalAmount ?? debt.amount ?? 0
            if (debt.type === 'receivable') {
                contactSummary[contactId].receivable += amount
            } else {
                contactSummary[contactId].payable += amount
            }
        })

        const rows = contacts
            .map(contact => {
                const summary = contactSummary[contact.id]
                if (!summary || (!summary.receivable && !summary.payable))
                    return ''
                const net = summary.receivable - summary.payable
                const parts = []
                if (summary.receivable > 0)
                    parts.push(`欠我 ${formatCurrency(summary.receivable)}`)
                if (summary.payable > 0)
                    parts.push(`我欠 ${formatCurrency(summary.payable)}`)
                return `
        <button type="button" class="ios-row ios-settings-link" data-contact-id="${contact.id}">
          <span class="app-sheet__label">
            <span class="debt-row__name truncate">${escapeHTML(contact.name)}</span>
            <span class="debt-row__sub">${parts.join(' · ')}</span>
          </span>
          <span class="debt-row__right">
            <span class="ios-tabular ${net > 0 ? 'text-wabi-income' : net < 0 ? 'text-wabi-expense' : ''}">${formatCurrency(Math.abs(net))}</span>
            <span class="debt-row__sub">${net > 0 ? '還欠我' : net < 0 ? '我還欠' : '互相抵銷'}</span>
          </span>
        </button>`
            })
            .filter(Boolean)
            .join('')

        const { modal, close } = this._openSheet({
            id: 'contact-summary-modal',
            title: '每個人的總計',
            cancelId: 'close-summary-modal',
            body: rows
                ? `<div class="ios-group debt-plain-rows">${rows}</div><p class="app-sheet__footnote">點一個人，只看他的欠款。</p>`
                : '<div class="ios-group"><p class="app-sheet__empty">目前沒有未結清的欠款</p></div>',
        })

        modal.querySelectorAll('[data-contact-id]').forEach(row => {
            row.addEventListener('click', async () => {
                this.currentContactFilter = parseInt(row.dataset.contactId, 10)
                this.currentPage = 1
                const select = this.container.querySelector(
                    '#contact-filter-select'
                )
                if (select) select.value = this.currentContactFilter
                close()
                await this._refreshSummaryAndList()
            })
        })
    }

    /** 底部面板外框：左上 ✕、右上 ✓（有 confirmId 時），點背景關閉 */
    _openSheet(options) {
        return openAppSheet(options)
    }

    /** 多帳戶模式才顯示的帳戶列；其餘情況回傳空字串 */
    async _accountRow(selectId, label, preferredId = null) {
        const setting = await this.dataService.getSetting(
            'advancedAccountModeEnabled'
        )
        if (!setting?.value) return ''
        const accounts = await this.dataService.getAccounts()
        if (!accounts.length) return ''
        // 還款無法入信用卡帳戶：信用卡會轉導至自動扣繳帳戶／現金
        const defaultId =
            (await this.dataService.resolveDefaultSettleAccountId(
                preferredId
            )) || accounts[0]?.id
        return `
          <label class="ios-row">
            <span>${label}</span>
            <select id="${selectId}" class="app-sheet__field">
              ${accounts.map(acc => `<option value="${acc.id}" ${acc.id === defaultId ? 'selected' : ''}>${escapeHTML(acc.name)}</option>`).join('')}
            </select>
          </label>`
    }

    /** 執行確認動作：期間鎖住按鈕防止重複送出，失敗時解鎖並提示 */
    async _runConfirm(btn, action, errorMessage) {
        if (btn.disabled) return
        btn.disabled = true
        try {
            await action()
        } catch (e) {
            console.error(errorMessage, e)
            showToast(`${errorMessage}，請稍後再試`, 'error')
            btn.disabled = false
        }
    }

    setupEventListeners() {
        // Add debt button
        this.container
            .querySelector('#add-debt-btn')
            .addEventListener('click', () => {
                this.showAddDebtModal()
            })

        // Show summary table modal
        this.container
            .querySelector('#show-summary-table-btn')
            ?.addEventListener('click', () => {
                this.showContactSummaryModal()
            })

        // Filter buttons
        this.container.querySelectorAll('.debt-filter-btn').forEach(btn => {
            btn.addEventListener('click', async e => {
                this.currentFilter = e.currentTarget.dataset.filter
                this.container
                    .querySelectorAll('.debt-filter-btn')
                    .forEach(b => {
                        const selected = b === e.currentTarget
                        b.classList.toggle('is-selected', selected)
                        b.setAttribute('aria-pressed', String(selected))
                    })
                this.currentPage = 1 // Reset to first page when filter changes
                await this.loadDebtList()
            })
        })

        // Contact filter select
        this.container
            .querySelector('#contact-filter-select')
            ?.addEventListener('change', async e => {
                this.currentContactFilter = e.target.value
                    ? parseInt(e.target.value, 10)
                    : null
                this.currentPage = 1 // Reset to first page when filter changes
                await this._refreshSummaryAndList()
            })
    }

    async loadDebtList(prefetched = null) {
        if (!this.container) return
        const listContainer = this.container.querySelector(
            '#debt-list-container'
        )
        if (!listContainer) return

        const filters = {}

        if (this.currentFilter === 'unsettled') {
            filters.settled = false
        } else if (this.currentFilter === 'settled') {
            filters.settled = true
        }

        let allDebts = await this.dataService.getDebts(filters)
        const contacts =
            prefetched?.contacts || (await this.dataService.getContacts())
        const allRecords =
            prefetched?.allRecords || (await this.dataService.getRecords())
        const recordsMap = new Map(allRecords.map(r => [r.id, r]))
        let cachedAllDebtsAllLedgers = prefetched?.allDebtsAllLedgers || null
        const getAllDebtsAllLedgers = async () => {
            if (!cachedAllDebtsAllLedgers) {
                cachedAllDebtsAllLedgers = await this.dataService.getDebts({
                    allLedgers: true,
                })
            }
            return cachedAllDebtsAllLedgers
        }

        // 過濾掉屬於群組的個人欠款（若該欠款已在群組中，只呈現群組卡片）
        allDebts = allDebts.filter(d => {
            if (d.groupId) return false
            if (d.recordId) {
                const rec = recordsMap.get(d.recordId)
                if (rec && rec.groupId) return false
            }
            return true
        })

        // Apply contact filter (for personal debts)
        if (this.currentContactFilter) {
            allDebts = allDebts.filter(
                d => d.contactId === this.currentContactFilter
            )
        }

        // Load groups if enabled
        let groups = []
        if (
            this.showGroups &&
            typeof this.dataService.getGroups === 'function'
        ) {
            try {
                const allGroups =
                    prefetched?.allGroups ||
                    (await this.dataService.getGroups())

                // Filter groups by settled status and netAmount
                if (this.currentFilter === 'unsettled') {
                    groups = allGroups.filter(
                        g => !g.settled && g.netAmount !== 0
                    )
                } else if (this.currentFilter === 'settled') {
                    groups = allGroups.filter(g => g.settled)
                } else {
                    groups = allGroups.filter(
                        g => g.netAmount !== 0 || g.settled
                    )
                }

                // Apply contact filter to groups: only show groups containing debts/records of this contact
                if (this.currentContactFilter) {
                    const allDebtsInDb = await getAllDebtsAllLedgers()
                    let targetDebts = allDebtsInDb.filter(
                        d => d.contactId === this.currentContactFilter
                    )
                    if (this.currentFilter === 'unsettled') {
                        targetDebts = targetDebts.filter(d => !d.settled)
                    } else if (this.currentFilter === 'settled') {
                        targetDebts = targetDebts.filter(d => d.settled)
                    }

                    const matchedGroupIds = new Set()
                    targetDebts.forEach(d => {
                        if (d.groupId) matchedGroupIds.add(d.groupId)
                        if (d.recordId) {
                            const rec = recordsMap.get(d.recordId)
                            if (rec && rec.groupId)
                                matchedGroupIds.add(rec.groupId)
                        }
                    })

                    allRecords.forEach(r => {
                        if (
                            r.groupId &&
                            r.contactId === this.currentContactFilter
                        ) {
                            if (
                                this.currentFilter === 'unsettled' &&
                                r.groupStatus !== 'settled'
                            ) {
                                matchedGroupIds.add(r.groupId)
                            } else if (
                                this.currentFilter === 'settled' &&
                                r.groupStatus === 'settled'
                            ) {
                                matchedGroupIds.add(r.groupId)
                            } else if (this.currentFilter === 'all') {
                                matchedGroupIds.add(r.groupId)
                            }
                        }
                    })

                    groups = groups.filter(g => matchedGroupIds.has(g.id))
                }
            } catch (e) {
                console.warn('Failed to load groups for debt list:', e)
            }
        }

        // Pagination
        if (this.highlightDebtId) {
            const debtIndex = allDebts.findIndex(
                d => d.id === this.highlightDebtId
            )
            if (debtIndex !== -1) {
                this.currentPage = Math.floor(debtIndex / this.pageSize) + 1
            }
        }

        // Merge debts and groups, sorted by date (newest first)
        const allItems = [
            ...allDebts.map(d => ({
                ...d,
                _sortDate: d.date,
                _isGroup: false,
            })),
            ...groups.map(g => ({ ...g, _sortDate: g.dateTo, _isGroup: true })),
        ]
        allItems.sort((a, b) => new Date(b._sortDate) - new Date(a._sortDate))

        const totalItems = allItems.length
        const totalPages = Math.ceil(totalItems / this.pageSize)
        const startIndex = (this.currentPage - 1) * this.pageSize
        const items = allItems.slice(startIndex, startIndex + this.pageSize)
        const debts = items.filter(i => !i._isGroup)
        const pageGroups = items.filter(i => i._isGroup)

        if (totalItems === 0) {
            const emptyText = {
                unsettled: '目前沒有未結清的欠款',
                settled: '目前沒有已結清的欠款',
            }
            listContainer.innerHTML = `<div class="ios-group debt-empty"><p class="app-sheet__empty">${emptyText[this.currentFilter] || '目前沒有欠款'}</p></div>`
            return
        }

        const debtRowHtml = debt => {
            const contact = contacts.find(c => c.id === debt.contactId)
            const contactName = contact?.name || '未知聯絡人'
            const isReceivable = debt.type === 'receivable'
            const { remaining, original, paid, percent } =
                this._debtProgress(debt)
            const hasPartialPayments = paid > 0 && remaining > 0
            const isHighlighted = this.highlightDebtId === debt.id

            const record = debt.recordId ? recordsMap.get(debt.recordId) : null
            const sub = [
                this._debtLabel(debt, record),
                formatDate(debt.date, 'short'),
            ].filter(Boolean)

            return `
        <div id="debt-item-${debt.id}" class="ios-row ios-settings-link debt-row ${isHighlighted ? 'is-highlighted' : ''}" data-debt-id="${debt.id}" role="button" tabindex="0">
          <span class="contact-avatar debt-avatar" data-avatar-id="${contact?.avatarFileId || ''}">${escapeHTML([...contactName][0] || '?')}</span>
          <span class="app-sheet__label">
            <span class="debt-row__name truncate">${escapeHTML(contactName)}</span>
            <span class="debt-row__sub truncate">${escapeHTML(sub.join(' · '))}</span>
            ${
                hasPartialPayments
                    ? `<span class="debt-progress" aria-hidden="true"><span class="${isReceivable ? 'bg-wabi-income' : 'bg-wabi-expense'}" style="width: ${percent}%"></span></span>
            <span class="debt-row__sub">已${isReceivable ? '收款' : '還款'} ${percent}%</span>`
                    : ''
            }
          </span>
          <span class="debt-row__right">
            ${
                debt.settled
                    ? `<span class="ios-tabular debt-row__settled">${formatCurrency(original)}</span><span class="debt-row__sub">已結清</span>`
                    : `<span class="ios-tabular ${isReceivable ? 'text-wabi-income' : 'text-wabi-expense'}">${formatCurrency(remaining)}</span>
            <button type="button" class="pay-debt-btn debt-pay-btn" data-id="${debt.id}">${isReceivable ? '收款' : '還款'}</button>`
            }
          </span>
        </div>`
        }

        // Build group card HTML
        // 聯絡人篩選時的群組分擔金額（debt.contactId 歸屬 + record 路徑），無篩選時為空
        const contactGroupShares = this.currentContactFilter
            ? await this._getContactGroupShares(
                  await getAllDebtsAllLedgers(),
                  this.currentContactFilter,
                  recordsMap
              )
            : {}
        const groupCardHtml = group => {
            // 有聯絡人篩選時：群組卡片只顯示該聯絡人的分擔金額（debt.contactId 歸屬）
            let displayNet = group.netAmount
            let displayNote = `支出 ${formatCurrency(group.totalExpense)} · 收入 ${formatCurrency(group.totalIncome)}`
            if (this.currentContactFilter) {
                const share = contactGroupShares[group.id]
                if (share) {
                    displayNet = share.net
                    const parts = []
                    if (share.receivable > 0)
                        parts.push(`欠我 ${formatCurrency(share.receivable)}`)
                    if (share.payable > 0)
                        parts.push(`我欠 ${formatCurrency(share.payable)}`)
                    displayNote =
                        parts.length > 0
                            ? `${parts.join(' · ')}（此聯絡人分擔）`
                            : '此聯絡人在此群組無欠款'
                } else {
                    // 該聯絡人在此群組無未結清分擔（已結清、或僅掛在 record 上）：
                    // 必須歸零，否則會回退顯示整群淨額，與頂部摘要卡（share ? share.net : 0）矛盾
                    displayNet = 0
                    displayNote = '此聯絡人在此群組無未結清欠款'
                }
            }
            const netClass =
                displayNet > 0
                    ? 'text-wabi-income'
                    : displayNet < 0
                      ? 'text-wabi-expense'
                      : 'text-wabi-text-secondary'
            const isGroupHighlighted = this.highlightGroupId === group.id
            return `
        <div class="group-card ios-row ios-settings-link debt-row ${isGroupHighlighted ? 'is-highlighted' : ''}" data-group-id="${group.id}" role="button" tabindex="0">
          <span class="debt-avatar"><i class="fa-solid fa-layer-group" aria-hidden="true"></i></span>
          <span class="app-sheet__label">
            <span class="debt-row__name truncate">${escapeHTML(group.name)}</span>
            <span class="debt-row__sub">${group.recordCount} 筆 · ${escapeHTML(formatDate(group.dateTo, 'short'))}</span>
            <span class="debt-row__sub">${displayNote}</span>
          </span>
          <span class="debt-row__right">
            <span class="ios-tabular ${netClass}">${formatCurrency(Math.abs(displayNet))}</span>
            ${
                group.settled
                    ? '<span class="debt-row__sub">已結清</span>'
                    : `<button type="button" class="pay-group-btn debt-pay-btn" data-id="${group.id}">${group.netAmount > 0 ? '收款' : group.netAmount < 0 ? '還款' : '結清'}</button>`
            }
          </span>
        </div>`
        }

        const section = (title, rows) =>
            rows.length
                ? `<h2 class="ios-section-header debt-section-header">${title}</h2><div class="ios-group">${rows.join('')}</div>`
                : ''
        let html =
            section(
                '別人欠我',
                debts.filter(d => d.type === 'receivable').map(debtRowHtml)
            ) +
            section(
                '我欠別人',
                debts.filter(d => d.type !== 'receivable').map(debtRowHtml)
            ) +
            section('群組', pageGroups.map(groupCardHtml))

        if (totalPages > 1) {
            html += `
        <div class="debt-pagination">
          <button type="button" id="prev-page-btn" class="app-sheet__btn" aria-label="上一頁" ${this.currentPage === 1 ? 'disabled' : ''}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
          <span>${this.currentPage} / ${totalPages}</span>
          <button type="button" id="next-page-btn" class="app-sheet__btn" aria-label="下一頁" ${this.currentPage === totalPages ? 'disabled' : ''}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
        </div>`
        }

        listContainer.innerHTML = html

        // 非同步載入聯絡人頭像
        this.loadContactAvatars()

        // 點整列看詳情；列上的按鈕直接開付款面板
        const bindRows = (selector, open) => {
            listContainer.querySelectorAll(selector).forEach(row => {
                row.addEventListener('click', e => {
                    if (!e.target.closest('button')) open(row)
                })
                row.addEventListener('keydown', e => {
                    if (e.target !== row) return
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    open(row)
                })
            })
        }
        bindRows('[data-debt-id]', row =>
            this.showDebtDetailModal(parseInt(row.dataset.debtId, 10))
        )
        bindRows('.group-card', row =>
            this.showGroupDetailsModal(row.dataset.groupId)
        )
        listContainer.querySelectorAll('.pay-debt-btn').forEach(btn => {
            btn.addEventListener('click', () =>
                this.showPaymentModal(parseInt(btn.dataset.id, 10))
            )
        })
        listContainer.querySelectorAll('.pay-group-btn').forEach(btn => {
            btn.addEventListener('click', () =>
                this.showGroupPaymentModal(btn.dataset.id)
            )
        })

        // Bind pagination buttons
        const prevBtn = listContainer.querySelector('#prev-page-btn')
        const nextBtn = listContainer.querySelector('#next-page-btn')

        if (prevBtn) {
            prevBtn.addEventListener('click', async () => {
                if (this.currentPage > 1) {
                    this.currentPage--
                    await this.loadDebtList()
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                }
            })
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', async () => {
                if (this.currentPage < totalPages) {
                    this.currentPage++
                    await this.loadDebtList()
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                }
            })
        }

        if (this.highlightDebtId) {
            const targetId = this.highlightDebtId
            setTimeout(() => {
                const el = this.container.querySelector(
                    `#debt-item-${targetId}`
                )
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
            }, 300)
            this.highlightDebtId = null // Clear to prevent repeated scrolls
        }

        if (this.highlightGroupId) {
            const targetId = this.highlightGroupId
            setTimeout(() => {
                const el = this.container.querySelector(
                    `.group-card[data-group-id="${targetId}"]`
                )
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
            }, 300)
            this.highlightGroupId = null // Clear to prevent repeated scrolls
        }
    }

    /** 欠款有變動後，重整欠款頁與開啟面板的來源頁 */
    async _afterChange() {
        await this.updateSummaryCards()
        await this.loadDebtList()
        await this.onChange?.()
    }

    /** 未結清欠款（新到舊），供記帳頁的快捷收款／還款列使用 */
    async getOpenDebtRows() {
        const [debts, contacts] = await Promise.all([
            this.dataService.getDebts({ settled: false }),
            this.dataService.getContacts(),
        ])
        const names = new Map(contacts.map(c => [c.id, c.name]))
        return [...debts]
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .map(debt => ({
                id: debt.id,
                name: names.get(debt.contactId) || '未知聯絡人',
                isReceivable: debt.type === 'receivable',
                label: this._debtLabel(debt),
                remaining: this._debtProgress(debt).remaining,
            }))
    }

    /** 欠款的剩餘、原始、已付金額與百分比（相容只有 amount 的舊資料） */
    _debtProgress(debt) {
        const remaining =
            debt.remainingAmount ?? debt.originalAmount ?? debt.amount ?? 0
        const original = debt.originalAmount ?? debt.amount ?? remaining
        const paid = roundMoney(original - remaining)
        const percent = original > 0 ? Math.round((paid / original) * 100) : 0
        return { remaining, original, paid, percent }
    }

    /** 欠款的說明文字：自訂備註優先，否則用記帳分類名稱 */
    _debtLabel(debt, record = null) {
        const catId = record?.category || debt.category || debt.description
        const type =
            record?.type || (debt.type === 'receivable' ? 'expense' : 'income')
        const category = catId
            ? getCategoryById(type, catId) ||
              getCategoryById(type === 'expense' ? 'income' : 'expense', catId)
            : null
        if (
            debt.description &&
            debt.description !== catId &&
            debt.description !== category?.id
        )
            return debt.description
        return category?.name || debt.description || ''
    }

    /**
     * 金額面板（欠款與群組共用）：預設填全額，可改成部分金額。
     * onConfirm(amount, accountId, isFull) 完成後關閉。
     */
    async _openAmountSheet({
        id,
        title,
        heading,
        remaining,
        actionLabel,
        accountLabel,
        preferredAccountId = null,
        footnote,
        onConfirm,
    }) {
        const accountRow = await this._accountRow(
            'payment-account',
            accountLabel,
            preferredAccountId
        )
        const { modal, close } = this._openSheet({
            id,
            title,
            cancelId: 'cancel-payment-btn',
            confirmId: 'confirm-payment-btn',
            confirmLabel: `確認${actionLabel}`,
            body: `
          <section>
            <p class="debt-sheet-heading">${escapeHTML(heading)}</p>
            <div class="ios-group app-sheet__fields">
              <label class="ios-row">
                <span>${actionLabel}金額</span>
                <input type="number" inputmode="decimal" id="payment-amount" min="0" max="${remaining}" step="any" value="${remaining}" class="app-sheet__field">
              </label>
              ${accountRow}
            </div>
            <div class="debt-chips">
              <button type="button" class="debt-chip" data-amount="${remaining}">全額 ${formatCurrency(remaining)}</button>
              <button type="button" class="debt-chip" data-amount="${Math.round(remaining / 2)}">一半 ${formatCurrency(Math.round(remaining / 2))}</button>
            </div>
            <p id="payment-hint" class="app-sheet__footnote" aria-live="polite"></p>
            <p class="app-sheet__footnote">${footnote}</p>
          </section>`,
        })

        const input = modal.querySelector('#payment-amount')
        const hint = modal.querySelector('#payment-hint')
        const update = () => {
            const amount = parseFloat(input.value)
            const rest = roundMoney(remaining - (amount || 0))
            hint.classList.toggle('text-wabi-expense', rest < 0)
            hint.textContent =
                rest < 0
                    ? `超過剩餘金額 ${formatCurrency(remaining)}`
                    : rest === 0
                      ? '這次付清，會標記為已結清。'
                      : `這次之後還剩 ${formatCurrency(rest)}。`
            modal.querySelectorAll('.debt-chip').forEach(chip => {
                chip.classList.toggle(
                    'is-selected',
                    Number(chip.dataset.amount) === amount
                )
            })
        }
        update()
        input.addEventListener('input', update)
        modal.querySelectorAll('.debt-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                input.value = chip.dataset.amount
                update()
            })
        })

        const confirmBtn = modal.querySelector('#confirm-payment-btn')
        confirmBtn.addEventListener('click', async () => {
            const amount = parseFloat(input.value)
            if (!(amount > 0)) return showToast('請輸入金額', 'error')
            if (amount > remaining) {
                return showToast(
                    `最多只能${actionLabel} ${formatCurrency(remaining)}`,
                    'error'
                )
            }
            const accountSelect = modal.querySelector('#payment-account')
            const accountId = accountSelect
                ? parseInt(accountSelect.value, 10) || null
                : null
            await this._runConfirm(
                confirmBtn,
                async () => {
                    await onConfirm(amount, accountId, amount === remaining)
                    close()
                },
                `${actionLabel}失敗`
            )
        })
    }

    /** 收款／還款面板 */
    async showPaymentModal(debtId) {
        const debt = await this.dataService.getDebt(debtId)
        if (!debt || debt.settled) return
        const contact = await this.dataService.getContact(debt.contactId)
        const contactName = contact?.name || '未知聯絡人'
        const isReceivable = debt.type === 'receivable'
        const { remaining } = this._debtProgress(debt)
        const record = debt.recordId
            ? await this.dataService.getRecord(debt.recordId)
            : null
        const label = this._debtLabel(debt, record)
        const actionLabel = isReceivable ? '收款' : '還款'

        await this._openAmountSheet({
            id: 'debt-payment-modal',
            title: isReceivable ? `${contactName}還我` : `還給${contactName}`,
            heading: label,
            remaining,
            actionLabel,
            accountLabel: isReceivable ? '存入帳戶' : '付款帳戶',
            preferredAccountId: record?.accountId || null,
            footnote: `會自動記一筆「${isReceivable ? '欠款回收' : '還款'}」，日期是今天。`,
            onConfirm: async (amount, accountId, isFull) => {
                if (isFull) {
                    await this.dataService.settleDebt(debtId, null, {
                        accountId,
                    })
                    showToast('已結清', 'success')
                } else {
                    await this.dataService.addPartialPayment(debtId, amount, {
                        accountId,
                    })
                    showToast(
                        `已記下${actionLabel}，還剩 ${formatCurrency(roundMoney(remaining - amount))}`,
                        'success'
                    )
                }
                await this._afterChange()
            },
        })
    }

    /** 欠款詳情：金額、付款紀錄與其他操作 */
    async showDebtDetailModal(debtId) {
        const debt = await this.dataService.getDebt(debtId)
        if (!debt) return
        const contact = await this.dataService.getContact(debt.contactId)
        const contactName = contact?.name || '未知聯絡人'
        const isReceivable = debt.type === 'receivable'
        const colorClass = isReceivable ? 'text-wabi-income' : 'text-wabi-expense'
        const actionLabel = isReceivable ? '收款' : '還款'
        const { remaining, original, paid, percent } = this._debtProgress(debt)
        const record = debt.recordId
            ? await this.dataService.getRecord(debt.recordId)
            : null
        const label = this._debtLabel(debt, record)
        const payments = debt.payments || []
        const baseline = Number(debt.initialPaidAmount) || 0

        const infoRow = (title, value) =>
            `<div class="ios-row"><span>${title}</span><span class="app-sheet__field">${value}</span></div>`
        const paymentRows = payments
            .map(payment => {
                const content = `
              <span>${escapeHTML(formatDate(payment.date, 'short'))}</span>
              <span class="app-sheet__field ios-tabular">${formatCurrency(payment.amount)}</span>`
                return payment.recordId
                    ? `<button type="button" class="ios-row ios-settings-link debt-record-link" data-record-id="${payment.recordId}">${content}<i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i></button>`
                    : `<div class="ios-row">${content}</div>`
            })
            .join('')
        const actionRow = (className, text, extra = '') =>
            `<button type="button" class="ios-row ios-settings-link ${className}"><span class="${extra}">${text}</span></button>`

        const { modal, close } = this._openSheet({
            id: 'debt-detail-modal',
            title: contactName,
            cancelId: 'close-debt-detail-btn',
            body: `
          <section class="debt-hero">
            <p class="debt-summary__label">${debt.settled ? '已結清' : isReceivable ? '還欠我' : '我還欠'}</p>
            <p class="debt-hero__amount ios-tabular ${debt.settled ? '' : colorClass}">${formatCurrency(debt.settled ? original : remaining)}</p>
            ${
                paid > 0 && !debt.settled
                    ? `<span class="debt-progress" aria-hidden="true"><span class="${isReceivable ? 'bg-wabi-income' : 'bg-wabi-expense'}" style="width: ${percent}%"></span></span>
            <p class="debt-summary__label">已${actionLabel} ${formatCurrency(paid)}（${percent}%）</p>`
                    : ''
            }
            ${debt.settled ? '' : `<button type="button" class="debt-primary-btn" id="detail-pay-btn">${actionLabel}</button>`}
          </section>
          <section>
            <div class="ios-group app-sheet__fields">
              ${label ? infoRow('備註', escapeHTML(label)) : ''}
              ${infoRow('日期', escapeHTML(formatDate(debt.date, 'short')))}
              ${infoRow('原始金額', formatCurrency(original))}
              ${debt.settled && debt.settledAt ? infoRow('結清日期', escapeHTML(formatDate(formatDateToString(new Date(debt.settledAt)), 'short'))) : ''}
              ${record && window.location.hash !== `#add?id=${debt.recordId}` ? `<button type="button" class="ios-row ios-settings-link debt-record-link" data-record-id="${debt.recordId}"><span>原本那筆紀錄</span><span class="app-sheet__field"></span><i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i></button>` : ''}
            </div>
          </section>
          ${
              payments.length || baseline > 0
                  ? `<section>
            <h4 class="ios-section-header">${actionLabel}紀錄</h4>
            <div class="ios-group app-sheet__fields">
              ${baseline > 0 ? infoRow(`建立前已${actionLabel}`, formatCurrency(baseline)) : ''}
              ${paymentRows}
              ${infoRow('合計', formatCurrency(roundMoney(baseline + payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0))))}
            </div>
          </section>`
                  : ''
          }
          <section>
            <div class="ios-group app-sheet__fields">
              ${debt.settled ? '' : actionRow('remind-debt-btn', isReceivable ? '傳訊息提醒對方' : '傳訊息告知對方')}
              ${actionRow('edit-debt-btn', '編輯')}
              ${actionRow('delete-debt-btn', '刪除', 'text-wabi-expense')}
            </div>
          </section>`,
        })

        const on = (selector, handler) =>
            modal.querySelector(selector)?.addEventListener('click', handler)
        on('#detail-pay-btn', () => {
            close()
            this.showPaymentModal(debtId)
        })
        on('.remind-debt-btn', () => {
            close()
            this.showReminderModal(debtId)
        })
        on('.edit-debt-btn', () => {
            close()
            this.showAddDebtModal(debt)
        })
        on('.delete-debt-btn', async e => {
            const btn = e.currentTarget
            await this._runConfirm(
                btn,
                async () => {
                    if (await this._confirmDeleteDebt(debt)) close()
                    else btn.disabled = false
                },
                '刪除欠款失敗'
            )
        })
        modal.querySelectorAll('.debt-record-link').forEach(el => {
            el.addEventListener('click', () => {
                close()
                navigateTo(`#add?id=${el.dataset.recordId}`)
            })
        })
    }

    /** 刪除欠款（可選擇連同記帳紀錄）；使用者取消時回傳 false */
    async _confirmDeleteDebt(debt) {
        const payments = await findDebtPaymentRecords(this.dataService, debt)
        if (
            !(await customConfirm(
                `確定要刪除這筆欠款嗎？${describePaymentRecords(debt, payments)}`,
                '刪除欠款'
            ))
        )
            return false
        await deleteDebtWithPayments(this.dataService, debt.id, payments)
        if (debt.recordId) {
            if (
                await customConfirm(
                    '欠款已刪除。原本那筆記帳紀錄也要刪除嗎？',
                    '刪除記帳紀錄'
                )
            ) {
                await this.dataService.deleteRecord(debt.recordId)
                showToast('欠款與記帳紀錄已刪除', 'success')
            } else {
                // 清除紀錄上的反向引用，避免留下孤立指標
                await this.dataService.updateRecord(debt.recordId, {
                    debtId: null,
                })
                showToast('已刪除欠款', 'success')
            }
        } else {
            showToast('已刪除欠款', 'success')
        }
        await this._afterChange()
        return true
    }

    async showAddDebtModal(debtToEdit = null) {
        const isEdit = !!debtToEdit
        const contacts = await this.dataService.getContacts()
        let selectedType = debtToEdit?.type || 'receivable'
        // 欠款頁正在篩選某人時，預設就是記給那個人
        const filteredContact = this.container?.querySelector(
            '#contact-filter-select'
        )
            ? this.currentContactFilter
            : null
        const selectedContact = debtToEdit?.contactId ?? filteredContact
        // 新增欠款會同時記一筆明細（與記帳頁相同），需要分類與付款帳戶
        const categories = isEdit
            ? []
            : this._expenseCategories()
        const accountRow = isEdit
            ? ''
            : await this._accountRow('debt-account', '付款帳戶')

        const { modal, close } = this._openSheet({
            id: 'add-debt-modal',
            title: isEdit ? '編輯欠款' : '新增欠款',
            cancelId: 'cancel-debt-btn',
            confirmId: 'save-debt-btn',
            body: `
          <section>
            <div class="ios-segmented w-full" role="group" aria-label="誰欠誰">
              <button type="button" class="debt-type-btn" data-type="receivable">別人欠我</button>
              <button type="button" class="debt-type-btn" data-type="payable">我欠別人</button>
            </div>
          </section>
          <section id="debt-person-field"></section>
          <section>
            <div class="ios-group app-sheet__fields">
              <label class="ios-row">
                <span>金額</span>
                <input type="number" inputmode="decimal" id="debt-amount" class="app-sheet__field" min="0" step="any" placeholder="0" value="${escapeHTML(String(debtToEdit?.originalAmount ?? debtToEdit?.amount ?? ''))}">
              </label>
              <label class="ios-row">
                <span>日期</span>
                <input type="date" id="debt-date" class="app-sheet__field" value="${escapeHTML(debtToEdit?.date || formatDateToString(new Date()))}">
              </label>
              <label class="ios-row">
                <span>項目</span>
                <input type="text" id="debt-description" class="app-sheet__field" placeholder="例如 晚餐" value="${escapeHTML(debtToEdit?.description || '')}">
              </label>
              ${
                  isEdit
                      ? ''
                      : `<label class="ios-row">
                <span>分類</span>
                <select id="debt-category" class="app-sheet__field">
                  ${categories.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join('')}
                </select>
              </label>
              ${accountRow}`
              }
            </div>
          </section>
          ${
              isEdit
                  ? ''
                  : `<section>
            <div class="ios-group app-sheet__fields">
              <label class="ios-row">
                <span id="debt-initial-paid-label"></span>
                <input type="number" inputmode="decimal" id="debt-initial-paid" class="app-sheet__field" min="0" step="any" placeholder="選填">
              </label>
            </div>
            <p class="app-sheet__footnote">以前就欠、已經還了一部分才填。填了只追蹤剩下的錢，不會記進明細。</p>
          </section>`
          }`,
        })

        const contactField = renderContactField(
            modal.querySelector('#debt-person-field'),
            {
                dataService: this.dataService,
                contacts,
                inputId: 'debt-new-contact',
                selectedId: selectedContact,
            }
        )
        const updateUI = () => {
            modal.querySelectorAll('.debt-type-btn').forEach(btn => {
                const selected = btn.dataset.type === selectedType
                btn.classList.toggle('is-selected', selected)
                btn.setAttribute('aria-pressed', String(selected))
            })
            const paidLabel = modal.querySelector('#debt-initial-paid-label')
            if (paidLabel)
                paidLabel.textContent =
                    selectedType === 'receivable' ? '對方已還' : '我已還'
            // 別人先付的錢不會動到我的帳戶
            modal
                .querySelector('#debt-account')
                ?.closest('.ios-row')
                .classList.toggle('hidden', selectedType === 'payable')
        }
        updateUI()
        modal.querySelectorAll('.debt-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedType = btn.dataset.type
                updateUI()
            })
        })

        const saveBtn = modal.querySelector('#save-debt-btn')
        saveBtn.addEventListener('click', async () => {
            const amount = parseFloat(modal.querySelector('#debt-amount').value)
            const date = modal.querySelector('#debt-date').value
            const description = modal.querySelector('#debt-description').value

            if (!contactField.getName())
                return showToast('請輸入對方名字', 'error')
            if (!(amount > 0)) return showToast('請輸入金額', 'error')
            if (!date) return showToast('請選擇日期', 'error')

            // 「既有款項」基線：不影響帳戶，只調整剩餘金額的起點
            const initialPaidAmount = Math.max(
                0,
                parseFloat(modal.querySelector('#debt-initial-paid')?.value) ||
                    0
            )
            if (initialPaidAmount > amount)
                return showToast('已還金額不能大於欠款總額', 'error')

            await this._runConfirm(
                saveBtn,
                async () => {
                    const contactId = await contactField.resolveId()
                    const debtData = {
                        type: selectedType,
                        contactId,
                        amount,
                        date,
                        description,
                        ...(initialPaidAmount > 0 ? { initialPaidAmount } : {}),
                    }

                    if (isEdit) {
                        // 依已還總額（既有款項基線 + payments）重算剩餘金額
                        const paidAmount = roundMoney(
                            (Number(debtToEdit.initialPaidAmount) || 0) +
                                (debtToEdit.payments || []).reduce(
                                    (sum, p) => sum + (Number(p.amount) || 0),
                                    0
                                )
                        )
                        const newRemaining = Math.max(
                            0,
                            roundMoney(amount - paidAmount)
                        )
                        debtData.originalAmount = amount
                        debtData.remainingAmount = newRemaining
                        // 餘額歸零改為已結清；已結清但餘額大於 0 則恢復未結清
                        if (newRemaining <= 0 && !debtToEdit.settled) {
                            debtData.settled = true
                            debtData.settledAt = Date.now()
                        } else if (newRemaining > 0 && debtToEdit.settled) {
                            debtData.settled = false
                            debtData.settledAt = null
                        }
                        await this.dataService.updateDebt(
                            debtToEdit.id,
                            debtData
                        )
                        await this._syncLinkedRecord(debtToEdit, debtData)
                        showToast('已更新欠款', 'success')
                    } else {
                        if (initialPaidAmount > 0)
                            await this.dataService.addDebt(debtData)
                        else
                            await this._addDebtWithRecord(debtData, {
                                category:
                                    modal.querySelector('#debt-category').value,
                                accountId:
                                    Number(
                                        modal.querySelector('#debt-account')
                                            ?.value
                                    ) || null,
                            })
                        showToast('已新增欠款', 'success')
                    }

                    close()
                    if (!contacts.some(c => c.id === contactId))
                        await this._refreshContactFilter()
                    await this._afterChange()
                },
                '儲存失敗'
            )
        })
    }

    /** 新增欠款可選的支出分類（不含收付欠款用的系統分類） */
    _expenseCategories() {
        const all =
            this.app?.categoryManager?.getAllCategories('expense') ||
            CATEGORIES.expense
        return all.filter(
            c => !['debt_repayment', 'balance_adjustment'].includes(c.id)
        )
    }

    /** 記一筆支出並掛上欠款，結果與記帳頁開啟欠款時相同 */
    async _addDebtWithRecord(debtData, { category, accountId }) {
        const recordId = await this.dataService.addRecord({
            type: 'expense',
            category,
            amount: debtData.amount,
            date: debtData.date,
            description: debtData.description,
            accountId,
        })
        if (!recordId) throw new Error('紀錄未建立')
        const categoryName = this._expenseCategories().find(
            c => c.id === category
        )?.name
        const debtId = await this.dataService.addDebt({
            ...debtData,
            description: debtData.description || categoryName || '',
            recordId,
        })
        await this.dataService.updateRecord(recordId, {
            debtId,
            contactId: debtData.contactId,
        })
    }

    /** 編輯欠款後，原本與欠款一致的紀錄欄位一起更新 */
    async _syncLinkedRecord(oldDebt, newData) {
        if (!oldDebt.recordId) return
        const record = await this.dataService.getRecord(oldDebt.recordId)
        if (!record) return
        const updates = { contactId: newData.contactId }
        if (record.amount === (oldDebt.originalAmount ?? oldDebt.amount))
            updates.amount = newData.amount
        if (record.date === oldDebt.date) updates.date = newData.date
        if (record.description && record.description === oldDebt.description)
            updates.description = newData.description
        await this.dataService.updateRecord(record.id, updates)
    }

    /** 新增聯絡人後，更新頁面上的「對象」選單 */
    async _refreshContactFilter() {
        const select = this.container?.querySelector('#contact-filter-select')
        if (!select) return
        const contacts = await this.dataService.getContacts()
        select.innerHTML = `<option value="">所有人</option>${contacts.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join('')}`
        select.value = this.currentContactFilter ?? ''
        select.closest('.debt-contact-filter').classList.remove('hidden')
    }

    async showReminderModal(debtId) {
        const debt = await this.dataService.getDebt(debtId)
        if (!debt) return
        const contact = await this.dataService.getContact(debt.contactId)
        const contactName = contact?.name || '朋友'

        const isReceivable = debt.type === 'receivable'
        // Use remainingAmount for reminder message
        const remainingAmount =
            debt.remainingAmount ?? debt.originalAmount ?? debt.amount ?? 0
        const safeDateStr =
            typeof debt.date === 'string' ? debt.date : ''
        let message

        if (isReceivable) {
            message = `嗨 ${contactName}，提醒一下之前${safeDateStr}${debt.description ? `「${debt.description}」` : ''}的 ${formatCurrency(remainingAmount)} 還沒收到喔！方便的話再麻煩你轉給我，謝謝！`
        } else {
            message = `嗨 ${contactName}，我還欠你${safeDateStr}${debt.description ? `「${debt.description}」` : ''} ${formatCurrency(remainingAmount)}，我會盡快還你的！`
        }

        const { modal, close: closeModal } = this._openSheet({
            id: 'reminder-modal',
            title: isReceivable ? '提醒對方' : '告知對方',
            cancelId: 'close-reminder-btn',
            body: `
          <section>
            <div class="ios-group"><textarea id="reminder-text" class="debt-textarea" rows="5" aria-label="訊息內容"></textarea></div>
          </section>
          <section>
            <div class="ios-group debt-actions">
              <button type="button" id="share-reminder-btn" class="ios-row ios-settings-link"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i><span>分享</span></button>
              <button type="button" id="copy-reminder-btn" class="ios-row ios-settings-link"><i class="fa-solid fa-copy" aria-hidden="true"></i><span>複製</span></button>
            </div>
          </section>`,
        })

        const reminderTextarea = modal.querySelector('#reminder-text')
        if (reminderTextarea) {
            reminderTextarea.value = message
        }

        modal
            .querySelector('#copy-reminder-btn')
            .addEventListener('click', async () => {
                const text = modal.querySelector('#reminder-text').value
                try {
                    await navigator.clipboard.writeText(text)
                    customAlert('訊息已複製到剪貼簿！')
                    closeModal()
                } catch (err) {
                    // Fallback for older browsers
                    modal.querySelector('#reminder-text').select()
                    document.execCommand('copy')
                    customAlert('訊息已複製！')
                    closeModal()
                }
            })

        modal
            .querySelector('#share-reminder-btn')
            ?.addEventListener('click', async () => {
                const text = modal.querySelector('#reminder-text').value

                if (navigator.share) {
                    try {
                        await navigator.share({
                            title: '欠款提醒',
                            text: text,
                        })
                        closeModal()
                    } catch (err) {
                        // User cancelled or share failed
                        if (err.name !== 'AbortError') {
                            customAlert('分享失敗，請使用複製功能')
                        }
                    }
                } else {
                    // Fallback: copy to clipboard
                    try {
                        await navigator.clipboard.writeText(text)
                        customAlert(
                            '您的瀏覽器不支援分享功能，訊息已複製到剪貼簿！'
                        )
                    } catch (err) {
                        customAlert('分享功能不支援，請使用複製功能')
                    }
                }
            })
    }

    // ─────────────────────────────────────────────
    // 匯出聯絡人欠款資訊 (#DEBT-EXP1)
    // 純函數：把該聯絡人的欠款依發生月份（debt.date）分組，產出可複製/分享的純文字條列
    // ─────────────────────────────────────────────
    buildContactDebtExportText(contactName, debts) {
        // 開頭標題讓複製/分享的內容自帶語意（不知道是誰的明細）
        const title = `${contactName || '聯絡人'}的欠款明細（共 ${Array.isArray(debts) ? debts.length : 0} 筆）`
        if (!Array.isArray(debts) || debts.length === 0) {
            return `${title}\n（沒有欠款紀錄）`
        }

        const isReceivable = d => d.type === 'receivable'
        const settled = debts.filter(d => d.settled)
        const unsettled = debts.filter(d => !d.settled)
        // 未結清合計（receivable=應收、payable/舊格式=應付）
        const openReceivable = unsettled
            .filter(isReceivable)
            .reduce(
                (s, d) =>
                    s +
                    (d.remainingAmount ?? d.originalAmount ?? d.amount ?? 0),
                0
            )
        const openPayable = unsettled
            .filter(d => !isReceivable(d))
            .reduce(
                (s, d) =>
                    s +
                    (d.remainingAmount ?? d.originalAmount ?? d.amount ?? 0),
                0
            )

        // 依發生月份（date 前 7 字元 YYYY-MM）分組，月份降序（最近在前）
        const byMonth = new Map()
        for (const d of debts) {
            const key = (d.date || '').slice(0, 7) || '日期不明'
            if (!byMonth.has(key)) byMonth.set(key, [])
            byMonth.get(key).push(d)
        }
        const months = [...byMonth.keys()].sort((a, b) => b.localeCompare(a))

        const lines = []
        for (const m of months) {
            lines.push(m)
            const group = [...byMonth.get(m)].sort((a, b) => {
                if (a.date !== b.date)
                    return (b.date || '').localeCompare(a.date || '')
                return (b.createdAt || 0) - (a.createdAt || 0)
            })
            for (const d of group) {
                const desc = d.description ? `${d.description} ` : ''
                // 未結清顯示剩餘金額、已結清顯示原金額（結清後剩餘為 0 不有意義）
                const amount = d.settled
                    ? (d.originalAmount ?? d.remainingAmount ?? d.amount ?? 0)
                    : (d.remainingAmount ?? d.originalAmount ?? d.amount ?? 0)
                lines.push(
                    `- ${d.date || '日期不明'} ${desc}${formatCurrency(amount)}（${d.settled ? '已結清' : '未結清'}）`
                )
            }
            lines.push('')
        }
        lines.pop() // 移除最後多出的空行

        if (settled.length === debts.length) {
            lines.push(`全部 ${debts.length} 筆已結清`)
        } else {
            lines.push(
                `未結清合計：應收 ${formatCurrency(openReceivable)} ／ 應付 ${formatCurrency(openPayable)}`
            )
        }
        return `${title}\n${lines.join('\n')}`
    }

    // 匯出聯絡人欠款 modal（交互模式仿 showReminderModal：複製 + 分享 + 背景點擊關閉）
    async showContactDebtExportModal(contactId) {
        const contact = await this.dataService.getContact(contactId)
        if (!contact) {
            showToast('找不到聯絡人', 'error')
            return
        }
        // 不傳 settled filter：匯出要包含已結清欠款（完整明細）
        const debts = await this.dataService.getDebts({ contactId })
        const text = this.buildContactDebtExportText(contact.name, debts)

        const { modal, close: closeModal } = this._openSheet({
            id: 'contact-debt-export-modal',
            title: `${contact.name}的欠款明細`,
            cancelId: 'close-export-debt-btn',
            body: `
          <section>
            <div class="ios-group"><textarea id="export-debt-text" readonly class="debt-textarea" rows="12" aria-label="欠款明細">${escapeHTML(text)}</textarea></div>
          </section>
          <section>
            <div class="ios-group debt-actions">
              <button type="button" id="share-export-debt-btn" class="ios-row ios-settings-link"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i><span>分享</span></button>
              <button type="button" id="copy-export-debt-btn" class="ios-row ios-settings-link"><i class="fa-solid fa-copy" aria-hidden="true"></i><span>複製</span></button>
            </div>
          </section>`,
        })

        modal
            .querySelector('#copy-export-debt-btn')
            .addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(text)
                    customAlert('欠款明細已複製到剪貼簿！')
                    closeModal()
                } catch (err) {
                    // Fallback for older browsers
                    modal.querySelector('#export-debt-text').select()
                    document.execCommand('copy')
                    customAlert('欠款明細已複製！')
                    closeModal()
                }
            })

        modal
            .querySelector('#share-export-debt-btn')
            ?.addEventListener('click', async () => {
                if (navigator.share) {
                    try {
                        await navigator.share({
                            title: '欠款明細',
                            text: text,
                        })
                        closeModal()
                    } catch (err) {
                        // User cancelled or share failed
                        if (err.name !== 'AbortError') {
                            customAlert('分享失敗，請使用複製功能')
                        }
                    }
                } else {
                    // Fallback: copy to clipboard
                    try {
                        await navigator.clipboard.writeText(text)
                        customAlert(
                            '您的瀏覽器不支援分享功能，欠款明細已複製到剪貼簿！'
                        )
                    } catch (err) {
                        customAlert('分享功能不支援，請使用複製功能')
                    }
                }
            })
    }

    // 渲染聯絡人管理頁面
    async renderContactsPage(container) {
        if (typeof this.dataService.deduplicateContacts === 'function') {
            await this.dataService.deduplicateContacts()
        }
        this.container = container
        const contacts = await this.dataService.getContacts()

        container.innerHTML = `
      <div class="page active ios-grouped-page debts-page px-4 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
        <div class="flex items-center justify-between mb-6">
          <a href="#debts" class="app-sheet__btn" aria-label="返回欠款"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
          <h1 class="app-sheet__title">聯絡人</h1>
          <button type="button" id="add-contact-btn" class="app-sheet__btn" aria-label="新增聯絡人"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
        </div>
        <div id="contact-list-container" class="ios-group">
          ${
              contacts.length === 0
                  ? '<p class="app-sheet__empty">還沒有聯絡人</p>'
                  : contacts
                        .map(
                            contact => `
            <div class="ios-row ios-settings-link debt-row" data-contact-id="${contact.id}" role="button" tabindex="0">
              <span class="contact-avatar debt-avatar" data-avatar-id="${contact.avatarFileId || ''}">${escapeHTML([...(contact.name || '?')][0])}</span>
              <span class="app-sheet__label truncate">${escapeHTML(contact.name)}</span>
              <button type="button" class="export-debt-btn debt-icon-btn" data-id="${contact.id}" aria-label="分享${escapeHTML(contact.name)}的欠款明細">
                <i class="fa-solid fa-share-nodes" aria-hidden="true"></i>
              </button>
              <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
            </div>`
                        )
                        .join('')
          }
        </div>
      </div>
    `

        // Async load avatars
        this.loadContactAvatars()

        // Add contact button
        container
            .querySelector('#add-contact-btn')
            .addEventListener('click', () => {
                this.showContactModal()
            })

        // Export debt buttons (#DEBT-EXP1)
        container.querySelectorAll('.export-debt-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const contactId = parseInt(btn.dataset.id)
                await this.showContactDebtExportModal(contactId)
            })
        })

        // 點整列編輯（刪除在編輯面板內）
        container.querySelectorAll('[data-contact-id]').forEach(row => {
            const open = async () =>
                this.showContactModal(
                    await this.dataService.getContact(
                        parseInt(row.dataset.contactId, 10)
                    )
                )
            row.addEventListener('click', e => {
                if (!e.target.closest('button')) open()
            })
            row.addEventListener('keydown', e => {
                if (e.target !== row) return
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                open()
            })
        })
    }

    async showContactModal(contactToEdit = null) {
        const isEdit = !!contactToEdit
        const avatarFileId = contactToEdit?.avatarFileId || null
        let avatarPreviewUrl = null

        // Load existing avatar if editing
        if (avatarFileId) {
            const file = await this.dataService.getFile(avatarFileId)
            if (file && file.data) {
                avatarPreviewUrl = URL.createObjectURL(file.data)
            }
        }

        const { modal, close: closeModal } = this._openSheet({
            id: 'contact-modal',
            title: isEdit ? '編輯聯絡人' : '新增聯絡人',
            cancelId: 'cancel-contact-btn',
            confirmId: 'save-contact-btn',
            onClose: () => {
                if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
            },
            body: `
          <section>
            <label class="contact-photo">
              <span id="avatar-preview" class="contact-photo__preview">${
                  avatarPreviewUrl
                      ? `<img src="${avatarPreviewUrl}" alt="">`
                      : '<i class="fa-solid fa-camera" aria-hidden="true"></i>'
              }</span>
              <span class="contact-photo__label">${avatarPreviewUrl ? '更換照片' : '加入照片'}</span>
              <input type="file" id="avatar-input" accept="image/*" class="hidden">
            </label>
            <div class="ios-group app-sheet__fields">
              <label class="ios-row">
                <span>名字</span>
                <input type="text" id="contact-name" class="app-sheet__field" placeholder="例如 小明" autocomplete="off" value="${escapeHTML(contactToEdit?.name || '')}">
              </label>
            </div>
          </section>
          ${
              isEdit
                  ? `<section>
            <div class="ios-group"><button type="button" class="delete-contact-btn ios-row justify-center"><span class="text-wabi-expense">刪除聯絡人</span></button></div>
          </section>`
                  : ''
          }`,
        })

        modal
            .querySelector('.delete-contact-btn')
            ?.addEventListener('click', async () => {
                const debts = await this.dataService.getDebts({
                    contactId: contactToEdit.id,
                })
                if (debts.length > 0) {
                    customAlert('這位聯絡人還有欠款紀錄，無法刪除。')
                    return
                }
                if (await customConfirm('確定要刪除此聯絡人嗎？')) {
                    await this.dataService.deleteContact(contactToEdit.id)
                    closeModal()
                    await this.renderContactsPage(this.container)
                }
            })

        let newAvatarBlob = null

        // Handle avatar file input
        const avatarInput = modal.querySelector('#avatar-input')
        const avatarPreview = modal.querySelector('#avatar-preview')

        avatarInput.addEventListener('change', e => {
            const file = e.target.files[0]
            if (file && file.type.startsWith('image/')) {
                newAvatarBlob = file
                const url = URL.createObjectURL(file)
                avatarPreview.innerHTML = `<img src="${url}" alt="">`
            }
        })

        modal
            .querySelector('#save-contact-btn')
            .addEventListener('click', async () => {
                const name = modal.querySelector('#contact-name').value.trim()

                if (!name) {
                    customAlert('請輸入聯絡人名稱')
                    return
                }

                // 檢查同帳本是否已存在同名聯絡人
                const existingContacts = await this.dataService.getContacts()
                const normName = name.toLowerCase()
                const isDuplicate = existingContacts.some(
                    c =>
                        (c.name || '').trim().toLowerCase() === normName &&
                        (!isEdit || c.id !== contactToEdit.id)
                )
                if (isDuplicate) {
                    customAlert('已存在同名聯絡人，請使用其他名稱')
                    return
                }

                let newAvatarFileId = avatarFileId

                // Upload new avatar if selected
                if (newAvatarBlob) {
                    newAvatarFileId = await this.dataService.addFile({
                        name: newAvatarBlob.name,
                        type: newAvatarBlob.type,
                        data: newAvatarBlob,
                    })

                    // Delete old avatar if exists
                    if (avatarFileId && avatarFileId !== newAvatarFileId) {
                        await this.dataService.deleteFile(avatarFileId)
                    }
                }

                if (isEdit) {
                    await this.dataService.updateContact(contactToEdit.id, {
                        name,
                        avatarFileId: newAvatarFileId,
                    })
                } else {
                    await this.dataService.addContact({
                        name,
                        avatarFileId: newAvatarFileId,
                    })
                }

                closeModal()
                await this.renderContactsPage(this.container)
            })
    }

    async refreshCurrentView() {
        try {
            if (
                this.container &&
                this.container.querySelector('#summary-cards-container')
            ) {
                await this.updateSummaryCards()
            }
            if (
                this.container &&
                this.container.querySelector('#debt-list-container')
            ) {
                await this.loadDebtList()
            }

            const route = window.location.hash.slice(1).split('?')[0]
            if (route === 'groups' || route === 'group') {
                const groupsPage = this.appRef?.router?.routes?.[route]
                if (groupsPage && typeof groupsPage.render === 'function') {
                    await groupsPage.render()
                }
            }
        } catch (e) {
            console.warn('Failed to refresh current view:', e)
        }
    }

    // Helper to get avatar URL for a contact
    async getContactAvatarUrl(contact) {
        if (contact.avatarFileId) {
            const file = await this.dataService.getFile(contact.avatarFileId)
            if (file && file.data) {
                return URL.createObjectURL(file.data)
            }
        }
        return null
    }

    // Async load avatars for contact list with parallel loading and URL revoking to prevent memory leaks
    async loadContactAvatars() {
        // Revoke URLs created by a previous render so re-renders (filter/settle)
        // that happen before images load don't leak the pending object URLs
        if (this._avatarUrls) {
            this._avatarUrls.forEach(url => URL.revokeObjectURL(url))
            this._avatarUrls.clear()
        } else {
            this._avatarUrls = new Set()
        }

        const avatarElements = this.container.querySelectorAll(
            '.contact-avatar[data-avatar-id]'
        )
        const promises = Array.from(avatarElements).map(async el => {
            const avatarId = el.dataset.avatarId
            if (!avatarId) return
            try {
                const file = await this.dataService.getFile(parseInt(avatarId))
                if (file && file.data) {
                    const url = URL.createObjectURL(file.data)
                    this._avatarUrls.add(url)
                    el.innerHTML = `<img src="${url}" class="w-full h-full object-cover" style="dynamic-range-limit: standard;">`
                    const img = el.querySelector('img')
                    if (img) {
                        const handleRevoke = () => {
                            URL.revokeObjectURL(url)
                            this._avatarUrls.delete(url)
                            img.removeEventListener('load', handleRevoke)
                            img.removeEventListener('error', handleRevoke)
                        }
                        img.addEventListener('load', handleRevoke)
                        img.addEventListener('error', handleRevoke)
                    }
                }
            } catch (e) {
                console.warn('Failed to load avatar:', avatarId, e)
            }
        })
        await Promise.all(promises)
    }

    // ==================== Group Settlement Methods ====================

    /** 群組收款／還款：全額即結清整組，否則記部分金額 */
    async showGroupPaymentModal(groupId) {
        const groupMeta = await this.dataService.getGroupMeta(groupId)
        if (!groupMeta) return
        const groupRecords = await this.dataService.getGroupRecords(groupId)
        const { netAmount } =
            await this.dataService._calculateGroupNetAsync(groupRecords)
        const isReceivable = netAmount >= 0
        const actionLabel = isReceivable ? '收款' : '還款'
        const today = formatDateToString(new Date())

        // 已平衡：沒有金額可收付，確認後直接標記結清
        if (netAmount === 0) {
            if (
                await customConfirm(
                    `「${groupMeta.name}」收支已平衡，要結清嗎？還沒結清的欠款會各記一筆今天的紀錄。`,
                    '結清群組'
                )
            ) {
                await this.dataService.settleGroup(
                    groupId,
                    0,
                    null,
                    today,
                    '一鍵結清'
                )
                showToast('群組已結清', 'success')
                await this.refreshCurrentView()
            }
            return
        }

        await this._openAmountSheet({
            id: 'group-payment-modal',
            title: `群組${actionLabel}`,
            heading: isReceivable
                ? `${groupMeta.name}欠我`
                : `我欠${groupMeta.name}`,
            remaining: Math.abs(netAmount),
            actionLabel,
            accountLabel: isReceivable ? '存入帳戶' : '付款帳戶',
            footnote: '全額會結清整個群組。自動產生的收付紀錄日期是今天。',
            onConfirm: async (amount, accountId, isFull) => {
                if (isFull) {
                    await this.dataService.settleGroup(
                        groupId,
                        netAmount,
                        accountId,
                        today,
                        '一鍵結清'
                    )
                    showToast('群組已結清', 'success')
                } else {
                    await this.dataService.partialSettleGroup(
                        groupId,
                        amount,
                        accountId,
                        today,
                        `部分${isReceivable ? '收款' : '付款'}`,
                        isReceivable ? 'receivable' : 'payable'
                    )
                    showToast(
                        `已記下${actionLabel}，還剩 ${formatCurrency(roundMoney(Math.abs(netAmount) - amount))}`,
                        'success'
                    )
                }
                await this.refreshCurrentView()
            },
        })
    }

    async showGroupDetailsModal(groupId) {
        const groupMeta = await this.dataService.getGroupMeta(groupId)
        if (!groupMeta) return

        const groupRecords = await this.dataService.getGroupRecords(groupId)
        const { netAmount, totalExpense, totalIncome } =
            await this.dataService._calculateGroupNetAsync(groupRecords)
        const [allDebts, allContacts] = await Promise.all([
            this.dataService.getDebts({ allLedgers: true }),
            this.dataService.getContacts({ allLedgers: true }),
        ])
        const debtsMap = new Map()
        const debtByRecordIdMap = new Map()
        allDebts.forEach(d => {
            debtsMap.set(d.id, d)
            debtsMap.set(String(d.id), d)
            if (d.recordId) {
                debtByRecordIdMap.set(d.recordId, d)
                debtByRecordIdMap.set(String(d.recordId), d)
            }
        })

        const contactsMap = new Map()
        allContacts.forEach(c => {
            contactsMap.set(c.id, c)
            contactsMap.set(String(c.id), c)
        })

        const netDirection =
            netAmount > 0 ? '別人欠我' : netAmount < 0 ? '我欠別人' : '已平衡'

        const uniqueContacts = [
            ...new Set(
                groupRecords
                    .map(r => {
                        const debt =
                            (r.debtId ? debtsMap.get(r.debtId) : null) ||
                            debtByRecordIdMap.get(r.id)
                        const cid = debt?.contactId || r.contactId
                        return cid ? contactsMap.get(cid)?.name : null
                    })
                    .filter(Boolean)
            ),
        ]

        const recordItemsHtml =
            groupRecords.length === 0
                ? `
      <p class="text-center py-6 text-wabi-text-secondary">此群組尚無交易明細</p>
    `
                : groupRecords
                      .map(r => {
                          const cat = getCategoryById(
                              r.type || 'expense',
                              r.category
                          ) || {
                              name: r.category || '未分類',
                              icon: 'fa-regular fa-note-sticky',
                              color: 'bg-gray-500',
                          }
                          const isSettled = r.groupStatus === 'settled'
                          const isIncome = r.type === 'income'
                          // #SEC05：歷史髒 color 走全站白名單（hex 或 bg-* class，髒值雙空→退回灰底）
                          const safeBg = getSafeBgColorStyle(cat.color)
                          const hasSafeColor = !!(
                              safeBg.style || safeBg.className
                          )
                          const colorStyle = safeBg.style
                              ? `style="${safeBg.style};"`
                              : ''
                          const colorClass = hasSafeColor
                              ? safeBg.className
                              : 'bg-gray-500'

                          // 判定關聯欠款與聯絡人
                          const debt =
                              (r.debtId ? debtsMap.get(r.debtId) : null) ||
                              debtByRecordIdMap.get(r.id) ||
                              null
                          let contactName = ''
                          if (
                              debt &&
                              debt.contactId &&
                              contactsMap.has(debt.contactId)
                          ) {
                              contactName =
                                  contactsMap.get(debt.contactId).name || ''
                          } else if (
                              r.contactId &&
                              contactsMap.has(r.contactId)
                          ) {
                              contactName =
                                  contactsMap.get(r.contactId).name || ''
                          } else if (debt && debt.contactName) {
                              contactName = debt.contactName
                          }

                          // 有關聯欠款（或未結清的代墊）才可單筆收付
                          const hasDebt =
                              !!debt || r.groupStatus === 'active' || !!r.isDebt

                          const contactRole =
                              debt?.type === 'payable' || (!debt && isIncome)
                                  ? '代墊人'
                                  : '欠款人'
                          const sub = [
                              formatDate(r.date, 'short'),
                              contactName
                                  ? `${contactRole}：${contactName}`
                                  : hasDebt
                                    ? ''
                                    : isIncome
                                      ? '一般收入'
                                      : '一般消費',
                              isSettled ? '已結清' : '',
                          ]
                              .filter(Boolean)
                              .join(' · ')

                          return `
        <div class="ios-row debt-group-record">
          <span class="ios-row-icon ${colorClass}" ${colorStyle}><i class="${getSafeIconClass(cat.icon, 'fa-solid fa-receipt')}" aria-hidden="true"></i></span>
          <span class="app-sheet__label">
            <span class="debt-row__name truncate">${escapeHTML(r.description || cat.name)}</span>
            <span class="debt-row__sub truncate">${escapeHTML(sub)}</span>
          </span>
          <span class="debt-row__right">
            <span class="ios-tabular ${isIncome ? 'text-wabi-income' : 'text-wabi-expense'}">${isIncome ? '+' : '-'}${formatCurrency(r.amount)}</span>
            ${
                !isSettled && hasDebt
                    ? `
              <button type="button" class="settle-record-btn debt-pay-btn" data-record-id="${r.id}">${debt?.type === 'payable' || (!debt && isIncome) ? '還款' : '收款'}</button>
            `
                    : ''
            }
            ${
                isSettled
                    ? `
              <button type="button" class="unsettle-record-btn debt-pay-btn" data-record-id="${r.id}">還原</button>
            `
                    : ''
            }
          </span>
        </div>
      `
                      })
                      .join('')

        const { modal, close: closeModal } = this._openSheet({
            id: 'group-details-modal',
            title: groupMeta.name,
            cancelId: 'close-group-details',
            body: `
          <section class="debt-hero">
            <p class="debt-summary__label">${netDirection}</p>
            <p class="debt-hero__amount ios-tabular ${netAmount > 0 ? 'text-wabi-income' : netAmount < 0 ? 'text-wabi-expense' : ''}">${formatCurrency(Math.abs(netAmount))}</p>
            <p class="debt-summary__label">總支出 ${formatCurrency(totalExpense)} · 總收入 ${formatCurrency(totalIncome)}</p>
            ${uniqueContacts.length > 0 ? `<p class="debt-summary__label">群組成員：${uniqueContacts.map(name => escapeHTML(name)).join('、')}</p>` : ''}
            ${groupMeta.settled ? '' : `<button type="button" id="modal-settle-group-btn" class="debt-primary-btn">${netAmount > 0 ? '收款' : netAmount < 0 ? '還款' : '結清群組'}</button>`}
          </section>
          <section>
            <h4 class="ios-section-header">明細 ${groupRecords.length} 筆</h4>
            <div class="ios-group">${recordItemsHtml}</div>
          </section>
          ${
              groupMeta.settled
                  ? `<section>
            <div class="ios-group"><button type="button" id="modal-unsettle-group-btn" class="ios-row ios-settings-link justify-center"><span class="text-wabi-accent">還原為未結清</span></button></div>
            <p class="app-sheet__footnote">這個群組已全部結清。還原會刪除結清時自動記下的紀錄。</p>
          </section>`
                  : ''
          }`,
        })

        modal.querySelectorAll('.settle-record-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const recordId =
                    parseInt(btn.dataset.recordId) || btn.dataset.recordId
                await this.showSettleGroupRecordModal(recordId, groupId, modal)
            })
        })

        modal.querySelectorAll('.unsettle-record-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (btn.disabled) return
                btn.disabled = true
                try {
                    const recordId =
                        parseInt(btn.dataset.recordId, 10) ||
                        btn.dataset.recordId
                    const targetRec = groupRecords.find(r => r.id === recordId)
                    if (targetRec) {
                        if (targetRec.debtId) {
                            const allRecords =
                                await this.dataService.getRecords({
                                    allLedgers: true,
                                })
                            const debtRepayments = allRecords.filter(
                                r =>
                                    String(r.debtId) ===
                                        String(targetRec.debtId) &&
                                    (r.category === 'debt_repayment' ||
                                        r.category === 'debt_collection')
                            )
                            for (const repRec of debtRepayments) {
                                await this.dataService.deleteRecord(repRec.id)
                            }
                        }
                        await this.dataService.updateRecord(targetRec.id, {
                            groupStatus: 'active',
                        })
                        await this.dataService.recalculateGroupState(groupId)
                        if (typeof showToast === 'function')
                            showToast('已還原該筆明細之結清狀態')
                        closeModal()
                        await this.refreshCurrentView()
                        await this.showGroupDetailsModal(groupId)
                    }
                } catch (e) {
                    console.error('Failed to unsettle group record:', e)
                    showToast('還原結清狀態失敗，請稍後再試', 'error')
                } finally {
                    btn.disabled = false
                }
            })
        })

        modal
            .querySelector('#modal-settle-group-btn')
            ?.addEventListener('click', async () => {
                closeModal()
                await this.showGroupPaymentModal(groupId)
            })

        const unsettleGroupBtn = modal.querySelector(
            '#modal-unsettle-group-btn'
        )
        unsettleGroupBtn?.addEventListener('click', async () => {
            if (unsettleGroupBtn.disabled) return
            unsettleGroupBtn.disabled = true
            try {
                const hasLinkedDebts = groupRecords.some(r => r.debtId)
                const repaymentsByDebtId = new Map()
                if (hasLinkedDebts) {
                    const allRecords = await this.dataService.getRecords({
                        allLedgers: true,
                    })
                    for (const rec of allRecords) {
                        if (
                            rec.debtId &&
                            (rec.category === 'debt_repayment' ||
                                rec.category === 'debt_collection')
                        ) {
                            const key = String(rec.debtId)
                            if (!repaymentsByDebtId.has(key)) {
                                repaymentsByDebtId.set(key, [])
                            }
                            repaymentsByDebtId.get(key).push(rec)
                        }
                    }
                }
                const deletedRepaymentIds = new Set()
                for (const r of groupRecords) {
                    if (r.debtId) {
                        const debtRepayments =
                            repaymentsByDebtId.get(String(r.debtId)) || []
                        for (const repRec of debtRepayments) {
                            if (!deletedRepaymentIds.has(repRec.id)) {
                                deletedRepaymentIds.add(repRec.id)
                                await this.dataService.deleteRecord(repRec.id)
                            }
                        }
                    }
                    if (r.groupStatus !== 'project') {
                        await this.dataService.updateRecord(r.id, {
                            groupStatus: 'active',
                        })
                    }
                }
                await this.dataService.saveGroupMeta({
                    ...groupMeta,
                    settled: false,
                    settledAt: null,
                })
                await this.dataService.recalculateGroupState(groupId)
                if (typeof showToast === 'function')
                    showToast('已還原全組結清狀態')
                closeModal()
                await this.refreshCurrentView()
                await this.showGroupDetailsModal(groupId)
            } catch (e) {
                console.error('Failed to unsettle group:', e)
                showToast('還原全組結清狀態失敗，請稍後再試', 'error')
            } finally {
                unsettleGroupBtn.disabled = false
            }
        })
    }

    async showSettleGroupRecordModal(recordId, groupId, parentModal = null) {
        const records = await this.dataService.getRecords({ allLedgers: true })
        const record = records.find(r => r.id === recordId)
        if (!record) return

        let contactName = ''
        let associatedDebt = null
        if (record.debtId) {
            associatedDebt = await this.dataService.getDebt(record.debtId)
        }
        if (!associatedDebt) {
            const allDebts = await this.dataService.getDebts({
                allLedgers: true,
            })
            associatedDebt = allDebts.find(
                d =>
                    d.recordId === record.id ||
                    String(d.recordId) === String(record.id)
            )
        }
        if (associatedDebt?.contactId) {
            const contact = await this.dataService.getContact(
                associatedDebt.contactId
            )
            contactName = contact?.name || ''
        } else if (record.contactId) {
            const contact = await this.dataService.getContact(record.contactId)
            contactName = contact?.name || ''
        } else if (associatedDebt?.contactName) {
            contactName = associatedDebt.contactName
        }

        const isExpense = record.type === 'expense'
        const actionLabel = isExpense ? '收款' : '還款'
        const accountRow = await this._accountRow(
            'record-settle-account',
            isExpense ? '存入帳戶' : '付款帳戶',
            record.accountId || null
        )
        const contactRole =
            associatedDebt?.type === 'payable' ||
            (!associatedDebt && !isExpense)
                ? '代墊人'
                : '欠款人'

        const infoRow = (title, value) =>
            `<div class="ios-row"><span>${title}</span><span class="app-sheet__field">${value}</span></div>`
        const { modal, close: closeModal } = this._openSheet({
            title: `單筆${actionLabel}`,
            cancelId: 'cancel-settle-record',
            confirmId: 'confirm-settle-record',
            confirmLabel: `確認${actionLabel}`,
            zClass: 'z-[60]',
            body: `
          <section>
            <div class="ios-group app-sheet__fields">
              ${infoRow('項目', escapeHTML(record.description || '單筆紀錄'))}
              ${contactName ? infoRow(contactRole, escapeHTML(contactName)) : ''}
              ${infoRow('金額', formatCurrency(record.amount))}
              ${accountRow}
            </div>
            <p class="app-sheet__footnote">會自動記一筆今天的${actionLabel}紀錄，並把這筆標為已結清。</p>
          </section>`,
        })

        const confirmSettleBtn = modal.querySelector('#confirm-settle-record')
        confirmSettleBtn.addEventListener('click', async () => {
            if (confirmSettleBtn.disabled) return
            confirmSettleBtn.disabled = true
            const accountSelect = modal.querySelector('#record-settle-account')
            const selectedAccountId = accountSelect
                ? parseInt(accountSelect.value, 10)
                : null
            try {
                await this.dataService.settleGroupRecord(
                    recordId,
                    selectedAccountId
                )
                closeModal()
                if (parentModal) parentModal.remove()
                showToast('該筆明細已完成個別還款並產生結清紀錄', 'success')

                await this.refreshCurrentView()
                await this.showGroupDetailsModal(groupId)
            } catch (e) {
                console.error('Failed to settle group record:', e)
                customAlert('個別還款失敗，請稍後再試')
            } finally {
                confirmSettleBtn.disabled = false
            }
        })
    }
}
