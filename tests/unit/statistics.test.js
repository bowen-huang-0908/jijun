import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StatisticsManager } from '../../src/js/statistics.js'
import { computeNetCashflowBalance } from '../../src/js/dataService.js'
import { getDateRange } from '../../src/js/utils.js'
import { createDateRangeModal } from '../../src/js/datePickerModal.js'

vi.mock('../../src/js/datePickerModal.js', () => ({
    createDateRangeModal: vi.fn(() => {
        const modal = document.createElement('div')
        modal.id = 'date-range-modal'
        return modal
    }),
}))

const EMPTY_STATS = {
    totalIncome: 0,
    totalExpense: 0,
    expenseByCategory: {},
    incomeByCategory: {},
    dailyTotals: {},
    records: [],
}

/** 用真正的頁面骨架建立 StatisticsManager，但先不載入資料 */
async function createTestHarness(onViewChange) {
    const container = document.createElement('div')
    const dataService = {
        getSetting: vi.fn().mockResolvedValue(null),
        getAccounts: vi.fn().mockResolvedValue([]),
        getStatistics: vi.fn().mockResolvedValue(EMPTY_STATS),
        getRecords: vi.fn().mockResolvedValue([]),
    }
    const categoryManager = {
        getCategoryById: vi.fn((type, id) => ({
            name: `分類${id}`,
            icon: 'fa-solid fa-tag',
            color: '#000000',
        })),
    }
    const sm = new StatisticsManager(dataService, categoryManager, onViewChange)
    const load = vi.spyOn(sm, 'loadStatisticsData').mockResolvedValue()
    await sm.renderStatisticsPage(container)
    load.mockRestore()
    return { sm, container, dataService, categoryManager }
}

const show = (sm, stats, range = { startDate: '2026-06-01', endDate: '2026-06-30' }) => {
    sm.stats = { ...EMPTY_STATS, ...stats }
    sm.range = range
    sm.renderDetails()
}

// ==================== 建構與 filters 預設值 ====================

describe('StatisticsManager constructor', () => {
    it('正確初始化 filters 預設值', () => {
        const mockDS = {
            getSetting: vi.fn().mockResolvedValue(null),
            getAccounts: vi.fn().mockResolvedValue([]),
        }
        const mockCM = {
            getCategoryById: vi.fn().mockReturnValue(null),
        }
        const sm = new StatisticsManager(mockDS, mockCM)

        expect(sm.filters).toEqual({
            period: 'month',
            customStartDate: null,
            customEndDate: null,
            selectedAccountId: null,
            selectedContactId: null,
            groupId: null,
            groupPeriod: null
        })
    })

    it('dataService 和 categoryManager 正確保存', () => {
        const mockDS = { getSetting: vi.fn(), getAccounts: vi.fn() }
        const mockCM = { getCategoryById: vi.fn() }
        const sm = new StatisticsManager(mockDS, mockCM)
        expect(sm.dataService).toBe(mockDS)
        expect(sm.categoryManager).toBe(mockCM)
    })

    it('container 初始為 null', () => {
        const mockDS = { getSetting: vi.fn(), getAccounts: vi.fn() }
        const sm = new StatisticsManager(mockDS, { getCategoryById: vi.fn() })
        expect(sm.container).toBeNull()
    })

    it('advancedModeEnabled 初始為 false', () => {
        const mockDS = { getSetting: vi.fn(), getAccounts: vi.fn() }
        const sm = new StatisticsManager(mockDS, { getCategoryById: vi.fn() })
        expect(sm.advancedModeEnabled).toBe(false)
    })

    it('accounts 初始為空陣列', () => {
        const mockDS = { getSetting: vi.fn(), getAccounts: vi.fn() }
        const sm = new StatisticsManager(mockDS, { getCategoryById: vi.fn() })
        expect(sm.accounts).toEqual([])
    })
})

// ==================== 最高金額 ====================

