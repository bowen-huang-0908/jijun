// 明細與收支分析共用的群組篩選
// filters.groupId：null 為不篩選、NO_GROUP 為不含群組紀錄、其餘為群組 id

export const NO_GROUP = 'none'

export function matchesGroup(record, groupId) {
    if (groupId === null || groupId === undefined) return true
    if (groupId === NO_GROUP) return !record.groupId
    return String(record.groupId) === String(groupId)
}

/** 是否篩選單一群組（不含「全部」與「不含群組」） */
export const isSingleGroup = groupId => !!groupId && groupId !== NO_GROUP

/** 「看群組報表」列；from 讓報表的返回鍵回到原本的頁面 */
export const groupReportRowHtml = (groupId, from) => `
    <a href="#group?id=${encodeURIComponent(groupId)}&from=${from}" class="ios-row ios-settings-link group-report-link">
        <span>看群組報表</span>
        <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
    </a>`

/** 目前帳本的群組，新的在前 */
export async function loadFilterGroups(dataService) {
    if (typeof dataService.getAllGroupMeta !== 'function') return []
    const groups = await dataService.getAllGroupMeta(
        dataService.activeLedgerId ?? null
    )
    return [...groups].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

/** 日期範圍是否仍是選群組時自動帶入的（使用者之後沒有改過） */
export function isAutoGroupPeriod({
    period,
    customStartDate,
    customEndDate,
    groupPeriod,
}) {
    return (
        !!groupPeriod &&
        period === 'custom' &&
        customStartDate === groupPeriod.startDate &&
        customEndDate === groupPeriod.endDate
    )
}

/**
 * 切換群組：選了群組就改看它從第一筆到最後一筆的整段日期，
 * 取消時回到原本的期間（使用者改過日期則維持不動）。直接修改 filters。
 */
export async function switchGroup(dataService, filters, groupId) {
    const dates =
        isSingleGroup(groupId)
            ? (await dataService.getGroupRecords(groupId))
                  .map(r => r.date)
                  .filter(Boolean)
                  .sort()
            : []
    if (isAutoGroupPeriod(filters))
        Object.assign(filters, filters.groupPeriod.previous)
    filters.groupPeriod = null
    filters.groupId = groupId
    if (!dates.length) return

    const startDate = dates[0]
    const endDate = dates[dates.length - 1]
    const { period, customStartDate, customEndDate } = filters
    filters.groupPeriod = {
        startDate,
        endDate,
        previous: { period, customStartDate, customEndDate },
    }
    Object.assign(filters, {
        period: 'custom',
        customStartDate: startDate,
        customEndDate: endDate,
    })
}
