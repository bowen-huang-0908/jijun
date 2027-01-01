import { customConfirm, formatCurrency, roundMoney, showToast } from './utils.js'

const PAYMENT_CATEGORIES = ['debt_collection', 'debt_repayment']

/**
 * 找出某筆欠款自動產生的收款／還款紀錄（不含原本那筆記帳紀錄）。
 * 同時比對紀錄上的 debtId 與欠款 payments 內的 recordId，涵蓋舊資料。
 */
export async function findDebtPaymentRecords(dataService, debt) {
    const records = await dataService.getRecords({ allLedgers: true })
    const paymentIds = new Set(
        (debt.payments || []).map(p => p.recordId).filter(Boolean)
    )
    return records.filter(
        r =>
            PAYMENT_CATEGORIES.includes(r.category) &&
            r.id !== debt.recordId &&
            (r.debtId === debt.id || paymentIds.has(r.id))
    )
}

/** 刪除確認用的說明；沒有收款／還款紀錄時回傳空字串 */
export function describePaymentRecords(debt, paymentRecords) {
    if (paymentRecords.length === 0) return ''
    const label = debt.type === 'payable' ? '還款' : '收款'
    const total = roundMoney(
        paymentRecords.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
    )
    return `\n\n${paymentRecords.length} 筆${label}紀錄（共 ${formatCurrency(total)}）也會一起刪除。`
}

/** 刪除欠款與它的收款／還款紀錄；先刪紀錄，中途失敗時欠款仍在、可重試 */
export async function deleteDebtWithPayments(
    dataService,
    debtId,
    paymentRecords
) {
    for (const record of paymentRecords) {
        await dataService.deleteRecord(record.id)
    }
    await dataService.deleteDebt(debtId)
}

/**
 * 刪除一筆紀錄（含確認與關聯欠款處理）。編輯頁的刪除鈕與明細列表左滑刪除共用。
 *
 * 流程與原本編輯頁一致：
 * 1. 確認是否刪除。
 * 2. 刪除紀錄。
 * 3. 若紀錄連結欠款（且本身不是還款/收款紀錄），詢問是否一併刪除欠款與其收款／還款紀錄；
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

    const isRepaymentCategory = PAYMENT_CATEGORIES.includes(record?.category)

    if (associatedDebtId && !isRepaymentCategory) {
        const debt = await dataService.getDebt(associatedDebtId)
        const payments = debt
            ? await findDebtPaymentRecords(dataService, debt)
            : []
        if (
            debt &&
            (await customConfirm(
                `這筆紀錄有關聯的欠款，要一起刪除嗎？${describePaymentRecords(debt, payments)}`
            ))
        ) {
            await deleteDebtWithPayments(dataService, debt.id, payments)
            showToast('紀錄與關聯欠款已刪除')
        } else {
            if (debt) {
                await dataService.updateDebt(associatedDebtId, {
                    recordId: null,
                    recordUuid: null,
                })
            }
            showToast('紀錄已刪除')
        }
    } else {
        showToast('紀錄已刪除')
    }
    return true
}