describe('StatisticsManager.renderTopRecords', () => {
    let sm, container, categoryManager
    const list = () => container.querySelector('#stats-top-list')
    const record = extra => ({
        type: 'expense',
        amount: 100,
        category: 'food',
        date: '2026-06-01',
        description: null,
        ...extra,
    })

    beforeEach(async () => {
        ;({ sm, container, categoryManager } = await createTestHarness())
    })

    it('只取前 5 筆、由大到小，並依類型過濾', () => {
        const records = Array.from({ length: 7 }, (_, i) =>
            record({ id: i, amount: (i + 1) * 100 })
        )
        sm.renderTopRecords([...records, record({ type: 'income', amount: 9999 })])
        const rows = [...list().children]
        expect(rows).toHaveLength(5)
        expect(rows[0].textContent).toContain('$700')
        expect(rows[4].textContent).toContain('$300')
        expect(rows[0].getAttribute('href')).toBe('#add?id=6')
    })

    it('有備註顯示備註，沒有就顯示分類；轉帳不能點', () => {
        sm.renderTopRecords([
            record({ id: 1, description: '捷運票' }),
            record({ id: 2, category: 'transfer' }),
        ])
        expect(list().textContent).toContain('捷運票')
        expect(list().children[1].tagName).toBe('DIV')
    })

    it('未知分類顯示原始 id（others 顯示「其他」）並用問號圖示', () => {
        categoryManager.getCategoryById.mockReturnValue(null)
        sm.renderTopRecords([
            record({ category: 'some_custom' }),
            record({ category: 'others' }),
        ])
        expect(list().innerHTML).toContain('some_custom')
        expect(list().innerHTML).toContain('其他')
        expect(list().innerHTML).toContain('fa-solid fa-question')
    })

    it('備註含 script 標籤時會跳脫', () => {
        sm.renderTopRecords([record({ description: '<script>alert(1)</script>' })])
        expect(list().innerHTML).not.toContain('<script>')
        expect(list().innerHTML).toContain('&lt;script&gt;')
    })
})

// ==================== updateSummaryCards ====================

describe('StatisticsManager.updateSummaryCards', () => {
    let sm, container

    beforeEach(async () => {
        const h = await createTestHarness()
        sm = h.sm
        container = h.container
    })

    afterEach(() => sm.destroy())

    it('三張卡片金額正確顯示', () => {
        sm.updateSummaryCards({ totalIncome: 3000, totalExpense: 1200 })
        expect(container.querySelector('#stats-total-income').textContent).toBe(
            '$3,000'
        )
        expect(
            container.querySelector('#stats-total-expense').textContent
        ).toBe('$1,200')
        expect(
            container.querySelector('#stats-net-balance').textContent
        ).toBe('$1,800')
    })

    it('結餘大於等於 0 時套用 text-wabi-income 樣式', () => {
        sm.updateSummaryCards({ totalIncome: 3000, totalExpense: 1200 })
        expect(
            container.querySelector('#stats-net-balance').className
        ).toContain('text-wabi-income')
    })

    it('結餘為負數時套用 text-wabi-expense 樣式', () => {
        sm.updateSummaryCards({ totalIncome: 500, totalExpense: 700 })
        expect(
            container.querySelector('#stats-net-balance').className
        ).toContain('text-wabi-expense')
        expect(
            container.querySelector('#stats-net-balance').textContent
        ).toContain('200')
    })
})

// ==================== 支出／收入切換 ====================

