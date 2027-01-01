// 群組列表頁
import { openAppSheet } from '../appSheet.js'
import { GroupManager } from '../groupManager.js'
import { computeGroupReport } from '../groupReport.js'
import {
    escapeHTML,
    formatCurrency,
    formatDate,
    roundMoney,
    showToast,
} from '../utils.js'

/** 新增或改名群組的面板；group 為 null 時是新增 */
export function openGroupNameSheet(app, group, onSaved) {
    const manager = new GroupManager(app.dataService, app)
    const { modal, close } = openAppSheet({
        id: 'group-name-modal',
        title: group ? '改名' : '新增群組',
        cancelId: 'cancel-group-modal-btn',
        confirmId: 'save-group-modal-btn',
        body: `
          <div class="ios-group app-sheet__fields">
            <label class="ios-row">
              <span>名稱</span>
              <input type="text" id="group-name-input" class="app-sheet__field" maxlength="50" placeholder="例如 花蓮旅行" autocomplete="off" value="${escapeHTML(group?.name || '')}">
            </label>
          </div>`,
    })
    const saveBtn = modal.querySelector('#save-group-modal-btn')
    saveBtn.addEventListener('click', async () => {
        const name = modal.querySelector('#group-name-input').value.trim()
        if (!name) return showToast('請輸入群組名稱', 'error')
        if (saveBtn.disabled) return
        saveBtn.disabled = true
        try {
            if (group) await manager.renameGroup(group.id, name)
            else await manager.createGroup(name)
            close()
            await onSaved()
        } catch (e) {
            console.error('儲存群組失敗:', e)
            showToast('儲存失敗，請稍後再試', 'error')
            saveBtn.disabled = false
        }
    })
}

export class GroupsPage {
    constructor(app) {
        this.app = app
    }

    async render() {
        const { dataService, appContainer } = this.app
        const [groups, records, debts] = await Promise.all([
            dataService.getAllGroupMeta(dataService.activeLedgerId),
            dataService.getRecords(),
            dataService.getDebts({ allLedgers: true }),
        ])
        const recordsByGroup = new Map()
        for (const r of records) {
            if (!r.groupId) continue
            if (!recordsByGroup.has(r.groupId)) recordsByGroup.set(r.groupId, [])
            recordsByGroup.get(r.groupId).push(r)
        }
        const sorted = [...groups].sort(
            (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
        )

        appContainer.innerHTML = `
          <div class="page active ios-grouped-page group-page p-4 pb-24 md:pb-8 max-w-3xl mx-auto">
            <div class="flex items-center justify-between mb-4">
              <a href="#settings" class="app-sheet__btn" aria-label="返回設定"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
              <h1 class="app-sheet__title">群組</h1>
              <button type="button" id="add-group-btn" class="app-sheet__btn app-sheet__btn--primary" aria-label="新增群組"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
            </div>
            <div id="groups-list-container" class="ios-group">
              ${
                  sorted.length
                      ? sorted
                            .map(group =>
                                this._row(
                                    group,
                                    computeGroupReport(
                                        recordsByGroup.get(group.id) || [],
                                        debts
                                    )
                                )
                            )
                            .join('')
                      : '<p class="group-page__empty">還沒有群組。<br>旅行、聚餐或合租可以建一個，看總共花了多少、誰還沒還。</p>'
              }
            </div>
          </div>`

        appContainer
            .querySelector('#add-group-btn')
            .addEventListener('click', () =>
                openGroupNameSheet(this.app, null, () => this.render())
            )
    }

    _row(group, report) {
        const net = roundMoney(report.receivable - report.payable)
        const status =
            net > 0
                ? `還沒收回 ${formatCurrency(net)}`
                : net < 0
                  ? `我還欠 ${formatCurrency(-net)}`
                  : group.settled
                    ? '已結清'
                    : '進行中'
        const sub = report.dateFrom
            ? `${formatDate(report.dateFrom, 'short')}–${formatDate(report.dateTo, 'short')} · ${report.recordCount} 筆`
            : '還沒有紀錄'
        return `
          <a href="#group?id=${encodeURIComponent(group.id)}" class="ios-row ios-settings-link" data-group-id="${escapeHTML(group.id)}">
            <span>
              <span class="debt-row__name truncate">${escapeHTML(group.name)}</span>
              <span class="debt-row__sub truncate">${sub}</span>
            </span>
            <span class="debt-row__right">
              <span class="ios-tabular">${formatCurrency(report.mySpend)}</span>
              <span class="debt-row__sub">${status}</span>
            </span>
            <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
          </a>`
    }
}
