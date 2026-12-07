import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../src/js/utils.js', () => ({
    customConfirm: vi.fn(),
    showToast: vi.fn(),
}))

import { customConfirm, showToast } from '../../src/js/utils.js'
import { deleteRecordWithConfirm } from '../../src/js/recordActions.js'

function makeDataService(record) {
    return {
        getRecord: vi.fn().mockResolvedValue(record),
        deleteRecord: vi.fn().mockResolvedValue(undefined),
        deleteDebt: vi.fn().mockResolvedValue(undefined),
        updateDebt: vi.fn().mockResolvedValue(undefined),
    }
}

describe('deleteRecordWithConfirm', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('使用者取消 → 不刪除、回傳 false', async () => {
        customConfirm.mockResolvedValueOnce(false)
        const ds = makeDataService({ id: 3 })
        expect(await deleteRecordWithConfirm(ds, '3')).toBe(false)
        expect(ds.deleteRecord).not.toHaveBeenCalled()
    })

    it('一般紀錄 → 刪除（id 轉成數字）並提示', async () => {
        customConfirm.mockResolvedValueOnce(true)
        const ds = makeDataService({ id: 3, category: 'food' })
        expect(await deleteRecordWithConfirm(ds, '3')).toBe(true)
        expect(ds.deleteRecord).toHaveBeenCalledWith(3)
        expect(showToast).toHaveBeenCalledWith('紀錄已刪除')
        expect(customConfirm).toHaveBeenCalledTimes(1)
    })

    it('有關聯欠款且同意 → 一併刪除欠款', async () => {
        customConfirm.mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        const ds = makeDataService({ id: 3, debtId: 9, category: 'food' })
        await deleteRecordWithConfirm(ds, 3)
        expect(ds.deleteDebt).toHaveBeenCalledWith(9)
        expect(ds.updateDebt).not.toHaveBeenCalled()
    })

    it('有關聯欠款但不刪 → 清除欠款反向引用', async () => {
        customConfirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        const ds = makeDataService({ id: 3, debtId: 9, category: 'food' })
        await deleteRecordWithConfirm(ds, 3)
        expect(ds.deleteDebt).not.toHaveBeenCalled()
        expect(ds.updateDebt).toHaveBeenCalledWith(9, {
            recordId: null,
            recordUuid: null,
        })
    })

    it('還款紀錄 → 不詢問欠款', async () => {
        customConfirm.mockResolvedValueOnce(true)
        const ds = makeDataService({ id: 3, debtId: 9, category: 'debt_repayment' })
        await deleteRecordWithConfirm(ds, 3)
        expect(customConfirm).toHaveBeenCalledTimes(1)
        expect(ds.deleteDebt).not.toHaveBeenCalled()
        expect(ds.updateDebt).not.toHaveBeenCalled()
    })
})
