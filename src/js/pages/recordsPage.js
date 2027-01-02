import { RecordsListManager } from '../recordsList.js'
import { setupLargeTitle } from '../iosNavBar.js'

export class RecordsPage {
    constructor(app) {
        this.app = app
    }

    async render(params) {
        // Destroy previous instance to prevent event listener memory leaks
        if (this._recordsListManager) {
            this._recordsListManager.destroy()
        }
        this.app.appContainer.innerHTML = `
            <div class="page active p-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <!-- iOS 收合小標題列：標題列捲出後淡入，蓋住狀態列下方（與其他分頁一致） -->
                <div id="records-navbar-anchor" class="ios-navbar-anchor -mt-4" aria-hidden="true">
                    <div class="ios-navbar">
                        <button type="button" id="records-navbar-prev" class="ios-navbar-side left-1" tabindex="-1" aria-label="上一期"><i class="fa-solid fa-chevron-left"></i></button>
                        <button type="button" class="ios-navbar-title ios-tabular" tabindex="-1"><span></span></button>
                        <button type="button" id="records-navbar-next" class="ios-navbar-side right-1" tabindex="-1" aria-label="下一期"><i class="fa-solid fa-chevron-right"></i></button>
                    </div>
                </div>
                <!-- Header -->
                <div id="records-header-row" class="flex items-center pb-2 justify-between">
                    <button id="prev-period-btn" class="w-10 h-10 flex items-center justify-center text-wabi-text-secondary hover:text-wabi-primary hover:bg-wabi-bg rounded-full transition-colors">
                        <i class="fa-solid fa-chevron-left"></i>
                    </button>
                    <h1 id="records-header-title" class="text-wabi-primary text-lg font-bold text-center flex-1 cursor-pointer hover:bg-wabi-bg py-1 rounded transition-colors mx-2"></h1>
                    <button id="next-period-btn" class="w-10 h-10 flex items-center justify-center text-wabi-text-secondary hover:text-wabi-primary hover:bg-wabi-bg rounded-full transition-colors">
                        <i class="fa-solid fa-chevron-right"></i>
                    </button>
                </div>

                <!-- 搜尋與顯示欄位 -->
                <div class="records-search-row">
                    <div class="records-search">
                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                        <input type="text" id="records-search-input" placeholder="搜尋備註或金額" aria-label="搜尋紀錄" autocomplete="off" enterkeyhint="search">
                        <button type="button" id="records-clear-search-btn" class="hidden" aria-label="清空搜尋">
                            <i class="fa-solid fa-circle-xmark" aria-hidden="true"></i>
                        </button>
                    </div>
                    <button type="button" id="records-fields-btn" class="records-fields-btn" aria-label="顯示欄位">
                        <i class="fa-solid fa-sliders" aria-hidden="true"></i>
                    </button>
                </div>

                <!-- 期間 -->
                <div id="records-period-filter" class="flex h-10 w-full items-center justify-center rounded-full segment-track bg-gray-200/50 p-1 mb-3">
                    <button type="button" data-period="week" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">週</button>
                    <button type="button" data-period="month" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium bg-wabi-surface text-wabi-primary shadow-sm">月</button>
                    <button type="button" data-period="year" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">年</button>
                    <button type="button" data-period="custom" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">自訂</button>
                </div>

                <!-- 總覽兼收支切換：數字直接顯示在切換鈕上 -->
                <div id="records-type-filter" class="records-type" role="group" aria-label="收支類型">
                    <button type="button" data-type="all" class="type-btn bg-wabi-surface">
                        <span class="records-type__label">全部</span>
                        <span class="records-type__value ios-tabular"><span id="record-count">0</span> 筆</span>
                    </button>
                    <button type="button" data-type="expense" class="type-btn">
                        <span class="records-type__label">支出</span>
                        <span id="total-expense" class="records-type__value ios-tabular text-wabi-expense">$0</span>
                    </button>
                    <button type="button" data-type="income" class="type-btn">
                        <span class="records-type__label">收入</span>
                        <span id="total-income" class="records-type__value ios-tabular text-wabi-income">$0</span>
                    </button>
                </div>

                <!-- 篩選膠囊 -->
                <div class="records-filters">
                    <button type="button" id="records-category-filter-btn" class="records-filter">
                        <p>類別</p><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </button>
                    <button type="button" id="records-account-filter-btn" class="records-filter hidden">
                        <p>帳戶</p><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </button>
                    <button type="button" id="records-group-filter-btn" class="records-filter hidden">
                        <p>群組</p><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </button>
                    <button type="button" id="records-clear-filters" class="records-filters__clear hidden">清除</button>
                </div>

                <div id="records-group-report" class="ios-group mt-3 hidden"></div>

                <!-- Transaction List -->
                <div id="records-list-container" class="flex flex-col space-y-1"></div>

                <!-- Modals -->
                <div id="records-modals-container"></div>
            </div>
        `
        const pageElement = this.app.appContainer.querySelector('.page')
        const recordsListManager = new RecordsListManager(
            this.app.dataService,
            this.app.categoryManager,
            pageElement
        )
        this._recordsListManager = recordsListManager
        if (params) {
            const groupIdParam = params.get('groupId')
            if (groupIdParam) {
                recordsListManager.highlightGroupId = groupIdParam
            }
        }
        recordsListManager.init()

        // 標題列捲出後顯示收合小標題列；左右箭頭與點標題沿用原本按鈕的行為
        setupLargeTitle({
            anchor: document.getElementById('records-navbar-anchor'),
            largeTitle: document.getElementById('records-header-row'),
            getTitle: () => document.getElementById('records-header-title')?.textContent,
            onTitleClick: () => document.getElementById('records-header-title')?.click(),
        })
        document.getElementById('records-navbar-prev')?.addEventListener('click', () =>
            document.getElementById('prev-period-btn')?.click()
        )
        document.getElementById('records-navbar-next')?.addEventListener('click', () =>
            document.getElementById('next-period-btn')?.click()
        )
    }
}
