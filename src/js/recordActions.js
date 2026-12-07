import { customConfirm, showToast } from './utils.js'

/**
 * 刪除一筆紀錄（含確認與關聯欠款處理）。編輯頁的刪除鈕與明細列表左滑刪除共用。
 *
 * 流程與原本編輯頁一致：
 * 1. 確認是否刪除。
 * 2. 刪除紀錄。
 * 3. 若紀錄連結欠款（且本身不是還款/收款紀錄），詢問是否一併刪除欠款；
 *    不刪則清除欠款上的反向引用，避免孤立指標。
 *
 * @param {object} dataService
 * @param {number|string} recordId
 * @returns {Promise<boolean>} 是否已刪除（使用者取消時為 false）
 */
export async function deleteRecordWithConfirm(dataService, recordId) {
    if (!(await customConfirm('確定要刪除這筆紀錄嗎？'))) return false

    const id = parseInt(recordId, 10)
    const record = await dataService.getRecord(id)
    const associatedDebtId = record?.debtId

    await dataService.deleteRecord(id)

    const isRepaymentCategory =
        record?.category === 'debt_repayment' ||
        record?.category === 'debt_collection'

    if (associatedDebtId && !isRepaymentCategory) {
        if (
            await customConfirm('此紀錄有關聯的欠款，是否也要一併刪除該欠款？')
        ) {
            await dataService.deleteDebt(associatedDebtId)
            showToast('紀錄與關聯欠款已刪除')
        } else {
            await dataService.updateDebt(associatedDebtId, {
                recordId: null,
                recordUuid: null,
            })
            showToast('紀錄已刪除')
        }
    } else {
        showToast('紀錄已刪除')
    }
    return true
}