describe('StatisticsManager.renderDetails', () => {
    const hidden = (container, id) =>
        container.querySelector(id).classList.contains('hidden')

    it('切到收入時趨勢、分類、最高金額一起換；沒有紀錄時只顯示一句說明', async () => {
        const { sm, container } = await createTestHarness()
        show(sm, {
            totalExpense: 1000,
            expenseByCategory: { food: 800, traffic: 200 },
            dailyTotals: { '2026-06-03': { income: 0, expense: 1000 } },
            records: [],
        })
        expect(hidden(container, '#stats-empty')).toBe(true)
        expect(container.querySelector('#stats-trend-title').textContent).toBe('每日支出')
        expect(container.querySelector('#stats-categories').textContent).toContain('80%')
        expect(container.querySelector('#stats-trend').textContent).toContain('6月3日')

        container.querySelector('[data-stats-type="income"]').click()
        expect(hidden(container, '#stats-details')).toBe(true)
        expect(container.querySelector('#stats-empty').textContent).toBe('這段期間沒有收入紀錄')
    })

    it('分類超過 6 個先收起，點「顯示全部」展開', async () => {
        const { sm, container } = await createTestHarness()
        const expenseByCategory = Object.fromEntries(
            Array.from({ length: 8 }, (_, i) => [`c${i}`, 100 - i])
        )
        show(sm, { totalExpense: 772, expenseByCategory })
        const rows = () => container.querySelectorAll('#stats-categories .ios-row-icon').length
        expect(rows()).toBe(5)
        container.querySelector('.stats-more').click()
        expect(rows()).toBe(8)
        expect(container.querySelector('.stats-more')).toBeNull()
    })
})

// ==================== 期間切換 ====================

describe('StatisticsManager 期間切換', () => {
    afterEach(() => vi.useRealTimers())

    async function at(date) {
        vi.useFakeTimers({ now: date, toFake: ['Date'] })
        const views = []
        const h = await createTestHarness(view => views.push(view))
        h.dataService.getStatistics.mockImplementation(async start => ({
            ...EMPTY_STATS,
            totalExpense: { '2027-01-01': 300, '2026-12-01': 3100, '2026-11-01': 1000 }[start] || 0,
        }))
        await h.sm.loadStatisticsData()
        return { ...h, views, text: id => h.container.querySelector(id).textContent }
    }
    const flush = () => new Promise(r => setTimeout(r, 0))

    it('往前一個月會跨年，更新平均與比較，花費步調只在本月顯示', async () => {
        const { container, views, text } = await at(new Date(2027, 0, 2))
        expect(text('#stats-period-label')).toBe('2027 年 1 月')
        expect(text('#stats-average')).toBe('平均每天 $150')
        expect(text('#stats-compare')).toBe('')
        expect(container.querySelector('#stats-next').disabled).toBe(true)
        expect(views.at(-1)).toMatchObject({ showPace: true, calendarMonth: '2027-01' })

        container.querySelector('#stats-prev').click()
        await flush()
        expect(text('#stats-period-label')).toBe('2026 年 12 月')
        expect(text('#stats-average')).toBe('平均每天 $100')
        expect(text('#stats-compare')).toBe('比前一個月多 $2,100')
        expect(views.at(-1)).toMatchObject({ showPace: false, calendarMonth: '2026-12' })

        // 換成「年」會回到本期，並改顯示年度熱力圖
        container.querySelector('[data-period="year"]').click()
        await flush()
        expect(text('#stats-period-label')).toBe('2027 年')
        expect(views.at(-1).calendarMonth).toBeNull()
        expect(container.querySelectorAll('#stats-heatmap [data-date]')).toHaveLength(365)
    })

    it('可直接指定月份，格式不對就忽略', async () => {
        const { sm, text } = await at(new Date(2027, 0, 2))
        sm.setMonth('2026-13')
        expect(sm.periodOffset).toBe(0)
        sm.setMonth('2026-11')
        await sm.loadStatisticsData()
        expect(text('#stats-period-label')).toBe('2026 年 11 月')
    })

    it('快速連按時只畫最後一次選的期間', async () => {
        const { sm, container, dataService, text } = await at(new Date(2027, 0, 2))
        const waiting = []
        dataService.getStatistics.mockImplementation(
            start => new Promise(resolve => waiting.push(() => resolve({ ...EMPTY_STATS, totalExpense: start === '2026-12-01' ? 1 : 2 })))
        )
        container.querySelector('#stats-prev').click()
        container.querySelector('#stats-prev').click()
        waiting[1]()
        waiting[0]()
        await flush()
        expect(sm.periodOffset).toBe(-2)
        expect(text('#stats-total-expense')).toBe('$2')
    })
})

