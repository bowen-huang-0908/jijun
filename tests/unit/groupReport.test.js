import { describe, it, expect, beforeEach, vi } from 'vitest'
import DataService from '../../src/js/dataService.js'
import { computeGroupReport } from '../../src/js/groupReport.js'
import { GroupReportPage } from '../../src/js/pages/groupReportPage.js'

describe('群組報表與結清', () => {
    let ds, contactId
    const expense = (amount, extra = {}) =>
        ds.addRecord({
            type: 'expense',
            category: 'food',
            amount,
            date: '2026-06-10',
            groupId: 'g1',
            groupStatus: 'project',
            ledgerId: 1,
            ...extra,
        })
    const withDebt = async (type, amount, debtAmount, extra = {}) => {
        const recordId = await expense(amount, { groupStatus: 'active', ...extra })
        const debtId = await ds.addDebt({
            type,
            contactId,
            amount: debtAmount,
            date: '2026-06-10',
            recordId,
            ledgerId: 1,
        })
        await ds.updateRecord(recordId, { debtId })
        return { recordId, debtId }
    }
    const report = async () =>
        computeGroupReport(await ds.getGroupRecords('g1'), await ds.getDebts())
    const june = async () =>
        (await ds.getStatistics('2026-06-01', '2026-06-30')).totalExpense

    beforeEach(async () => {
        for (const list of Object.values(globalThis.indexedDB?._storeData || {}))
            list.length = 0
        ds = new DataService()
        ds.db = await globalThis.idb.openDB()
        ds.activeLedgerId = 1
        contactId = await ds.addContact({ name: '小明' })
        await ds.saveGroupMeta({ id: 'g1', name: '旅行', ledgerId: 1 })
    })

    it('分開自己花的、幫別人墊的與別人先付的', async () => {
        await expense(1000)
        await withDebt('receivable', 900, 600)
        await withDebt('payable', 250, 250, { date: '2026-06-11', category: 'transport' })
        const r = await report()
        expect(r).toMatchObject({
            mySpend: 1550,
            paidOut: 1900,
            advanced: 600,
            receivable: 600,
            payable: 250,
            days: 2,
            recordCount: 3,
        })
        expect(r.byCategory).toEqual([
            { id: 'food', amount: 1300 },
            { id: 'transport', amount: 250 },
        ])
        expect(r.members).toHaveLength(1)
    })

    it('結清後，自己的消費仍留在統計與報表', async () => {
        await expense(1000)
        await withDebt('receivable', 600, 600)
        expect(await june()).toBe(1600)
        await ds.settleGroup('g1', null, null, '2026-06-20')
        expect((await ds.getGroupMeta('g1')).settled).toBe(true)
        expect(await june()).toBe(1000)
        expect(await report()).toMatchObject({ mySpend: 1000, receivable: 0, advanced: 600 })
    })

    it('結清後編輯自己的消費，群組仍是已結清', async () => {
        const id = await expense(1000)
        await withDebt('receivable', 600, 600)
        await ds.settleGroup('g1', null, null, '2026-06-20')
        await ds.updateRecord(id, { amount: 800 })
        expect((await ds.getGroupMeta('g1')).settled).toBe(true)
        expect(await june()).toBe(800)
    })

    it('一次性修正舊版誤標的個人消費，不動有欠款的紀錄', async () => {
        const mine = await expense(1000, { groupStatus: 'settled' })
        const { recordId } = await withDebt('receivable', 600, 600)
        await ds.settleGroup('g1', null, null, '2026-06-20')
        expect(await ds.restoreSettledProjectRecords()).toBe(1)
        expect((await ds.getRecord(mine)).groupStatus).toBe('project')
        expect((await ds.getRecord(recordId)).groupStatus).toBe('settled')
        expect(await ds.restoreSettledProjectRecords()).toBe(0)
    })

    it('只清掉欠款已刪除的收款紀錄；共用帳本與正常紀錄保留', async () => {
        const kept = await withDebt('receivable', 600, 600)
        await ds.settleDebt(kept.debtId)
        const gone = await withDebt('receivable', 200, 200)
        await ds.settleDebt(gone.debtId)
        await ds.deleteDebt(gone.debtId)
        const shared = await ds.addLedger({ name: '共用', type: 'shared' })
        const payment = { type: 'income', category: 'debt_collection', amount: 5, date: '2026-06-10' }
        await ds.addRecord({ ...payment, debtId: 9999, ledgerId: shared })
        await ds.addRecord({ ...payment, ledgerId: 1 })
        expect(await ds.removeOrphanedDebtPayments()).toBe(1)
        const left = (await ds.getRecords({ allLedgers: true })).filter(
            r => r.category === 'debt_collection'
        )
        expect(left.map(r => r.amount).sort((a, b) => a - b)).toEqual([5, 5, 600])
        expect(await ds.removeOrphanedDebtPayments()).toBe(0)
    })

    it('收款紀錄標題：沒有備註不留「 - 」，分類代號換成名稱', async () => {
        for (const description of ['', 'food', '晚餐']) {
            const id = await ds.addDebt({ type: 'receivable', contactId, amount: 10, date: '2026-06-10', description, ledgerId: 1 })
            await ds.settleDebt(id)
        }
        const titles = (await ds.getRecords()).map(r => r.description).sort()
        expect(titles).toEqual(['收回欠款：小明', '收回欠款：小明 - 晚餐', '收回欠款：小明 - 飲食'])
    })

    it('頁面顯示金額並可收款', async () => {
        document.body.innerHTML = '<div id="app-container"></div>'
        await expense(1000)
        await withDebt('receivable', 600, 600)
        const app = {
            appContainer: document.getElementById('app-container'),
            dataService: ds,
            debtManager: { showGroupPaymentModal: vi.fn(), showGroupDetailsModal: vi.fn() },
        }
        await new GroupReportPage(app).render(new URLSearchParams('id=g1'))
        expect(document.querySelector('#group-my-spend').textContent).toBe('$1,000')
        expect(app.appContainer.textContent).toContain('欠我 $600')
        document.querySelector('#group-pay-btn').click()
        expect(app.debtManager.showGroupPaymentModal).toHaveBeenCalledWith('g1')
    })
})
