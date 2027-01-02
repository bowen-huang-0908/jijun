import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { HomePage } from '../../src/js/pages/homePage.js'

describe('HomePage - loadGroupBalance Widget', () => {
    let app, homePage, container, groupBalanceContainer

    beforeEach(() => {
        container = document.createElement('div')
        document.body.innerHTML = ''
        document.body.appendChild(container)

        groupBalanceContainer = document.createElement('div')
        groupBalanceContainer.id = 'group-balance-container'
        container.appendChild(groupBalanceContainer)

        app = {
            appContainer: container,
            dataService: {
                getSetting: vi.fn(),
                getGroups: vi.fn(),
            },
            ledgerManager: {
                getActiveLedger: vi.fn().mockReturnValue({ id: 1, name: '預設' }),
                getAllLedgers: vi.fn().mockReturnValue([{ id: 1 }]),
            },
        }

        homePage = new HomePage(app)
    })

    it('功能開關皆關閉時，清空容器不顯示任何群組', async () => {
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'debtManagementEnabled') return { value: false }
            if (key === 'groupManagementEnabled') return { value: false }
            return null
        })

        await homePage.loadGroupBalance()
        expect(groupBalanceContainer.innerHTML).toBe('')
    })

    it('無任何未結清群組時，清空容器', async () => {
        app.dataService.getSetting.mockResolvedValue({ value: true })
        app.dataService.getGroups.mockResolvedValue([
            { id: 'g1', name: '已結清群組', settled: true, netAmount: 0 },
        ])

        await homePage.loadGroupBalance()
        expect(groupBalanceContainer.innerHTML).toBe('')
    })

    it('只有 1 個未結清群組時，顯示淨額總計與該群組，點了進群組報表', async () => {
        app.dataService.getSetting.mockResolvedValue({ value: true })
        app.dataService.getGroups.mockResolvedValue([
            {
                id: 'g-one',
                name: '出差專案',
                settled: false,
                netAmount: -2500,
                recordCount: 3,
                dateFrom: '2026-08-10',
                dateTo: '2026-08-12',
            },
        ])

        await homePage.loadGroupBalance()
        expect(groupBalanceContainer.innerHTML).not.toBe('')
        expect(groupBalanceContainer.textContent).toContain('出差專案')
        expect(groupBalanceContainer.textContent).toContain('3筆')
        expect(groupBalanceContainer.textContent).toContain('2026-08-10 ~ 2026-08-12')
        expect(groupBalanceContainer.textContent).toContain('$2,500')
        expect(groupBalanceContainer.querySelector('a').getAttribute('href')).toBe('#group?id=g-one')
    })

    it('超過 5 個未結清群組時，最多切片展示前 5 筆', async () => {
        app.dataService.getSetting.mockResolvedValue({ value: true })
        const mockGroups = Array.from({ length: 8 }, (_, i) => ({
            id: `g-${i + 1}`,
            name: `測試群組 ${i + 1}`,
            settled: false,
            netAmount: (i + 1) * 100,
            recordCount: 2,
            dateFrom: '2026-08-01',
            dateTo: '2026-08-05',
        }))
        app.dataService.getGroups.mockResolvedValue(mockGroups)

        await homePage.loadGroupBalance()
        expect(groupBalanceContainer.textContent).toContain('查看全部 8 個群組')
        // 前 5 筆有出現
        expect(groupBalanceContainer.textContent).toContain('測試群組 1')
        expect(groupBalanceContainer.textContent).toContain('測試群組 5')
        // 第 6 筆被 slice(0, 5) 排除
        expect(groupBalanceContainer.textContent).not.toContain('測試群組 6')
    })

    it('對含有特殊字元的群組名稱進行 XSS escapeHTML 防護', async () => {
        app.dataService.getSetting.mockResolvedValue({ value: true })
        app.dataService.getGroups.mockResolvedValue([
            {
                id: 'g-xss',
                name: '<img src=x onerror=alert(1)>惡意群組',
                settled: false,
                netAmount: 500,
                recordCount: 1,
            },
        ])

        await homePage.loadGroupBalance()
        expect(groupBalanceContainer.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;惡意群組')
        expect(groupBalanceContainer.innerHTML).not.toContain('<img src=x')
    })
})