// ==================== updatePeriodButtons ====================

describe('StatisticsManager.updatePeriodButtons', () => {
    let sm, container

    beforeEach(async () => {
        const h = await createTestHarness()
        sm = h.sm
        container = h.container
    })

    afterEach(() => sm.destroy())

    it('period 為 month 時僅 month 按鈕有 active 樣式', () => {
        sm.filters.period = 'month'
        sm.updatePeriodButtons()
        const monthBtn = container.querySelector(
            '.period-btn[data-period="month"]'
        )
        const others = [
            container.querySelector('.period-btn[data-period="week"]'),
            container.querySelector('.period-btn[data-period="year"]'),
            container.querySelector('.period-btn[data-period="custom"]'),
        ]
        expect(monthBtn.classList.contains('bg-wabi-surface')).toBe(true)
        expect(monthBtn.classList.contains('text-wabi-primary')).toBe(true)
        expect(monthBtn.classList.contains('shadow-sm')).toBe(true)
        for (const btn of others) {
            expect(btn.classList.contains('bg-wabi-surface')).toBe(false)
            expect(btn.classList.contains('text-wabi-primary')).toBe(false)
            expect(btn.classList.contains('shadow-sm')).toBe(false)
            expect(btn.classList.contains('text-wabi-text-secondary')).toBe(true)
        }
    })

    it('period 為 week 時樣式切換到 week 按鈕', () => {
        sm.filters.period = 'week'
        sm.updatePeriodButtons()
        expect(
            container
                .querySelector('.period-btn[data-period="week"]')
                .classList.contains('text-wabi-primary')
        ).toBe(true)
        expect(
            container
                .querySelector('.period-btn[data-period="month"]')
                .classList.contains('text-wabi-text-secondary')
        ).toBe(true)
    })
})

// ==================== loadStatisticsData ====================

describe('StatisticsManager.loadStatisticsData', () => {
    let sm, container, dataService

    const stats = {
        totalIncome: 1000,
        totalExpense: 400,
        expenseByCategory: {},
        incomeByCategory: {},
        dailyTotals: {},
        records: [],
    }

    beforeEach(async () => {
        const h = await createTestHarness()
        sm = h.sm
        container = h.container
        dataService = h.dataService
    })

    afterEach(() => sm.destroy())

    it('非進階模式時帳戶餘額卡片維持 hidden', async () => {
        dataService.getStatistics.mockResolvedValue(stats)
        sm.filters.period = 'week'
        await sm.loadStatisticsData()
        expect(
            container
                .querySelector('#stats-account-balance-card')
                .classList.contains('hidden')
        ).toBe(true)
    })

    it('進階模式選擇特定帳戶時顯示帳戶餘額（含 transfer 一併計算）', async () => {
        dataService.getStatistics.mockResolvedValue(stats)
        sm.advancedModeEnabled = true
        sm.accounts = [{ id: 1, name: '錢包', balance: 1000 }]
        sm.filters.selectedAccountId = 1
        dataService.getRecords.mockResolvedValue([
            { type: 'income', amount: 500, category: 'salary' },
            { type: 'expense', amount: 200, category: 'food' },
            { type: 'income', amount: 100, category: 'transfer' },
        ])
        await sm.loadStatisticsData()
        const card = container.querySelector('#stats-account-balance-card')
        expect(card.classList.contains('hidden')).toBe(false)
        expect(
            container.querySelector('#stats-account-balance').textContent
        ).toContain('1,400')
        // 選擇單一帳戶時 offsetTransfers 傳入 false
        const call = dataService.getStatistics.mock.calls.at(-1)
        expect(call[3]).toBe(false)
    })

    it('進階模式但選擇「所有帳戶」時卡片維持 hidden', async () => {
        dataService.getStatistics.mockResolvedValue(stats)
        sm.advancedModeEnabled = true
        sm.accounts = [{ id: 1, name: '錢包', balance: 1000 }]
        sm.filters.selectedAccountId = null
        await sm.loadStatisticsData()
        expect(
            container
                .querySelector('#stats-account-balance-card')
                .classList.contains('hidden')
        ).toBe(true)
    })

    it('period 為 week 時 getStatistics 收到對應日期範圍', async () => {
        dataService.getStatistics.mockResolvedValue(stats)
        sm.filters.period = 'week'
        await sm.loadStatisticsData()
        const expected = getDateRange('week')
        expect(dataService.getStatistics).toHaveBeenCalledWith(
            expected.startDate,
            expected.endDate,
            null,
            true,
            null,
            null
        )
    })

    it('period 為 custom 且有自訂日期時使用自訂範圍', async () => {
        dataService.getStatistics.mockResolvedValue(stats)
        sm.filters.period = 'custom'
        sm.filters.customStartDate = '2026-06-01'
        sm.filters.customEndDate = '2026-06-15'
        await sm.loadStatisticsData()
        expect(dataService.getStatistics).toHaveBeenCalledWith(
            '2026-06-01',
            '2026-06-15',
            null,
            true,
            null,
            null
        )
    })
})

