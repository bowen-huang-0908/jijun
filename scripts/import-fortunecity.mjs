#!/usr/bin/env node
/**
 * 「記帳城市」CSV → 輕鬆記帳備份 JSON（合併進既有備份，再由 App「匯入」還原）。
 *
 * App 的匯入會「覆蓋」全部資料，所以流程是：
 *   1. App 設定 → 匯出備份（.json）
 *   2. node scripts/import-fortunecity.mjs rates <csv>
 *        抓歷史匯率 → import-output/rates.json（只送出日期與幣別代碼）
 *   3. node scripts/import-fortunecity.mjs build <csv> <備份.json> [--ledger <帳本id>]
 *        依 import-output/category-map.json 對應分類，輸出 import-output/merged-backup.json
 *   4. App 匯入 merged-backup.json
 *
 * 匯率：外幣 → USD 用 ECB（api.frankfurter.dev），USD → TWD 用美國聯準會 FRED DEXTAUS；
 * 取紀錄當天匯率，非營業日用前一個營業日。
 * 外幣紀錄：amount 為換算後台幣（四捨五入到整數），另存 originalCurrency / originalAmount / exchangeRate。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const OUT_DIR = path.resolve('import-output')
const RATES_FILE = path.join(OUT_DIR, 'rates.json')
const MAP_FILE = path.join(OUT_DIR, 'category-map.json')
const BASE_CURRENCY = 'TWD'

// ---------- CSV ----------
export function parseCsv(text) {
    const rows = []
    let row = []
    let field = ''
    let inQuotes = false
    const s = text.replace(/^\uFEFF/, '')
    for (let i = 0; i < s.length; i++) {
        const c = s[i]
        if (inQuotes) {
            if (c === '"') {
                if (s[i + 1] === '"') {
                    field += '"'
                    i++
                } else inQuotes = false
            } else field += c
        } else if (c === '"') inQuotes = true
        else if (c === ',') {
            row.push(field)
            field = ''
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && s[i + 1] === '\n') i++
            row.push(field)
            field = ''
            if (row.length > 1 || row[0] !== '') rows.push(row)
            row = []
        } else field += c
    }
    if (field !== '' || row.length) {
        row.push(field)
        rows.push(row)
    }
    const [header, ...body] = rows
    return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])))
}

/** "2026/11/03 15:04" → { date: '2026-11-03', time: '15:04', ts } */
export function parseRecordedAt(v) {
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/.exec(String(v).trim())
    if (!m) return null
    const [, y, mo, d, hh = '12', mm = '00'] = m
    const date = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
    const ts = new Date(`${date}T${hh.padStart(2, '0')}:${mm}:00+08:00`).getTime()
    return { date, ts }
}

// ---------- 匯率 ----------
async function getJson(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'jijun-import-script' } })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res.json()
}
async function getText(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'jijun-import-script' } })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res.text()
}
const shiftDays = (date, n) => {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}

/** 在 { 'YYYY-MM-DD': value } 中取 ≤ date 的最近一天 */
export function lookupOnOrBefore(series, date) {
    const keys = Object.keys(series).filter((k) => k <= date).sort()
    if (!keys.length) return null
    const k = keys[keys.length - 1]
    // 超過 10 天沒有報價視為缺資料
    if ((new Date(date) - new Date(k)) / 86400000 > 10) return null
    return { date: k, value: series[k] }
}

async function fetchRates(records) {
    const need = new Map() // currency → Set(month)
    for (const r of records) {
        if (r.Currency === BASE_CURRENCY) continue
        const p = parseRecordedAt(r['Recorded At'])
        if (!need.has(r.Currency)) need.set(r.Currency, new Set())
        need.get(r.Currency).add(p.date.slice(0, 7))
    }
    const months = [...new Set([...need.values()].flatMap((s) => [...s]))].sort()
    const usdTwd = {}
    for (const m of months) {
        const start = shiftDays(`${m}-01`, -10)
        const end = shiftDays(`${m}-01`, 40)
        const csv = await getText(
            `https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXTAUS&cosd=${start}&coed=${end}`
        )
        for (const line of csv.trim().split('\n').slice(1)) {
            const [d, v] = line.split(',')
            if (v && v !== '.' && !Number.isNaN(Number(v))) usdTwd[d] = Number(v)
        }
    }
    const usdTo = {} // currency → { date: units per USD }
    for (const [cur, set] of need) {
        usdTo[cur] = {}
        if (cur === 'USD') continue
        for (const m of [...set].sort()) {
            const start = shiftDays(`${m}-01`, -10)
            const end = shiftDays(`${m}-01`, 40)
            const data = await getJson(
                `https://api.frankfurter.dev/v1/${start}..${end}?base=USD&symbols=${cur}`
            )
            for (const [d, rates] of Object.entries(data.rates || {})) usdTo[cur][d] = rates[cur]
        }
    }
    return {
        source: 'ECB via api.frankfurter.dev (X per USD) × FRED DEXTAUS (TWD per USD)',
        fetchedAt: new Date().toISOString(),
        usdTwd,
        usdTo,
    }
}

