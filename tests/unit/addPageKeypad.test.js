import { describe, it, expect } from 'vitest'
import { AddPage } from '../../src/js/pages/addPage.js'

const rows = (keys, cols) =>
    Array.from({ length: Math.ceil(keys.length / cols) }, (_, i) => keys.slice(i * cols, i * cols + cols))

describe('AddPage.buildKeypadKeys（計算機排列）', () => {
    it('計算機模式新增：iPhone 計算機 4 欄排列，左下再記、右下儲存', () => {
        const r = rows(AddPage.buildKeypadKeys({ calculatorModeEnabled: true, isEditMode: false }), 4)
        expect(r).toEqual([
            ['ac', 'backspace', '00', '÷'],
            ['7', '8', '9', '×'],
            ['4', '5', '6', '-'],
            ['1', '2', '3', '+'],
            ['again', '0', '.', 'save'],
        ])
    })
    it('計算機模式編輯：沒有再記，0 跨兩欄、更新在右下', () => {
        const keys = AddPage.buildKeypadKeys({ calculatorModeEnabled: true, isEditMode: true })
        expect(keys).not.toContain('again')
        expect(keys.slice(-3)).toEqual(['0', '.', 'save'])
    })
    it('一般模式新增／編輯', () => {
        expect(rows(AddPage.buildKeypadKeys({ calculatorModeEnabled: false }), 4)).toEqual([
            ['7', '8', '9', 'backspace'],
            ['4', '5', '6', 'ac'],
            ['1', '2', '3', 'again'],
            ['00', '0', '.', 'save'],
        ])
        const edit = AddPage.buildKeypadKeys({ calculatorModeEnabled: false, isEditMode: true })
        expect(edit).not.toContain('again')
        expect(edit.indexOf('save')).toBe(11)
    })
})

describe('createKeypadButton', () => {
    const page = Object.create(AddPage.prototype)
    it('再記鍵', () => {
        const html = page.createKeypadButton('again', false, true)
        expect(html).toContain('data-key="again"')
        expect(html).toContain('再記')
        expect(html).toContain('keypad-again')
    })
    it('儲存鍵：計算機模式都只佔一格；一般模式編輯跨兩列', () => {
        expect(page.createKeypadButton('save', false, true)).not.toContain('row-span-2')
        expect(page.createKeypadButton('save', true, true)).not.toContain('row-span-2')
        expect(page.createKeypadButton('save', true, true)).toContain('更新')
        expect(page.createKeypadButton('save', true, false)).toContain('row-span-2')
    })
    it('計算機模式編輯：0 跨兩欄', () => {
        expect(page.createKeypadButton('0', true, true)).toContain('col-span-2')
        expect(page.createKeypadButton('0', false, true)).not.toContain('col-span-2')
    })
})

describe('AddPage.pickDefaultCategory（新增紀錄預設飲食）', () => {
    const expense = [{ id: 'food' }, { id: 'transport' }]
    it('支出且有飲食分類 → food', () => {
        expect(AddPage.pickDefaultCategory('expense', expense)).toBe('food')
    })
    it('收入不預設', () => {
        expect(AddPage.pickDefaultCategory('income', [{ id: 'salary' }])).toBeNull()
    })
    it('飲食被隱藏／刪除時不預設', () => {
        expect(AddPage.pickDefaultCategory('expense', [{ id: 'transport' }])).toBeNull()
        expect(AddPage.pickDefaultCategory('expense', undefined)).toBeNull()
    })
})
