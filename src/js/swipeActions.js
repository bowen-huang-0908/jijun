/**
 * iOS 風格「左滑顯示刪除」：只處理觸控（手指／觸控筆），滑鼠不受影響。
 *
 * 結構（由呼叫端渲染）：
 *   <div class="swipe-row" data-swipeable data-record-id="3">
 *     <div class="swipe-actions"><button class="swipe-delete-btn">…</button></div>
 *     <a class="ios-row …">…</a>          ← 會被平移的內容
 *   </div>
 *
 * 手勢規則：
 * - 水平位移明顯大於垂直位移才鎖定為左右滑；否則交給瀏覽器捲動（CSS `touch-action: pan-y`）。
 * - 放開時滑過 ACTION_WIDTH 一半 → 停在展開位置；否則回彈。
 * - 拉到超過整列寬度 FULL_SWIPE_RATIO → 直接觸發刪除（仍會跳確認）。
 * - 同時只開一列；點其他地方（含已展開的那列）先收合，且不觸發該次點擊的導覽。
 * - 從螢幕左緣 EDGE_GUARD 內開始的觸控不處理，避免與 Safari 返回手勢衝突。
 */

export const ACTION_WIDTH = 80
const LOCK_DISTANCE = 8
const FULL_SWIPE_RATIO = 0.6
const EDGE_GUARD = 24

/** 依手指位移與起始偏移，算出內容應平移的量（≤ 0；超出展開寬度後加阻尼） */
export function computeOffset(startOffset, dx, rowWidth) {
    let next = startOffset + dx
    if (next > 0) next = 0
    const limit = -ACTION_WIDTH
    if (next < limit) {
        // 超過按鈕寬度後阻尼，但仍可拉到觸發全滑刪除
        const over = limit - next
        next = limit - over * 0.6
    }
    const min = -rowWidth
    return Math.max(next, min)
}

/** 放開時決定結果：'delete' | 'open' | 'close' */
export function resolveRelease(offset, rowWidth) {
    if (rowWidth > 0 && -offset >= rowWidth * FULL_SWIPE_RATIO) return 'delete'
    if (-offset >= ACTION_WIDTH / 2) return 'open'
    return 'close'
}

/**
 * 在容器上啟用左滑刪除（事件委派，容器重繪後不需重綁）。
 * @param {HTMLElement} container
 * @param {{ onDelete: (recordId: string, row: HTMLElement) => Promise<boolean> | boolean }} opts
 * @returns {() => void} 解除綁定
 */
