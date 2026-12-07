import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    ACTION_WIDTH,
    computeOffset,
    resolveRelease,
    attachSwipeToDelete,
} from '../../src/js/swipeActions.js'

// jsdom 沒有完整的 PointerEvent：用一般 Event 補上需要的欄位
function pointer(target, type, { x = 0, y = 0, id = 1, kind = 'touch' } = {}) {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { clientX: x, clientY: y, pointerId: id, pointerType: kind })
    target.dispatchEvent(e)
    return e
}

function click(target) {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(e)
    return e
}

function buildList() {
    const container = document.createElement('div')
    container.innerHTML = ['1', '2']
        .map(
            id => `
        <div class="swipe-row" data-swipeable data-record-id="${id}">
            <div class="swipe-actions"><button class="swipe-delete-btn" tabindex="-1">刪除</button></div>
            <a class="ios-row" href="#add?id=${id}"><span class="label">紀錄 ${id}</span></a>
        </div>`
        )
        .join('')
    document.body.appendChild(container)
    container.querySelectorAll('.swipe-row').forEach(row => {
        row.getBoundingClientRect = () => ({ width: 300 })
    })
    return container
}

/** 模擬一次左滑：從 startX 拖到 endX 後放開 */
function swipe(el, startX, endX, y = 100) {
    pointer(el, 'pointerdown', { x: startX, y })
    pointer(el, 'pointermove', { x: startX - 10, y })
    pointer(el, 'pointermove', { x: endX, y })
    pointer(el, 'pointerup', { x: endX, y })
}

describe('computeOffset / resolveRelease', () => {
    it('只能往左滑（偏移量不會大於 0）', () => {
        expect(computeOffset(0, 50, 300)).toBe(0)
        expect(computeOffset(0, -30, 300)).toBe(-30)
    })

    it('超過按鈕寬度後加阻尼，且不超過整列寬度', () => {
        const past = computeOffset(0, -ACTION_WIDTH - 100, 300)
        expect(past).toBeGreaterThan(-ACTION_WIDTH - 100)
        expect(past).toBeLessThan(-ACTION_WIDTH)
        expect(computeOffset(0, -2000, 300)).toBe(-300)
    })

    it('放開時：過半按鈕寬度展開、不足回彈、超過 60% 列寬直接刪除', () => {
        expect(resolveRelease(-10, 300)).toBe('close')
        expect(resolveRelease(-ACTION_WIDTH / 2, 300)).toBe('open')
        expect(resolveRelease(-180, 300)).toBe('delete')
    })
})

describe('attachSwipeToDelete', () => {
    let container
    let onDelete
    let detach

    beforeEach(() => {
        container = buildList()
        onDelete = vi.fn().mockResolvedValue(false)
        detach = attachSwipeToDelete(container, { onDelete })
    })

    afterEach(() => {
        detach()
        container.remove()
        vi.restoreAllMocks()
    })

    const row = id => container.querySelector(`.swipe-row[data-record-id="${id}"]`)
    const content = id => row(id).querySelector('.ios-row')

    it('左滑超過門檻 → 展開並顯示刪除鈕', () => {
        swipe(content('1'), 250, 180)
        expect(row('1').classList.contains('is-swiping')).toBe(true)
        expect(content('1').style.transform).toContain(`-${ACTION_WIDTH}px`)
        expect(row('1').querySelector('.swipe-delete-btn').tabIndex).toBe(0)
    })

    it('滑動距離不足 → 回彈', () => {
        swipe(content('1'), 250, 230)
        expect(row('1').classList.contains('is-swiping')).toBe(false)
        expect(content('1').style.transform).toBe('')
    })

    it('垂直移動為主 → 不當作左滑（交給捲動）', () => {
        pointer(content('1'), 'pointerdown', { x: 200, y: 100 })
        pointer(content('1'), 'pointermove', { x: 195, y: 140 })
        pointer(content('1'), 'pointerup', { x: 195, y: 140 })
        expect(row('1').classList.contains('is-swiping')).toBe(false)
    })

    it('滑動後緊接的 click 被攔下（不會進入編輯頁）', () => {
        swipe(content('1'), 250, 180)
        const e = click(content('1'))
        expect(e.defaultPrevented).toBe(true)
    })

    it('一般點擊不受影響', () => {
        pointer(content('2'), 'pointerdown', { x: 200, y: 100 })
        pointer(content('2'), 'pointerup', { x: 200, y: 100 })
        const e = click(content('2'))
        expect(e.defaultPrevented).toBe(false)
    })

    it('點已展開的列 → 只收合、不導覽', () => {
        swipe(content('1'), 250, 180)
        click(content('1')) // 吃掉滑動那次 click
        pointer(content('1'), 'pointerdown', { x: 100, y: 100 })
        pointer(content('1'), 'pointerup', { x: 100, y: 100 })
        const e = click(content('1'))
        expect(e.defaultPrevented).toBe(true)
        expect(row('1').classList.contains('is-swiping')).toBe(false)
    })

    it('同時只開一列：滑開第 2 列時第 1 列收合', () => {
        swipe(content('1'), 250, 180)
        swipe(content('2'), 250, 180)
        expect(row('1').classList.contains('is-swiping')).toBe(false)
        expect(row('2').classList.contains('is-swiping')).toBe(true)
    })

    it('按刪除鈕 → 呼叫 onDelete 並帶紀錄 id；取消則收合', async () => {
        swipe(content('1'), 250, 180)
        click(row('1').querySelector('.swipe-delete-btn'))
        expect(onDelete).toHaveBeenCalledWith('1', row('1'))
        await Promise.resolve()
        await Promise.resolve()
        expect(row('1').classList.contains('is-swiping')).toBe(false)
    })

    it('拉到超過 60% 列寬 → 直接觸發刪除', () => {
        swipe(content('1'), 290, 20)
        expect(onDelete).toHaveBeenCalledWith('1', row('1'))
    })

    it('滑鼠拖曳不觸發（只處理觸控）', () => {
        const el = content('1')
        pointer(el, 'pointerdown', { x: 250, y: 100, kind: 'mouse' })
        pointer(el, 'pointermove', { x: 150, y: 100, kind: 'mouse' })
        pointer(el, 'pointerup', { x: 150, y: 100, kind: 'mouse' })
        expect(row('1').classList.contains('is-swiping')).toBe(false)
    })

    it('從螢幕左緣開始的觸控不處理（保留 Safari 返回手勢）', () => {
        swipe(content('1'), 10, -100)
        expect(row('1').classList.contains('is-swiping')).toBe(false)
    })

    it('沒有 data-swipeable 的列（轉帳）不能滑', () => {
        row('2').removeAttribute('data-swipeable')
        swipe(content('2'), 250, 180)
        expect(row('2').classList.contains('is-swiping')).toBe(false)
    })
})
