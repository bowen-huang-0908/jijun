// 群組報表計算：分開「我實際花的」與「幫別人墊的」
import {
    buildDebtLookupMaps,
    findDebtForRecord,
    isDebtSettlementRecord,
    roundMoney,
} from './utils.js'

/**
 * @param {Array} records 同一個群組的紀錄
 * @param {Array} debts 所有欠款
 * @returns {{
 *   mySpend: number, paidOut: number, advanced: number, income: number,
 *   receivable: number, payable: number, recordCount: number,
 *   dateFrom: string|null, dateTo: string|null, days: number,
 *   byCategory: Array<{ id: string, amount: number }>,
 *   byDate: Array<{ date: string, amount: number }>,
 *   members: Array<{ contactId: number, receivable: number, payable: number,
 *     receivableLeft: number, payableLeft: number }>
 * }}
 */
export function computeGroupReport(records, debts) {
    const maps = buildDebtLookupMaps(debts)
    const items = records.filter(r => !isDebtSettlementRecord(r))
    const total = {
        mySpend: 0,
        paidOut: 0,
        advanced: 0,
        income: 0,
        receivable: 0,
        payable: 0,
    }
    const add = (key, value) => {
        total[key] = roundMoney(total[key] + value)
    }
    const categories = new Map()
    const dates = new Map()
    const members = new Map()
    const addTo = (map, key, value) =>
        map.set(key, roundMoney((map.get(key) || 0) + value))

    for (const record of items) {
        const amount = Number(record.amount) || 0
        const debt = findDebtForRecord(record, maps)
        const original = debt
            ? Number(debt.originalAmount ?? debt.amount) || 0
            : 0
        const left =
            debt && !debt.settled
                ? Number(debt.remainingAmount ?? original) || 0
                : 0

        if (debt) {
            const kind = debt.type === 'payable' ? 'payable' : 'receivable'
            add(kind, left)
            const member = members.get(debt.contactId) || {
                contactId: debt.contactId,
                receivable: 0,
                payable: 0,
                receivableLeft: 0,
                payableLeft: 0,
            }
            member[kind] = roundMoney(member[kind] + original)
            member[`${kind}Left`] = roundMoney(member[`${kind}Left`] + left)
            members.set(debt.contactId, member)
        }

        if (record.type === 'income') {
            if (!debt) add('income', amount)
            continue
        }
        if (record.type !== 'expense') continue

        // 別人先付（應付）：整筆都是我的花費，但錢不是我付出去的
        const isPayable = debt?.type === 'payable'
        const advanced =
            debt && !isPayable ? Math.min(amount, original) : 0
        const mine = roundMoney(amount - advanced)
        if (!isPayable) add('paidOut', amount)
        add('advanced', advanced)
        add('mySpend', mine)
        if (mine > 0) {
            addTo(categories, record.category, mine)
            addTo(dates, record.date, mine)
        }
    }

    const allDates = items
        .map(r => r.date)
        .filter(Boolean)
        .sort()
    const dateFrom = allDates[0] || null
    const dateTo = allDates[allDates.length - 1] || null
    return {
        ...total,
        recordCount: items.length,
        dateFrom,
        dateTo,
        days: dateFrom
            ? Math.round((Date.parse(dateTo) - Date.parse(dateFrom)) / 86400000) +
              1
            : 0,
        byCategory: [...categories]
            .map(([id, amount]) => ({ id, amount }))
            .sort((a, b) => b.amount - a.amount),
        byDate: [...dates]
            .map(([date, amount]) => ({ date, amount }))
            .sort((a, b) => a.date.localeCompare(b.date)),
        members: [...members.values()],
    }
}
