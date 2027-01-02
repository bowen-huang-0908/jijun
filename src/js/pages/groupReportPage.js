// 單一群組報表（#group?id=...）
import { computeGroupReport } from '../groupReport.js'
import { GroupManager } from '../groupManager.js'
import { getCategoryById } from '../categories.js'
import { navigateTo } from '../navigation.js'
import {
    customConfirm,
    escapeHTML,
    formatCurrency,
    formatDate,
    roundMoney,
    showToast,
} from '../utils.js'
import { openGroupNameSheet } from './groupsPage.js'

export class GroupReportPage {
    constructor(app) {
        this.app = app
        this.groupId = null
        this.from = null // 從明細或收支分析的群組篩選進來
    }

    /** 沒帶 params 時重畫目前的群組（收付款後由 DebtManager 呼叫） */
    async render(params = null) {
        const { dataService, debtManager, appContainer } = this.app
        if (params) {
            this.groupId = params.get('id')
            this.from = params.get('from')
        }
        const group = await dataService.getGroupMeta(this.groupId)
        if (!group) {
            navigateTo('#groups')
            return
        }
        const [records, debts, contacts] = await Promise.all([
            dataService.getGroupRecords(group.id, group.ledgerId),
            dataService.getDebts({ allLedgers: true }),
            dataService.getContacts({ allLedgers: true }),
        ])
        const report = computeGroupReport(records, debts)
        const net = roundMoney(report.receivable - report.payable)
        const names = new Map(contacts.map(c => [c.id, c.name]))

        const back =
            {
                records: { href: '#records', label: '返回明細' },
                stats: {
                    href: `#stats?groupId=${encodeURIComponent(group.id)}`,
                    label: '返回收支分析',
                },
            }[this.from] || { href: '#groups', label: '返回群組' }
        const range = report.dateFrom
            ? [
                  report.dateFrom === report.dateTo
                      ? formatDate(report.dateFrom, 'short')
                      : `${formatDate(report.dateFrom, 'short')}–${formatDate(report.dateTo, 'short')}`,
                  `${report.recordCount} 筆`,
                  group.settled ? '已結清' : '',
              ]
                  .filter(Boolean)
                  .join(' · ')
            : '還沒有紀錄'
        const row = (title, amount, tone = '') =>
            `<div class="ios-row"><span>${title}</span><span class="group-page__value ios-tabular ${tone}">${formatCurrency(amount)}</span></div>`
        const action = (id, text, extra = '') =>
            `<button type="button" id="${id}" class="ios-row ios-settings-link"><span class="${extra}">${text}</span><i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i></button>`

        appContainer.innerHTML = `
          <div class="page active ios-grouped-page group-page p-4 pb-24 md:pb-8 max-w-3xl mx-auto">
            <div class="flex items-center justify-between mb-4">
              <a href="${back.href}" class="app-sheet__btn" aria-label="${back.label}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
              <h1 class="app-sheet__title truncate">${escapeHTML(group.name)}</h1>
              <span class="app-sheet__btn-spacer"></span>
            </div>

            <section class="debt-hero">
              <p class="debt-summary__label">${range}</p>
              <p class="debt-summary__label mt-4">我實際花</p>
              <p class="debt-hero__amount ios-tabular" id="group-my-spend">${formatCurrency(report.mySpend)}</p>
              ${report.days > 1 && report.mySpend > 0 ? `<p class="debt-summary__label">平均一天 ${formatCurrency(Math.round(report.mySpend / report.days))}</p>` : ''}
              ${net !== 0 ? `<button type="button" id="group-pay-btn" class="debt-primary-btn">${net > 0 ? '收款' : '還款'} ${formatCurrency(Math.abs(net))}</button>` : ''}
            </section>

            <h2 class="ios-section-header">金額</h2>
            <div class="ios-group">
              ${row('我付出去的', report.paidOut)}
              ${row('幫別人墊的', report.advanced)}
              ${report.income > 0 ? row('收入', report.income) : ''}
              ${row('還沒收回', report.receivable, report.receivable > 0 ? 'is-income' : '')}
              ${report.payable > 0 ? row('我還欠', report.payable, 'is-expense') : ''}
            </div>

            ${
                report.members.length
                    ? `<h2 class="ios-section-header">成員</h2>
            <div class="ios-group">${report.members.map(m => this._memberRow(m, names)).join('')}</div>`
                    : ''
            }
            ${
                report.byCategory.length
                    ? `<h2 class="ios-section-header">錢花在哪裡</h2>
            <div class="ios-group group-page__chart">${this._bars(
                this._categoryItems(report.byCategory)
            )}</div>`
                    : ''
            }
            ${
                report.byDate.length > 1
                    ? `<h2 class="ios-section-header">每天花多少</h2>
            <div class="ios-group group-page__chart">${this._bars(
                report.byDate.map(({ date, amount }) => ({
                    label: formatDate(date, 'short'),
                    amount,
                }))
            )}</div>`
                    : ''
            }

            <div class="ios-group mt-7">
              ${action('group-records-btn', '全部紀錄')}
              ${!group.settled && net === 0 && report.recordCount > 0 ? action('group-settle-btn', '標記為已結清') : ''}
              ${action('group-rename-btn', '改名')}
              ${action('group-delete-btn', '刪除群組', 'text-wabi-expense')}
            </div>
          </div>`

        const on = (id, handler) =>
            appContainer.querySelector(id)?.addEventListener('click', handler)
        on('#group-pay-btn', () => debtManager.showGroupPaymentModal(group.id))
        on('#group-settle-btn', () =>
            debtManager.showGroupPaymentModal(group.id)
        )
        on('#group-records-btn', () =>
            debtManager.showGroupDetailsModal(group.id)
        )
        on('#group-rename-btn', () =>
            openGroupNameSheet(this.app, group, () => this.render())
        )
        on('#group-delete-btn', async () => {
            if (
                !(await customConfirm(
                    `確定要刪除「${group.name}」嗎？裡面的紀錄會留著，只是不再屬於這個群組。`
                ))
            )
                return
            await new GroupManager(dataService, this.app).deleteGroup(group.id)
            showToast('已刪除群組', 'success')
            navigateTo('#groups')
        })
    }

