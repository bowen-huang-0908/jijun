// 「對方」欄位：一個輸入框＋聯絡人膠囊。點膠囊選人，或直接輸入新名字。
import { escapeHTML } from './utils.js'

const normalize = name => (name || '').trim().toLowerCase()

/** 同名聯絡人直接沿用，否則新增；回傳聯絡人 id */
export async function findOrCreateContact(dataService, name, contacts) {
    const existing = contacts.find(c => normalize(c.name) === normalize(name))
    if (existing) return existing.id
    return dataService.addContact({ name: name.trim() })
}

/**
 * 在 host 內渲染欄位。
 * @returns {{ getName: () => string, resolveId: () => Promise<number> }}
 */
export function renderContactField(
    host,
    { dataService, contacts, inputId, selectedId = null }
) {
    let pickedId = selectedId
    const nameOf = id => contacts.find(c => c.id === id)?.name || ''
    host.innerHTML = `
      <div class="ios-group app-sheet__fields">
        <label class="ios-row">
          <span>對方</span>
          <input type="text" id="${inputId}" class="app-sheet__field" maxlength="50" placeholder="輸入名字" autocomplete="off" value="${escapeHTML(nameOf(selectedId))}">
        </label>
      </div>
      <div class="contact-chips" role="group" aria-label="聯絡人"></div>`
    const input = host.querySelector('input')
    const chips = host.querySelector('.contact-chips')

    const renderChips = () => {
        const query = normalize(input.value)
        const exact = contacts.some(c => normalize(c.name) === query)
        // 已選定或空白時列出全部，輸入中才過濾
        const visible =
            !query || exact
                ? contacts
                : contacts.filter(c => normalize(c.name).includes(query))
        chips.innerHTML = visible
            .map(c => {
                const selected =
                    pickedId !== null
                        ? c.id === pickedId
                        : normalize(c.name) === query
                return `<button type="button" class="debt-chip ${selected ? 'is-selected' : ''}" data-contact-id="${c.id}" aria-pressed="${selected}">${escapeHTML(c.name)}</button>`
            })
            .join('')
        chips.classList.toggle('hidden', visible.length === 0)
    }
    renderChips()

    input.addEventListener('input', () => {
        pickedId = null
        renderChips()
    })
    chips.addEventListener('click', e => {
        const chip = e.target.closest('[data-contact-id]')
        if (!chip) return
        pickedId = Number(chip.dataset.contactId)
        input.value = nameOf(pickedId)
        renderChips()
    })

    return {
        getName: () => input.value.trim(),
        resolveId: async () => {
            const name = input.value.trim()
            if (pickedId !== null && nameOf(pickedId).trim() === name)
                return pickedId
            return findOrCreateContact(dataService, name, contacts)
        },
    }
}
