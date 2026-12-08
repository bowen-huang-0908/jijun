import { describe, it, expect } from 'vitest'
import {
    parseCsv,
    parseRecordedAt,
    lookupOnOrBefore,
    twdPerUnit,
    buildMerged,
    resolveCategory,
} from '../../scripts/import-fortunecity.mjs'

const CSV = '﻿Account,Category,Amount,Currency,Recorded At,note,Account ID\n' +
    '現金,食物,190,TWD,2026/11/03 15:04,牛肉飯,0\n' +
    'SCOPE,食物,179,CZK,2026/09/06 16:04,"三明治, 咖啡",6\n' +
    '郵局,收入,6000,TWD,2026/09/01 09:00,研究薪水,3\n' +
    '現金,不明,10,TWD,2026/09/01 09:00,x,0\n'

const rates = {
    usdTwd: { '2026-09-04': 31.8, '2026-11-03': 30.5 },
    usdTo: { CZK: { '2026-09-04': 21.2 } },
}

describe('parseCsv / parseRecordedAt', () => {
    it('處理 BOM 與引號內逗號', () => {
        const rows = parseCsv(CSV)
        expect(rows).toHaveLength(4)
        expect(rows[1].note).toBe('三明治, 咖啡')
        expect(rows[0].Account).toBe('現金')
    })
    it('日期轉 YYYY-MM-DD，時間存成台灣時區 timestamp', () => {
        const p = parseRecordedAt('2026/1/3 15:04')
        expect(p.date).toBe('2026-01-03')
        expect(new Date(p.ts).toISOString()).toBe('2026-01-03T07:04:00.000Z')
        expect(parseRecordedAt('bad')).toBeNull()
    })
})

describe('匯率', () => {
    it('非營業日取前一個營業日；太久沒報價視為缺', () => {
        expect(lookupOnOrBefore({ '2026-09-04': 1 }, '2026-09-06')).toEqual({ date: '2026-09-04', value: 1 })
        expect(lookupOnOrBefore({ '2026-08-01': 1 }, '2026-09-06')).toBeNull()
    })
    it('外幣 → TWD 交叉匯率；USD 直接用 DEXTAUS', () => {
        expect(twdPerUnit(rates, 'CZK', '2026-09-06').rate).toBeCloseTo(31.8 / 21.2)
        expect(twdPerUnit(rates, 'USD', '2026-09-06').rate).toBe(31.8)
        expect(twdPerUnit(rates, 'TWD', '2026-09-06').rate).toBe(1)
        expect(twdPerUnit(rates, 'EUR', '2026-09-06')).toBeNull()
    })
})

describe('resolveCategory', () => {
    const cfg = {
        categories: {
            收入: {
                type: 'income',
                category: 'another',
                skip: '提款',
                rules: [{ pattern: '薪水|TA', category: 'salary' }, { pattern: '0056', category: 'invest' }],
            },
        },
    }
    it('規則依序比對、略過、未定義回傳 null', () => {
        expect(resolveCategory(cfg, '收入', 'TA薪水')).toEqual({ type: 'income', category: 'salary' })
        expect(resolveCategory(cfg, '收入', '0056 3000股')).toEqual({ type: 'income', category: 'invest' })
        expect(resolveCategory(cfg, '收入', '紅包')).toEqual({ type: 'income', category: 'another' })
        expect(resolveCategory(cfg, '收入', '提款')).toEqual({ skip: true })
        expect(resolveCategory(cfg, '不存在', 'x')).toBeNull()
    })
})

describe('buildMerged', () => {
    const backup = {
        version: '2.3.0',
        activeLedgerId: 1,
        ledgers: [{ id: 1, name: '日常帳本' }],
        accounts: [{ id: 5, name: '現金', ledgerId: 1, uuid: 'acc-cash' }],
        records: [{ id: 9, type: 'expense', category: 'food', amount: 50, date: '2026-12-01', ledgerId: 1 }],
        settings: {},
    }
    const categoryMap = {
        newCategories: [{ key: 'cut', type: 'expense', name: '美髮', icon: 'fa-solid fa-scissors', color: 'bg-purple-500' }],
        categories: {
            食物: { type: 'expense', category: 'food', rules: [{ pattern: '剪頭髮', category: 'new:cut' }] },
            收入: { type: 'income', category: 'another', skip: '提款', rules: [{ pattern: '薪水', category: 'salary' }] },
        },
    }

    it('保留既有資料、換算外幣、建立帳戶、回報未對應分類', () => {
        const { merged, added, createdAccounts, problems } = buildMerged({
            csvRows: parseCsv(CSV),
            backup,
            rates,
            categoryMap,
            ledgerId: 1,
        })
        expect(merged.records).toHaveLength(4)
        expect(merged.records[0].id).toBe(9)
        expect(added).toHaveLength(3)
        expect(problems).toHaveLength(1)
        expect(problems[0].reason).toContain('不明')

        const cash = added[0]
        expect(cash).toMatchObject({ amount: 190, accountId: 5, accountUuid: 'acc-cash', date: '2026-11-03' })
        expect(cash.originalCurrency).toBeUndefined()

        const czk = added[1]
        expect(czk).toMatchObject({ originalCurrency: 'CZK', originalAmount: 179, amount: Math.round(179 * 31.8 / 21.2) })
        expect(czk.exchangeRateDate).toBe('2026-09-04')

        expect(added[2]).toMatchObject({ type: 'income', category: 'salary' })
        expect(createdAccounts).toEqual(['SCOPE', '郵局'])
        expect(merged.settings.advancedAccountModeEnabled).toBe(true)
        expect(new Set(merged.records.map((r) => r.id)).size).toBe(4)
    })

    it('找不到帳本時報錯', () => {
        expect(() => buildMerged({ csvRows: [], backup, rates, categoryMap, ledgerId: 99 })).toThrow()
    })

    it('關鍵字規則、新分類、略過', () => {
        const rows = parseCsv(
            'Account,Category,Amount,Currency,Recorded At,note,Account ID\n' +
                '現金,食物,200,TWD,2026/09/01 10:00,剪頭髮,0\n' +
                '現金,收入,1000,TWD,2026/09/01 10:00,提款,0\n'
        )
        const { added, skipped, createdCategories, merged } = buildMerged({
            csvRows: rows,
            backup,
            rates,
            categoryMap,
            ledgerId: 1,
            makeId: () => 'x1',
        })
        expect(createdCategories).toEqual(['美髮'])
        expect(merged.customCategories['1'].expense[0]).toMatchObject({ id: 'custom_x1', name: '美髮', isCustom: true })
        expect(added).toHaveLength(1)
        expect(added[0].category).toBe('custom_x1')
        expect(skipped).toHaveLength(1)
    })
})