// ==================== showDateRangeModal ====================

describe('StatisticsManager.showDateRangeModal', () => {
    let sm, container

    beforeEach(async () => {
        const h = await createTestHarness()
        sm = h.sm
        container = h.container
    })

    afterEach(() => sm.destroy())

    it('將 createDateRangeModal 回傳的 modal 加入 modalsContainer', () => {
        sm.showDateRangeModal()
        const modals = container.querySelector('#stats-modals-container')
        expect(modals.children.length).toBe(1)
        expect(createDateRangeModal).toHaveBeenCalled()
    })

    it('以目前自訂日期作為 modal 初始值', () => {
        sm.filters.customStartDate = '2026-06-01'
        sm.filters.customEndDate = '2026-06-15'
        sm.showDateRangeModal()
        const options = vi.mocked(createDateRangeModal).mock.calls[0][0]
        expect(options.initialStartDate).toBe('2026-06-01')
        expect(options.initialEndDate).toBe('2026-06-15')
    })

    it('onApply 將 filters 更新為 custom 期間', () => {
        sm.showDateRangeModal()
        const options = vi.mocked(createDateRangeModal).mock.calls[0][0]
        options.onApply('2026-01-01', '2026-01-31')
        expect(sm.filters.period).toBe('custom')
        expect(sm.filters.customStartDate).toBe('2026-01-01')
        expect(sm.filters.customEndDate).toBe('2026-01-31')
    })
})

// ==================== 對象（聯絡人）篩選 UI (#MOZE-TGT) ====================

