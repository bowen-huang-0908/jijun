// ==================== 願望清單 單元測試 ====================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EasyAccountingApp } from '../../src/js/main.js'
import {
    WishlistPage,
    formatWishAge,
    normalizeWishUrl,
    splitWishes,
} from '../../src/js/pages/wishlistPage.js'
import { RecurringPage } from '../../src/js/pages/recurringPage.js'

const TODAY = '2026-03-15'
const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
}

const wish = (extra = {}) => ({
    id: 1,
    uuid: 'w1',
    ledgerId: 1,
    isWish: true,
    type: 'expense',
    description: '耳機',
    amount: 9000,
    category: 'fun',
    createdDate: '2026-03-03',
    nextDueDate: null,
    ...extra,
})

function createApp(items = [], { advanced = false } = {}) {
    const records = []
    const app = Object.create(EasyAccountingApp.prototype)
    app.appContainer = document.createElement('div')
    document.body.appendChild(app.appContainer)
    app.categoryManager = {
        getAllCategories: () => [
            { id: 'food', name: '飲食' },
            { id: 'fun', name: '娛樂' },
        ],
        getCategoryById: () => null,
    }
    app.dataService = {
        activeLedgerId: 1,
        db: { getAll: vi.fn(async () => records) },
        getSetting: vi.fn(async key =>
            key === 'advancedAccountModeEnabled' ? { value: advanced } : null
        ),
        getAccounts: vi.fn(async () => [{ id: 7, name: '現金' }, { id: 8, name: '信用卡' }]),
        getRecurringTransactions: vi.fn(async () => items.map(i => ({ ...i }))),
        addRecurringTransaction: vi.fn(async data => {
            items.push({ id: items.length + 1, ledgerId: 1, ...data })
        }),
        updateRecurringTransaction: vi.fn(async (id, updates) => {
            Object.assign(items.find(i => i.id === id), updates)
        }),
        deleteRecurringTransaction: vi.fn(async id => {
            items.splice(items.findIndex(i => i.id === id), 1)
        }),
        addRecord: vi.fn(async record => records.push(record)),
    }
    return { app, items, records, page: new WishlistPage(app) }
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 2, 15, 10))
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async () => {
        throw new Error('offline')
    }))
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

describe('願望清單 helpers', () => {
    it('連結補上 https，只接受 http(s)', () => {
        expect(normalizeWishUrl('')).toBe('')
        expect(normalizeWishUrl('shop.com/a')).toBe('https://shop.com/a')
        expect(normalizeWishUrl('http://shop.com/')).toBe('http://shop.com/')
        expect(normalizeWishUrl('javascript:alert(1)')).toBeNull()
        expect(normalizeWishUrl('data:text/html,x')).toBeNull()
        expect(normalizeWishUrl('隨便打')).toBeNull()
    })

    it('顯示想了幾天', () => {
        expect(formatWishAge(TODAY, TODAY)).toBe('今天加入')
        expect(formatWishAge('2026-03-03', TODAY)).toBe('想了 12 天')
        expect(formatWishAge(undefined, TODAY)).toBe('')
    })

    it('最想要的排前面，已買到分開', () => {
        const { wanted, bought } = splitWishes([
            wish({ id: 1, createdDate: '2026-03-01' }),
            wish({ id: 2, createdDate: '2026-03-10' }),
            wish({ id: 3, createdDate: '2026-02-01', wishStarred: true }),
            wish({ id: 4, purchasedDate: '2026-03-02' }),
            { id: 5, description: '房租' },
        ])
        expect(wanted.map(w => w.id)).toEqual([3, 2, 1])
        expect(bought.map(w => w.id)).toEqual([4])
    })
})

