/**
 * 底部 AI 記帳列：首頁／明細頁在 Tab Bar 上方常駐一條輸入列。
 *
 * - 輸入「午餐便當 120」按 ↑（或鍵盤「傳送」）→ 前往 #add?ai=文字，
 *   新增頁會自動執行 AI 語意分析填單，仍由使用者按「儲存」確認。
 * - 🎤：iPhone 主畫面 App 的網頁語音辨識不可靠 → 聚焦輸入框改用鍵盤聽寫；
 *   其他瀏覽器 → 前往 #add?voice=1 開啟原本的語音 Modal。
 * - 打字時輸入列貼到鍵盤上方（沿用 floatingInputBar）。
 * 僅在 AI 記帳開啟時、手機版面顯示（桌機由 CSS 隱藏）。
 */
import { attachFloatingInputBar } from './floatingInputBar.js'
import { navigateTo } from './navigation.js'

export const AI_BAR_PAGES = new Set(['home', 'records'])
export const AI_BAR_PLACEHOLDER = '例如：午餐便當 120'
const DICTATION_PLACEHOLDER = '點鍵盤上的 🎤 說出記帳內容'

/** 這一頁是否顯示 AI 記帳列 */
export function shouldShowAiBar(pageName, aiEnabled) {
    return !!aiEnabled && AI_BAR_PAGES.has(pageName)
}

/** 送出文字要前往的新增頁網址；空白回傳空字串 */
export function buildAiAddHash(text) {
    const t = String(text ?? '').trim()
    return t ? `#add?ai=${encodeURIComponent(t)}` : ''
}

export class AiQuickBar {
    /**
     * @param {object} opts
     * @param {() => boolean} opts.isAiEnabled
     * @param {() => boolean} [opts.preferDictation] 🎤 是否改用鍵盤聽寫
     * @param {(hash: string) => void} [opts.navigate]
     */
    constructor({ isAiEnabled, preferDictation = () => false, navigate = navigateTo } = {}) {
        this.isAiEnabled = isAiEnabled || (() => false)
        this.preferDictation = preferDictation
        this.navigate = navigate
        this.el = null
        this.input = null
        this._detachFloating = null
    }

    mount(parent = document.body) {
        if (this.el) return this.el
        const el = document.createElement('div')
        el.id = 'ai-quick-bar'
        el.className = 'ai-quick-bar'
        el.hidden = true
        el.innerHTML = `
            <form class="ai-quick-bar__pill" autocomplete="off">
                <i class="fa-solid fa-wand-magic-sparkles ai-quick-bar__icon" aria-hidden="true"></i>
                <input class="ai-quick-bar__input" type="text" enterkeyhint="send"
                    placeholder="${AI_BAR_PLACEHOLDER}" aria-label="AI 記帳">
                <button type="button" class="ai-quick-bar__mic" aria-label="語音輸入">
                    <i class="fa-solid fa-microphone"></i>
                </button>
                <button type="submit" class="ai-quick-bar__send" aria-label="送出" disabled>
                    <i class="fa-solid fa-arrow-up"></i>
                </button>
            </form>`
        parent.appendChild(el)
        this.el = el
        this.input = el.querySelector('.ai-quick-bar__input')
        this.sendBtn = el.querySelector('.ai-quick-bar__send')
        const form = el.querySelector('form')

        this.input.addEventListener('input', () => this._syncSendState())
        this.input.addEventListener('blur', () => {
            this.input.placeholder = AI_BAR_PLACEHOLDER
        })
        form.addEventListener('submit', (e) => {
            e.preventDefault()
            this.submit()
        })
        el.querySelector('.ai-quick-bar__mic').addEventListener('click', () => this.onMic())

        this._detachFloating = attachFloatingInputBar({ row: el, input: this.input })
        return el
    }

    _syncSendState() {
        this.sendBtn.disabled = !this.input.value.trim()
    }

    /** 依目前頁面顯示／隱藏 */
    update(pageName) {
        if (!this.el) return
        const show = shouldShowAiBar(pageName, this.isAiEnabled())
        this.el.hidden = !show
        document.body.classList.toggle('has-ai-bar', show)
        if (!show && document.activeElement === this.input) this.input.blur()
    }

    submit() {
        const hash = buildAiAddHash(this.input.value)
        if (!hash) return
        this.input.value = ''
        this._syncSendState()
        this.input.blur()
        this.navigate(hash)
    }

    onMic() {
        if (this.preferDictation()) {
            // 需在點擊事件中同步 focus，iOS 才會跳出鍵盤
            this.input.placeholder = DICTATION_PLACEHOLDER
            this.input.focus()
            return
        }
        this.navigate('#add?voice=1')
    }

    destroy() {
        this._detachFloating?.()
        this.el?.remove()
        this.el = null
        document.body.classList.remove('has-ai-bar')
    }
}
