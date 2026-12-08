/**
 * 輸入列打字時貼在系統鍵盤上方（底部 AI 記帳列使用；新增頁「項目」已改用 itemEditorSheet.js）。
 *
 * iOS 聚焦底部輸入框時會把可見區域（visual viewport）往下捲（offsetTop > 0），
 * 整個 fixed 頁面看起來被往上推、底部分頁列也浮到鍵盤上。做法：
 * 1. 頁面容器反向位移 offsetTop → 分類圖示等內容留在原位；
 * 2. 項目列以 transform 移到「可見區域底部」（鍵盤正上方）；
 * 3. 打字期間加上 is-typing-item：隱藏日期、帳戶列、數字鍵盤區背景與底部分頁列（CSS）。
 * 鍵盤收起或離開輸入框即全部還原。
 */

/** 系統鍵盤是否開啟（可見區域比版面高度少超過門檻） */
export function isKeyboardOpen(viewport, layoutHeight, threshold = 120) {
    return !!viewport && layoutHeight - viewport.height > threshold
}

/**
 * 計算項目列要位移多少才會貼在鍵盤上方（座標皆為版面座標）。
 * @param {{offsetTop:number,height:number}} viewport visualViewport
 * @param {number} rowTop 項目列（未位移時）的 top
 * @param {number} rowHeight 項目列高度
 * @param {number} gap 與鍵盤的間距
 */
export function computeRowShift(viewport, rowTop, rowHeight, gap = 8) {
    const target = viewport.offsetTop + viewport.height - rowHeight - gap
    return Math.round(target - rowTop)
}

/**
 * @param {object} opts
 * @param {HTMLElement} [opts.wrapper] 頁面 fixed 容器（需抵銷 iOS 捲動時才傳；底部 AI 記帳列不需要）
 * @param {HTMLElement} opts.row 項目列
 * @param {HTMLInputElement} opts.input 項目輸入框
 * @param {VisualViewport} [opts.viewport]
 * @returns {() => void} 清除函式
 */
export function attachFloatingInputBar({ wrapper, row, input, viewport } = {}) {
    const vv = viewport || (typeof window !== 'undefined' ? window.visualViewport : null)
    if (!row || !input || !vv) return () => {}

    let active = false
    // iOS（Safari／主畫面 App）的 window.innerHeight 會跟著鍵盤一起變矮，不能拿來當「版面高度」：
    // 改記住鍵盤出現前的最大可見高度當基準
    const currentHeights = () =>
        Math.max(
            window.innerHeight || 0,
            document.documentElement?.clientHeight || 0,
            vv.height || 0
        )
    let baseHeight = currentHeights()
    const refreshBase = () => {
        // 鍵盤還沒開（沒在打字）時才更新，避免旋轉後基準過時
        if (!active) baseHeight = currentHeights()
    }

    const reset = () => {
        if (!active) return
        active = false
        if (wrapper) wrapper.style.transform = ''
        row.style.transform = ''
        wrapper?.classList.remove('is-typing-item')
        document.body.classList.remove('is-typing-item')
    }

    const update = () => {
        const typing =
            document.activeElement === input &&
            window.innerWidth < 768 &&
            isKeyboardOpen(vv, Math.max(baseHeight, window.innerHeight))
        if (!typing) {
            reset()
            return
        }
        active = true
        wrapper?.classList.add('is-typing-item')
        document.body.classList.add('is-typing-item')
        // 1. 頁面反向位移，抵銷 iOS 的捲動 → 內容留在原位
        if (wrapper) {
            wrapper.style.transform = vv.offsetTop > 0 ? `translateY(${Math.round(vv.offsetTop)}px)` : ''
        }
        // 2. 量測項目列原位，再移到鍵盤正上方
        row.style.transform = ''
        const rect = row.getBoundingClientRect()
        const shift = computeRowShift(vv, rect.top, rect.height)
        row.style.transform = `translateY(${shift}px)`
    }

    // focus 後鍵盤動畫期間會連續觸發 resize / scroll
    const onFocus = () => {
        // focus 當下鍵盤尚未升起：先記下完整高度
        baseHeight = Math.max(baseHeight, currentHeights())
        update()
    }
    const onWindowResize = () => refreshBase()
    const onBlur = () => reset()
    input.addEventListener('focus', onFocus)
    input.addEventListener('blur', onBlur)
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    window.addEventListener('orientationchange', onWindowResize)

    return () => {
        input.removeEventListener('focus', onFocus)
        input.removeEventListener('blur', onBlur)
        vv.removeEventListener('resize', update)
        vv.removeEventListener('scroll', update)
        window.removeEventListener('orientationchange', onWindowResize)
        reset()
    }
}