    _categoryName(id) {
        return (
            this.app.categoryManager?.getCategoryById('expense', id)?.name ||
            getCategoryById('expense', id)?.name ||
            '未分類'
        )
    }

    /** 分類被刪除的紀錄合併成一列「未分類」 */
    _categoryItems(byCategory) {
        const totals = new Map()
        for (const { id, amount } of byCategory) {
            const label = this._categoryName(id)
            totals.set(label, roundMoney((totals.get(label) || 0) + amount))
        }
        return [...totals]
            .map(([label, amount]) => ({ label, amount }))
            .sort((a, b) => b.amount - a.amount)
    }

    _memberRow(member, names) {
        const net = roundMoney(member.receivableLeft - member.payableLeft)
        const status =
            net > 0
                ? `欠我 ${formatCurrency(net)}`
                : net < 0
                  ? `我欠 ${formatCurrency(-net)}`
                  : '已結清'
        const tone = net > 0 ? 'is-income' : net < 0 ? 'is-expense' : ''
        return `<div class="ios-row"><span class="truncate">${escapeHTML(names.get(member.contactId) || '未知聯絡人')}</span><span class="group-page__value ios-tabular ${tone}">${status}</span></div>`
    }

    _bars(items) {
        const max = Math.max(...items.map(i => i.amount))
        return items
            .map(
                ({ label, amount }) => `
              <div class="group-bar">
                <div class="group-bar__head"><span class="truncate">${escapeHTML(label)}</span><span class="ios-tabular">${formatCurrency(amount)}</span></div>
                <span class="group-bar__track"><span style="width: ${((amount / max) * 100).toFixed(1)}%"></span></span>
              </div>`
            )
            .join('')
    }
}
