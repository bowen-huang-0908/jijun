// ==================== 願望清單頁面 ====================
// 願望沿用 recurring_transactions store，以選填欄位 isWish 區分且沒有 nextDueDate，
// 不會被自動入帳；不新增 store、不改匯入匯出格式，備份與同步自動涵蓋。
import {
    closeModalWithAnimation,
    customConfirm,
    escapeHTML,
    formatCurrency,
    formatDateToString,
    getSafeBgColorStyle,
    getSafeIconClass,
    showToast,
} from '../utils.js'
import {
    BASE_CURRENCY,
    buildFxFields,
    convertToTwd,
    createRateResolver,
    ensureRates,
    formatForeignAmount,
    formatRate,
    formatRateDate,
    getCachedRates,
    getCurrencyName,
    pushRecentCurrency,
} from '../currencyService.js'
import { openCurrencyPicker } from '../currencyPicker.js'
import { formatDueDate, getTwdAmount } from './subscriptionsPage.js'

const DAY_MS = 24 * 60 * 60 * 1000

const isForeign = wish =>
    !!wish?.originalCurrency && wish.originalCurrency !== BASE_CURRENCY

/** 使用者輸入的網址 → 可安全開啟的 http(s) 網址；空字串回傳 ''，無效回傳 null */
export function normalizeWishUrl(input) {
    const text = String(input || '').trim()
    if (!text) return ''
    const withScheme = /^[a-z][a-z\d+.-]*:/i.test(text)
        ? text
        : `https://${text}`
    try {
        const url = new URL(withScheme)
        if (!['http:', 'https:'].includes(url.protocol)) return null
        return url.hostname.includes('.') ? url.href : null
    } catch {
        return null
    }
}

/** 放進清單多久了 */
export function formatWishAge(createdDate, today) {
    const days = Math.round(
        (Date.parse(today) - Date.parse(createdDate)) / DAY_MS
    )
    if (!(days >= 0)) return ''
    return days === 0 ? '今天加入' : `想了 ${days} 天`
}

/** 還沒買：最想要的在前，其餘新的在前；已買到：最近買的在前 */
export function splitWishes(items) {
    const wishes = items.filter(item => item.isWish)
    const wanted = wishes
        .filter(wish => !wish.purchasedDate)
        .sort(
            (a, b) =>
                Number(!!b.wishStarred) - Number(!!a.wishStarred) ||
                (b.createdDate || '').localeCompare(a.createdDate || '') ||
                b.id - a.id
        )
    const bought = wishes
        .filter(wish => wish.purchasedDate)
        .sort(
            (a, b) =>
                b.purchasedDate.localeCompare(a.purchasedDate) || b.id - a.id
        )
    return { wanted, bought }
}

export class WishlistPage {
    constructor(app) {
        this.app = app
    }

    destroy() {
        document.getElementById('wish-modal')?.remove()
        document.getElementById('wish-buy-modal')?.remove()
    }

    async render() {
        const { wanted, bought } = splitWishes(
            await this.app.dataService.getRecurringTransactions()
        )
        const today = formatDateToString(new Date())
        const total = wanted.reduce((sum, wish) => sum + getTwdAmount(wish), 0)
        const unpriced = wanted.filter(wish => !getTwdAmount(wish)).length

        this.app.appContainer.innerHTML = `
            <div class="page active ios-grouped-page subscriptions-page wishlist-page px-4 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <div class="flex items-center justify-between mb-6">
                    <a href="#settings" class="app-sheet__btn" aria-label="返回設定"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
                    <h1 class="app-sheet__title">願望清單</h1>
                    <button type="button" id="add-wish-btn" class="app-sheet__btn" aria-label="新增願望"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
                </div>
                ${
                    wanted.length === 0
                        ? `<div class="ios-group subscriptions-empty">
                            <p class="subscriptions-empty__title">${bought.length ? '目前沒有想買的東西' : '還沒有願望'}</p>
                            <p class="subscriptions-empty__text">先把想買的東西放進來，想清楚再買。買到時可以順手記一筆支出。</p>
                        </div>`
                        : `<div class="ios-group subscriptions-summary">
                            <p class="subscriptions-summary__label">全部買下來</p>
                            <p id="wishlist-total" class="subscriptions-summary__amount ios-tabular">${formatCurrency(Math.round(total))}</p>
                            <p class="subscriptions-summary__label">${wanted.length} 件${unpriced ? `，其中 ${unpriced} 件還沒填價格` : ''}</p>
                        </div>
                        <h2 class="ios-section-header">想買</h2>
                        <div id="wishlist-wanted" class="ios-group">${wanted.map(wish => this._rowHtml(wish, today)).join('')}</div>`
                }
                ${
                    bought.length
                        ? `<h2 class="ios-section-header">已買到</h2>
                        <div id="wishlist-bought" class="ios-group">${bought.map(wish => this._rowHtml(wish, today)).join('')}</div>`
                        : ''
                }
            </div>
        `

        const page = this.app.appContainer
        const find = id =>
            [...wanted, ...bought].find(wish => String(wish.id) === id)
        page.querySelector('#add-wish-btn').addEventListener('click', () =>
            this.showWishModal()
        )
        page.querySelectorAll('.wish-row').forEach(row => {
            const open = () => this.showWishModal(find(row.dataset.id))
            row.addEventListener('click', e => {
                if (!e.target.closest('button')) open()
            })
            row.addEventListener('keydown', e => {
                if (e.target !== row) return
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                open()
            })
        })
        page.querySelectorAll('.buy-wish-btn').forEach(btn => {
            btn.addEventListener('click', () =>
                this.showBuyModal(find(btn.closest('.wish-row').dataset.id))
            )
        })
    }