describe('HomePage - loadBudgetWidget 與首頁月份切換連動', () => {
    let app, homePage, container, budgetContainer, monthDisplay

    beforeEach(() => {
        container = document.createElement('div')
        document.body.innerHTML = ''
        document.body.appendChild(container)

        budgetContainer = document.createElement('div')
        budgetContainer.id = 'budget-widget-container'
        container.appendChild(budgetContainer)

        monthDisplay = document.createElement('span')
        monthDisplay.id = 'home-month-display'
        monthDisplay.textContent = '2026 / 11'
        container.appendChild(monthDisplay)

        const balanceEl = document.createElement('div')
        balanceEl.id = 'home-balance'
        container.appendChild(balanceEl)

        const incomeEl = document.createElement('div')
        incomeEl.id = 'home-income'
        container.appendChild(incomeEl)

        const expenseEl = document.createElement('div')
        expenseEl.id = 'home-expense'
        container.appendChild(expenseEl)

        const recentContainer = document.createElement('div')
        recentContainer.id = 'recent-records-container'
        container.appendChild(recentContainer)

        app = {
            appContainer: container,
            dataService: {
                getSetting: vi.fn().mockResolvedValue({ value: true }),
                getGroups: vi.fn().mockResolvedValue([]),
                getStatistics: vi.fn().mockResolvedValue({
                    totalIncome: 10000,
                    totalExpense: 4000,
                    expenseByCategory: {},
                }),
                getRecords: vi.fn().mockResolvedValue([]),
            },
            ledgerManager: {
                getActiveLedger: vi.fn().mockReturnValue({ id: 1, name: '預設' }),
                getAllLedgers: vi.fn().mockReturnValue([{ id: 1 }]),
            },
            budgetManager: {
                renderBudgetWidget: vi.fn().mockResolvedValue('<div id="rendered-budget">預算內容</div>'),
                showBudgetModal: vi.fn(),
            },
        }

        homePage = new HomePage(app)
    })

    it('loadBudgetWidget 預設自 home-month-display 取得月份並傳給 renderBudgetWidget', async () => {
        monthDisplay.textContent = '2026 / 10'
        await homePage.loadBudgetWidget()

        expect(app.budgetManager.renderBudgetWidget).toHaveBeenCalledWith('2026-10')
        expect(budgetContainer.innerHTML).toContain('預算內容')
    })

    it('loadBudgetWidget 可明確傳入 targetMonth', async () => {
        await homePage.loadBudgetWidget('2026-12')

        expect(app.budgetManager.renderBudgetWidget).toHaveBeenCalledWith('2026-12')
    })

    it('loadHomePageData 切換月份時，連動傳遞月份至 loadBudgetWidget', async () => {
        const spy = vi.spyOn(homePage, 'loadBudgetWidget')
        await homePage.loadHomePageData('2026-05')

        expect(spy).toHaveBeenCalledWith('2026-05')
    })
})

describe('HomePage - 本月總覽與切換月份', () => {
    let app
    const el = id => document.getElementById(id)
    const flush = () => new Promise(r => setTimeout(r, 0))

    beforeEach(async () => {
        vi.useFakeTimers({ now: new Date(2027, 0, 2), toFake: ['Date'] })
        document.body.innerHTML = '<div id="host"></div>'
        const totals = {
            '2027-01-01/2027-01-31': [5000, 1500],
            '2026-12-01/2026-12-02': [0, 1000],
            '2026-12-01/2026-12-31': [2000, 9000],
        }
        app = {
            appContainer: el('host'),
            dataService: {
                getSetting: vi.fn(async () => ({ value: false })),
                getGroups: vi.fn(async () => []),
                getStatistics: vi.fn(async (start, end) => {
                    const [totalIncome, totalExpense] = totals[`${start}/${end}`] || [0, 0]
                    return { totalIncome, totalExpense, expenseByCategory: {} }
                }),
                getRecords: vi.fn(async () => [
                    { id: 7, type: 'expense', amount: 160, category: 'food', date: '2027-01-02' },
                    { id: 8, type: 'expense', amount: 90, category: 'transfer', date: '2027-01-02' },
                ]),
            },
            ledgerManager: { getActiveLedger: () => ({ id: 1 }), getAllLedgers: () => [{ id: 1 }] },
            categoryManager: { getCategoryById: () => ({ name: '飲食', icon: 'fas fa-utensils', color: 'bg-red-500' }) },
            pluginManager: { renderHomeWidgets: vi.fn() },
            budgetManager: {
                // 預算卡有自己的標題，切月份時不可以被改掉
                renderBudgetWidget: vi.fn(async () => '<div class="bg-wabi-surface"><p>預算標題</p></div>'),
            },
        }
        await new HomePage(app).render()
    })

    afterEach(() => vi.useRealTimers())

    it('支出是主要數字，並和上個月同期比較', () => {
        expect(el('home-summary-title').textContent).toBe('本月支出')
        expect(el('home-expense').textContent).toBe('$1,500')
        expect(el('home-balance').textContent).toBe('$3,500')
        expect(el('home-compare').textContent).toBe('比上個月同期多 $500')
        expect(el('home-next-month').disabled).toBe(true)
    })

    it('按上個月會跨年，連到該月的收支分析，且不動到預算卡標題', async () => {
        el('home-prev-month').click()
        await flush()
        expect(el('home-month-display').textContent).toBe('2026 / 12')
        expect(el('home-summary-title').textContent).toBe('2026 年 12 月支出')
        expect(el('home-balance').classList.contains('text-wabi-expense')).toBe(true)
        expect(el('home-summary').getAttribute('href')).toBe('#stats?month=2026-12')
        expect(el('home-next-month').disabled).toBe(false)
        expect(el('budget-widget-container').textContent).toBe('預算標題')
    })

    it('月份選單可換年，選了月份就套用', async () => {
        el('home-month-selector-btn').click()
        document.querySelector('[data-year="-1"]').click()
        document.querySelector('[data-month="2026-12"]').click()
        await flush()
        expect(el('home-expense').textContent).toBe('$9,000')
    })

    it('今日紀錄點了可以編輯，轉帳不行', () => {
        const rows = [...el('recent-records-container').children]
        expect(rows[0].getAttribute('href')).toBe('#add?id=7')
        expect(rows[1].tagName).toBe('DIV')
    })
})
