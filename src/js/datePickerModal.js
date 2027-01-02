import { openAppSheet } from './appSheet.js'
import { getDateRange, formatDateToString, escapeHTML } from './utils.js'

const QUICK_RANGES = [
    ['today', '今日'],
    ['last7days', '近 7 日'],
    ['last30days', '近 30 日'],
    ['week', '本週'],
    ['month', '本月'],
    ['lastmonth', '上月'],
    ['quarter', '本季'],
    ['lastquarter', '上季'],
    ['year', '今年'],
]

/** 自訂日期範圍面板：點常用範圍會填入日期，按 ✓ 套用 */
export function createDateRangeModal({
    initialStartDate,
    initialEndDate,
    onApply,
}) {
    const today = formatDateToString(new Date())
    const dateRow = (id, label, value) => `
        <label class="ios-row">
            <span>${label}</span>
            <input type="date" id="${id}" value="${escapeHTML(value || today)}" class="app-sheet__field">
        </label>`

    const { modal, close } = openAppSheet({
        id: 'date-range-modal',
        title: '自訂日期範圍',
        cancelId: 'close-date-modal',
        confirmId: 'apply-custom-date',
        confirmLabel: '套用',
        body: `
            <div class="ios-group app-sheet__fields">
                ${dateRow('custom-start-date', '開始', initialStartDate)}
                ${dateRow('custom-end-date', '結束', initialEndDate)}
            </div>
            <h4 class="ios-section-header">常用範圍</h4>
            <div class="date-range-chips">
                ${QUICK_RANGES.map(([range, label]) => `<button type="button" class="debt-chip quick-date-btn" data-range="${range}">${label}</button>`).join('')}
            </div>`,
    })

    const startInput = modal.querySelector('#custom-start-date')
    const endInput = modal.querySelector('#custom-end-date')
    const applyBtn = modal.querySelector('#apply-custom-date')
    const chips = [...modal.querySelectorAll('[data-range]')]

    // 不同範圍可能剛好是同一段日期（如月初的今日與本月），只標示剛點的那個
    const update = (picked = null) => {
        applyBtn.disabled = !startInput.value || !endInput.value
        const current =
            picked ||
            chips.find(chip => {
                const { startDate, endDate } = getDateRange(chip.dataset.range)
                return (
                    startDate === startInput.value && endDate === endInput.value
                )
            })
        chips.forEach(chip => {
            const selected = chip === current
            chip.classList.toggle('is-selected', selected)
            chip.setAttribute('aria-pressed', String(selected))
        })
    }

    chips.forEach(chip =>
        chip.addEventListener('click', () => {
            const { startDate, endDate } = getDateRange(chip.dataset.range)
            startInput.value = startDate
            endInput.value = endDate
            update(chip)
        })
    )
    startInput.addEventListener('input', () => update())
    endInput.addEventListener('input', () => update())

    applyBtn.addEventListener('click', () => {
        // 開始晚於結束時對調，避免查不到任何紀錄
        const [start, end] = [startInput.value, endInput.value].sort()
        if (!start) return
        onApply(start, end)
        close()
    })

    update()
    return modal
}