    _rowHtml(wish, today) {
        const cat = this.app.categoryManager.getCategoryById(
            'expense',
            wish.category
        )
        const { style, className } = getSafeBgColorStyle(
            cat?.color || 'bg-gray-400'
        )
        const isBought = !!wish.purchasedDate
        const amount = isBought
            ? Number(wish.purchasedAmount) || 0
            : getTwdAmount(wish)
        const sub = [
            isBought
                ? `${formatDueDate(wish.purchasedDate, today)}買到`
                : formatWishAge(wish.createdDate, today),
            !isBought && isForeign(wish) && wish.originalAmount
                ? `${wish.originalCurrency} ${formatForeignAmount(wish.originalAmount)}`
                : '',
            wish.wishNote,
        ]
            .filter(Boolean)
            .join(' · ')
        return `
            <div class="ios-row ios-settings-link debt-row wish-row" data-id="${escapeHTML(String(wish.id))}" role="button" tabindex="0">
                <span class="ios-row-icon ${className}" ${style ? `style="${style}"` : ''}><i class="${getSafeIconClass(cat?.icon, 'fa-solid fa-gift')}" aria-hidden="true"></i></span>
                <span class="app-sheet__label">
                    <span class="debt-row__name truncate">${wish.wishStarred && !isBought ? '<i class="fa-solid fa-star wish-star" role="img" aria-label="最想要"></i>' : ''}${escapeHTML(wish.description)}</span>
                    <span class="debt-row__sub truncate">${escapeHTML(sub)}</span>
                </span>
                <span class="debt-row__right">
                    <span class="ios-tabular ${isBought || !amount ? 'debt-row__settled' : ''}">${amount ? formatCurrency(amount) : '未定價'}</span>
                    ${isBought ? '' : `<button type="button" class="buy-wish-btn debt-pay-btn" aria-label="買到了：${escapeHTML(wish.description)}">買到了</button>`}
                </span>
            </div>`
    }

    _openSheet({ id, title, cancelId, saveId, body }) {
        document.getElementById(id)?.remove()
        const modal = document.createElement('div')
        modal.id = id
        modal.className =
            'app-sheet fixed inset-0 bg-black/40 z-50 flex items-end justify-center animate-fade-in'
        modal.innerHTML = `
            <div class="app-sheet__panel animate-slide-up" role="dialog" aria-modal="true" aria-label="${title}">
                <div class="app-sheet__header">
                    <button type="button" id="${cancelId}" class="app-sheet__btn" aria-label="取消"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    <h3 class="app-sheet__title">${title}</h3>
                    <button type="button" id="${saveId}" class="app-sheet__btn app-sheet__btn--primary" aria-label="儲存"><i class="fa-solid fa-check" aria-hidden="true"></i></button>
                </div>
                <div class="app-sheet__body">${body}</div>
            </div>`
        document.body.appendChild(modal)
        const close = () => closeModalWithAnimation(modal)
        modal.querySelector(`#${cancelId}`).addEventListener('click', close)
        modal.addEventListener('click', e => {
            if (e.target === modal) close()
        })
        return { modal, close }
    }

