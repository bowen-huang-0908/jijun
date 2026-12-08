/**
 * 新增紀錄頁的系統鍵盤輔助（手機）：
 *
 * 1. 自動跳出鍵盤：iOS 只允許在「使用者點擊的同一個事件」裡 focus() 才會跳出鍵盤，
 *    但新增頁是點擊後才非同步渲染。做法：點 ＋ 的當下先 focus 一個隱藏輸入框把鍵盤叫出來
 *    （primeKeyboard），頁面渲染完再把焦點交給「項目」輸入框（handoffKeyboard）——
 *    焦點在輸入框之間移動時鍵盤會保持開啟。
 * 2. 不遮住數字鍵盤：鍵盤開啟時把整個新增頁縮到「鍵盤上方的可見區域」（fitToVisualViewport）。
 * 3. 點數字鍵盤不收起系統鍵盤：輸入框有焦點時，攔截按鍵的 touchstart / mousedown，
 *    讓焦點留在輸入框，按鍵改在 touchend 觸發（keepFocusWhileTapping）。
 */

/** 以觸控為主要輸入的裝置（手機、平板）；桌機不自動聚焦，避免實體鍵盤數字輸入跑到項目欄 */
export function isTouchPrimary() {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches
    )
}

let proxyInput = null

function getProxyInput() {
    if (proxyInput && proxyInput.isConnected) return proxyInput
    proxyInput = document.createElement('input')
    proxyInput.type = 'text'
    proxyInput.setAttribute('aria-hidden', 'true')
    proxyInput.tabIndex = -1
    proxyInput.className = 'keyboard-primer'
    // font-size ≥ 16px：iOS 才不會在 focus 時放大頁面
    proxyInput.style.cssText =
        'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px;pointer-events:none;'
    document.body.appendChild(proxyInput)
    return proxyInput
}

/** 必須在使用者點擊事件中同步呼叫：先把系統鍵盤叫出來 */
export function primeKeyboard() {
    if (!isTouchPrimary()) return false
    const input = getProxyInput()
    try {
        input.focus({ preventScroll: true })
    } catch {
        input.focus()
    }
    return document.activeElement === input
}

/** 把焦點（與已開啟的鍵盤）交給目標輸入框 */
export function handoffKeyboard(target) {
    if (!target) return false
    try {
        target.focus({ preventScroll: true })
    } catch {
        target.focus()
    }
    if (proxyInput && document.activeElement !== proxyInput) proxyInput.blur()
    return document.activeElement === target
}

/** 新增新紀錄的連結（#add、#add?category=…；編輯 #add?id= 不算） */
export function isNewRecordHref(href) {
    if (!href || !href.startsWith('#add')) return false
    if (href !== '#add' && !href.startsWith('#add?')) return false
    return !/[?&]id=/.test(href)
}

let primerInstalled = false

/** 全域安裝一次：點到「新增紀錄」連結時先叫出鍵盤（capture 階段，早於路由） */
export function installAddKeyboardPrimer(doc = document) {
    if (primerInstalled) return
    primerInstalled = true
    doc.addEventListener(
        'click',
        e => {
            const link = e.target?.closest?.('a[href]')
            if (!link || !isNewRecordHref(link.getAttribute('href'))) return
            // 已在新增頁：＋ 會變成 AI 語音按鈕（開對話框），不要叫出鍵盤
            if ((window.location.hash || '').startsWith('#add')) return
            primeKeyboard()
        },
        true
    )
}

/** 鍵盤是否開啟：可見區域比版面高度少超過 threshold */
export function computeKeyboardInset(viewport, layoutHeight, threshold = 120) {
    if (!viewport) return null
    const hidden = layoutHeight - viewport.height
    if (hidden < threshold) return null
    return {
        top: Math.max(0, Math.round(viewport.offsetTop)),
        bottom: Math.max(0, Math.round(layoutHeight - viewport.offsetTop - viewport.height)),
    }
}

/**
 * 鍵盤開啟時讓 fixed 元素只佔鍵盤上方的可見區域；鍵盤收起時還原。
 * @returns {() => void} 清除函式
 */
export function fitToVisualViewport(el) {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!el || !vv) return () => {}
    const apply = () => {
        const inset = computeKeyboardInset(vv, window.innerHeight)
        if (inset) {
            el.style.top = `${inset.top}px`
            el.style.bottom = `${inset.bottom}px`
            el.classList.add('is-keyboard-open')
        } else {
            el.style.top = ''
            el.style.bottom = ''
            el.classList.remove('is-keyboard-open')
        }
    }
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    apply()
    return () => {
        vv.removeEventListener('resize', apply)
        vv.removeEventListener('scroll', apply)
        el.style.top = ''
        el.style.bottom = ''
        el.classList.remove('is-keyboard-open')
    }
}

/**
 * 輸入框有焦點時，點 container 內的按鍵不讓焦點離開（系統鍵盤保持開啟）。
 * 觸控：攔 touchstart（阻止焦點轉移與後續 click），在 touchend 且手指仍在按鍵上時觸發 onPress。
 * 滑鼠：攔 mousedown 保留焦點，click 照常觸發（由原本的 click 監聽處理）。
 * @returns {() => void} 清除函式
 */
export function keepFocusWhileTapping(container, input, onPress, selector = '.keypad-btn') {
    if (!container || !input) return () => {}
    let pressed = null
    const release = () => {
        if (pressed) pressed.classList.remove('is-pressed')
        pressed = null
    }
    const onTouchStart = e => {
        if (document.activeElement !== input) return
        const btn = e.target?.closest?.(selector)
        if (!btn || !container.contains(btn)) return
        e.preventDefault()
        release()
        pressed = btn
        btn.classList.add('is-pressed')
    }
    const onTouchEnd = e => {
        if (!pressed) return
        e.preventDefault()
        const btn = pressed
        release()
        const t = e.changedTouches && e.changedTouches[0]
        const under = t ? document.elementFromPoint(t.clientX, t.clientY) : btn
        if (under && btn.contains(under)) onPress(btn)
    }
    const onMouseDown = e => {
        if (document.activeElement !== input) return
        if (e.target?.closest?.(selector)) e.preventDefault()
    }
    container.addEventListener('touchstart', onTouchStart, { passive: false })
    container.addEventListener('touchend', onTouchEnd, { passive: false })
    container.addEventListener('touchcancel', release)
    container.addEventListener('mousedown', onMouseDown)
    return () => {
        release()
        container.removeEventListener('touchstart', onTouchStart)
        container.removeEventListener('touchend', onTouchEnd)
        container.removeEventListener('touchcancel', release)
        container.removeEventListener('mousedown', onMouseDown)
    }
}