describe('StatisticsManager — 對象（聯絡人）篩選 UI (#MOZE-TGT)', () => {
    function createContactHarness({
        debtEnabled = true,
        contacts = [
            { id: 1, name: '小明' },
            { id: 2, name: '小美' },
        ],
        contactsFails = false,
    } = {}) {
        const container = document.createElement('div')
        document.body.appendChild(container)
        const dataService = {
            getSetting: vi.fn(async key => {
                if (key === 'debtManagementEnabled' && debtEnabled) {
                    return { value: true }
                }
                return null
            }),
            getAccounts: vi.fn(async () => []),
            getContacts: contactsFails
                ? vi.fn(async () => {
                      throw new Error('boom')
                  })
                : vi.fn(async () => contacts),
            getStatistics: vi.fn(async () => ({
                totalIncome: 0,
                totalExpense: 0,
                expenseByCategory: {},
                incomeByCategory: {},
                dailyTotals: {},
                records: [],
            })),
            getRecords: vi.fn(async () => []),
        }
        const categoryManager = {
            getCategoryById: vi.fn(() => ({
                name: '分類',
                icon: 'fa-solid fa-tag',
                color: '#000000',
            })),
        }
        const sm = new StatisticsManager(dataService, categoryManager)
        return { sm, container, dataService }
    }

    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('欠款開啟且有聯絡人 → 渲染對象 select 與選項', async () => {
        const { sm, container } = createContactHarness()
        await sm.renderStatisticsPage(container)
        const select = container.querySelector('#stats-contact-filter')
        expect(select).not.toBeNull()
        const options = select.querySelectorAll('option')
        expect(options).toHaveLength(3) // all + 2 人
        expect(options[0].value).toBe('all')
        expect(options[0].textContent).toContain('所有對象')
        expect(options[1].textContent).toContain('小明')
    })

    it('聯絡人名稱含 script 標籤 → 被 escapeHTML 防禦', async () => {
        const { sm, container } = createContactHarness({
            contacts: [{ id: 1, name: '<script>alert(1)</script>' }],
        })
        await sm.renderStatisticsPage(container)
        const select = container.querySelector('#stats-contact-filter')
        expect(select).not.toBeNull()
        expect(container.innerHTML).not.toContain('<script>alert(1)</script>')
        expect(select.options[1].textContent).toContain('<script>')
    })

    it('欠款功能關閉 → 對象 select 不存在', async () => {
        const { sm, container } = createContactHarness({ debtEnabled: false })
        await sm.renderStatisticsPage(container)
        expect(
            container.querySelector('#stats-contact-filter')
        ).toBeNull()
    })

    it('欠款開啟但無聯絡人 → 對象 select 不存在', async () => {
        const { sm, container } = createContactHarness({ contacts: [] })
        await sm.renderStatisticsPage(container)
        expect(
            container.querySelector('#stats-contact-filter')
        ).toBeNull()
    })

    it('getContacts 拋錯 → 降級不崩潰且無 select', async () => {
        const { sm, container } = createContactHarness({
            contactsFails: true,
        })
        await expect(
            sm.renderStatisticsPage(container)
        ).resolves.not.toThrow()
        expect(
            container.querySelector('#stats-contact-filter')
        ).toBeNull()
    })

    it('幽靈篩選重置：已選聯絡人被刪除時重置為 null', async () => {
        const { sm } = createContactHarness()
        sm.filters.selectedContactId = 99 // 聯絡人列表無 99
        await sm.renderStatisticsPage(document.createElement('div'))
        expect(sm.filters.selectedContactId).toBeNull()
    })

    it('DOM 重建後還原選定值且 change 更新 filters 並重算', async () => {
        const { sm, container } = createContactHarness()
        sm.filters.selectedContactId = 2
        await sm.renderStatisticsPage(container)
        const select = container.querySelector('#stats-contact-filter')
        expect(select.value).toBe('2')
        const loadSpy = vi
            .spyOn(sm, 'loadStatisticsData')
            .mockResolvedValue(undefined)
        select.value = '1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        expect(sm.filters.selectedContactId).toBe(1)
        expect(loadSpy).toHaveBeenCalled()
        loadSpy.mockRestore()
    })

    it('selectedContactId 傳入 getStatistics 第 5 參數', async () => {
        const { sm, dataService } = createContactHarness()
        await sm.renderStatisticsPage(document.createElement('div'))
        sm.filters.selectedContactId = 5
        await sm.loadStatisticsData()
        const call = dataService.getStatistics.mock.calls.at(-1)
        expect(call[4]).toBe(5)
    })
})

// ==================== #BAL-DRY 帳戶餘額單一真相源 ====================

