import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
    isBackupDue,
    formatLastBackup,
    markBackedUp,
    getLastBackupAt,
    snoozeBackupReminder,
    getSnoozeUntil,
    runBackup,
    backupWithUI,
} from '../../src/js/backupService.js'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 9)

describe('isBackupDue', () => {
    it('沒有紀錄時不提醒', () => {
        expect(isBackupDue({ lastBackupAt: null, hasRecords: false, now: NOW })).toBe(false)
    })
    it('有紀錄但從未備份時提醒', () => {
        expect(isBackupDue({ lastBackupAt: null, hasRecords: true, now: NOW })).toBe(true)
    })
    it('未滿 7 天不提醒、滿 7 天提醒', () => {
        expect(isBackupDue({ lastBackupAt: NOW - 6 * DAY, hasRecords: true, now: NOW })).toBe(false)
        expect(isBackupDue({ lastBackupAt: NOW - 7 * DAY, hasRecords: true, now: NOW })).toBe(true)
    })
    it('稍後提醒期間不提醒', () => {
        expect(isBackupDue({ lastBackupAt: null, snoozeUntil: NOW + 1, hasRecords: true, now: NOW })).toBe(false)
    })
})

describe('formatLastBackup', () => {
    it('依天數顯示', () => {
        expect(formatLastBackup(null, NOW)).toBe('尚未備份')
        expect(formatLastBackup(NOW - 1000, NOW)).toBe('今天')
        expect(formatLastBackup(NOW - DAY, NOW)).toBe('昨天')
        expect(formatLastBackup(NOW - 3 * DAY, NOW)).toBe('3 天前')
    })
})

describe('備份時間儲存', () => {
    beforeEach(() => localStorage.clear())
    it('markBackedUp 記錄時間並清除稍後提醒', () => {
        snoozeBackupReminder(NOW)
        expect(getSnoozeUntil()).toBe(NOW + DAY)
        markBackedUp(NOW)
        expect(getLastBackupAt()).toBe(NOW)
        expect(getSnoozeUntil()).toBeNull()
    })
})

describe('runBackup', () => {
    const blob = new Blob(['{}'], { type: 'application/json' })
    const ds = () => ({ exportData: vi.fn(async () => ({ blob, filename: '記帳資料_2026-12-09.json' })) })

    beforeEach(() => {
        localStorage.clear()
        vi.restoreAllMocks()
    })

    it('支援分享檔案時走分享面板並記錄備份時間', async () => {
        const share = vi.fn(async () => {})
        vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share })
        const d = ds()
        await expect(runBackup(d)).resolves.toBe('shared')
        expect(d.exportData).toHaveBeenCalledWith({ returnBlob: true })
        expect(share.mock.calls[0][0].files[0].name).toBe('記帳資料_2026-12-09.json')
        expect(getLastBackupAt()).not.toBeNull()
        vi.unstubAllGlobals()
    })

    it('使用者取消分享時不記錄', async () => {
        const err = Object.assign(new Error('x'), { name: 'AbortError' })
        vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share: vi.fn(async () => { throw err }) })
        await expect(runBackup(ds())).resolves.toBe('cancelled')
        expect(getLastBackupAt()).toBeNull()
        vi.unstubAllGlobals()
    })

    it('NotAllowedError 時回傳 needs-tap，再點一次可完成', async () => {
        const err = Object.assign(new Error('x'), { name: 'NotAllowedError' })
        const share = vi.fn().mockRejectedValueOnce(err).mockResolvedValueOnce()
        vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share })
        const res = await runBackup(ds())
        expect(res.status).toBe('needs-tap')
        await expect(res.share()).resolves.toBe('shared')
        vi.unstubAllGlobals()
    })

    it('不支援分享時退回下載', async () => {
        vi.stubGlobal('navigator', { ...navigator, canShare: undefined })
        URL.createObjectURL = vi.fn(() => 'blob:x')
        URL.revokeObjectURL = vi.fn()
        await expect(runBackup(ds())).resolves.toBe('downloaded')
        expect(getLastBackupAt()).not.toBeNull()
        vi.unstubAllGlobals()
    })

    it('部分匯出不算完成備份', async () => {
        vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share: vi.fn(async () => {}) })
        await runBackup(ds(), { includeDebts: false })
        expect(getLastBackupAt()).toBeNull()
        vi.unstubAllGlobals()
    })
})

describe('backupWithUI', () => {
    it('匯出失敗時顯示錯誤並回傳 false', async () => {
        const showToast = vi.fn()
        const ok = await backupWithUI(
            { exportData: vi.fn(async () => { throw new Error('boom') }) },
            { showToast, customConfirm: vi.fn() }
        )
        expect(ok).toBe(false)
        expect(showToast).toHaveBeenCalledWith('備份失敗', 'error')
    })
})