/** 1 單位外幣 = ? TWD（取當天或前一個營業日） */
export function twdPerUnit(rates, currency, date) {
    if (currency === BASE_CURRENCY) return { rate: 1, date }
    const a = lookupOnOrBefore(rates.usdTwd, date)
    const b = currency === 'USD' ? a && { date: a.date, value: 1 } : lookupOnOrBefore(rates.usdTo[currency] || {}, date)
    if (!a || !b) return null
    return { rate: a.value / b.value, date: a.date < b.date ? a.date : b.date }
}

// ---------- 轉換 ----------
const uuid = () => crypto.randomUUID()

/**
 * 依 category-map 決定一筆紀錄的分類。
 * map 格式：{ newCategories: [{ key, type, name, icon, color }],
 *            categories: { 原分類: { type, category, rules?: [{ pattern, category, type? }], skip?: pattern } } }
 * category 可為內建 id（food）或 "new:<key>"（新建分類）。
 * @returns {{type,category}|{skip:true}|null}
 */
export function resolveCategory(config, csvCategory, note) {
    const entry = config.categories?.[csvCategory]
    if (!entry) return null
    const text = String(note || '')
    if (entry.skip && new RegExp(entry.skip, 'i').test(text)) return { skip: true }
    for (const rule of entry.rules || []) {
        if (new RegExp(rule.pattern, 'i').test(text)) {
            return { type: rule.type || entry.type, category: rule.category }
        }
    }
    return { type: entry.type, category: entry.category }
}

export function buildMerged({ csvRows, backup, rates, categoryMap, ledgerId, makeId = uuid }) {
    const problems = []
    const skipped = []
    const ledger = (backup.ledgers || []).find((l) => l.id === ledgerId)
    if (!ledger) throw new Error(`備份中找不到帳本 id=${ledgerId}`)

    // 新建分類：寫進該帳本的自訂分類（同名沿用既有自訂分類）
    const customCategories = JSON.parse(JSON.stringify(backup.customCategories || {}))
    const ledgerCats = customCategories[String(ledgerId)] || { expense: [], income: [] }
    customCategories[String(ledgerId)] = ledgerCats
    const newIdByKey = new Map()
    const createdCategories = []
    for (const nc of categoryMap.newCategories || []) {
        ledgerCats[nc.type] = ledgerCats[nc.type] || []
        const existing = ledgerCats[nc.type].find((c) => c.name === nc.name)
        if (existing) {
            newIdByKey.set(nc.key, existing.id)
            continue
        }
        const cat = { id: `custom_${makeId()}`, name: nc.name, icon: nc.icon, color: nc.color, isCustom: true }
        ledgerCats[nc.type].push(cat)
        newIdByKey.set(nc.key, cat.id)
        createdCategories.push(nc.name)
    }
    const resolveId = (id) => {
        if (!String(id).startsWith('new:')) return id
        const key = String(id).slice(4)
        if (!newIdByKey.has(key)) throw new Error(`category-map 引用了未定義的新分類：${key}`)
        return newIdByKey.get(key)
    }

    // 帳戶：同帳本同名沿用，否則新建（一般帳戶，起始餘額 0）
    const accounts = [...(backup.accounts || [])]
    let nextAccountId = Math.max(0, ...accounts.map((a) => Number(a.id) || 0)) + 1
    const accountIdByName = new Map(
        accounts.filter((a) => a.ledgerId === ledgerId).map((a) => [a.name, a.id])
    )
    const createdAccounts = []
    const accountFor = (name) => {
        const n = name.trim() || '未分類'
        if (!accountIdByName.has(n)) {
            const acc = {
                id: nextAccountId++,
                name: n,
                type: 'wallet',
                balance: 0,
                icon: 'fa-solid fa-wallet',
                color: 'bg-gray-500',
                ledgerId,
                uuid: uuid(),
            }
            accounts.push(acc)
            createdAccounts.push(n)
            accountIdByName.set(n, acc.id)
        }
        return accountIdByName.get(n)
    }
    const accountUuid = (id) => accounts.find((a) => a.id === id)?.uuid

    const records = [...(backup.records || [])]
    let nextRecordId = Math.max(0, ...records.map((r) => Number(r.id) || 0)) + 1
    const added = []
    for (const [i, r] of csvRows.entries()) {
        const when = parseRecordedAt(r['Recorded At'])
        const mapped = resolveCategory(categoryMap, r.Category, r.note)
        const amountRaw = Number(r.Amount)
        if (mapped?.skip) {
            skipped.push({ line: i + 2, row: r })
            continue
        }
        if (!when || !mapped || !Number.isFinite(amountRaw)) {
            problems.push({ line: i + 2, reason: !when ? '日期' : !mapped ? `分類未對應：${r.Category}` : '金額', row: r })
            continue
        }
        const rec = {
            id: nextRecordId++,
            type: mapped.type,
            category: resolveId(mapped.category),
            amount: Math.abs(amountRaw),
            description: (r.note || '').trim(),
            date: when.date,
            timestamp: when.ts,
            ledgerId,
            uuid: uuid(),
            importSource: 'fortunecity',
        }
        if (r.Currency && r.Currency !== BASE_CURRENCY) {
            const fx = twdPerUnit(rates, r.Currency, when.date)
            if (!fx) {
                problems.push({ line: i + 2, reason: `缺匯率：${r.Currency} ${when.date}`, row: r })
                continue
            }
            rec.originalCurrency = r.Currency
            rec.originalAmount = Math.abs(amountRaw)
            rec.exchangeRate = Number(fx.rate.toFixed(6))
            rec.exchangeRateDate = fx.date
            rec.amount = Math.round(Math.abs(amountRaw) * fx.rate)
        }
        const accId = accountFor(r.Account)
        rec.accountId = accId
        rec.accountUuid = accountUuid(accId)
        records.push(rec)
        added.push(rec)
    }

    const merged = {
        ...backup,
        exportDate: new Date().toISOString(),
        settings: { ...(backup.settings || {}), advancedAccountModeEnabled: true },
        accounts,
        records,
        customCategories,
    }
    if (merged.metadata) merged.metadata = { ...merged.metadata, totalRecords: records.length }
    return { merged, added, createdAccounts, createdCategories, problems, skipped }
}

