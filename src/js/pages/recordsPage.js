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

                <!-- Search Bar -->
                <div class="mb-4 relative">
                    <i class="fa-solid fa-search absolute left-3 top-1/2 transform -translate-y-1/2 text-wabi-text-secondary"></i>
                    <input type="text" id="records-search-input" class="w-full pl-10 pr-10 py-2 bg-wabi-surface border border-wabi-border rounded-full outline-none focus:ring-2 focus:ring-wabi-primary transition-all text-wabi-text-primary text-sm placeholder-gray-400" placeholder="搜尋紀錄備註或金額...">
                    <button id="records-clear-search-btn" class="hidden absolute right-3 top-1/2 transform -translate-y-1/2 text-wabi-text-secondary hover:text-wabi-primary p-1 focus:outline-none transition-colors" aria-label="清空搜尋">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <!-- Period Filter (Date Filter) - New Row -->
                <div id="records-period-filter" class="flex h-10 w-full items-center justify-center rounded-full segment-track bg-gray-200/50 p-1 mb-4">
                    <button data-period="week" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">週</button>
                    <button data-period="month" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium bg-wabi-surface text-wabi-primary shadow-sm">月</button>
                    <button data-period="year" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">年</button>
                    <button data-period="custom" class="period-btn flex-1 h-full rounded-full px-3 py-1 text-sm font-medium text-wabi-text-secondary">自訂</button>
                </div>

                <!-- Type & Category Filters：第一列收支分段控制，第二列篩選膠囊 -->
                <div class="py-2 space-y-2.5">
                    <div id="records-type-filter" class="flex w-full items-center rounded-full segment-track bg-gray-200/50 p-1">
                        <button data-type="all" class="type-btn flex-1 rounded-full py-1.5 text-[15px] font-medium whitespace-nowrap bg-wabi-surface text-wabi-primary shadow-sm">全部</button>
                        <button data-type="expense" class="type-btn flex-1 rounded-full py-1.5 text-[15px] font-medium whitespace-nowrap text-wabi-text-secondary">支出</button>
                        <button data-type="income" class="type-btn flex-1 rounded-full py-1.5 text-[15px] font-medium whitespace-nowrap text-wabi-text-secondary">收入</button>
                    </div>
                    <div class="flex items-center gap-2">
                        <button id="records-category-filter-btn" class="h-9 shrink-0 flex items-center justify-center gap-x-1.5 rounded-full bg-wabi-surface px-4 border border-wabi-border whitespace-nowrap">
                            <p class="text-wabi-text-primary text-sm font-medium leading-normal">類別</p>
                            <i class="fa-solid fa-chevron-down text-xs text-wabi-text-secondary"></i>
                        </button>
                        <button id="records-account-filter-btn" class="h-9 shrink-0 flex items-center justify-center gap-x-1.5 rounded-full bg-wabi-surface px-4 border border-wabi-border whitespace-nowrap hidden">
                            <p class="text-wabi-text-primary text-sm font-medium leading-normal">帳戶</p>
                            <i class="fa-solid fa-chevron-down text-xs text-wabi-text-secondary"></i>
                        </button>
                        <button id="records-group-filter-btn" class="h-9 min-w-0 flex items-center justify-center gap-x-1.5 rounded-full bg-wabi-surface px-4 border border-wabi-border whitespace-nowrap hidden">
                            <p class="text-wabi-text-primary text-sm font-medium leading-normal truncate">群組</p>
                            <i class="fa-solid fa-chevron-down text-xs text-wabi-text-secondary"></i>
                        </button>
                        <button id="records-fields-btn" class="h-9 shrink-0 flex items-center justify-center gap-x-1.5 rounded-full bg-wabi-surface px-4 border border-wabi-border whitespace-nowrap ml-auto" aria-label="欄位">
                            <i class="fa-solid fa-sliders text-sm text-wabi-text-secondary"></i>
                            <p class="text-wabi-text-primary text-sm font-medium leading-normal">欄位</p>
                        </button>
                    </div>
                </div>

                <!-- Summary Cards -->
                <div class="grid grid-cols-3 gap-3 my-4">
                    <div class="bg-wabi-surface p-3 rounded-[22px] shadow-sm border border-wabi-border text-center">
                        <div class="text-sm text-wabi-text-secondary">筆數</div>
                        <div id="record-count" class="text-lg font-bold text-wabi-primary">0</div>
                    </div>
                    <div class="bg-wabi-surface p-3 rounded-[22px] shadow-sm border border-wabi-border text-center">
                        <div class="text-sm text-wabi-income">收入</div>
                        <div id="total-income" class="text-lg font-bold text-wabi-income">$0</div>
                    </div>
                    <div class="bg-wabi-surface p-3 rounded-[22px] shadow-sm border border-wabi-border text-center">
                        <div class="text-sm text-wabi-expense">支出</div>
                        <div id="total-expense" class="text-lg font-bold text-wabi-expense">$0</div>
                    </div>
                </div>

                <div id="records-group-report" class="ios-group mb-4 hidden"></div>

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