export function attachSwipeToDelete(container, { onDelete }) {
    let openRow = null
    let drag = null // { row, content, startX, startY, startOffset, locked, offset, width, pointerId }
    // 手勢結束後短時間內的 click 視為手勢的一部分而攔下（滑動後 iOS 未必會送 click，所以用時間窗而非旗標）
    let suppressClickUntil = 0
    const SUPPRESS_MS = 400
    const suppressClick = () => {
        suppressClickUntil = Date.now() + SUPPRESS_MS
    }

    const contentOf = row => row.querySelector(':scope > .ios-row')
    const deleteBtnOf = row => row.querySelector('.swipe-delete-btn')

    const setOffset = (row, offset, animate) => {
        const content = contentOf(row)
        if (!content) return
        row.classList.toggle('is-swiping', offset < 0)
        content.style.transition = animate ? '' : 'none'
        content.style.transform = offset ? `translate3d(${offset}px,0,0)` : ''
        const btn = deleteBtnOf(row)
        if (btn) btn.tabIndex = offset < 0 ? 0 : -1
    }

    const close = (row, animate = true) => {
        if (!row) return
        setOffset(row, 0, animate)
        if (openRow === row) openRow = null
    }

    const open = row => {
        if (openRow && openRow !== row) close(openRow)
        setOffset(row, -ACTION_WIDTH, true)
        openRow = row
    }

    const runDelete = async row => {
        const id = row.dataset.recordId
        // 先停在展開位置，讓使用者看得到要刪哪一列
        open(row)
        let deleted = false
        try {
            deleted = await onDelete(id, row)
        } catch (e) {
            console.error('Swipe delete failed:', e)
        }
        if (!deleted) close(row)
        else if (openRow === row) openRow = null // 該列已被移除／重繪
    }

    const onPointerDown = e => {
        if (e.pointerType === 'mouse') return
        if (e.target.closest('.swipe-delete-btn')) return
        const row = e.target.closest('.swipe-row[data-swipeable]')
        if (!row || !container.contains(row)) {
            if (openRow) close(openRow)
            return
        }
        if (e.clientX < EDGE_GUARD) return
        let closedOther = false
        if (openRow && openRow !== row) {
            close(openRow)
            closedOther = true
        }
        drag = {
            closedOther,
            row,
            startX: e.clientX,
            startY: e.clientY,
            startOffset: openRow === row ? -ACTION_WIDTH : 0,
            locked: false,
            offset: openRow === row ? -ACTION_WIDTH : 0,
            width: row.getBoundingClientRect().width,
            pointerId: e.pointerId,
        }
    }

    const onPointerMove = e => {
        if (!drag || e.pointerId !== drag.pointerId) return
        const dx = e.clientX - drag.startX
        const dy = e.clientY - drag.startY
        if (!drag.locked) {
            if (Math.abs(dx) < LOCK_DISTANCE && Math.abs(dy) < LOCK_DISTANCE) return
            if (Math.abs(dy) >= Math.abs(dx)) {
                drag = null // 垂直捲動，交給瀏覽器；開著的列順手收合（同 iOS）
                if (openRow) close(openRow)
                return
            }
            drag.locked = true
            try {
                drag.row.setPointerCapture?.(e.pointerId)
            } catch {
                // 某些環境不支援 capture，不影響手勢
            }
        }
        drag.offset = computeOffset(drag.startOffset, dx, drag.width)
        setOffset(drag.row, drag.offset, false)
    }

    const onPointerEnd = e => {
        if (!drag || e.pointerId !== drag.pointerId) return
        const { row, locked, offset, width, closedOther } = drag
        drag = null
        if (!locked) {
            // 單純點擊：若點的是已展開的列，或這一下用來收合別列，就只收合、不導覽
            if (openRow === row) {
                close(row)
                suppressClick()
            } else if (closedOther) {
                suppressClick()
            }
            return
        }
        suppressClick()
        const result = e.type === 'pointercancel' ? 'close' : resolveRelease(offset, width)
        if (result === 'delete') runDelete(row)
        else if (result === 'open') open(row)
        else close(row)
    }

    // capture 階段攔下「滑動後的那次 click」，router 看到 defaultPrevented 就不會導覽
    const onClickCapture = e => {
        const btn = e.target.closest('.swipe-delete-btn')
        if (btn && container.contains(btn)) {
            e.preventDefault()
            e.stopPropagation()
            const row = btn.closest('.swipe-row')
            if (row) runDelete(row)
            return
        }
        if (Date.now() < suppressClickUntil) {
            suppressClickUntil = 0
            e.preventDefault()
            e.stopPropagation()
        }
    }

    // 點列表外任何地方都收合已展開的列
    const onDocPointerDown = e => {
        if (openRow && !container.contains(e.target)) close(openRow)
    }

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('pointermove', onPointerMove)
    container.addEventListener('pointerup', onPointerEnd)
    container.addEventListener('pointercancel', onPointerEnd)
    container.addEventListener('click', onClickCapture, true)
    document.addEventListener('pointerdown', onDocPointerDown, true)

    return () => {
        container.removeEventListener('pointerdown', onPointerDown)
        container.removeEventListener('pointermove', onPointerMove)
        container.removeEventListener('pointerup', onPointerEnd)
        container.removeEventListener('pointercancel', onPointerEnd)
        container.removeEventListener('click', onClickCapture, true)
        document.removeEventListener('pointerdown', onDocPointerDown, true)
    }
}
