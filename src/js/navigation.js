/**
 * App 內切頁（hash 路由）的統一入口。
 *
 * 為什麼不用 `window.location.hash = '#x'`：
 * iPhone「加入主畫面」模式實測，原生 hash 導覽（點 <a href="#x"> 或指定 location.hash）
 * 會讓整個 App 重新載入、短暫閃白；Safari 分頁內則不會。
 * 改用 history.pushState 換網址，再手動派發 hashchange，
 * 讓 router、recordsList 等既有 hashchange 監聽照常運作。
 *
 * @param {string} hash 目標，例如 '#records'、'records'、'#add?id=3'
 */
export function navigateTo(hash) {
    if (typeof window === 'undefined') return
    const raw = String(hash ?? '')
    const target = raw.startsWith('#') ? raw : `#${raw}`
    if (window.location.hash === target) return

    const oldURL = window.location.href
    try {
        window.history.pushState(null, '', target)
    } catch {
        // pushState 不可用時退回原生行為
    }

    // 某些環境（例如測試替換了 window.location）pushState 不會反映到 location：退回原生指定
    if (window.location.href === oldURL) {
        window.location.hash = target
        return
    }

    window.dispatchEvent(
        new HashChangeEvent('hashchange', {
            oldURL,
            newURL: window.location.href,
        })
    )
}
