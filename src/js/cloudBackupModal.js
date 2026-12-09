/**
 * 設定頁「自動備份到 Cloudflare」的設定框，以及加密備份檔的密碼輸入框。
 */
import { escapeHTML, showToast, customConfirm } from './utils.js'
import {
    getCloudConfig,
    saveCloudConfig,
    getCloudLastAt,
    uploadCloudBackup,
    fetchLatestCloudBackup,
    isCloudReady,
} from './cloudBackup.js'
import { formatLastBackup } from './backupService.js'

export function cloudBackupSubtitle() {
    const cfg = getCloudConfig()
    if (!isCloudReady(cfg)) return '未開啟・每天自動加密備份，可搭配捷徑存到 iCloud'
    return `已開啟・上次上傳：${formatLastBackup(getCloudLastAt())}`
}

function sheet(inner, id) {
    const modal = document.createElement('div')
    modal.id = id
    modal.className = 'fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4'
    modal.innerHTML = `<div class="bg-wabi-surface rounded-[32px] max-w-sm w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true">${inner}</div>`
    document.body.appendChild(modal)
    return modal
}

const inputCls = 'w-full bg-wabi-bg border border-wabi-border text-wabi-text-primary rounded-2xl px-4 py-3 text-[16px]'

/** 要求輸入備份密碼；取消回傳 null */
export function promptPassphrase(message = '這是加密備份檔，請輸入備份密碼。') {
    return new Promise(resolve => {
        const modal = sheet(
            `<h3 class="text-lg font-bold text-wabi-text-primary mb-2">備份密碼</h3>
             <p class="text-[15px] text-wabi-text-secondary mb-4">${escapeHTML(message)}</p>
             <input type="password" id="passphrase-input" class="${inputCls}" autocomplete="current-password">
             <div class="flex gap-3 mt-5">
               <button id="passphrase-ok" class="flex-1 bg-wabi-primary text-white font-bold py-3 rounded-full">確定</button>
               <button id="passphrase-cancel" class="px-6 bg-wabi-bg text-wabi-text-primary py-3 rounded-full">取消</button>
             </div>`,
            'passphrase-modal'
        )
        const input = modal.querySelector('#passphrase-input')
        const done = v => {
            modal.remove()
            resolve(v)
        }
        modal.querySelector('#passphrase-ok').addEventListener('click', () => done(input.value || null))
        modal.querySelector('#passphrase-cancel').addEventListener('click', () => done(null))
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') done(input.value || null)
        })
        setTimeout(() => input.focus(), 50)
    })
}

/**
 * @param {object} dataService
 * @param {{ importFile: (file: File) => Promise<void>, onChange?: Function }} hooks
 */
export function showCloudBackupModal(dataService, { importFile, onChange } = {}) {
    const cfg = getCloudConfig()
    const modal = sheet(
        `<h3 class="text-lg font-bold text-wabi-text-primary mb-1">自動備份到 Cloudflare</h3>
         <p class="text-[13px] text-wabi-text-secondary mb-4">開啟 App 或切到背景時自動上傳（最多每 30 分鐘一次）。內容在手機上先加密，Cloudflare 看不到內容。</p>
         <label class="flex items-center justify-between py-2 mb-2">
           <span class="text-[17px] text-wabi-text-primary">開啟自動備份</span>
           <span class="ios-switch"><input type="checkbox" id="cloud-enabled" role="switch" ${cfg.enabled ? 'checked' : ''}><span class="ios-switch-track" aria-hidden="true"></span></span>
         </label>
         <label class="block text-[13px] text-wabi-text-secondary mb-1" for="cloud-token">存取權杖（Cloudflare 的 BACKUP_TOKEN）</label>
         <input type="password" id="cloud-token" class="${inputCls} mb-3" autocomplete="off" value="${escapeHTML(cfg.token)}">
         <label class="block text-[13px] text-wabi-text-secondary mb-1" for="cloud-pass">備份密碼（用來加密，忘記就無法還原）</label>
         <input type="password" id="cloud-pass" class="${inputCls}" autocomplete="new-password" value="${escapeHTML(cfg.passphrase)}">
         <p id="cloud-status" class="text-[13px] text-wabi-text-secondary mt-3">上次上傳：${formatLastBackup(getCloudLastAt())}</p>
         <div class="flex flex-col gap-2 mt-5">
           <button id="cloud-save" class="bg-wabi-primary text-white font-bold py-3 rounded-full">儲存並立即備份</button>
           <button id="cloud-restore" class="bg-wabi-bg text-wabi-text-primary py-3 rounded-full">從雲端還原</button>
           <button id="cloud-close" class="text-wabi-text-secondary py-2">關閉</button>
         </div>`,
        'cloud-backup-modal'
    )
    const read = () => ({
        enabled: modal.querySelector('#cloud-enabled').checked,
        token: modal.querySelector('#cloud-token').value.trim(),
        passphrase: modal.querySelector('#cloud-pass').value,
    })
    const status = modal.querySelector('#cloud-status')
    const close = () => {
        modal.remove()
        onChange?.()
    }
    modal.querySelector('#cloud-close').addEventListener('click', close)
    modal.addEventListener('click', e => {
        if (e.target === modal) close()
    })

    modal.querySelector('#cloud-save').addEventListener('click', async e => {
        const next = read()
        saveCloudConfig(next)
        if (!next.enabled) {
            showToast('已關閉自動備份', 'info')
            close()
            return
        }
        if (!next.token || next.passphrase.length < 8) {
            showToast('請填寫權杖，備份密碼至少 8 個字', 'error')
            return
        }
        const btn = e.currentTarget
        btn.disabled = true
        status.textContent = '正在加密並上傳…'
        try {
            await uploadCloudBackup(dataService, next)
            status.textContent = '上次上傳：今天'
            showToast('已上傳加密備份', 'success')
        } catch (err) {
            status.textContent = `上傳失敗：${err.message}`
            showToast(err.message || '上傳失敗', 'error')
        } finally {
            btn.disabled = false
        }
    })

    modal.querySelector('#cloud-restore').addEventListener('click', async () => {
        const cur = read()
        if (!cur.token || !cur.passphrase) {
            showToast('請先填寫權杖與備份密碼', 'error')
            return
        }
        if (!(await customConfirm('從雲端還原會覆蓋這台裝置上所有現有資料，確定要繼續嗎？', '從雲端還原'))) return
        status.textContent = '正在下載並解密…'
        try {
            const file = await fetchLatestCloudBackup(cur)
            saveCloudConfig(cur)
            modal.remove()
            await importFile(file)
        } catch (err) {
            status.textContent = `還原失敗：${err.message}`
            showToast(err.message || '還原失敗', 'error')
        }
    })
}
