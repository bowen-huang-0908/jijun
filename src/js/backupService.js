/**
 * 一鍵備份：產生完整備份 JSON，透過 iOS 分享面板「儲存到檔案」存進 iCloud Drive。
 * 不支援分享檔案的瀏覽器退回一般下載。上次備份時間存在 localStorage（不進資料庫、不進匯出檔）。
 */
export const LAST_BACKUP_KEY = 'last_backup_at'
export const BACKUP_SNOOZE_KEY = 'backup_reminder_snooze_until'
export const BACKUP_REMIND_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

export function getLastBackupAt(storage = globalThis.localStorage) {
    const v = Number(storage?.getItem(LAST_BACKUP_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
}

export function markBackedUp(now = Date.now(), storage = globalThis.localStorage) {
    storage?.setItem(LAST_BACKUP_KEY, String(now))
    storage?.removeItem(BACKUP_SNOOZE_KEY)
}

export function snoozeBackupReminder(now = Date.now(), storage = globalThis.localStorage) {
    storage?.setItem(BACKUP_SNOOZE_KEY, String(now + DAY_MS))
}

/** 是否該提醒備份：有紀錄、超過 N 天沒備份（或從未備份），且不在「稍後提醒」期間 */
export function isBackupDue({ lastBackupAt, snoozeUntil, hasRecords, now = Date.now(), days = BACKUP_REMIND_DAYS }) {
    if (!hasRecords) return false
    if (snoozeUntil && now < snoozeUntil) return false
    if (!lastBackupAt) return true
    return now - lastBackupAt >= days * DAY_MS
}

export function daysSince(ts, now = Date.now()) {
    return ts ? Math.floor((now - ts) / DAY_MS) : null
}

/** 設定頁顯示用：「今天」「3 天前」「尚未備份」 */
export function formatLastBackup(ts, now = Date.now()) {
    const d = daysSince(ts, now)
    if (d === null) return '尚未備份'
    if (d <= 0) return '今天'
    if (d === 1) return '昨天'
    return `${d} 天前`
}

export function getSnoozeUntil(storage = globalThis.localStorage) {
    const v = Number(storage?.getItem(BACKUP_SNOOZE_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
}

/**
 * 產生備份並分享。回傳 'shared' | 'downloaded' | 'cancelled'。
 * iOS 要求 navigator.share 在點擊後短時間內呼叫；若產檔太久導致 NotAllowedError，
 * 會回傳 { status: 'needs-tap', share } 讓呼叫端再給一個按鈕觸發 share()。
 */
export async function runBackup(dataService, options = {}) {
    const { blob, filename } = await dataService.exportData({ ...options, returnBlob: true })
    // 只有完整備份（四類都勾）才算「已備份」，部分匯出不重設提醒
    const isFull = ['includeRecords', 'includeAccounts', 'includeDebts', 'includeCategories'].every(k => options[k] !== false)
    const mark = () => { if (isFull) markBackedUp() }
    const nav = globalThis.navigator
    const file = typeof File === 'function' ? new File([blob], filename, { type: 'application/json' }) : null

    const share = async () => {
        try {
            await nav.share({ files: [file], title: filename })
            mark()
            return 'shared'
        } catch (e) {
            if (e?.name === 'AbortError') return 'cancelled'
            throw e
        }
    }

    if (file && nav?.canShare?.({ files: [file] })) {
        try {
            return await share()
        } catch (e) {
            if (e?.name === 'NotAllowedError') return { status: 'needs-tap', share }
            throw e
        }
    }

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    mark()
    return 'downloaded'
}

/**
 * 含 UI 的備份流程（toast、需要再點一次時跳確認框）。回傳是否完成備份。
 * @param {object} dataService
 * @param {{ showToast: Function, customConfirm: Function }} ui
 */
export async function backupWithUI(dataService, { showToast, customConfirm }, options = {}) {
    try {
        let result = await runBackup(dataService, options)
        if (result && typeof result === 'object' && result.status === 'needs-tap') {
            const ok = await customConfirm('備份檔已準備好。按「確定」後選「儲存到檔案」，存進 iCloud Drive。', '儲存備份')
            result = ok ? await result.share() : 'cancelled'
        }
        if (result === 'shared') showToast('已備份', 'success')
        else if (result === 'downloaded') showToast('備份檔已下載', 'success')
        return result === 'shared' || result === 'downloaded'
    } catch (e) {
        console.error('備份失敗:', e)
        showToast('備份失敗', 'error')
        return false
    }
}
