import { navigateTo } from '../navigation.js'
export class ContactsPage {
    constructor(app) {
        this.app = app
    }

    async render() {
        const debtEnabled = await this.app.dataService.getSetting(
            'debtManagementEnabled'
        )
        if (!debtEnabled?.value) {
            navigateTo('#settings')
            return
        }
        await this.app.debtManager.renderContactsPage(this.app.appContainer)
    }
}
