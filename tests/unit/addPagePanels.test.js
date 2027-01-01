import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AddPage } from '../../src/js/pages/addPage.js'

describe('AddPage - 面板獨立開啟與互斥空值安全防護', () => {
    let app, addPage, container

    beforeEach(() => {
        container = document.createElement('div')
        container.id = 'app-container'
        document.body.innerHTML = ''
        document.body.appendChild(container)

        app = {
            appContainer: container,
            aiService: {},
            updateNavAddIcon: vi.fn(),
            dataService: {
                getSetting: vi.fn(),
                getContacts: vi.fn().mockResolvedValue([
                    { id: 1, name: '小明' },
                    { id: 2, name: '小美' },
                ]),
                getAccounts: vi.fn().mockResolvedValue([
                    { id: 1, name: '現金', type: 'cash', color: '#10b981' },
                ]),
                getCategories: vi.fn().mockResolvedValue([]),
                getRecords: vi.fn().mockResolvedValue([]),
                getDebt: vi.fn().mockResolvedValue(null),
                getAmortization: vi.fn().mockResolvedValue(null),
                getAllGroupMeta: vi.fn().mockResolvedValue([]),
                getGroups: vi.fn().mockResolvedValue([]),
                addContact: vi.fn().mockResolvedValue(3),
            },
            categoryManager: {
                getCategories: vi.fn().mockReturnValue([
                    { id: 'food', name: '餐飲', icon: 'fa-utensils', type: 'expense', color: '#10b981' },
                ]),
                getCustomCategories: vi.fn().mockReturnValue([]),
                getAllCategories: vi.fn().mockReturnValue([
                    { id: 'food', name: '餐飲', icon: 'fa-utensils', type: 'expense', color: '#10b981' },
                ]),
                getCategoryById: vi.fn().mockReturnValue({
                    id: 'food',
                    name: '餐飲',
                    icon: 'fa-utensils',
                    type: 'expense',
                    color: '#10b981',
                }),
            },
            ledgerManager: {
                getActiveLedger: vi.fn().mockReturnValue({ id: 1, name: '預設帳本' }),
                getAllLedgers: vi.fn().mockReturnValue([{ id: 1 }]),
            },
            groupManager: {
                createGroup: vi.fn().mockResolvedValue('g-new'),
            },
            debtManager: {},
            quickSelectManager: {
                render: vi.fn(),
            },
        }

        addPage = new AddPage(app)
    })

    it('只開啟欠款功能時（分期與群組關閉），點擊欠款按鈕能正常開啟欠款面板且不拋出 TypeError', async () => {
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'debtManagementEnabled') return { value: true }
            if (key === 'groupManagementEnabled') return { value: false }
            if (key === 'amortizationEnabled') return { value: false }
            if (key === 'calculatorModeEnabled') return { value: true }
            return null
        })

        const params = new URLSearchParams()
        await addPage.render(params)

        const toggleDebtBtn = container.querySelector('#toggle-debt-btn')
        const debtPanel = container.querySelector('#debt-panel')
        const toggleInstallmentBtn = container.querySelector('#toggle-installment-btn')
        const toggleGroupBtn = container.querySelector('#toggle-group-btn')

        // 驗證只有欠款按鈕被渲染
        expect(toggleDebtBtn).not.toBeNull()
        expect(toggleInstallmentBtn).toBeNull()
        expect(toggleGroupBtn).toBeNull()

        // 預設面板應為隱藏
        expect(debtPanel.classList.contains('hidden')).toBe(true)

        // 點擊欠款按鈕：應成功展開欠款面板，不因分期/群組按鈕為 null 而崩潰
        expect(() => {
            toggleDebtBtn.click()
        }).not.toThrow()

        expect(debtPanel.classList.contains('hidden')).toBe(false)
        expect(app.dataService.getContacts).toHaveBeenCalled()
    })

    it('只開啟分期功能時（欠款與群組關閉），點擊分期按鈕能正常開啟分期面板且不拋錯', async () => {
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'debtManagementEnabled') return { value: false }
            if (key === 'groupManagementEnabled') return { value: false }
            if (key === 'amortizationEnabled') return { value: true }
            if (key === 'calculatorModeEnabled') return { value: true }
            return null
        })

        const params = new URLSearchParams()
        await addPage.render(params)

        const toggleDebtBtn = container.querySelector('#toggle-debt-btn')
        const toggleInstallmentBtn = container.querySelector('#toggle-installment-btn')
        const installmentPanel = container.querySelector('#installment-panel')

        expect(toggleDebtBtn).toBeNull()
        expect(toggleInstallmentBtn).not.toBeNull()
        expect(installmentPanel.classList.contains('hidden')).toBe(true)

        expect(() => {
            toggleInstallmentBtn.click()
        }).not.toThrow()

        expect(installmentPanel.classList.contains('hidden')).toBe(false)
    })

    it('只開啟群組功能時（欠款與分期關閉），點擊群組按鈕能正常開啟群組面板且不拋錯', async () => {
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'debtManagementEnabled') return { value: false }
            if (key === 'groupManagementEnabled') return { value: true }
            if (key === 'amortizationEnabled') return { value: false }
            if (key === 'calculatorModeEnabled') return { value: true }
            return null
        })

        const params = new URLSearchParams()
        await addPage.render(params)

        const toggleGroupBtn = container.querySelector('#toggle-group-btn')
        const groupPanel = container.querySelector('#group-panel')

        expect(toggleGroupBtn).not.toBeNull()
        expect(groupPanel.classList.contains('hidden')).toBe(true)

        expect(() => {
            toggleGroupBtn.click()
        }).not.toThrow()

        expect(groupPanel.classList.contains('hidden')).toBe(false)
    })

    it('欠款與分期同時開啟時，點擊欠款按鈕能正確互斥收合分期面板', async () => {
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'debtManagementEnabled') return { value: true }
            if (key === 'groupManagementEnabled') return { value: false }
            if (key === 'amortizationEnabled') return { value: true }
            if (key === 'calculatorModeEnabled') return { value: true }
            return null
        })

        const params = new URLSearchParams()
        await addPage.render(params)

        const toggleDebtBtn = container.querySelector('#toggle-debt-btn')
        const toggleInstallmentBtn = container.querySelector('#toggle-installment-btn')
        const debtPanel = container.querySelector('#debt-panel')
        const installmentPanel = container.querySelector('#installment-panel')

        // 先開啟分期面板
        toggleInstallmentBtn.click()
        expect(installmentPanel.classList.contains('hidden')).toBe(false)

        // 點擊欠款按鈕：分期面板應自動關閉，欠款面板應開啟
        toggleDebtBtn.click()
        expect(installmentPanel.classList.contains('hidden')).toBe(true)
        expect(debtPanel.classList.contains('hidden')).toBe(false)

        // 再點擊分期按鈕：欠款面板應自動關閉，分期面板應開啟
        toggleInstallmentBtn.click()
        expect(debtPanel.classList.contains('hidden')).toBe(true)
        expect(installmentPanel.classList.contains('hidden')).toBe(false)
    })

    it('進入編輯模式後離開再二次進入（及未呼叫 destroy 直接重渲染）皆不應拋錯', async () => {
        app.dataService.getRecords.mockResolvedValue([
            {
                id: 101,
                type: 'expense',
                category: 'food',
                amount: 250,
                date: '2026-12-04',
                description: '測試午餐',
            },
        ])
        app.dataService.getSetting.mockImplementation(async key => {
            if (key === 'calculatorModeEnabled') return { value: true }
            return null
        })

        // 第一次進入明細編輯頁
        await addPage.render(new URLSearchParams('id=101'))
        expect(container.querySelector('#add-amount-display').textContent).toBe(
            '$250'
        )
        expect(container.querySelector('#keypad-grid').style.display).toBe(
            'grid'
        )

        // 模擬返回明細頁時 Router 呼叫 destroy()
        expect(() => addPage.destroy()).not.toThrow()

        // 第二次點擊明細項目進入編輯頁
        await addPage.render(new URLSearchParams('id=101'))
        expect(container.querySelector('#add-amount-display').textContent).toBe(
            '$250'
        )
        expect(container.querySelector('#keypad-grid').style.display).toBe(
            'grid'
        )
        expect(
            container.querySelectorAll('#add-category-grid .category-button')
                .length
        ).toBeGreaterThan(0)

        // 不經 destroy 直接再次 render（例如部分還款後重整頁面）也不應拋錯
        await expect(
            addPage.render(new URLSearchParams('id=101'))
        ).resolves.toBeUndefined()
    })

    describe('欠款快捷面板', () => {
        const flush = () => new Promise(resolve => setTimeout(resolve, 0))
        const enable = (...keys) =>
            app.dataService.getSetting.mockImplementation(async key =>
                keys.includes(key) ? { value: true } : null
            )

        it('按 ✓ 才生效：膠囊顯示「小明欠我」，可再移除', async () => {
            enable('debtManagementEnabled')
            await addPage.render(new URLSearchParams())
            const tag = container.querySelector('#toggle-debt-btn')
            tag.click()
            await flush()

            container.querySelector('#debt-person-field .contact-chips button').click()
            container.querySelector('#close-debt-panel').click()
            expect(tag.textContent).toBe('欠款')

            tag.click()
            await flush()
            container.querySelector('#debt-person-field .contact-chips button').click()
            container.querySelector('#confirm-debt-panel').click()
            await flush()
            expect(tag.textContent).toBe('小明欠我')
            expect(container.querySelector('#debt-panel').classList.contains('hidden')).toBe(true)

            tag.click()
            await flush()
            container.querySelector('#remove-debt-tag').click()
            expect(tag.textContent).toBe('欠款')
        })

        it('輸入新名字會建立聯絡人；名字會跳脫 HTML', async () => {
            enable('debtManagementEnabled')
            app.dataService.getContacts.mockResolvedValue([
                { id: 9, name: '<img src=x>' },
            ])
            await addPage.render(new URLSearchParams())
            const tag = container.querySelector('#toggle-debt-btn')
            tag.click()
            await flush()
            expect(container.querySelector('#debt-person-field img')).toBeNull()

            container.querySelector('[data-type="payable"]').click()
            container.querySelector('#debt-contact-name').value = '阿華'
            container.querySelector('#confirm-debt-panel').click()
            await flush()
            expect(app.dataService.addContact).toHaveBeenCalledWith({ name: '阿華' })
            expect(tag.textContent).toBe('我欠阿華')
        })

        it('列出未結清欠款，點「收款」開啟收款面板', async () => {
            enable('debtManagementEnabled')
            app.debtManager.getOpenDebtRows = vi.fn().mockResolvedValue([
                { id: 7, name: '小明', isReceivable: true, label: '午餐', remaining: 120 },
            ])
            app.debtManager.showPaymentModal = vi.fn()
            await addPage.render(new URLSearchParams())
            container.querySelector('#toggle-debt-btn').click()
            await flush()
            container.querySelector('#debt-open-list [data-debt-id]').click()
            expect(app.debtManager.showPaymentModal).toHaveBeenCalledWith(7)
        })

        it('分期按 ✕ 還原開啟前的內容', async () => {
            enable('amortizationEnabled')
            await addPage.render(new URLSearchParams())
            const tag = container.querySelector('#toggle-installment-btn')
            tag.click()
            const name = container.querySelector('#installment-name')
            name.value = 'MacBook'
            name.dispatchEvent(new Event('input'))
            container.querySelector('#close-installment-panel').click()
            expect(name.value).toBe('')
            expect(tag.classList.contains('is-on')).toBe(false)
        })
    })
})