    /** 幣別＋價格兩列；搭配 _bindPrice 使用 */
    _priceRowsHtml(wish, label, placeholder) {
        const amount = isForeign(wish)
            ? wish.originalAmount
            : Number(wish?.amount) || ''
        return `
            <button type="button" class="wish-currency ios-row">
                <span>幣別</span>
                <span class="app-sheet__field"></span>
                <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
            </button>
            <label class="ios-row">
                <span>${label}</span>
                <input type="number" inputmode="decimal" min="0" step="any" class="wish-amount app-sheet__field" placeholder="${placeholder}" value="${escapeHTML(String(amount || ''))}">
            </label>`
    }

    /** 綁定幣別選擇與換算提示，回傳目前價格的讀取函式 */
    _bindPrice(modal, wish) {
        const button = modal.querySelector('.wish-currency')
        const input = modal.querySelector('.wish-amount')
        const hint = modal.querySelector('.wish-fx-hint')
        let currency = isForeign(wish) ? wish.originalCurrency : BASE_CURRENCY
        let fx = isForeign(wish)
            ? { rate: wish.exchangeRate, date: wish.exchangeRateDate }
            : null

        const update = () => {
            button.querySelector('.app-sheet__field').textContent =
                currency === BASE_CURRENCY
                    ? getCurrencyName(currency)
                    : `${currency} ${getCurrencyName(currency)}`
            hint.classList.toggle('hidden', !fx)
            if (!fx) return
            const twd = convertToTwd(input.value, fx.rate)
            hint.textContent = `${twd > 0 ? `約 ${formatCurrency(twd)}，` : ''}1 ${currency} = ${formatRate(fx.rate)}（${formatRateDate(fx.date)}）`
        }
        update()
        input.addEventListener('input', update)
        if (fx) {
            ensureRates().then(rates => {
                const rate = rates?.rates?.[currency]
                if (!rate || currency === BASE_CURRENCY) return
                fx = { rate, date: rates.date }
                update()
            })
        }
        button.addEventListener('click', async () => {
            const picker = openCurrencyPicker({
                current: currency,
                rates: getCachedRates(),
                onRefresh: () => ensureRates({ force: true }),
                onSelect: async code => {
                    let nextFx = null
                    if (code !== BASE_CURRENCY) {
                        const rates = await ensureRates()
                        const rate = rates?.rates?.[code]
                        if (!rate) {
                            showToast('無法取得匯率，請連線後再試', 'error')
                            return
                        }
                        nextFx = { rate, date: rates.date }
                    }
                    pushRecentCurrency(code)
                    currency = code
                    fx = nextFx
                    update()
                },
            })
            const rates = await ensureRates()
            if (rates) picker.refresh(rates)
        })

        return () => ({
            currency,
            fx,
            value: parseFloat(input.value) || 0,
        })
    }

    _categoryRowHtml(selected) {
        const categories =
            this.app.categoryManager.getAllCategories('expense')
        return `
            <label class="ios-row">
                <span>分類</span>
                <select class="wish-category app-sheet__field">
                    ${categories.map(cat => `<option value="${escapeHTML(String(cat.id))}" ${String(cat.id) === String(selected ?? categories[0]?.id) ? 'selected' : ''}>${escapeHTML(cat.name)}</option>`).join('')}
                </select>
            </label>`
    }

    _switchRowHtml(id, label, checked) {
        return `
            <label class="ios-row justify-between" for="${id}">
                <span>${label}</span>
                <span class="ios-switch">
                    <input type="checkbox" id="${id}" role="switch" ${checked ? 'checked' : ''}>
                    <span class="ios-switch-track" aria-hidden="true"></span>
                </span>
            </label>`
    }

