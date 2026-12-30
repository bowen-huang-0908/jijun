// ==================== 訂閱頁 單元測試 ====================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EasyAccountingApp } from '../../src/js/main.js'
import {
    SubscriptionsPage,
    countDuePeriods,
    formatDueDate,
    getMonthlyCost,
} from '../../src/js/pages/subscriptionsPage.js'
import { RecurringPage } from '../../src/js/pages/recurringPage.js'

const TODAY = '2026-03-15'

/** 匯率 API：1 USD = 32（最新）或依日期指定；回傳被呼叫的網址 */
function mockRates({ latest = 32, byDate = {}, offline = false } = {}) {
    const urls = []
    vi.stubGlobal('fetch', vi.fn(async url => {
        urls.push(String(url))
        if (offline) throw new Error('offline')
        const date = String(url).match(/\d{4}-\d{2}-\d{2}/)?.[0]
        const rate = date ? byDate[date] : latest
        if (!rate) return { ok: false, status: 404 }
        return { ok: true, json: async () => ({ date: date || TODAY, twd: { usd: 1 / rate } }) }
    }))
    return urls
}

function createApp(items = [], { advanced = false } = {}) {
    const records = []
    const app = Object.create(EasyAccountingApp.prototype)
    app.appContainer = document.createElement('div')
    document.body.appendChild(app.appContainer)
    app.categoryManager = {
        getAllCategories: () => [
            { id: 'food', name: '飲食', icon: 'fas fa-utensils', color: 'bg-orange-500' },
            { id: 'fun', name: '娛樂', icon: 'fas fa-gamepad', color: 'bg-orange-500' },
        ],
        getCategoryById: () => null,
    }
    app.dataService = {
        activeLedgerId: 1,
        db: { getAll: vi.fn(async () => records) },
        getSetting: vi.fn(async key =>
            key === 'advancedAccountModeEnabled' ? { value: advanced } : null
        ),
        getAccounts: vi.fn(async () => [
            { id: 7, name: '現金' },
            { id: 8, name: '信用卡' },
        ]),
        getRecurringTransactions: vi.fn(async () => items.map(i => ({ ...i }))),
        addRecurringTransaction: vi.fn(async data => {
            items.push({ id: items.length + 1, uuid: `u${items.length + 1}`, ledgerId: 1, ...data })
        }),
        updateRecurringTransaction: vi.fn(async (id, updates) => {
            Object.assign(items.find(i => i.id === id), updates)
        }),
        deleteRecurringTransaction: vi.fn(async id => {
            items.splice(items.findIndex(i => i.id === id), 1)
        }),
        addRecord: vi.fn(async record => records.push(record)),
    }
    return { app, items, records, page: new SubscriptionsPage(app) }
}

const netflix = (extra = {}) => ({
    id: 1,
    uuid: 'n1',
    ledgerId: 1,
    description: 'Netflix',
    amount: 390,
    type: 'expense',
    category: 'fun',
    accountId: null,
    frequency: 'monthly',
    interval: 1,
    startDate: '2026-01-31',
    nextDueDate: '2026-03-31',
    isSubscription: true,
    ...extra,
})

const set = (name, value) => {
    const el = document.getElementById(`subscription-${name}`)
    el.value = value
    el.dispatchEvent(new Event('change'))
}
const save = async () => {
    document.getElementById('save-subscription-btn').click()
    await vi.waitFor(() =>
        expect(document.getElementById('subscription-modal')).toBeNull()
    )
}

