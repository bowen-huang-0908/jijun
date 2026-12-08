/**
 * 切頁進場動畫（輕量、只在新頁面進場時播放，不阻塞渲染）。
 *
 * 規則（接近 iOS）：
 * - 分頁列之間切換（首頁／明細／統計／設定）與新增頁：淡入。
 * - 從分頁進入子頁（例如 設定 → 帳戶管理）：由右側輕推入（push）。
 * - 從子頁回到分頁：由左側輕推入（pop）。
 * - 子頁之間：視為 push。
 * - App 第一次載入不播放；prefers-reduced-motion 由 main.css 全域縮短為瞬間。
 *
 * 只有淡入的頁面可以含 position: fixed 元素（transform 會暫時改變 fixed 的定位基準），
 * 所以新增頁與明細頁（含行事曆）一律只淡入。
 */

export const TAB_ROOTS = new Set(['home', 'records', 'stats', 'settings'])
// 含 fixed 元素、不能做位移動畫的頁面
const FADE_ONLY = new Set(['add', 'records'])

const CLASSES = ['page-enter-fade', 'page-enter-push', 'page-enter-pop']

/**
 * @param {string|null} from 前一頁名稱（null = 首次載入）
 * @param {string} to 目標頁名稱
 * @returns {'none'|'fade'|'push'|'pop'}
 */
export function getTransitionType(from, to) {
    if (!from || from === to) return 'none'
    if (FADE_ONLY.has(to) || (FADE_ONLY.has(from) && TAB_ROOTS.has(to))) {
        return 'fade'
    }
    const fromRoot = TAB_ROOTS.has(from)
    const toRoot = TAB_ROOTS.has(to)
    if (fromRoot && toRoot) return 'fade'
    if (!toRoot) return 'push'
    return 'pop'
}

/**
 * 在新頁面的根元素上播放進場動畫；動畫結束即移除 class（不留下 transform）。
 * @param {HTMLElement|null} el
 * @param {'none'|'fade'|'push'|'pop'} type
 */
export function playPageEnter(el, type) {
    if (!el || type === 'none') return
    el.classList.remove(...CLASSES)
    // 強制 reflow，讓同一元素連續切換時動畫能重新開始
    void el.offsetWidth
    const cls = `page-enter-${type}`
    el.classList.add(cls)
    const cleanup = () => el.classList.remove(cls)
    el.addEventListener('animationend', cleanup, { once: true })
    // 保險：若 animationend 沒觸發（元素被替換等），稍後仍移除
    setTimeout(cleanup, 600)
}
