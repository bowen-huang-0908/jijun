const ME = 'me'
const DEFAULT_NOTE = '聚餐分帳'
const NEW_GROUP = '__new__'

const esc = str =>
    String(str ?? '').replace(
        /[&<>"']/g,
        m =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            })[m]
    )

const money = amount =>
    `$${Number(amount).toLocaleString('zh-TW', { maximumFractionDigits: 2 })}`

/** 本地時區的今天（toISOString 是 UTC，台灣早上 8 點前會變成昨天） */
const today = () => {
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * 計算每個人要付的金額：有填金額的照填，沒填的平分剩下的。
 * 以「分」為單位計算避免浮點誤差；總額與已填金額都是整數時只分到元。
 * @param {number} total
 * @param {Array<{ id: string|number, amount: string }>} people
 * @returns {{ shares: Map<string|number, number>, rest: number, blanks: number }}
 *   rest：扣掉已填金額後還沒分的金額（負數代表超過總額）
 */
export function computeShares(total, people) {
    const cents = value => Math.round((parseFloat(value) || 0) * 100)
    const filled = people.filter(p => String(p.amount).trim() !== '')
    const blank = people.filter(p => String(p.amount).trim() === '')
    const totalCents = cents(total)
    const restCents =
        totalCents - filled.reduce((sum, p) => sum + cents(p.amount), 0)
    const shares = new Map(filled.map(p => [p.id, cents(p.amount) / 100]))

    const unit = totalCents % 100 === 0 && restCents % 100 === 0 ? 100 : 1
    const units = Math.max(0, restCents) / unit
    const base = blank.length ? Math.floor(units / blank.length) : 0
    const extra = blank.length ? units % blank.length : 0
    blank.forEach((p, i) => {
        shares.set(p.id, ((base + (i < extra ? 1 : 0)) * unit) / 100)
    })
    return { shares, rest: restCents / 100, blanks: blank.length }
}

export default {
    meta: {
        id: 'com.walkingfish.bill_splitter',
        name: '分帳神器',
        version: '2.1',
        description: '聚餐旅遊分帳：選人就平分，也能指定每個人的金額、加入群組。',
        author: 'The walking fish 步行魚',
        icon: 'fa-file-invoice-dollar',
        permissions: ['data:read', 'data:write', 'ui'],
    },

    init(context) {
        this.ctx = context
        this.ctx.ui.registerPage('split-bill', '分帳神器', container =>
            this.render(container)
        )

        this.ctx.ui.registerHomeWidget(
            'com.walkingfish.bill_splitter',
            container => {
                container.innerHTML = `
                <div class="split-widget" id="open-splitter-widget" role="button" tabindex="0">
                    <span class="ios-row-icon ios-row-icon--lg split-widget__icon"><i class="fa-solid fa-calculator" aria-hidden="true"></i></span>
                    <span class="split-widget__text">
                        <span class="split-widget__title">分帳神器</span>
                        <span class="split-widget__sub">選人就平分，自動記下誰欠誰</span>
                    </span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </div>`
                container
                    .querySelector('#open-splitter-widget')
                    .addEventListener('click', () => {
                        this.ctx.ui.navigateTo('#split-bill')
                    })
            }
        )
    },

    async render(container) {
        // 先放外框，路由的進場動畫才有目標；資料讀完再填內容
        container.innerHTML =
            '<div class="page active ios-grouped-page split-page px-4 py-4 pb-24 md:pb-8 max-w-3xl mx-auto"></div>'
        const page = container.firstElementChild

        const { data, ui } = this.ctx
        const multiAccount = (await data.isMultiAccountEnabled?.()) || false
        const [contacts, categories, accounts, groups] = await Promise.all([
            data.getContacts(),
            data.getCategories('expense'),
            multiAccount ? data.getAccounts() : [],
            data.getActiveGroups?.() ?? null, // null：沒開啟群組功能
        ])
        if (!page.isConnected) return // 讀取期間已離開此頁

        const defaultCategory =
            categories.find(c => c.id === 'food') ||
            categories.find(c => c.id === 'others') ||
            categories[0]

        // 唯一的狀態來源；people 依加入順序排列
        const state = {
            payer: ME,
            people: [{ id: ME, name: '我', amount: '' }],
        }
        const everyone = () => [{ id: ME, name: '我' }, ...contacts]
        const nameOf = id => everyone().find(p => p.id === id)?.name || ''
        const byKey = key => everyone().find(p => String(p.id) === key)

        page.innerHTML = `
            <div class="flex items-center justify-between mb-4">
                <button type="button" id="split-back" class="app-sheet__btn" aria-label="返回"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
                <h1 class="app-sheet__title">分帳</h1>
                <span class="app-sheet__btn-spacer"></span>
            </div>

            <label class="split-amount">
                <span class="split-amount__label">總金額</span>
                <span class="split-amount__row">
                    <span aria-hidden="true">$</span>
                    <input type="number" inputmode="decimal" id="split-amount" min="0" step="any" placeholder="0">
                </span>
            </label>

            <h2 class="ios-section-header">誰付的錢</h2>
            <div id="split-payer" class="split-chips" role="group" aria-label="誰付的錢"></div>

            <h2 class="ios-section-header">分給誰</h2>
            <div id="split-people" class="split-chips" role="group" aria-label="分給誰"></div>
            <div class="ios-group split-add">
                <div class="ios-row">
                    <input type="text" id="split-new-name" class="split-input" maxlength="50" placeholder="加入其他人的名字" aria-label="加入其他人的名字" autocomplete="off">
                    <button type="button" id="split-add-btn" class="debt-pay-btn">加入</button>
                </div>
            </div>

            <h2 class="ios-section-header">每個人的金額</h2>
            <div id="split-shares" class="ios-group split-fields"></div>
            <p class="ios-section-footer">直接平分。有人金額不同時，填他的金額，其他人會平分剩下的。</p>

            <div class="ios-group split-fields split-info">
                <label class="ios-row">
                    <span>項目</span>
                    <input type="text" id="split-note" class="split-field" maxlength="100" placeholder="${DEFAULT_NOTE}" autocomplete="off">
                </label>
                <label class="ios-row">
                    <span>分類</span>
                    <select id="split-category" class="split-field">
                        ${categories.map(c => `<option value="${esc(c.id)}" ${c === defaultCategory ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                    </select>
                </label>
                <label class="ios-row">
                    <span>日期</span>
                    <input type="date" id="split-date" class="split-field" value="${today()}">
                </label>
                ${
                    accounts.length
                        ? `<label class="ios-row" id="split-account-row">
                    <span>付款帳戶</span>
                    <select id="split-account" class="split-field">
                        ${accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}
                    </select>
                </label>`
                        : ''
                }
                ${
                    groups
                        ? `<label class="ios-row">
                    <span>群組</span>
                    <select id="split-group" class="split-field">
                        <option value="">不加入</option>
                        ${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}
                        <option value="${NEW_GROUP}">新增群組…</option>
                    </select>
                </label>
                <label class="ios-row hidden" id="split-group-name-row">
                    <span>群組名稱</span>
                    <input type="text" id="split-group-name" class="split-field" maxlength="50" placeholder="例如：花蓮旅行" autocomplete="off">
                </label>`
                        : ''
                }
            </div>

            <div class="split-result">
                <p id="split-summary" aria-live="polite"></p>
                <button type="button" id="split-save" class="debt-primary-btn">儲存</button>
            </div>`

        const $ = selector => page.querySelector(selector)
        const amountInput = $('#split-amount')
        const saveBtn = $('#split-save')

        /** 目前的分帳結果；error 有值時不能儲存 */
        const evaluate = () => {
            const total = parseFloat(amountInput.value) || 0
            const { shares, rest, blanks } = computeShares(total, state.people)
            const iPaid = state.payer === ME
            const debts = iPaid
                ? state.people
                      .filter(p => p.id !== ME && shares.get(p.id) > 0)
                      .map(p => ({ ...p, share: shares.get(p.id) }))
                : []
            const myShare = shares.get(ME) || 0

            let error = ''
            if (!(total > 0)) error = '先輸入總金額'
            else if (state.people.some(p => parseFloat(p.amount) < 0))
                error = '金額不能是負數'
            else if (!state.people.some(p => p.id !== ME))
                error = '選擇要一起分的人'
            else if (rest < 0) error = `超過總金額 ${money(-rest)}`
            else if (blanks === 0 && rest > 0)
                error = `還有 ${money(rest)} 沒分完`
            else if (iPaid && debts.length === 0) error = '其他人的金額都是 0'
            else if (!iPaid && myShare === 0)
                error = '你沒有分攤，不需要記帳'
            return { shares, iPaid, debts, myShare, error }
        }

        const update = () => {
            const { shares, iPaid, debts, myShare, error } = evaluate()
            page.querySelectorAll('[data-share]').forEach(input => {
                const person = byKey(input.dataset.share)
                input.placeholder = String(shares.get(person.id) ?? 0)
            })
            const summary = $('#split-summary')
            const isMismatch = /^(超過|還有|金額不能)/.test(error)
            summary.classList.toggle('text-wabi-expense', isMismatch)
            summary.textContent =
                error ||
                (iPaid
                    ? [
                          ...debts.map(p => `${p.name}欠我 ${money(p.share)}`),
                          ...(myShare > 0
                              ? [`我自己 ${money(myShare)}`]
                              : []),
                      ].join('、')
                    : `我欠${nameOf(state.payer)} ${money(myShare)}`)
            saveBtn.disabled = !!error
        }

        const chip = (person, selected) =>
            `<button type="button" class="debt-chip ${selected ? 'is-selected' : ''}" data-person="${esc(person.id)}" aria-pressed="${selected}">${esc(person.name)}</button>`

        const renderPeople = () => {
            $('#split-payer').innerHTML = everyone()
                .map(p => chip(p, p.id === state.payer))
                .join('')
            $('#split-people').innerHTML = everyone()
                .map(p => chip(p, state.people.some(x => x.id === p.id)))
                .join('')
            $('#split-shares').innerHTML = state.people.length
                ? state.people
                      .map(
                          p => `
                <label class="ios-row">
                    <span class="truncate">${esc(p.name)}</span>
                    <span class="split-share"><span aria-hidden="true">$</span><input type="number" inputmode="decimal" min="0" step="any" class="split-field" data-share="${esc(p.id)}" value="${esc(p.amount)}"></span>
                </label>`
                      )
                      .join('')
                : '<p class="app-sheet__empty">還沒有選人</p>'
            // 朋友付錢時，我的帳戶沒有動用
            $('#split-account-row')?.classList.toggle(
                'hidden',
                state.payer !== ME
            )
            update()
        }

        const include = person => {
            if (!state.people.some(p => p.id === person.id))
                state.people.push({ ...person, amount: '' })
        }

        $('#split-back').addEventListener('click', () => ui.navigateTo('#home'))
        amountInput.addEventListener('input', update)

        $('#split-payer').addEventListener('click', e => {
            const person = byKey(
                e.target.closest('[data-person]')?.dataset.person
            )
            if (!person) return
            state.payer = person.id
            // 付錢的人通常也要分攤，先幫忙選起來（可再取消）
            include(person)
            renderPeople()
        })

        $('#split-people').addEventListener('click', e => {
            const person = byKey(
                e.target.closest('[data-person]')?.dataset.person
            )
            if (!person) return
            if (state.people.some(p => p.id === person.id))
                state.people = state.people.filter(p => p.id !== person.id)
            else include(person)
            renderPeople()
        })

        $('#split-shares').addEventListener('input', e => {
            const person = state.people.find(
                p => String(p.id) === e.target.dataset.share
            )
            if (!person) return
            person.amount = e.target.value
            update()
        })

        const nameInput = $('#split-new-name')
        const addBtn = $('#split-add-btn')
        const addPerson = async () => {
            const name = nameInput.value.trim()
            if (!name || addBtn.disabled) return
            addBtn.disabled = true
            try {
                let person = contacts.find(
                    c =>
                        (c.name || '').trim().toLowerCase() ===
                        name.toLowerCase()
                )
                if (!person) {
                    person = { id: await data.addContact({ name }), name }
                    contacts.push(person)
                }
                include(person)
                nameInput.value = ''
                renderPeople()
            } catch (err) {
                console.error('[BillSplitter] 新增聯絡人失敗:', err)
                ui.showToast('新增聯絡人失敗', 'error')
            } finally {
                addBtn.disabled = false
            }
        }
        addBtn.addEventListener('click', addPerson)
        nameInput.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault()
                addPerson()
            }
        })

        const groupSelect = $('#split-group')
        groupSelect?.addEventListener('change', () => {
            const isNew = groupSelect.value === NEW_GROUP
            $('#split-group-name-row').classList.toggle('hidden', !isNew)
            if (isNew) $('#split-group-name').focus()
        })
        /** 選到的群組 id；「新增群組」會在這時建立，並改選它，重按儲存不會重複建立 */
        const resolveGroupId = async () => {
            if (groupSelect?.value !== NEW_GROUP)
                return groupSelect?.value || null
            const name = $('#split-group-name').value.trim()
            const id = await data.addGroup(name)
            groupSelect.add(new Option(name, id), groupSelect.options.length - 1)
            groupSelect.value = id
            $('#split-group-name-row').classList.add('hidden')
            return id
        }

        saveBtn.addEventListener('click', async () => {
            const result = evaluate()
            if (result.error || saveBtn.disabled) return
            const date = $('#split-date').value
            if (!date) {
                ui.showToast('請選擇日期', 'error')
                return
            }
            if (
                groupSelect?.value === NEW_GROUP &&
                !$('#split-group-name').value.trim()
            ) {
                ui.showToast('請輸入群組名稱', 'error')
                $('#split-group-name').focus()
                return
            }
            saveBtn.disabled = true
            const progress = { saved: 0 }
            try {
                await this.save(
                    {
                        ...result,
                        payer: {
                            id: state.payer,
                            name: nameOf(state.payer),
                        },
                        note: $('#split-note').value.trim() || DEFAULT_NOTE,
                        category: $('#split-category').value,
                        date,
                        accountId:
                            accounts.find(
                                a => String(a.id) === $('#split-account')?.value
                            )?.id ?? null,
                        groupId: await resolveGroupId(),
                    },
                    progress
                )
                ui.showToast(`已記下：${$('#split-summary').textContent}`, 'success')
                ui.navigateTo('#home')
            } catch (err) {
                console.error('[BillSplitter] 分帳儲存失敗:', err)
                if (progress.saved > 0) {
                    // 已有部分寫入，重按會重複記帳，所以保持鎖定
                    ui.showToast('只存了一部分，請到明細確認後再補記', 'error')
                } else {
                    ui.showToast('儲存失敗，請稍後再試', 'error')
                    saveBtn.disabled = false
                }
            }
        })

        renderPeople()
    },

    /**
     * 寫入紀錄與欠款。我付錢：每個人的份各記一筆支出＋應收欠款；
     * 朋友付錢：只記我的份＋應付欠款。
     */
    async save(
        {
            iPaid,
            debts,
            myShare,
            payer,
            note,
            category,
            date,
            accountId,
            groupId = null,
        },
        progress = { saved: 0 }
    ) {
        const { data } = this.ctx
        const ledgerId = this.ctx.activeLedgerId()
        // groupStatus 與記帳頁一致：有欠款為 active，自己的消費為 project
        const addRecord = async (
            amount,
            description,
            groupStatus = 'project'
        ) => {
            const id = await data.addRecord({
                ledgerId,
                type: 'expense',
                category,
                amount,
                description,
                date,
                accountId,
                ...(groupId ? { groupId, groupStatus } : {}),
            })
            if (!id) throw new Error('紀錄未建立')
            progress.saved++
            return id
        }
        const addWithDebt = async (type, contactId, amount, description) => {
            const recordId = await addRecord(amount, description, 'active')
            const debtId = await data.addDebt({
                ledgerId,
                type,
                contactId,
                amount,
                date,
                description,
                recordId,
            })
            await data.updateRecord(recordId, { debtId, contactId })
        }

        if (!iPaid) {
            await addWithDebt(
                'payable',
                payer.id,
                myShare,
                `${note} (欠 ${payer.name})`
            )
            return
        }
        for (const person of debts) {
            await addWithDebt(
                'receivable',
                person.id,
                person.share,
                `${note} (${person.name}分攤)`
            )
        }
        if (myShare > 0) await addRecord(myShare, `${note} (我自付)`)
    },
}
