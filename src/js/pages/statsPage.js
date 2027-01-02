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

    /** params.groupId：從群組報表返回時還原群組篩選；params.month：從首頁點某個月進來 */
    async render(params = null) {
        this.destroy()

        this.app.appContainer.innerHTML = `
            <div class="page active max-w-3xl mx-auto">
                <header class="sticky top-0 z-10 flex shrink-0 items-center justify-between p-4 bg-wabi-bg/80 backdrop-blur-sm border-b border-wabi-border">
                    <h1 class="text-lg font-bold text-wabi-primary flex-1 text-center">收支分析</h1>
                </header>
                <main class="flex-1 p-4 pb-24">
                    <div id="stats-container"></div>
                    <section id="stats-calendar-section">
                        <p class="ios-section-header">月曆</p>
                        <div id="stats-calendar-container"></div>
                    </section>
                </main>
            </div>
        `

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
            this.app.categoryManager,
            view => this._syncView(view)
        )
        this.statisticsManager = statisticsManager
        const month = params?.get('month')
        if (month) statisticsManager.setMonth(month)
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

    /** 月曆與花費步調跟著上面選的期間與篩選走 */
    _syncView({ calendarMonth, isCalendarSynced, filters, showPace }) {
        const root = this.app.appContainer
        const section = root.querySelector('#stats-calendar-section')
        section?.classList.toggle('hidden', !calendarMonth)
        section?.classList.toggle('is-synced', isCalendarSynced)
        if (calendarMonth) this.calendarInstance?.showMonth(calendarMonth, filters)

        const pace = root.querySelector('#stats-pace-container')
        if (!pace) return
        if (showPace) this._renderPace(pace)
        else {
            this._paceLoad = null
            pace.innerHTML = ''
        }
    }

    async _renderPace(container) {
        const load = (this._paceLoad = {})
        try {
            const pace = await loadPace(
                this.app.dataService,
                this.app.budgetManager
            )
            // 讀取時已切到別的期間就不畫
            if (this._paceLoad === load) renderPace(container, pace)
        } catch (e) {
            console.warn('[Stats] 花費步調載入失敗:', e)
        }
    }

    destroy() {
        this._paceLoad = null
        this.statisticsManager?.destroy?.()
        this.statisticsManager = null
        if (this.calendarInstance && typeof this.calendarInstance.destroy === 'function') {
            this.calendarInstance.destroy()
            this.calendarInstance = null
        }
    }
}
