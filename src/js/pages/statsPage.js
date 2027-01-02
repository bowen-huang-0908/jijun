import { StatisticsManager } from '../statistics.js'
import { CalendarCashFlow } from '../calendarCashFlow.js'
import { extractCalendarWidgetData } from '../widgetHelper.js'
import { switchGroup } from '../groupFilter.js'
import { loadPace, renderPace } from '../spendingPace.js'

export class StatsPage {
    constructor(app) {
        this.app = app
        this.calendarInstance = null
    }

    /** params.groupId：從群組報表返回時，還原原本的群組篩選 */
    async render(params = null) {
        this.destroy()

        this.app.appContainer.innerHTML = `
            <div class="page active max-w-3xl mx-auto">
                <header class="sticky top-0 z-10 flex shrink-0 items-center justify-between p-4 bg-wabi-bg/80 backdrop-blur-sm border-b border-wabi-border">
                    <h1 class="text-lg font-bold text-wabi-primary flex-1 text-center">收支分析</h1>
                </header>
                <main class="flex-1 p-4 pb-24">
                    <div id="stats-pace-container" class="mb-6"></div>
                    <div id="stats-container"></div>
                    <div id="stats-calendar-container" class="mt-6"></div>
                </main>
            </div>
        `

        // 不等它完成，避免拖慢其他圖表
        this._renderPace(
            this.app.appContainer.querySelector('#stats-pace-container')
        )

        const calendarContainer = this.app.appContainer.querySelector('#stats-calendar-container')
        this.calendarInstance = new CalendarCashFlow(
            this.app.dataService,
            this.app.categoryManager,
            calendarContainer,
            this.app.debtManager
        )
        await this.calendarInstance.render()

        // Sync calendar widget data
        const calendarData = extractCalendarWidgetData(this.calendarInstance)
        if (calendarData && typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform()) {
            try {
                const { updateAndroidWidget } = await import('../widgetHelper.js')
                await updateAndroidWidget(this.app.dataService, this.app.budgetManager, calendarData)
            } catch (e) {
                console.warn('[Stats] Widget sync failed:', e)
            }
        }

        const statisticsManager = new StatisticsManager(
            this.app.dataService,
            this.app.categoryManager
        )
        const groupId = params?.get('groupId')
        if (groupId)
            await switchGroup(
                this.app.dataService,
                statisticsManager.filters,
                groupId
            )
        statisticsManager.renderStatisticsPage(
            document.getElementById('stats-container')
        )
    }

    async _renderPace(container) {
        try {
            renderPace(
                container,
                await loadPace(this.app.dataService, this.app.budgetManager)
            )
        } catch (e) {
            console.warn('[Stats] 花費步調載入失敗:', e)
        }
    }

    destroy() {
        if (this.calendarInstance && typeof this.calendarInstance.destroy === 'function') {
            this.calendarInstance.destroy()
            this.calendarInstance = null
        }
    }
}
