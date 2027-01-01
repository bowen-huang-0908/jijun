/* global process */
// iOS 26 風格底部面板（.app-sheet）的共用外框
import { closeModalWithAnimation, escapeHTML } from './utils.js'

/** 面板外框 HTML：左上 ✕、右上 ✓（有 confirmId 時） */
function sheetPanelHtml({
    title,
    body,
    cancelId,
    confirmId = '',
    confirmIcon = 'fa-check',
    confirmLabel = '儲存',
}) {
    return `
      <div class="app-sheet__panel animate-slide-up" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}">
        <div class="app-sheet__header">
          <button type="button" id="${cancelId}" class="app-sheet__btn" aria-label="關閉"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
          <h3 class="app-sheet__title truncate">${escapeHTML(title)}</h3>
          ${
              confirmId
                  ? `<button type="button" id="${confirmId}" class="app-sheet__btn app-sheet__btn--primary" aria-label="${escapeHTML(confirmLabel)}"><i class="fa-solid ${confirmIcon}" aria-hidden="true"></i></button>`
                  : '<span class="app-sheet__btn-spacer"></span>'
          }
        </div>
        <div class="app-sheet__body">${body}</div>
      </div>`
}

/** 開啟一次性底部面板，點背景或 ✕ 關閉；關閉後從 DOM 移除 */
export function openAppSheet({ id = '', zClass = 'z-50', onClose = null, ...options }) {
    const modal = document.createElement('div')
    if (id) modal.id = id
    modal.className = `app-sheet fixed inset-0 bg-black/40 ${zClass} flex items-end justify-center animate-fade-in`
    modal.innerHTML = sheetPanelHtml(options)
    document.body.appendChild(modal)
    const close = () => {
        if (modal._isClosing) return
        onClose?.()
        closeModalWithAnimation(modal)
    }
    modal
        .querySelector(`#${options.cancelId}`)
        .addEventListener('click', close)
    modal.addEventListener('click', e => {
        if (e.target === modal) close()
    })
    return { modal, close }
}

/** 常駐於頁面、預設隱藏的底部面板（欄位值在收合後仍保留） */
export function staticSheetHtml({ id, ...options }) {
    return `<div id="${id}" class="app-sheet fixed inset-0 bg-black/40 z-50 flex items-end justify-center animate-fade-in hidden">${sheetPanelHtml(options)}</div>`
}

/** 開關常駐面板；收合時播放滑出動畫後才隱藏 */
export function toggleStaticSheet(sheet, open) {
    if (!sheet) return
    const panel = sheet.firstElementChild
    clearTimeout(sheet._hideTimer)
    const setClosing = closing => {
        sheet.classList.toggle('animate-fade-in', !closing)
        sheet.classList.toggle('animate-fade-out', closing)
        panel.classList.toggle('animate-slide-up', !closing)
        panel.classList.toggle('animate-slide-down', closing)
    }
    if (open) {
        setClosing(false)
        sheet.classList.remove('hidden')
        return
    }
    if (sheet.classList.contains('hidden')) return
    if (typeof process !== 'undefined' && process.env?.VITEST) {
        sheet.classList.add('hidden')
        return
    }
    setClosing(true)
    sheet._hideTimer = setTimeout(() => sheet.classList.add('hidden'), 200)
}