    async showWishModal(wish = null) {
        const { dataService } = this.app
        const isBought = !!wish?.purchasedDate
        const savedUrl = normalizeWishUrl(wish?.wishUrl)
        const { modal, close } = this._openSheet({
            id: 'wish-modal',
            title: wish ? '編輯願望' : '新增願望',
            cancelId: 'cancel-wish-btn',
            saveId: 'save-wish-btn',
            body: `
                <section>
                    <div class="ios-group app-sheet__fields">
                        <label class="ios-row">
                            <span>想買什麼</span>
                            <input type="text" id="wish-name" class="app-sheet__field" placeholder="例如 降噪耳機" autocomplete="off" value="${escapeHTML(wish?.description ?? '')}">
                        </label>
                        ${
                            isBought
                                ? `<div class="ios-row"><span>實際價格</span><span class="app-sheet__field">${formatCurrency(wish.purchasedAmount || 0)}</span></div>
                        <div class="ios-row"><span>購買日期</span><span class="app-sheet__field">${escapeHTML(formatDueDate(wish.purchasedDate, formatDateToString(new Date())))}</span></div>`
                                : this._priceRowsHtml(wish, '價格', '選填')
                        }
                    </div>
                    ${isBought ? '' : '<p class="wish-fx-hint app-sheet__footnote hidden" aria-live="polite"></p>'}
                </section>
                <section>
                    <div class="ios-group app-sheet__fields">
                        ${isBought ? '' : this._switchRowHtml('wish-starred', '最想要', wish?.wishStarred)}
                        ${this._categoryRowHtml(wish?.category)}
                        <label class="ios-row">
                            <span>連結</span>
                            <input type="url" inputmode="url" id="wish-url" class="app-sheet__field" placeholder="選填" autocomplete="off" autocapitalize="off" value="${escapeHTML(wish?.wishUrl ?? '')}">
                        </label>
                        <label class="ios-row">
                            <span>備註</span>
                            <input type="text" id="wish-note" class="app-sheet__field" placeholder="選填" autocomplete="off" value="${escapeHTML(wish?.wishNote ?? '')}">
                        </label>
                    </div>
                </section>
                ${
                    wish
                        ? `<section>
                    <div class="ios-group app-sheet__fields">
                        ${savedUrl ? `<a id="open-wish-url" class="ios-row ios-settings-link justify-center" href="${escapeHTML(savedUrl)}" target="_blank" rel="noopener noreferrer"><span class="text-wabi-accent">開啟連結</span></a>` : ''}
                        ${isBought ? '<button type="button" id="restore-wish-btn" class="ios-row ios-settings-link justify-center"><span class="text-wabi-accent">移回想買</span></button>' : ''}
                        <button type="button" id="delete-wish-btn" class="ios-row ios-settings-link justify-center"><span class="text-wabi-expense">刪除</span></button>
                    </div>
                    ${isBought ? '<p class="app-sheet__footnote">移回或刪除都不會動到已記下的支出。</p>' : ''}
                </section>`
                        : ''
                }`,
        })
        const field = name => modal.querySelector(`#wish-${name}`)
        const readPrice = isBought ? null : this._bindPrice(modal, wish)

        modal
            .querySelector('#restore-wish-btn')
            ?.addEventListener('click', async () => {
                await dataService.updateRecurringTransaction(wish.id, {
                    purchasedDate: null,
                    purchasedAmount: null,
                })
                close()
                showToast('已移回想買')
                await this.render()
            })
        modal
            .querySelector('#delete-wish-btn')
            ?.addEventListener('click', async () => {
                const confirmed = await customConfirm(
                    `確定要刪除「${wish.description}」嗎？`,
                    '刪除願望'
                )
                if (!confirmed) return
                await dataService.deleteRecurringTransaction(wish.id)
                close()
                showToast('已刪除')
                await this.render()
            })

        const saveBtn = modal.querySelector('#save-wish-btn')
        saveBtn.addEventListener('click', async () => {
            const description = field('name').value.trim()
            const wishUrl = normalizeWishUrl(field('url').value)
            if (!description) return showToast('請輸入想買什麼', 'error')
            if (wishUrl === null)
                return showToast('連結格式不正確', 'error')

            const data = {
                description,
                category: modal.querySelector('.wish-category').value,
                wishUrl,
                wishNote: field('note').value.trim(),
            }
            // 已買到的項目以實際價格為準，不再改預估價格
            if (readPrice) {
                const { currency, fx, value } = readPrice()
                if (value < 0) return showToast('價格不能是負數', 'error')
                data.amount = fx ? convertToTwd(value, fx.rate) : value
                Object.assign(
                    data,
                    buildFxFields({
                        currency,
                        originalAmount: value,
                        rate: fx?.rate,
                        rateDate: fx?.date,
                        clear: isForeign(wish),
                    })
                )
            }
            if (field('starred')) data.wishStarred = field('starred').checked

            saveBtn.disabled = true
            try {
                if (wish) {
                    await dataService.updateRecurringTransaction(wish.id, data)
                } else {
                    await dataService.addRecurringTransaction({
                        ...data,
                        isWish: true,
                        type: 'expense',
                        createdDate: formatDateToString(new Date()),
                        nextDueDate: null,
                        skipRules: null,
                    })
                }
                close()
                showToast(wish ? '已更新' : '已加入願望清單')
                await this.render()
            } catch (error) {
                console.error('儲存願望失敗:', error)
                showToast('儲存失敗，請再試一次', 'error')
                saveBtn.disabled = false
            }
        })
    }