describe('#BAL-DRY — computeNetCashflowBalance 與統計頁帳戶餘額一致性', () => {
    it('computeNetCashflowBalance 正確累計初始餘額、收支與轉帳，且排除 payable 欠款原始紀錄', () => {
        const records = [
            { id: 1, type: 'income', amount: 5000, category: 'salary' },
            { id: 2, type: 'expense', amount: 1200, category: 'food' },
            { id: 3, type: 'income', amount: 300, category: 'transfer' },
            // payable 欠款（別人先墊、我尚未付現金）→ 不可扣減我帳戶現金餘額
            { id: 4, type: 'expense', amount: 800, category: 'food', debtId: 10 },
            // receivable 代墊（我先掏腰包墊付）→ 必須計入我帳戶實際流出
            { id: 5, type: 'expense', amount: 400, category: 'food', debtId: 11 },
            // 還款平帳紀錄（實際掏錢還款）→ 必須計入
            { id: 6, type: 'expense', amount: 800, category: 'debt_repayment', debtId: 10 },
        ]
        const debts = [
            { id: 10, type: 'payable', amount: 800, recordId: 4 },
            { id: 11, type: 'receivable', amount: 400, recordId: 5 },
        ]
        // 1000 + 5000 - 1200 + 300 - 0(payable raw) - 400(receivable) - 800(repayment) = 3900
        expect(computeNetCashflowBalance(1000, records, debts)).toBe(3900)
        // 支援直接傳入 payableDebtIds Set
        expect(computeNetCashflowBalance(1000, records, new Set([10]))).toBe(3900)
    })

    it('computeNetCashflowBalance 對非有限數值、非數字或空紀錄安全歸零且不字串拼接', () => {
        expect(computeNetCashflowBalance(NaN, null)).toBe(0)
        expect(computeNetCashflowBalance(Infinity, [])).toBe(0)
        expect(computeNetCashflowBalance('500', [
            { type: 'income', amount: 200 },
            { type: 'expense', amount: NaN },
            { type: 'income', amount: 'dirty' },
            null,
        ])).toBe(200)
    })

    it('StatisticsManager 優先委派 dataService.calculateAccountCurrentBalance（單一真相源）', async () => {
        const { sm, container, dataService } = await createTestHarness()
        dataService.calculateAccountCurrentBalance = vi.fn().mockResolvedValue(4321)
        dataService.getStatistics.mockResolvedValue({
            totalIncome: 100,
            totalExpense: 50,
            expenseByCategory: {},
            incomeByCategory: {},
            dailyTotals: {},
            records: [],
        })
        sm.advancedModeEnabled = true
        sm.accounts = [{ id: 1, name: '活存', balance: 1000 }]
        sm.filters.selectedAccountId = 1

        await sm.loadStatisticsData()

        expect(dataService.calculateAccountCurrentBalance).toHaveBeenCalledWith(1)
        expect(container.querySelector('#stats-account-balance').textContent).toContain('4,321')
        sm.destroy()
    })

    it('StatisticsManager 在降級路徑（無 calculateAccountCurrentBalance）仍透過 computeNetCashflowBalance 排除 payable 欠款原始支出', async () => {
        const { sm, container, dataService } = await createTestHarness()
        dataService.getStatistics.mockResolvedValue({
            totalIncome: 0,
            totalExpense: 0,
            expenseByCategory: {},
            incomeByCategory: {},
            dailyTotals: {},
            records: [],
        })
        dataService.getRecords.mockResolvedValue([
            { id: 1, type: 'expense', amount: 300, category: 'food' },
            // 欠別人的餐費（尚未實際掏錢）
            { id: 2, type: 'expense', amount: 1500, category: 'food', debtId: 7 },
        ])
        dataService.getDebts = vi.fn().mockResolvedValue([
            { id: 7, type: 'payable', amount: 1500, recordId: 2 },
        ])
        sm.advancedModeEnabled = true
        sm.accounts = [{ id: 1, name: '錢包', balance: 2000 }]
        sm.filters.selectedAccountId = 1

        await sm.loadStatisticsData()

        // 2000 - 300 = 1700（排除 1500 的 payable 原始紀錄，與帳戶頁完全一致）
        expect(container.querySelector('#stats-account-balance').textContent).toContain('1,700')
        sm.destroy()
    })
})

