/**
 * 新增紀錄頁的「項目」編輯框（手機版面）。
 *
 * 項目欄本身停在原位（readonly），點下去才跳出一張卡片：
 * 取消／項目／儲存 + 輸入框 + 歷史項目快選，卡片貼在系統鍵盤正上方，背景頁面不動。
 * 必須在點擊事件中同步 focus，iOS 才會跳出鍵盤。
 */
import { escapeHTML } from './utils.js'

/** 收合動畫長度（需與 main.css 的 item-editor 收合動畫一致） */
export const CLOSE_ANIMATION_MS = 200

/**
 * 從既有紀錄挑出最近用過的項目名稱（不重複），同分類優先。
 * @param {Array<{description?:string,category?:string,type?:string,date?:string,id?:number}>} records
 * @param {{category?:string|null,type?:string,limit?:number}} [opts]
 * @returns {string[]}
 */
export function pickRecentItems(records, { category = null, type, limit = 8 } = {}) {
    if (!Array.isArray(records)) return []
    const sorted = records
        .filter((r) => r && typeof r.description === 'string' && r.description.trim())
        .filter((r) => !type || !r.type || r.type === type)
        .sort((a, b) => {
            const d = String(b.date || '').localeCompare(String(a.date || ''))
            return d !== 0 ? d : (Number(b.id) || 0) - (Number(a.id) || 0)
        })
    const seen = new Set()
    const same = []
    const other = []
    for (const r of sorted) {
        const text = r.description.trim()
        if (seen.has(text)) continue
        seen.add(text)
        ;(category && r.category === category ? same : other).push(text)
    }
    return [...same, ...other].slice(0, limit)
}

/** 鍵盤升起前預估的鍵盤高度比例（iPhone 直式注音／英文鍵盤＋輸入輔助列約 0.42–0.46） */
export const ESTIMATED_KEYBOARD_RATIO = 0.42

/**
 * 計算卡片的 top（版面座標）。
 * - 鍵盤已開：貼在鍵盤正上方。
 * - 鍵盤未開：放在「預估鍵盤頂端」上方。輸入框一開始就在鍵盤會出現的位置之上，
 *   iOS 就不會為了讓輸入框可見而把整個背景頁面往上推；鍵盤實際升起後只微調卡片。
 * @param {{offsetTop:number,height:number}} viewport
 * @param {number} baseHeight 鍵盤出現前的可見高度
 * @param {number} cardHeight
 * @param {number} [gap]
 */
export function computeCardTop(viewport, baseHeight, cardHeight, gap = 10) {
    const keyboardOpen = baseHeight - viewport.height > 120
    const bottom = keyboardOpen
        ? viewport.offsetTop + viewport.height
        : viewport.offsetTop + viewport.height * (1 - ESTIMATED_KEYBOARD_RATIO)
    return Math.round(bottom - cardHeight - gap)
}

/**
 * 開啟項目編輯框。
 * @param {object} opts
 * @param {string} [opts.value] 目前的項目
 * @param {(value: string) => void} opts.onSave
 * @param {() => Promise<string[]>|string[]} [opts.loadSuggestions]
 * @param {() => void} [opts.onClose]
 * @param {VisualViewport} [opts.viewport]
 * @returns {{ close: () => void, el: HTMLElement, input: HTMLInputElement }}
 */
export function openItemEditor({ value = '', onSave, loadSuggestions, onClose, viewport } = {}) {
    const vv = viewport || (typeof window !== 'undefined' ? window.visualViewport : null)
    const overlay = document.createElement('div')
    overlay.className = 'item-editor'
    overlay.innerHTML = `
        <div class="item-editor__backdrop"></div>
        <div class="item-editor__card" role="dialog" aria-label="項目">
            <div class="item-editor__header">
                <button type="button" class="item-editor__cancel">取消</button>
                <span class="item-editor__title">項目</span>
                <button type="button" class="item-editor__save">儲存</button>
            </div>
            <input class="item-editor__input" type="text" enterkeyhint="done"
                placeholder="輸入項目名稱" aria-label="項目名稱" autocomplete="off">
            <div class="item-editor__chips" hidden></div>
        </div>`
    document.body.appendChild(overlay)

    const card = overlay.querySelector('.item-editor__card')
    const input = overlay.querySelector('.item-editor__input')
    const chips = overlay.querySelector('.item-editor__chips')
    input.value = value

    let closed = false
    const baseHeight = Math.max(
        window.innerHeight || 0,
        document.documentElement?.clientHeight || 0,
        vv?.height || 0
    )

    const position = () => {
        if (!vv || closed) return
        card.style.top = `${computeCardTop(vv, baseHeight, card.offsetHeight)}px`
    }

    // 「減少動態效果」或無法偵測（測試環境）時不播動畫、直接移除
    const reduceMotion =
        typeof window.matchMedia !== 'function' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const close = () => {
        if (closed) return
        closed = true
        vv?.removeEventListener('resize', position)
        vv?.removeEventListener('scroll', position)
        try { input.blur() } catch { /* ignore */ }
        onClose?.()
        if (reduceMotion) {
            overlay.remove()
            return
        }
        // 收合動畫：背景淡出、卡片下滑淡出，結束後移除（不阻擋底下的點擊）
        overlay.classList.add('is-closing')
        setTimeout(() => overlay.remove(), CLOSE_ANIMATION_MS)
    }
    const save = () => {
        const v = input.value.trim()
        close()
        onSave?.(v)
    }

    overlay.querySelector('.item-editor__cancel').addEventListener('click', close)
    overlay.querySelector('.item-editor__save').addEventListener('click', save)
    // 點背景：保留已輸入的內容
    overlay.querySelector('.item-editor__backdrop').addEventListener('click', save)
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault()
            save()
        }
    })
    // 快選：按下時不讓輸入框失焦（鍵盤不會收起），點擊直接填入並儲存
    chips.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.item-editor__chip')) e.preventDefault()
    })
    chips.addEventListener('click', (e) => {
        const chip = e.target.closest('.item-editor__chip')
        if (!chip) return
        input.value = chip.dataset.value
        save()
    })

    vv?.addEventListener('resize', position)
    vv?.addEventListener('scroll', position)
    position()
    // 首次定位後才開啟位置過渡：之後鍵盤升起時卡片平滑滑到鍵盤上方，而不是瞬間跳過去
    if (!reduceMotion) requestAnimationFrame(() => card.classList.add('is-tracking'))
    // 同步 focus（仍在使用者點擊事件中）→ iOS 跳出鍵盤
    // preventScroll：不讓瀏覽器為了顯示輸入框而捲動背景頁面
    input.focus({ preventScroll: true })
    try { input.setSelectionRange(input.value.length, input.value.length) } catch { /* ignore */ }

    if (loadSuggestions) {
        Promise.resolve()
            .then(loadSuggestions)
            .then((items) => {
                if (closed || !items?.length) return
                chips.innerHTML = items
                    .map(
                        (t) =>
                            `<button type="button" class="item-editor__chip" data-value="${escapeHTML(t)}">${escapeHTML(t)}</button>`
                    )
                    .join('')
                chips.hidden = false
                position()
            })
            .catch(() => {})
    }

    return { close, el: overlay, input }
}