    /** 買到了：填實際價格，可同時記一筆支出 */
    async showBuyModal(wish) {
        const { dataService } = this.app
        const today = formatDateToString(new Date())
        const advancedMode = !!(
            await dataService.getSetting('advancedAccountModeEnabled')
        )?.value
        const accounts = advancedMode ? await dataService.getAccounts() : []

        const { modal, close } = this._openSheet({
            id: 'wish-buy-modal',
            title: '買到了',
            cancelId: 'cancel-buy-btn',
            saveId: 'confirm-buy-btn',
            body: `
                <section>
                    <p class="debt-sheet-heading">${escapeHTML(wish.description)}</p>
                    <div class="ios-group app-sheet__fields">
                        ${this._priceRowsHtml(wish, '實際價格', '0')}
                        <label class="ios-row">
                            <span>日期</span>
                            <input type="date" id="buy-date" class="app-sheet__field" max="${today}" value="${today}">
                        </label>
                    </div>
                    <p class="wish-fx-hint app-sheet__footnote hidden" aria-live="polite"></p>
                </section>
                <section>
                    <div class="ios-group app-sheet__fields">
                        ${this._switchRowHtml('buy-record', '同時記一筆支出', true)}
                    </div>
                    <p class="app-sheet__footnote">已經記過帳的話，關掉就不會重複。</p>
                </section>
                <section id="buy-record-fields">
                    <div class="ios-group app-sheet__fields">
                            ${this._categoryRowHtml(wish.category)}
                            ${
                                accounts.length
                                    ? `<label class="ios-row">
                                <span>帳戶</span>
                                <select id="buy-account" class="app-sheet__field">${accounts.map(acc => `<option value="${acc.id}">${escapeHTML(acc.name)}</option>`).join('')}</select>
                            </label>`
                                    : ''
                            }
                    </div>
                </section>`,
        })
        const readPrice = this._bindPrice(modal, wish)
        const recordSwitch = modal.querySelector('#buy-record')
        recordSwitch.addEventListener('change', () => {
            modal
                .querySelector('#buy-record-fields')
                .classList.toggle('hidden', !recordSwitch.checked)
        })

        const confirmBtn = modal.querySelector('#confirm-buy-btn')
        // 支出已寫入但標記失敗時，重試不可再記一筆
        let recorded = false
        confirmBtn.addEventListener('click', async () => {
            const date = modal.querySelector('#buy-date').value
            const { currency, fx: latestFx, value } = readPrice()
            if (!(value > 0)) return showToast('請輸入實際價格', 'error')
            if (!date) return showToast('請選擇日期', 'error')
            if (date > today) return showToast('日期不能晚於今天', 'error')

            confirmBtn.disabled = true
            try {
                // 外幣依購買日匯率換算，查不到就用面板上的匯率
                const fx = latestFx
                    ? (await createRateResolver({ today })(currency, date)) ||
                      latestFx
                    : null
                const amount = fx ? convertToTwd(value, fx.rate) : value
                if (!(amount > 0)) {
                    showToast('換算後不到 1 元，請確認金額與幣別', 'error')
                    confirmBtn.disabled = false
                    return
                }
                const withRecord = recordSwitch.checked
                if (withRecord && !recorded) {
                    const category =
                        modal.querySelector('.wish-category').value
                    await dataService.addRecord({
                        type: 'expense',
                        category,
                        amount,
                        description: wish.description,
                        date,
                        accountId:
                            parseInt(
                                modal.querySelector('#buy-account')?.value,
                                10
                            ) || null,
                        ...buildFxFields({
                            currency,
                            originalAmount: value,
                            rate: fx?.rate,
                            rateDate: fx?.date,
                        }),
                    })
                    recorded = true
                }
                await dataService.updateRecurringTransaction(wish.id, {
                    purchasedDate: date,
                    purchasedAmount: amount,
                })
                close()
                showToast(
                    withRecord
                        ? `已買到，並記下 ${formatCurrency(amount)}`
                        : '已移到「已買到」'
                )
                await this.render()
            } catch (error) {
                console.error('標記買到失敗:', error)
                showToast('儲存失敗，請再試一次', 'error')
                confirmBtn.disabled = false
            }
        })
    }
}
