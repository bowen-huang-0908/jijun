import { describe, it, expect, vi, beforeEach } from 'vitest'
import plugin, { computeShares } from '../../public/plugins/bill_splitter.plugin.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const sharesOf = (total, amounts) => {
    const people = amounts.map((amount, id) => ({ id, amount }))
    const result = computeShares(total, people)
    return { ...result, shares: amounts.map((_, id) => result.shares.get(id)) }
}

describe('computeShares', () => {
    it('平分，除不盡的零頭分給前面的人，總和不變', () => {
        expect(sharesOf(100, ['', '', '']).shares).toEqual([34, 33, 33])
    })
    it('有填的照填，沒填的平分剩下', () => {
        expect(sharesOf(1000, ['400', '', '']).shares).toEqual([400, 300, 300])
    })
    it('有小數時分到角分，總和不變', () => {
        const { shares } = sharesOf(100.5, ['', '', ''])
        expect(shares).toEqual([33.5, 33.5, 33.5])
        const odd = sharesOf(10.01, ['', '', '']).shares
        expect(odd).toEqual([3.34, 3.34, 3.33])
    })
    it('超過或不足以 rest 表示', () => {
        expect(sharesOf(100, ['80', '30']).rest).toBe(-10)
        expect(sharesOf(100, ['80', '10'])).toMatchObject({ rest: 10, blanks: 0 })
    })
})

describe('分帳神器頁面', () => {
    let container, data, ui
    const $ = s => container.querySelector(s)
    const chip = (host, name) =>
        [...$(host).querySelectorAll('button')].find(b => b.textContent === name)
    const type = (el, value) => {
        el.value = value
        el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const open = async (overrides = {}) => {
        let nextId = 100
        data = {
            getContacts: vi.fn().mockResolvedValue([
                { id: 1, name: '小明' },
                { id: 2, name: '<b>小美</b>' },
            ]),
            getCategories: vi.fn().mockReturnValue([{ id: 'food', name: '飲食' }]),
            getAccounts: vi.fn().mockResolvedValue([{ id: 5, name: '現金' }]),
            isMultiAccountEnabled: vi.fn().mockResolvedValue(false),
            addRecord: vi.fn(async () => nextId++),
            addDebt: vi.fn(async () => nextId++),
            addContact: vi.fn().mockResolvedValue(3),
            updateRecord: vi.fn().mockResolvedValue(true),
            ...overrides,
        }
        ui = { showToast: vi.fn(), navigateTo: vi.fn() }
        plugin.ctx = { data, ui, activeLedgerId: () => 1 }
        await plugin.render(container)
    }

    beforeEach(() => {
        document.body.innerHTML = '<div id="app-container"></div>'
        container = document.getElementById('app-container')
    })

    it('我付錢：每人一筆支出＋應收欠款，我的份只記支出', async () => {
        await open()
        expect($('#split-save').disabled).toBe(true)
        type($('#split-amount'), '300')
        chip('#split-people', '小明').click()
        chip('#split-people', '<b>小美</b>').click()
        expect($('.split-page b')).toBeNull()
        expect($('#split-summary').textContent).toBe(
            '小明欠我 $100、<b>小美</b>欠我 $100、我自己 $100'
        )
        $('#split-save').click()
        $('#split-save').click()
        await flush()
        expect(data.addRecord.mock.calls.map(c => c[0].amount)).toEqual([100, 100, 100])
        expect(data.addDebt.mock.calls.map(c => [c[0].type, c[0].contactId])).toEqual([
            ['receivable', 1],
            ['receivable', 2],
        ])
        expect(ui.navigateTo).toHaveBeenCalledWith('#home')
    })

    it('朋友付錢：自動把他加入分攤，只記我欠他的份', async () => {
        await open()
        type($('#split-amount'), '300')
        chip('#split-payer', '小明').click()
        type($('[data-share="me"]'), '120')
        expect($('#split-summary').textContent).toBe('我欠小明 $120')
        $('#split-save').click()
        await flush()
        expect(data.addRecord).toHaveBeenCalledTimes(1)
        expect(data.addDebt).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'payable', contactId: 1, amount: 120 })
        )
    })

    it('金額超過或沒分完時不能儲存', async () => {
        await open()
        type($('#split-amount'), '100')
        chip('#split-people', '小明').click()
        type($('[data-share="1"]'), '130')
        expect($('#split-summary').textContent).toBe('超過總金額 $30')
        type($('[data-share="1"]'), '50')
        type($('[data-share="me"]'), '20')
        expect($('#split-summary').textContent).toBe('還有 $30 沒分完')
        expect($('#split-save').disabled).toBe(true)
    })

    it('加入新名字會保留已選的人與已填金額', async () => {
        await open()
        chip('#split-people', '小明').click()
        type($('[data-share="1"]'), '50')
        $('#split-new-name').value = '阿華'
        $('#split-add-btn').click()
        await flush()
        expect(data.addContact).toHaveBeenCalledWith({ name: '阿華' })
        expect($('[data-share="1"]').value).toBe('50')
        expect($('[data-share="3"]')).not.toBeNull()
    })

    it('多帳戶模式帶入付款帳戶；寫入一半失敗時鎖住避免重複記帳', async () => {
        await open({
            isMultiAccountEnabled: vi.fn().mockResolvedValue(true),
            addDebt: vi.fn().mockRejectedValue(new Error('x')),
        })
        type($('#split-amount'), '100')
        chip('#split-people', '小明').click()
        $('#split-save').click()
        await flush()
        expect(data.addRecord.mock.calls[0][0].accountId).toBe(5)
        expect($('#split-save').disabled).toBe(true)
        expect(ui.showToast).toHaveBeenCalledWith(expect.stringContaining('只存了一部分'), 'error')
    })

    describe('群組', () => {
        const groups = { getActiveGroups: vi.fn().mockResolvedValue([{ id: 'g1', name: '花蓮' }]) }
        const fill = () => {
            type($('#split-amount'), '200')
            chip('#split-people', '小明').click()
        }
        const pick = value => {
            $('#split-group').value = value
            $('#split-group').dispatchEvent(new Event('change'))
        }

        it('沒開啟群組功能時不顯示', async () => {
            await open({ getActiveGroups: vi.fn().mockResolvedValue(null) })
            expect($('#split-group')).toBeNull()
        })

        it('選了群組，每一筆都歸入；不選則不帶群組', async () => {
            await open(groups)
            fill()
            pick('g1')
            $('#split-save').click()
            await flush()
            expect(data.addRecord.mock.calls.map(c => [c[0].groupId, c[0].groupStatus])).toEqual([
                ['g1', 'active'],
                ['g1', 'project'],
            ])

            await open(groups)
            fill()
            $('#split-save').click()
            await flush()
            expect(data.addRecord.mock.calls[0][0]).not.toHaveProperty('groupId')
        })

        it('新增群組：要有名稱，儲存失敗後重按不會重複建立', async () => {
            const addRecord = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(9)
            await open({ ...groups, addGroup: vi.fn().mockResolvedValue('g2'), addRecord })
            fill()
            pick('__new__')
            $('#split-save').click()
            await flush()
            expect(data.addGroup).not.toHaveBeenCalled()

            $('#split-group-name').value = '墾丁'
            $('#split-save').click()
            await flush()
            $('#split-save').click()
            await flush()
            expect(data.addGroup).toHaveBeenCalledTimes(1)
            expect(data.addGroup).toHaveBeenCalledWith('墾丁')
            expect(addRecord.mock.calls.every(c => c[0].groupId === 'g2')).toBe(true)
        })
    })
})