describe('WishlistPage', () => {
    it('空清單有說明；有願望時顯示總額與未定價件數', async () => {
        const empty = createApp()
        await empty.page.render()
        expect(empty.app.appContainer.textContent).toContain('還沒有願望')
        empty.app.appContainer.remove()

        const { app, page } = createApp([wish(), wish({ id: 2, amount: 0 })])
        await page.render()
        expect(app.appContainer.querySelector('#wishlist-total').textContent).toContain('9,000')
        expect(app.appContainer.textContent).toContain('2 件，其中 1 件還沒填價格')
    })

    it('名稱必填、價格選填，存成不會自動入帳的項目', async () => {
        const { app, items, page } = createApp()
        await page.render()
        await page.showWishModal()
        const save = document.querySelector('#save-wish-btn')
        save.click()
        await flush()
        expect(items).toHaveLength(0)
        document.querySelector('#wish-name').value = '相機'
        document.querySelector('#wish-url').value = 'shop.com'
        document.querySelector('#wish-starred').checked = true
        save.click()
        await flush()
        expect(items[0]).toMatchObject({
            isWish: true, description: '相機', amount: 0, wishStarred: true,
            wishUrl: 'https://shop.com/', createdDate: TODAY, nextDueDate: null,
        })
        expect(app.appContainer.textContent).toContain('未定價')
    })

    it('買到了：記一筆支出並移到已買到', async () => {
        const { app, items, records, page } = createApp([wish()], { advanced: true })
        await page.render()
        app.appContainer.querySelector('.buy-wish-btn').click()
        await flush()
        document.querySelector('#wish-buy-modal .wish-amount').value = '8500'
        document.querySelector('#buy-account').value = '8'
        document.querySelector('#confirm-buy-btn').click()
        await flush()
        expect(records).toEqual([
            { type: 'expense', category: 'fun', amount: 8500, description: '耳機', date: TODAY, accountId: 8 },
        ])
        expect(items[0]).toMatchObject({ purchasedDate: TODAY, purchasedAmount: 8500, amount: 9000 })
        expect(app.appContainer.querySelector('#wishlist-bought').textContent).toContain('3月15日買到')
    })

    it('關掉記帳開關就不新增紀錄', async () => {
        const { records, items, page } = createApp([wish()])
        await page.render()
        await page.showBuyModal(items[0])
        document.querySelector('#buy-record').click()
        expect(document.querySelector('#buy-record-fields').classList.contains('hidden')).toBe(true)
        document.querySelector('#confirm-buy-btn').click()
        await flush()
        expect(records).toHaveLength(0)
        expect(items[0].purchasedDate).toBe(TODAY)
    })

    it('標記失敗後重試，不會重複記帳', async () => {
        const { app, records, items, page } = createApp([wish()])
        app.dataService.updateRecurringTransaction.mockRejectedValueOnce(new Error('x'))
        await page.render()
        await page.showBuyModal(items[0])
        const btn = document.querySelector('#confirm-buy-btn')
        btn.click()
        await flush()
        expect(btn.disabled).toBe(false)
        btn.click()
        await flush()
        expect(records).toHaveLength(1)
        expect(items[0].purchasedDate).toBe(TODAY)
    })

    it('外幣離線時用存下的匯率換算', async () => {
        const { records, items, page } = createApp([
            wish({ amount: 3200, originalCurrency: 'USD', originalAmount: 100, exchangeRate: 32, exchangeRateDate: '2026-03-01' }),
        ])
        await page.render()
        await page.showBuyModal(items[0])
        document.querySelector('#confirm-buy-btn').click()
        await vi.waitFor(() => expect(records).toHaveLength(1))
        expect(records[0]).toMatchObject({ amount: 3200, originalCurrency: 'USD', originalAmount: 100, exchangeRate: 32 })
    })

    it('已買到可移回想買', async () => {
        const { items, page } = createApp([wish({ purchasedDate: '2026-03-10', purchasedAmount: 1 })])
        await page.render()
        await page.showWishModal(items[0])
        expect(document.querySelector('.wish-amount')).toBeNull()
        document.querySelector('#restore-wish-btn').click()
        await flush()
        expect(items[0].purchasedDate).toBeNull()
    })

    it('不會被自動入帳，也不出現在週期性交易頁', async () => {
        const { app, records } = createApp([
            wish({ nextDueDate: '2026-01-01', frequency: 'monthly' }),
            wish({ id: 2, isWish: undefined, description: '房租', nextDueDate: '2026-04-01', frequency: 'monthly' }),
        ])
        expect(await app.processRecurringTransactions()).toBe(0)
        expect(records).toHaveLength(0)
        await new RecurringPage(app).render()
        const text = document.getElementById('recurring-list-container').textContent
        expect(text).toContain('房租')
        expect(text).not.toContain('耳機')
    })
})
