import { describe, it, expect, beforeEach, vi } from 'vitest'
import { GroupsPage } from '../../src/js/pages/groupsPage.js'
import DataService from '../../src/js/dataService.js'

function clearMockData() {
    if (globalThis.indexedDB && globalThis.indexedDB._storeData) {
        for (const name of Object.keys(globalThis.indexedDB._storeData)) {
            globalThis.indexedDB._storeData[name].length = 0
        }
    }
}

describe('GroupsPage', () => {
    let mockApp
    let ds

    beforeEach(async () => {
        clearMockData()
        localStorage.clear()
        document.body.innerHTML = '<div id="app-container"></div>'

        ds = new DataService()
        ds.db = await globalThis.idb.openDB()
        ds.activeLedgerId = 1

        mockApp = {
            appContainer: document.getElementById('app-container'),
            dataService: ds,
            debtManager: {
                showGroupDetailsModal: vi.fn(),
            },
        }
    })

    it('沒有群組時說明用途，可從右上角新增', async () => {
        const page = new GroupsPage(mockApp)
        await page.render()
        expect(mockApp.appContainer.textContent).toContain('還沒有群組')
        mockApp.appContainer.querySelector('#add-group-btn').click()
        const modal = document.querySelector('#group-name-modal')
        modal.querySelector('#group-name-input').value = '花蓮'
        modal.querySelector('#save-group-modal-btn').click()
        await new Promise(r => setTimeout(r, 20))
        expect(mockApp.appContainer.textContent).toContain('花蓮')
    })

    it('列表顯示我實際花的金額，點擊進入報表', async () => {
        await ds.saveGroupMeta({ id: 'g1', name: '日本旅行', ledgerId: 1 })
        await ds.addRecord({ type: 'expense', category: 'food', amount: 1500, date: '2024-02-01', groupId: 'g1', groupStatus: 'project', ledgerId: 1 })
        const page = new GroupsPage(mockApp)
        await page.render()
        const row = mockApp.appContainer.querySelector('[data-group-id="g1"]')
        expect(row.textContent).toContain('日本旅行')
        expect(row.textContent).toContain('$1,500')
        expect(row.textContent).toContain('進行中')
        expect(row.getAttribute('href')).toBe('#group?id=g1')
    })
})
