import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('chart.js', () => ({
    Chart: Object.assign(
        vi.fn(function () {
            this.destroy = vi.fn()
        }),
        { register: vi.fn() }
    ),
    registerables: [],
}))
vi.mock('chartjs-adapter-date-fns', () => ({}))

import DataService from '../../src/js/dataService.js'
import { RecordsPage } from '../../src/js/pages/recordsPage.js'
import { StatisticsManager } from '../../src/js/statistics.js'
import { switchGroup } from '../../src/js/groupFilter.js'

const wait = (ms = 30) => new Promise(r => setTimeout(r, ms))
const categoryManager = {
    getCategoryById: () => ({ name: '飲食', icon: 'fas fa-utensils', color: 'bg-red-400' }),
    getAllCategories: () => [],
}

describe('群組篩選', () => {
    let ds
    beforeEach(async () => {
        for (const list of Object.values(globalThis.indexedDB?._storeData || {}))
            list.length = 0
        sessionStorage.clear()
        document.body.innerHTML = '<div id="app-container"></div>'
        ds = new DataService()
        ds.db = await globalThis.idb.openDB()
        ds.activeLedgerId = 1
        await ds.saveGroupMeta({ id: 'g1', name: '花蓮', ledgerId: 1 })
        const add = (amount, date, groupId) =>
            ds.addRecord({
                type: 'expense',
                category: 'food',
                amount,
                date,
                description: `項目${amount}`,
                ledgerId: 1,
                ...(groupId ? { groupId, groupStatus: 'project' } : {}),
            })
        await add(100, '2024-02-01', 'g1')
        await add(200, '2024-03-02', 'g1')
        await add(50, '2024-02-10')
    })

    const openRecords = async () => {
        const app = {
            appContainer: document.getElementById('app-container'),
            dataService: ds,
            categoryManager,
        }
        const page = new RecordsPage(app)
        await page.render()
        await wait()
        return page._recordsListManager
    }
    const pick = async id => {
        document.querySelector('#records-group-filter-btn').click()
        document
            .querySelector(`#group-filter-modal [data-group-id="${id}"]`)
            .click()
        await wait()
        document.querySelector('#group-filter-modal')?.remove()
    }

    it('統計只算該群組，或排除群組', async () => {
        const total = async g =>
            (await ds.getStatistics('2024-01-01', '2024-12-31', null, true, null, g)).totalExpense
        expect(await total(null)).toBe(350)
        expect(await total('g1')).toBe(300)
        expect(await total('none')).toBe(50)
    })

    it('明細選群組後看整段日期，取消後回到原本期間', async () => {
        const manager = await openRecords()
        const before = { ...manager.filters }
        await pick('g1')
        expect(document.querySelector('#total-expense').textContent).toBe('$300')
        expect(document.querySelector('#records-group-filter-btn').textContent).toContain('花蓮')
        expect(document.querySelector('#records-list-container').textContent).toContain('項目200')
        expect(document.querySelector('.group-block')).toBeNull()
        expect(manager.filters.customStartDate).toBe('2024-02-01')
        expect(manager.filters.customEndDate).toBe('2024-03-02')
        // 自動帶入的日期不會被記成「上次的期間」
        await manager._saveLastPeriodState()
        expect((await ds.getSetting('lastRecordsPeriodState')).value.period).toBe(before.period)
        const link = () => document.querySelector('#records-group-report a')
        expect(link().getAttribute('href')).toBe('#group?id=g1&from=records')
        await pick('none')
        expect(link()).toBeNull()
        await pick('')
        expect(manager.filters.period).toBe(before.period)
        expect(manager.filters.customStartDate).toBe(before.customStartDate)
        expect(manager.filters.groupId).toBeNull()
    })

    it('搜尋群組名稱不會繞過「不含群組」', async () => {
        const manager = await openRecords()
        Object.assign(manager.filters, {
            period: 'custom',
            customStartDate: '2024-01-01',
            customEndDate: '2024-12-31',
            groupId: 'none',
            searchQuery: '花蓮',
        })
        await manager.loadAndRenderRecords()
        expect(document.querySelector('#record-count').textContent).toBe('0')
        manager.filters.searchQuery = ''
        await manager.loadAndRenderRecords()
        expect(document.querySelector('#total-expense').textContent).toBe('$50')
    })

    it('篩選中的群組被刪除後，再進明細會取消篩選', async () => {
        const manager = await openRecords()
        await pick('g1')
        manager.destroy()
        await ds.saveGroupMeta({ id: 'g2', name: '台南', ledgerId: 1 })
        await ds.deleteGroupMeta('g1')
        const next = await openRecords()
        expect(next.filters.groupId).toBeNull()
        expect(next.filters.period).toBe('month')
    })

    it('使用者改過日期後切換群組，不會被蓋回舊期間', async () => {
        const filters = { period: 'month', customStartDate: 'a', customEndDate: 'b', groupId: null, groupPeriod: null }
        await switchGroup(ds, filters, 'g1')
        filters.period = 'year'
        await switchGroup(ds, filters, null)
        expect(filters.period).toBe('year')
    })

    it('收支分析可選群組；沒有群組時不顯示', async () => {
        const sm = new StatisticsManager(ds, categoryManager)
        const host = document.getElementById('app-container')
        sm.renderTrendChart = sm.renderExpenseDonutChart = sm.renderIncomeDonutChart = vi.fn()
        await sm.renderStatisticsPage(host)
        const select = host.querySelector('#stats-group-filter')
        select.value = 'g1'
        select.dispatchEvent(new Event('change'))
        await wait()
        expect(host.querySelector('#stats-total-expense').textContent).toBe('$300')
        expect(host.querySelector('#stats-filter-note').textContent).toContain('2024/02/01–2024/03/02')
        const link = () => host.querySelector('.group-report-link')
        expect(link().getAttribute('href')).toBe('#group?id=g1&from=stats')
        // 重新進入時保留群組選擇
        await sm.renderStatisticsPage(host)
        expect(host.querySelector('#stats-group-filter').value).toBe('g1')
        expect(host.querySelectorAll('.group-report-link').length).toBe(1)
        await ds.deleteGroupMeta('g1')
        await sm.renderStatisticsPage(host)
        expect(host.querySelector('#stats-group-filter')).toBeNull()
    })
})