describe('訂閱', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
        localStorage.clear()
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(`${TODAY}T10:00:00`))
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })

    it('換算每月平均、到期期數與日期文字', () => {
        expect(getMonthlyCost({ amount: 1200, frequency: 'yearly', interval: 1 })).toBe(100)
        expect(getMonthlyCost({ amount: 390, frequency: 'monthly', interval: 1 })).toBe(390)
        expect(countDuePeriods('2026-01-31', 'monthly', TODAY)).toBe(2)
        expect(countDuePeriods(TODAY, 'monthly', TODAY)).toBe(1)
        expect(countDuePeriods('2026-03-16', 'monthly', TODAY)).toBe(0)
        expect(countDuePeriods('', 'monthly', TODAY)).toBe(0)
        expect(formatDueDate('2026-04-05', TODAY)).toBe('4月5日')
        expect(formatDueDate('2027-01-05', TODAY)).toBe('2027年1月5日')
    })

    it('只列出訂閱並加總月均；週期性交易頁則不列訂閱', async () => {
        const { app, page } = createApp([
            netflix(),
            netflix({ id: 2, description: 'iCloud', amount: 1200, frequency: 'yearly' }),
            netflix({ id: 3, description: '房租', amount: 9000, isSubscription: undefined }),
        ])
        await page.render()
        expect(document.querySelectorAll('.subscription-row')).toHaveLength(2)
        expect(document.getElementById('subscriptions-monthly-total').textContent).toBe('$490')

        await new RecurringPage(app).render()
        const text = document.getElementById('recurring-list-container').textContent
        expect(text).toContain('房租')
        expect(text).not.toContain('Netflix')
    })

    it('新增今天扣款的訂閱會立即記一筆，下次日期推進一個月', async () => {
        const { page, items, records } = createApp()
        await page.render()
        await page.showSubscriptionModal()
        expect(document.getElementById('subscription-date-hint').textContent).toContain('1 筆')
        set('name', ' Spotify ')
        set('amount', '149')
        set('category', 'fun')
        await save()

        expect(items[0]).toMatchObject({
            description: 'Spotify',
            isSubscription: true,
            type: 'expense',
            accountId: null,
            nextDueDate: '2026-04-15',
        })
        expect(records).toHaveLength(1)
        expect(records[0]).toMatchObject({ date: TODAY, amount: 149, category: 'fun' })
    })

    it('未來才扣款的訂閱不會先記帳；多帳戶模式帶入選擇的帳戶', async () => {
        const { page, items, records } = createApp([], { advanced: true })
        await page.showSubscriptionModal()
        set('name', 'iCloud')
        set('amount', '30')
        set('date', '2026-03-20')
        set('account', '8')
        await save()
        expect(records).toHaveLength(0)
        expect(items[0]).toMatchObject({ accountId: 8, nextDueDate: '2026-03-20' })
    })

    it('只改金額時不動起始日與下次扣款日，也不清掉原帳戶', async () => {
        const { page, items, records } = createApp([netflix({ accountId: 7 })])
        await page.showSubscriptionModal(items[0])
        set('amount', '420')
        await save()
        expect(items[0]).toMatchObject({
            amount: 420,
            accountId: 7,
            startDate: '2026-01-31',
            nextDueDate: '2026-03-31',
        })
        expect(records).toHaveLength(0)
    })

    describe('外幣', () => {
        const claude = (extra = {}) =>
            netflix({
                description: 'Claude',
                amount: 600,
                originalCurrency: 'USD',
                originalAmount: 20,
                exchangeRate: 30,
                exchangeRateDate: '2026-01-01',
                ...extra,
            })

        it('選美元新增：顯示估計台幣，紀錄與訂閱都保留原幣', async () => {
            mockRates()
            const { page, items, records } = createApp()
            await page.showSubscriptionModal()
            set('name', 'Claude')
            document.getElementById('subscription-amount').value = '20'
            document.getElementById('subscription-currency').click()
            document.querySelector('.currency-picker__row[data-code="USD"]').click()
            const hint = document.getElementById('subscription-fx-hint')
            await vi.waitFor(() => expect(hint.textContent).toContain('$640'))
            await save()

            const fxFields = { amount: 640, originalCurrency: 'USD', originalAmount: 20, exchangeRate: 32 }
            expect(items[0]).toMatchObject(fxFields)
            expect(records).toHaveLength(1)
            expect(records[0]).toMatchObject({ ...fxFields, exchangeRateDate: TODAY })
        })

        it('補記多期時各用扣款日匯率，並更新訂閱的估計金額', async () => {
            mockRates({ byDate: { '2026-02-10': 31, '2026-03-10': 33 } })
            const { app, items, records } = createApp([claude({ startDate: '2026-02-10', nextDueDate: '2026-02-10' })])
            await app.processRecurringTransactions()
            expect(records.map(r => [r.date, r.amount, r.exchangeRateDate])).toEqual([
                ['2026-02-10', 620, '2026-02-10'],
                ['2026-03-10', 660, '2026-03-10'],
            ])
            expect(items[0]).toMatchObject({ amount: 660, exchangeRate: 33, nextDueDate: '2026-04-10' })
        })

        it('離線且沒有快取時用上次存的匯率照常入帳，歷史匯率只試一次', async () => {
            const urls = mockRates({ offline: true })
            const { app, records } = createApp([claude({ startDate: '2026-01-10', nextDueDate: '2026-01-10' })])
            await app.processRecurringTransactions()
            expect(records.map(r => r.amount)).toEqual([600, 600, 600])
            expect(records[0]).toMatchObject({ exchangeRate: 30, exchangeRateDate: '2026-01-01' })
            expect(urls.filter(u => u.includes('2026-'))).toHaveLength(2)
        })

        it('改回台幣會清掉外幣欄位', async () => {
            mockRates()
            const { page, items } = createApp([claude()])
            await page.showSubscriptionModal(items[0])
            expect(document.getElementById('subscription-amount').value).toBe('20')
            document.getElementById('subscription-currency').click()
            document.querySelector('.currency-picker__row[data-code="TWD"]').click()
            set('amount', '650')
            await save()
            expect(items[0]).toMatchObject({ amount: 650, originalCurrency: null, originalAmount: null, exchangeRate: null })
        })

        it('列表顯示台幣估計與原幣金額', async () => {
            const { page } = createApp([claude()])
            await page.render()
            const text = document.querySelector('.subscription-row').textContent
            expect(text).toContain('$600')
            expect(text).toContain('USD 20')
        })
    })

    it('缺名稱或金額時不儲存', async () => {
        const { app, page } = createApp()
        await page.showSubscriptionModal()
        document.getElementById('save-subscription-btn').click()
        set('name', 'X')
        set('amount', '0')
        document.getElementById('save-subscription-btn').click()
        expect(app.dataService.addRecurringTransaction).not.toHaveBeenCalled()
        expect(document.getElementById('subscription-modal')).not.toBeNull()
    })

    it('刪除需確認，且保留既有紀錄', async () => {
        const { page, items, records } = createApp([netflix()])
        records.push({ description: 'Netflix' })
        await page.render()
        await page.showSubscriptionModal(items[0])
        document.getElementById('delete-subscription-btn').click()
        document.querySelector('.custom-confirm-ok').click()
        await vi.waitFor(() => expect(items).toHaveLength(0))
        expect(records).toHaveLength(1)
    })

    it('名稱會跳脫，避免 XSS', async () => {
        const { page } = createApp([netflix({ description: '<img src=x onerror=1>' })])
        await page.render()
        expect(document.querySelector('.subscription-row img')).toBeNull()
    })

    it('同時觸發兩次處理只記一筆', async () => {
        const { app, records } = createApp([netflix({ nextDueDate: TODAY, startDate: TODAY })])
        const counts = await Promise.all([
            app.processRecurringTransactions(),
            app.processRecurringTransactions(),
        ])
        expect(counts).toEqual([1, 0])
        expect(records).toHaveLength(1)
    })

    it('從背景切回來且已跨日時，補記並重繪目前頁面', async () => {
        const { app, records } = createApp([netflix({ nextDueDate: '2026-03-16', startDate: '2026-03-16' })])
        app.processCreditCardStatements = vi.fn()
        const render = vi.fn()
        app.router = { currentPageName: 'home', currentPage: { render } }
        app._setupCreditAutoPayScheduler()
        try {
            vi.setSystemTime(new Date('2026-03-16T08:00:00'))
            window.dispatchEvent(new Event('focus'))
            await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1))
            expect(records).toHaveLength(1)
            expect(records[0].date).toBe('2026-03-16')
        } finally {
            clearInterval(app._creditAutoPayTimer)
            window.removeEventListener('focus', app._creditAutoPayFocusHandler)
            document.removeEventListener('visibilitychange', app._creditAutoPayVisHandler)
        }
    })
})