// ---------- CLI ----------
async function main() {
    const [cmd, csvPath, backupPath, ...rest] = process.argv.slice(2)
    if (!cmd || !csvPath) {
        console.log('用法：rates <csv> | build <csv> <備份.json> [--ledger <id>]')
        process.exit(1)
    }
    fs.mkdirSync(OUT_DIR, { recursive: true })
    const csvRows = parseCsv(fs.readFileSync(csvPath, 'utf8'))

    if (cmd === 'rates') {
        const rates = await fetchRates(csvRows)
        fs.writeFileSync(RATES_FILE, JSON.stringify(rates, null, 2))
        const missing = csvRows.filter(
            (r) => r.Currency !== BASE_CURRENCY && !twdPerUnit(rates, r.Currency, parseRecordedAt(r['Recorded At']).date)
        )
        console.log(`匯率已存到 ${RATES_FILE}；缺匯率 ${missing.length} 筆`)
        return
    }

    if (cmd === 'build') {
        const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'))
        const rates = JSON.parse(fs.readFileSync(RATES_FILE, 'utf8'))
        const categoryMap = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'))
        const li = rest.indexOf('--ledger')
        const ledgerId = li >= 0 ? Number(rest[li + 1]) : backup.activeLedgerId
        const { merged, added, createdAccounts, createdCategories, problems, skipped } = buildMerged({
            csvRows,
            backup,
            rates,
            categoryMap,
            ledgerId,
        })
        const out = path.join(OUT_DIR, 'merged-backup.json')
        fs.writeFileSync(out, JSON.stringify(merged, null, 2))
        console.log(
            JSON.stringify(
                {
                    output: out,
                    added: added.length,
                    foreign: added.filter((r) => r.originalCurrency).length,
                    createdAccounts,
                    createdCategories,
                    skipped: skipped.length,
                    problems: problems.length,
                },
                null,
                2
            )
        )
        fs.writeFileSync(path.join(OUT_DIR, 'skipped.json'), JSON.stringify(skipped, null, 2))
        if (problems.length) {
            fs.writeFileSync(path.join(OUT_DIR, 'problems.json'), JSON.stringify(problems, null, 2))
        }
        return
    }
    console.log('未知指令', cmd)
    process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => {
        console.error(e)
        process.exit(1)
    })
}
