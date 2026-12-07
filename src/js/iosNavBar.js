/**
 * iOS 大標題導覽列：大標題捲出畫面後，頂端淡入置中的小標題列。
 *
 * 用法（頁面 render 後呼叫）：
 *   setupLargeTitle({ anchor, largeTitle, getTitle, onTitleClick })
 * - anchor：頁面中 `.ios-navbar-anchor` 元素（高度 0 的 sticky 錨點，內含 `.ios-navbar`）
 * - largeTitle：大標題元素（被觀察是否已捲到小標題列底下）
 * - getTitle：回傳小標題文字（每次收合時重新讀取，跟隨大標題內容變化）
 * - onTitleClick：點擊小標題的行為（可選）
 *
 * 同一時間只保留一個觀察者；頁面重繪時舊的會被自動斷開，避免累積監聽。
 */

const NAVBAR_HEIGHT = 44

let activeObserver = null

export function teardownLargeTitle() {
    if (activeObserver) {
        activeObserver.disconnect()
        activeObserver = null
    }
}

export function setupLargeTitle({ anchor, largeTitle, getTitle, onTitleClick }) {
    teardownLargeTitle()
    if (!anchor || !largeTitle) return
    if (typeof IntersectionObserver === 'undefined') return

    const titleEl = anchor.querySelector('.ios-navbar-title')
    if (titleEl && typeof onTitleClick === 'function') {
        titleEl.addEventListener('click', onTitleClick)
    }

    // body 的 padding-top 就是 safe-area-inset-top（main.css），用它換算小標題列底緣
    const safeTop =
        parseFloat(getComputedStyle(document.body).paddingTop) || 0
    const topInset = Math.round(safeTop + NAVBAR_HEIGHT)

    const observer = new IntersectionObserver(
        entries => {
            if (!largeTitle.isConnected) {
                teardownLargeTitle()
                return
            }
            const entry = entries[entries.length - 1]
            // 只在大標題「往上」離開時收合（往下離開畫面不算）
            const collapsed =
                !entry.isIntersecting && entry.boundingClientRect.top < topInset
            if (collapsed && titleEl && typeof getTitle === 'function') {
                titleEl.firstChild.textContent = getTitle() || ''
            }
            anchor.classList.toggle('is-collapsed', collapsed)
        },
        { rootMargin: `-${topInset}px 0px 0px 0px`, threshold: 0 }
    )
    observer.observe(largeTitle)
    activeObserver = observer
}
