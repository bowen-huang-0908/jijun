import { navigateTo } from '../navigation.js'
import {
    showToast,
    customConfirm,
    customAlert,
    showProgressModal,
    escapeHTML,
    getSafeIconClass,
    showInputModal as openInputModal,
} from '../utils.js'
import { THEME_MODES } from '../themeManager.js'
import { setupLargeTitle } from '../iosNavBar.js'
import { openAppSheet, staticSheetHtml, toggleStaticSheet } from '../appSheet.js'
import { backupWithUI, getLastBackupAt, formatLastBackup } from '../backupService.js'
import { isEncryptedBackup, decryptBackup, getCloudConfig } from '../cloudBackup.js'
import { showCloudBackupModal, cloudBackupSubtitle, promptPassphrase } from '../cloudBackupModal.js'

export class SettingsPage {
    constructor(app) {
        this.app = app
    }

    async render() {
        const isAndroidApk = typeof window !== 'undefined' && 
                             window.Capacitor && 
                             window.Capacitor.isNativePlatform?.() && 
                             window.Capacitor.getPlatform?.() === 'android';

        const isAdFree = this.app.rewardService?.isAdFree?.()
        const adFreeRemaining = isAdFree
            ? this.app.rewardService.formatRemaining()
            : null

        // iOS 設定 App 風格：彩色方形圖示（固定系統色，非使用者輸入）
        const C = {
            blue: '#007AFF',
            green: '#34C759',
            orange: '#FF9500',
            red: '#FF3B30',
            pink: '#FF2D55',
            purple: '#AF52DE',
            indigo: '#5856D6',
            teal: '#30B0C7',
            cyan: '#32ADE6',
            gray: '#8E8E93',
            yellow: '#FFCC00',
            dark: '#1C1C1E',
        }
        const toggleRow = (iconClass, color, title, subtitle, inputId) => `
            <div class="ios-row ios-settings-row">
                ${this._settingIcon(iconClass, color)}
                <div class="flex-1 min-w-0">
                    <p class="ios-settings-title">${title}</p>
                    ${subtitle ? `<p class="ios-settings-subtitle">${subtitle}</p>` : ''}
                </div>
                ${this._switch(inputId, title)}
            </div>`

        this.app.appContainer.innerHTML = `
            <div class="page active ios-grouped-page ios-settings px-5 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <!-- iOS 收合小標題列（大標題捲出後淡入） -->
                <div id="settings-navbar-anchor" class="ios-navbar-anchor -mt-4" aria-hidden="true">
                    <div class="ios-navbar"><span class="ios-navbar-title"><span></span></span></div>
                </div>
                <h1 id="settings-large-title" class="ios-large-title mt-6 mb-2">設定</h1>

                <!-- 1. 記帳工具：只列出已開啟的功能，開關收在「功能開關」面板 -->
                <section>
                    <h3 class="ios-section-header pt-4">記帳工具</h3>
                    <div class="ios-group bg-wabi-surface">
                        <div id="manage-accounts-link-container" class="hidden">
                            ${this.createSettingItem('fa-solid fa-wallet', '帳戶', 'manage-accounts-btn', '', C.blue)}
                        </div>
                        ${this.createSettingItem('fa-solid fa-calendar-check', '訂閱', 'manage-subscriptions-btn', '', C.red)}
                        ${this.createSettingItem('fa-solid fa-repeat', '週期性交易', 'manage-recurring-btn', '', C.green)}
                        <div id="manage-debts-link-container" class="hidden">
                            ${this.createSettingItem('fa-solid fa-handshake', '欠款與還款', 'manage-debts-btn', '', C.teal)}
                        </div>
                        <div id="manage-groups-link-container" class="hidden">
                            ${this.createSettingItem('fa-solid fa-layer-group', '群組', 'manage-groups-btn', '', C.indigo)}
                        </div>
                        <div id="manage-amortizations-link-container" class="hidden">
                            ${this.createSettingItem('fa-solid fa-chart-gantt', '攤提／分期', 'manage-amortizations-btn', '', C.orange)}
                        </div>
                        ${this.createSettingItem('fa-solid fa-gift', '願望清單', 'manage-wishlist-btn', '', C.pink)}
                        ${this.createSettingItem('fa-solid fa-book-bookmark', '帳本', 'manage-ledgers-btn', '', C.orange)}
                        ${this.createSettingItem('fa-solid fa-toggle-on', '功能開關', 'feature-toggles-btn', '', C.gray, '<span id="feature-toggles-count"></span>')}
                    </div>
                </section>

                <!-- 2. 備份與資料 -->
                <section>
                    <h3 class="ios-section-header pt-4">備份與資料</h3>
                    <div class="ios-group bg-wabi-surface">
                        ${this.createSettingItem('fa-solid fa-cloud-arrow-up', '立即備份到 iCloud', 'backup-now-btn', this._backupSubtitle(), C.blue)}
                        ${this.createSettingItem('fa-solid fa-server', '自動備份到 Cloudflare', 'cloud-backup-btn', cloudBackupSubtitle(), C.orange)}
                        ${this.createSettingItem('fa-solid fa-cloud', '雲端同步', 'cloud-sync-btn', 'Google Drive 或自架伺服器', C.cyan)}
                        ${this.createSettingItem('fa-solid fa-download', '匯出資料', 'export-data-btn', '', C.green)}
                        ${this.createSettingItem('fa-solid fa-upload', '匯入資料', 'import-data-btn', '', C.blue)}
                    </div>
                    <input type="file" id="import-file-input" accept=".json" class="hidden">
                    <p class="ios-section-footer">資料只存在這台裝置上，從主畫面移除 App 可能會一併刪除。超過 7 天沒備份時，首頁會提醒你。</p>
                </section>

                <!-- 3. 外觀與偏好 -->
                <section>
                    <h3 class="ios-section-header pt-4">外觀與偏好</h3>
                    <div class="ios-group bg-wabi-surface">
                        <div class="ios-row ios-settings-row flex-wrap">
                            ${this._settingIcon('fa-solid fa-circle-half-stroke', C.blue, 'theme-mode-main-icon')}
                            <div class="flex-1 min-w-0">
                                <p class="ios-settings-title">外觀模式</p>
                                <p id="theme-mode-desc-text" class="ios-settings-subtitle hidden"></p>
                            </div>
                            <div class="ios-segmented w-full mt-1" id="theme-mode-segmented" role="group" aria-label="外觀模式">
                                <button type="button" data-mode="system" class="theme-mode-btn" title="跟隨系統設定自動切換深淺色">跟隨系統</button>
                                <button type="button" data-mode="light" class="theme-mode-btn" title="固定使用淺色模式">淺色</button>
                                <button type="button" data-mode="dark" class="theme-mode-btn" title="固定使用深色模式">深色</button>
                            </div>
                        </div>
                        ${this.createSettingItem('fa-solid fa-palette', '主題配色', 'manage-themes-btn', '', C.pink)}
                        ${this.createSettingItem('fa-solid fa-sliders', '記帳與提醒', 'preferences-btn', '', C.gray)}
                        ${this.createSettingItem('fa-solid fa-puzzle-piece', '擴充功能', 'manage-plugins-btn', '', C.purple)}
                        <div class="ios-row ios-settings-row">
                            ${this._settingIcon('fa-solid fa-microchip', C.purple)}
                            <div class="flex-1 min-w-0">
                                <p class="ios-settings-title">AI 語音記帳</p>
                                <button type="button" id="ai-model-select-btn" class="settings-ai-model" title="設定或更新 AI 模型">
                                    <span>離線模型</span>
                                    <span id="ai-model-badge-text">Q4_0</span>
                                    <span id="ai-model-update-tag" class="settings-ai-model__new hidden">新版本</span>
                                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                                </button>
                            </div>
                            ${this._switch('ai-experimental-toggle', 'AI 語音記帳')}
                        </div>
                        ${isAndroidApk ? this.createSettingItem('fa-solid fa-barcode', '設定發票載具', 'set-invoice-carrier-btn', '', C.gray) : ''}
                        ${
                            this.app.rewardService?.isAdsEnabled?.()
                                ? isAdFree
                                  ? this.createSettingItem('fa-solid fa-shield-heart', '無廣告模式', 'sponsor-reward-ad-btn', '', C.green, escapeHTML(String(adFreeRemaining)))
                                  : this.createSettingItem('fa-solid fa-rectangle-ad', '觀看廣告以移除廣告 7 天', 'sponsor-reward-ad-btn', '', C.gray)
                                : ''
                        }
                    </div>
                </section>

                <!-- 4. 關於 -->
                <section>
                    <h3 class="ios-section-header pt-4">關於</h3>
                    <div class="ios-group bg-wabi-surface">
                        ${this.createSettingItem('fa-solid fa-arrows-rotate', '檢查更新', 'check-update-btn', '', C.gray, '<span id="version-info"></span>')}
                        ${this.createSettingItem('fa-solid fa-file-lines', '更新日誌', 'changelog-btn', '', C.gray)}
                        ${this.createSettingItem('fa-solid fa-share-nodes', '分享此 App', 'share-app-btn', '', C.blue)}
                        <div id="install-pwa-btn-container" class="hidden">
                            ${this.createSettingItem('fa-solid fa-mobile-screen-button', '安裝為應用程式', 'install-pwa-btn', '', C.blue)}
                        </div>
                        ${this.createSettingItem('fa-solid fa-ellipsis', '更多', 'about-more-btn', '', C.gray)}
                    </div>
                </section>

                ${staticSheetHtml({
                    id: 'feature-toggles-sheet',
                    title: '功能開關',
                    cancelId: 'close-feature-toggles',
                    body: `
                        <div class="ios-group">
                            ${toggleRow('fa-solid fa-wallet', C.blue, '多帳戶', '現金、銀行、信用卡與轉帳', 'advanced-account-mode-toggle')}
                            ${toggleRow('fa-solid fa-handshake', C.teal, '欠款', '借出、借入與還款紀錄', 'debt-management-toggle')}
                            ${toggleRow('fa-solid fa-layer-group', C.indigo, '群組', '分帳、旅行與專案收支', 'group-management-toggle')}
                            ${toggleRow('fa-solid fa-chart-gantt', C.orange, '攤提／分期', '分期付款與資產折舊', 'amortization-management-toggle')}
                        </div>
                        <p class="app-sheet__footnote">開啟後會出現在「記帳工具」，記帳時也會多出對應選項。關閉不會刪除資料；切換多帳戶會重新載入 App。</p>`,
                })}

                ${staticSheetHtml({
                    id: 'about-more-sheet',
                    title: '更多',
                    cancelId: 'close-about-more',
                    body: `
                        <section>
                            <div class="ios-group">
                                ${this.createSettingItem('fa-solid fa-shield-halved', '隱私權政策', 'privacy-btn', '', C.gray)}
                                ${this.createSettingItem('fa-solid fa-scale-balanced', '授權條款', 'license-btn', '', C.gray)}
                                <a id="github-repo-link" href="https://github.com/ADT109119/jijun" target="_blank" rel="noopener noreferrer" class="ios-row ios-settings-row ios-settings-link">
                                    ${this._settingIcon('fa-brands fa-github', C.dark)}
                                    <p class="ios-settings-title flex-1">GitHub 儲存庫</p>
                                    <span id="github-stars" class="settings-value">
                                        <i class="fa-solid fa-star" aria-hidden="true"></i>
                                        <span id="star-count">載入中...</span>
                                    </span>
                                    <i class="fa-solid fa-arrow-up-right-from-square ios-chevron" aria-hidden="true"></i>
                                </a>
                                <a href="https://buymeacoffee.com/thewalkingfish" target="_blank" rel="noopener noreferrer" class="ios-row ios-settings-row ios-settings-link">
                                    ${this._settingIcon('fa-solid fa-mug-hot', C.orange)}
                                    <p class="ios-settings-title flex-1">贊助作者</p>
                                    <i class="fa-solid fa-arrow-up-right-from-square ios-chevron" aria-hidden="true"></i>
                                </a>
                            </div>
                        </section>
                        <section>
                            <div class="ios-group">
                                ${this.createSettingItem('fa-solid fa-cloud-arrow-down', '強制更新', 'force-update-btn', '', C.gray)}
                            </div>
                            <p class="app-sheet__footnote">畫面異常或一直停在舊版時使用。會清除快取並重新載入，記帳資料不受影響。</p>
                        </section>`,
                })}

                <!-- Banner Ad（AD_FREE build 不渲染） -->
                ${
                    this.app.rewardService?.isAdsEnabled?.()
                        ? '<div id="settings-banner-ad" class="rounded-xl overflow-hidden mt-6"></div>'
                        : ''
                }
            </div>
        `

        setupLargeTitle({
            anchor: document.getElementById('settings-navbar-anchor'),
            largeTitle: document.getElementById('settings-large-title'),
            getTitle: () => '設定',
        })

        await this.setupSettingsPageListeners()
        // 開關初始狀態設定完才啟用轉場，避免進頁時開關「自己滑一下」
        setTimeout(() => {
            this.app.appContainer
                .querySelector('.ios-settings')
                ?.classList.add('is-ready')
        }, 50)

        // 系統偏好設定
        const preferencesBtn = document.getElementById('preferences-btn')
        if (preferencesBtn) {
            preferencesBtn.addEventListener('click', () => {
                navigateTo('#preferences')
            })
        }

        // Invoice Carrier setting button
        const setInvoiceCarrierBtn = document.getElementById('set-invoice-carrier-btn')
        if (setInvoiceCarrierBtn) {
            setInvoiceCarrierBtn.addEventListener('click', () => {
                const currentCarrier = localStorage.getItem('invoice_carrier_code') || ''
                this.showInputModal(
                    '設定發票載具',
                    '請輸入發票載具號碼 (例如: /ABC1234):',
                    currentCarrier,
                    async (newCarrier) => {
                        const trimmed = newCarrier.trim()
                        if (trimmed && !trimmed.startsWith('/')) {
                            showToast('發票載具必須以 / 開頭！', 'error')
                            return
                        }
                        localStorage.setItem('invoice_carrier_code', trimmed)
                        showToast('發票載具設定成功！', 'success')
                        
                        const { updateAndroidWidget } = await import('../widgetHelper.js')
                        updateAndroidWidget(this.app.dataService, this.app.budgetManager)
                    }
                )
            })
        }

        // Add listener for plugin manager button
        const managePluginsBtn = document.getElementById('manage-plugins-btn')
        if (managePluginsBtn) {
            managePluginsBtn.addEventListener('click', () => {
                navigateTo('#plugins')
            })
        }
        // Themes manager button
        const manageThemesBtn = document.getElementById('manage-themes-btn')
        if (manageThemesBtn) {
            manageThemesBtn.addEventListener('click', () => {
                navigateTo('#themes')
            })
        }
        // Ledger management button
        const manageLedgersBtn = document.getElementById('manage-ledgers-btn')
        if (manageLedgersBtn) {
            manageLedgersBtn.addEventListener('click', () => {
                navigateTo('#ledgers')
            })
        }
        // Cloud sync button
        const cloudSyncBtn = document.getElementById('cloud-sync-btn')
        if (cloudSyncBtn) {
            cloudSyncBtn.addEventListener('click', () => {
                navigateTo('#sync-settings')
            })
        }
        // 系統偏好 - 觀看獎勵廣告以移除廣告 7 天
        const rewardAdBtn = document.getElementById('sponsor-reward-ad-btn')
        if (rewardAdBtn) {
            rewardAdBtn.addEventListener('click', async () => {
                if (this.app.rewardService?.isAdFree?.()) {
                    const remaining = this.app.rewardService.formatRemaining()
                    showToast(
                        `已啟用無廣告模式（剩餘 ${remaining}），期間內不會顯示任何廣告！`,
                        'success'
                    )
                    return
                }
                try {
                    const granted =
                        await this.app.rewardService.showRewardedAd()
                    if (granted) {
                        this.render()
                    }
                } catch (e) {
                    console.warn('獎勵廣告流程失敗:', e)
                }
            })
        }
        // 渲染底部橫幅廣告
        this.app.rewardService
            .renderBannerAd(document.getElementById('settings-banner-ad'))
            .catch(() => {})

        // PWA install button visibility
        if (this.app.deferredInstallPrompt) {
            const installBtnContainer = document.getElementById(
                'install-pwa-btn-container'
            )
            if (installBtnContainer) {
                installBtnContainer.classList.remove('hidden')
            }
        }
    }

    /** iOS 設定 App 的彩色方形圖示（color 為內部固定色碼） */
    _settingIcon(iconClass, color = '#8E8E93', iconId = '') {
        return `<div class="ios-settings-icon" style="background-color: ${color}"><i ${iconId ? `id="${iconId}" ` : ''}class="${iconClass}" aria-hidden="true"></i></div>`
    }

    /** iOS 開關（checkbox 仍以 id 讀寫 checked，事件邏輯不變） */
    _switch(inputId, label = '') {
        return `<label class="ios-switch"><input type="checkbox" id="${inputId}" role="switch" ${label ? `aria-label="${label}"` : ''}><span class="ios-switch-track" aria-hidden="true"></span></label>`
    }

    /** 一列連結；value 為右側灰字（內部固定 HTML，動態內容需先跳脫） */
    createSettingItem(icon, text, id, subtitle = '', color = '#8E8E93', value = '') {
        return `
            <button id="${id}" class="ios-row ios-settings-row ios-settings-link w-full text-left">
                ${this._settingIcon(icon, color)}
                <div class="flex-1 min-w-0">
                    <p class="ios-settings-title">${text}</p>
                    ${subtitle ? `<p class="ios-settings-subtitle">${subtitle}</p>` : ''}
                </div>
                ${value ? `<span class="settings-value ios-tabular">${value}</span>` : ''}
                <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
            </button>
        `.trim()
    }

    _backupSubtitle() {
        return `上次備份：${formatLastBackup(getLastBackupAt())}・選「儲存到檔案」`
    }

    /** 「功能開關」與「更多」面板，以及已開啟的功能數 */
    _setupSheets() {
        for (const [btnId, sheetId, closeId] of [
            ['feature-toggles-btn', 'feature-toggles-sheet', 'close-feature-toggles'],
            ['about-more-btn', 'about-more-sheet', 'close-about-more'],
        ]) {
            const sheet = document.getElementById(sheetId)
            const open = show => toggleStaticSheet(sheet, show)
            document.getElementById(btnId).addEventListener('click', () => open(true))
            document.getElementById(closeId).addEventListener('click', () => open(false))
            sheet.addEventListener('click', e => {
                if (e.target === sheet) open(false)
            })
        }

        const toggles = [
            ...document.querySelectorAll('#feature-toggles-sheet input[type="checkbox"]'),
        ]
        const showCount = count => {
            const el = document.getElementById('feature-toggles-count')
            if (el) el.textContent = `已開 ${count} / ${toggles.length}`
        }
        Promise.all(
            [
                'advancedAccountModeEnabled',
                'debtManagementEnabled',
                'groupManagementEnabled',
                'amortizationEnabled',
            ].map(key => this.app.dataService.getSetting(key))
        )
            .then(settings => showCount(settings.filter(s => s?.value).length))
            .catch(e => console.warn('讀取功能開關失敗:', e))
        document
            .getElementById('feature-toggles-sheet')
            .addEventListener('change', () =>
                showCount(toggles.filter(t => t.checked).length)
            )
    }

    /** 加密備份檔（jijun-encrypted-backup）→ 詢問密碼並解密；一般 JSON 原樣回傳；取消回傳 null */
    async decryptIfNeeded(file) {
        let text
        try {
            text = await file.text()
        } catch {
            return file
        }
        if (!isEncryptedBackup(text)) return file
        const saved = getCloudConfig().passphrase
        if (saved) {
            try {
                return new File([await decryptBackup(text, saved)], file.name, { type: 'application/json' })
            } catch {
                // 存的密碼不對，改問使用者
            }
        }
        for (;;) {
            const pass = await promptPassphrase()
            if (!pass) return null
            try {
                return new File([await decryptBackup(text, pass)], file.name, { type: 'application/json' })
            } catch (e) {
                showToast(e.message || '解密失敗', 'error')
            }
        }
    }

    /** 以檔案覆蓋匯入（呼叫前需已確認） */
    async importFromFile(file) {
        const progressModal = showProgressModal(
            '匯入資料',
            '正在準備匯入...'
        )
        try {
            const result = await this.app.dataService.importData(file, {
                skipConfirm: true,
                onProgress: (percent, message) => {
                    progressModal.update(percent, message)
                },
            })
            if (result && result.success) {
                progressModal.update(95, '正在重新載入資料...')
                await this.app.reloadAppData()
                progressModal.update(100, '資料匯入完成！')
                setTimeout(() => {
                    progressModal.close(() => {
                        showToast('資料已成功匯入！正在重整...', 'success')
                        setTimeout(() => window.location.reload(), 300)
                    })
                }, 500)
            } else {
                progressModal.close()
                showToast(result?.message || '資料匯入取消或失敗', 'error')
            }
        } catch (error) {
            progressModal.close()
            console.error('匯入失敗:', error)
            showToast('資料匯入失敗', 'error')
        }
    }

    async setupSettingsPageListeners() {
        this._setupSheets()
        document
            .getElementById('backup-now-btn')
            ?.addEventListener('click', async () => {
                const ok = await backupWithUI(this.app.dataService, { showToast, customConfirm })
                if (ok) {
                    const sub = document.querySelector('#backup-now-btn .ios-settings-subtitle')
                    if (sub) sub.textContent = this._backupSubtitle()
                }
            })

        document
            .getElementById('export-data-btn')
            .addEventListener('click', async () => {
                // Show export options dialog
                await this.showExportOptionsModal()
            })

        const importFileInput = document.getElementById('import-file-input')
        document
            .getElementById('import-data-btn')
            .addEventListener('click', () => {
                importFileInput.click()
            })

        importFileInput.addEventListener('change', async event => {
            let file = event.target.files[0]
            importFileInput.value = '' // Reset input
            if (!file) return
            file = await this.decryptIfNeeded(file)
            if (!file) return
            this.showConfirmModal(
                '匯入資料將會覆蓋所有現有紀錄，確定要繼續嗎？',
                () => this.importFromFile(file)
            )
        })

        document
            .getElementById('cloud-backup-btn')
            ?.addEventListener('click', () => {
                showCloudBackupModal(this.app.dataService, {
                    importFile: file => this.importFromFile(file),
                    onChange: () => {
                        const sub = document.querySelector('#cloud-backup-btn .ios-settings-subtitle')
                        if (sub) sub.textContent = cloudBackupSubtitle()
                    },
                })
            })

        document
            .getElementById('check-update-btn')
            .addEventListener('click', () => this.checkForUpdates())
        document
            .getElementById('changelog-btn')
            .addEventListener('click', () =>
                this.app.changelogManager.showChangelogModal()
            )
        // 導覽教學：重置導引狀態並重新展示歡迎教學
        const guideTourBtn = document.getElementById('guide-tour-btn')
        if (guideTourBtn) {
            guideTourBtn.addEventListener('click', () => {
                this.app.guideManager.resetAllGuides()
                this.app.guideManager.showWelcomeModal()
            })
        }
        document.getElementById('privacy-btn').addEventListener('click', () => {
            navigateTo('#privacy')
        })
        document.getElementById('license-btn').addEventListener('click', () => {
            navigateTo('#license')
        })

        // New Listeners
        document
            .getElementById('force-update-btn')
            .addEventListener('click', () => this.forceUpdate())

        const installBtn = document.getElementById('install-pwa-btn')
        if (installBtn) {
            installBtn.addEventListener('click', async () => {
                if (this.app.deferredInstallPrompt) {
                    this.app.deferredInstallPrompt.prompt()
                    const { outcome } =
                        await this.app.deferredInstallPrompt.userChoice
                    console.log(
                        `User response to the install prompt: ${outcome}`
                    )
                    this.app.deferredInstallPrompt = null
                    document
                        .getElementById('install-pwa-btn-container')
                        .classList.add('hidden')
                }
            })
        }

        const shareBtn = document.getElementById('share-app-btn')
        if (shareBtn) {
            shareBtn.addEventListener('click', () => {
                if (navigator.share) {
                    navigator
                        .share({
                            title: '輕鬆記帳',
                            text: '快來試試這款簡單好用的記帳 App！',
                            url: window.location.origin,
                        })
                        .then(() => console.log('Successful share'))
                        .catch(error => console.log('Error sharing', error))
                } else {
                    showToast('您的瀏覽器不支援分享功能', 'warning')
                }
            })
        }

        const versionInfo = document.getElementById('version-info')
        if (versionInfo) {
            const latestVersion = this.app.changelogManager.getAllVersions()[0]
            versionInfo.textContent = `版本 v${latestVersion.version}`
        }

        // GitHub Star 數量 (透過 GitHub API 動態取得)
        const starCount = document.getElementById('star-count')
        if (starCount) {
            fetch('https://api.github.com/repos/ADT109119/jijun')
                .then(res => res.json())
                .then(data => {
                    starCount.textContent = data.stargazers_count || 0
                })
                .catch(() => {
                    starCount.textContent = ''
                })
        }

        // 外觀模式快速切換 (跟隨系統 / 淺色 / 深色)
        const updateThemeModeUI = () => {
            const currentMode =
                this.app.themeManager.themeMode || THEME_MODES.SYSTEM
            const isDark = document.documentElement.classList.contains('dark')
            const descEl = document.getElementById('theme-mode-desc-text')
            const iconEl = document.getElementById('theme-mode-main-icon')

            // 更新按鈕樣式
            document
                .querySelectorAll('#theme-mode-segmented .theme-mode-btn')
                .forEach(btn => {
                    const mode = btn.dataset.mode
                    const isActive = mode === currentMode
                    btn.setAttribute('aria-pressed', String(isActive))
                    btn.classList.toggle('is-selected', isActive)
                })

            // 更新說明文字與圖示；只有自訂主題（三顆按鈕都沒選中）時才需要顯示說明
            if (iconEl && descEl) {
                descEl.classList.toggle('hidden', currentMode !== THEME_MODES.CUSTOM)
                if (currentMode === THEME_MODES.SYSTEM) {
                    iconEl.className = 'fa-solid fa-circle-half-stroke'
                    descEl.textContent = `跟隨系統自動切換 (目前：${isDark ? '深色' : '淺色'})`
                } else if (currentMode === THEME_MODES.LIGHT) {
                    iconEl.className = 'fa-solid fa-sun'
                    descEl.textContent = '固定使用淺色模式'
                } else if (currentMode === THEME_MODES.DARK) {
                    iconEl.className = 'fa-solid fa-moon'
                    descEl.textContent = '固定使用深色模式'
                } else if (currentMode === THEME_MODES.CUSTOM) {
                    iconEl.className = 'fa-solid fa-palette'
                    const themeName =
                        this.app.themeManager.activeTheme?.name || '自訂'
                    descEl.textContent = `目前套用自訂主題：${themeName}`
                }
            }
        }

        updateThemeModeUI()

        document
            .querySelectorAll('#theme-mode-segmented .theme-mode-btn')
            .forEach(btn => {
                btn.addEventListener('click', async () => {
                    const targetMode = btn.dataset.mode
                    await this.app.themeManager.setThemeMode(targetMode)
                    updateThemeModeUI()
                    const toastMsg =
                        targetMode === THEME_MODES.SYSTEM
                            ? '已設定為跟隨系統模式'
                            : targetMode === THEME_MODES.LIGHT
                              ? '已切換為淺色模式'
                              : '已切換為深色模式'
                    showToast(toastMsg, 'success')
                })
            })

        // 監聽系統或全域主題切換事件同步 UI（先移除舊監聽器，避免重複 render
        // 累積 window-level listener 與過期 DOM 閉包）
        if (this._themeChangeListener) {
            window.removeEventListener('themechange', this._themeChangeListener)
        }
        this._themeChangeListener = () => {
            updateThemeModeUI()
        }
        window.addEventListener('themechange', this._themeChangeListener)

        const advancedModeToggle = document.getElementById(
            'advanced-account-mode-toggle'
        )
        if (advancedModeToggle) {
            this.app.dataService
                .getSetting('advancedAccountModeEnabled')
                .then(setting => {
                    const isEnabled = !!setting?.value
                    advancedModeToggle.checked = isEnabled
                    if (isEnabled) {
                        document
                            .getElementById('manage-accounts-link-container')
                            .classList.remove('hidden')
                    }
                })

            advancedModeToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'advancedAccountModeEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    await this.handleAdvancedModeActivation()
                    // 第一次開啟多帳戶模式時立即顯示功能介紹
                    if (this.app.guideManager) {
                        this.app.guideManager.showToggleTour('accounts')
                    }
                }
                showToast(
                    `多帳戶模式已${isEnabled ? '啟用' : '停用'}，將重新載入...`
                )
                setTimeout(() => window.location.reload(), 1500)
            })
        }

        const manageAccountsBtn = document.getElementById('manage-accounts-btn')
        if (manageAccountsBtn) {
            manageAccountsBtn.addEventListener('click', () => {
                navigateTo('#accounts')
            })
        }

        document
            .getElementById('manage-subscriptions-btn')
            ?.addEventListener('click', () => navigateTo('#subscriptions'))
        document
            .getElementById('manage-wishlist-btn')
            ?.addEventListener('click', () => navigateTo('#wishlist'))

        const manageRecurringBtn = document.getElementById(
            'manage-recurring-btn'
        )
        if (manageRecurringBtn) {
            manageRecurringBtn.addEventListener('click', () => {
                navigateTo('#recurring')
            })
        }

        // Amortization Management Toggle
        const amortizationManagementToggle = document.getElementById(
            'amortization-management-toggle'
        )
        if (amortizationManagementToggle) {
            this.app.dataService
                .getSetting('amortizationEnabled')
                .then(setting => {
                    const isEnabled = !!setting?.value
                    amortizationManagementToggle.checked = isEnabled
                    if (isEnabled) {
                        document
                            .getElementById(
                                'manage-amortizations-link-container'
                            )
                            .classList.remove('hidden')
                    }
                })

            amortizationManagementToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'amortizationEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    document
                        .getElementById('manage-amortizations-link-container')
                        .classList.remove('hidden')
                    // 第一次開啟攤提/分期時立即顯示功能介紹
                    if (this.app.guideManager) {
                        this.app.guideManager.showToggleTour('amortizations')
                    }
                } else {
                    document
                        .getElementById('manage-amortizations-link-container')
                        .classList.add('hidden')
                }
                showToast(`攤提/分期管理已${isEnabled ? '啟用' : '停用'}`)
            })
        }

        const manageAmortizationsBtn = document.getElementById(
            'manage-amortizations-btn'
        )
        if (manageAmortizationsBtn) {
            manageAmortizationsBtn.addEventListener('click', () => {
                navigateTo('#amortizations')
            })
        }

        // Debt Management Toggle
        const debtManagementToggle = document.getElementById(
            'debt-management-toggle'
        )
        if (debtManagementToggle) {
            this.app.dataService.getSetting('debtManagementEnabled').then(setting => {
                const isEnabled = setting ? !!setting.value : false;
                debtManagementToggle.checked = isEnabled;
                if (isEnabled) {
                    document.getElementById('manage-debts-link-container')?.classList.remove('hidden');
                } else {
                    document.getElementById('manage-debts-link-container')?.classList.add('hidden');
                }
            });

            debtManagementToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'debtManagementEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    document.getElementById('manage-debts-link-container')?.classList.remove('hidden');
                    // 第一次開啟欠款管理時立即顯示功能介紹
                    if (this.app.guideManager) {
                        this.app.guideManager.showToggleTour('debts')
                    }
                } else {
                    document.getElementById('manage-debts-link-container')?.classList.add('hidden');
                }
                showToast(`欠款管理已${isEnabled ? '啟用' : '停用'}`);
            });
        }

        // Group Management Toggle
        const groupManagementToggle = document.getElementById(
            'group-management-toggle'
        )
        if (groupManagementToggle) {
            this.app.dataService.getSetting('groupManagementEnabled').then(setting => {
                const isEnabled = setting ? !!setting.value : false;
                groupManagementToggle.checked = isEnabled;
                if (isEnabled) {
                    document.getElementById('manage-groups-link-container')?.classList.remove('hidden');
                } else {
                    document.getElementById('manage-groups-link-container')?.classList.add('hidden');
                }
            });

            groupManagementToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'groupManagementEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    document.getElementById('manage-groups-link-container')?.classList.remove('hidden');
                    // 第一次開啟群組功能時立即顯示功能介紹
                    if (this.app.guideManager) {
                        this.app.guideManager.showToggleTour('groups')
                    }
                } else {
                    document.getElementById('manage-groups-link-container')?.classList.add('hidden');
                }
                showToast(`群組功能已${isEnabled ? '啟用' : '停用'}`);
            });
        }

        // AI Experimental Feature Toggle & Model Select Button
        const aiExperimentalToggle = document.getElementById('ai-experimental-toggle')
        const aiModelSelectBtn = document.getElementById('ai-model-select-btn')
        const aiModelBadgeText = document.getElementById('ai-model-badge-text')
        const aiModelUpdateTag = document.getElementById('ai-model-update-tag')

        if (aiModelBadgeText) {
            const currentQuant = this.app.aiService.getQuantization()
            aiModelBadgeText.textContent = currentQuant.toUpperCase()
        }

        if (this.app.aiService.hasModelUpdate() && aiModelUpdateTag) {
            aiModelUpdateTag.classList.remove('hidden')
        } else if (this.app.aiService.isModelDownloaded()) {
            this.app.aiService.checkForModelUpdate().then(res => {
                if (res && res.hasUpdate && aiModelUpdateTag) {
                    aiModelUpdateTag.classList.remove('hidden')
                }
            }).catch(() => {})
        }

        if (aiModelSelectBtn) {
            aiModelSelectBtn.addEventListener('click', () => {
                this.showAIDownloadModal(aiExperimentalToggle)
            })
        }

        if (aiExperimentalToggle) {
            const isEnabled = this.app.aiService.isExperimentalEnabled()
            aiExperimentalToggle.checked = isEnabled

            aiExperimentalToggle.addEventListener('change', async e => {
                const wantEnable = e.target.checked
                if (wantEnable) {
                    if (this.app.aiService.isModelDownloaded()) {
                        this.app.aiService.setExperimentalEnabled(true)
                        if (this.app.updateNavAddIcon) this.app.updateNavAddIcon()
                        // 第一次開啟 AI 語音記帳時立即顯示功能介紹
                        if (this.app.guideManager) {
                            this.app.guideManager.showToggleTour('ai')
                        }
                        showToast('已開啟 AI 離線記帳語音助手', 'success')
                    } else {
                        e.target.checked = false // Wait for modal completion
                        this.showAIDownloadModal(aiExperimentalToggle)
                    }
                } else {
                    this.app.aiService.setExperimentalEnabled(false)
                    if (this.app.updateNavAddIcon) this.app.updateNavAddIcon()

                    const shouldDeleteModel = await customConfirm(
                        '已關閉 AI 離線記帳助手。請問是否一併刪除已下載的 AI 模型檔案以釋放裝置儲存空間？',
                        '刪除模型檔案確認'
                    )

                    if (shouldDeleteModel) {
                        await this.app.aiService.deleteModel()
                        if (aiModelUpdateTag) aiModelUpdateTag.classList.add('hidden')
                        showToast('已關閉 AI 助手並刪除離線模型檔案', 'info')
                    } else {
                        showToast('已關閉 AI 助手（保留離線模型檔）', 'info')
                    }
                }
            })
        }

        const manageDebtsBtn = document.getElementById('manage-debts-btn')
        if (manageDebtsBtn) {
            manageDebtsBtn.addEventListener('click', () => {
                navigateTo('#debts')
            })
        }

        const manageGroupsBtn = document.getElementById('manage-groups-btn')
        if (manageGroupsBtn) {
            manageGroupsBtn.addEventListener('click', () => {
                navigateTo('#groups')
            })
        }
    }

    async showExportOptionsModal() {
        const debtEnabled = await this.app.dataService.getSetting(
            'debtManagementEnabled'
        )
        const showDebtOption = !!debtEnabled?.value
        const advancedModeEnabled = await this.app.dataService.getSetting(
            'advancedAccountModeEnabled'
        )
        const showAccountOption = !!advancedModeEnabled?.value

        const option = (id, title, hint) => `
            <label class="ios-row app-sheet__option">
                <span class="app-sheet__label">
                    <span class="block">${title}</span>
                    <span class="app-sheet__hint">${hint}</span>
                </span>
                <input type="checkbox" id="${id}" checked>
                <i class="fa-solid fa-check app-sheet__check" aria-hidden="true"></i>
            </label>`
        const { modal, close } = openAppSheet({
            id: 'export-options-modal',
            title: '匯出資料',
            cancelId: 'cancel-export-btn',
            confirmId: 'confirm-export-btn',
            confirmIcon: 'fa-arrow-up-from-bracket',
            confirmLabel: '匯出',
            body: `
                <div class="ios-group app-sheet__plain">
                    ${option('export-records', '記帳紀錄', '所有收支紀錄')}
                    ${showAccountOption ? option('export-accounts', '帳戶', '多帳戶設定及餘額') : ''}
                    ${showDebtOption ? option('export-debts', '欠款資料', '聯絡人及欠款紀錄') : ''}
                    ${option('export-categories', '自訂分類', '自訂的收支分類')}
                </div>
                <p class="app-sheet__footnote">會產生一個 JSON 備份檔，之後可用「匯入資料」還原。</p>`,
        })

        modal
            .querySelector('#confirm-export-btn')
            .addEventListener('click', async () => {
                const options = {
                    includeRecords:
                        modal.querySelector('#export-records')?.checked ?? true,
                    includeAccounts:
                        modal.querySelector('#export-accounts')?.checked ??
                        true,
                    includeDebts:
                        modal.querySelector('#export-debts')?.checked ?? true,
                    includeCategories:
                        modal.querySelector('#export-categories')?.checked ??
                        true,
                }

                close()
                await backupWithUI(this.app.dataService, { showToast, customConfirm }, options)
            })
    }

    async checkForUpdates() {
        if (!('serviceWorker' in navigator)) {
            showToast('瀏覽器不支援自動更新', 'warning')
            return
        }
        const registration = await navigator.serviceWorker.getRegistration()
        if (!registration) {
            showToast('Service Worker 未註冊', 'error')
            return
        }

        showToast('正在檢查更新...')
        await registration.update()

        if (registration.waiting) {
            this.showUpdateAvailable(registration)
        } else {
            showToast('已是最新版本！', 'success')
        }
    }

    async forceUpdate() {
        this.showConfirmModal(
            '確定要強制更新嗎？這將會清除所有快取資料並重新載入 App。',
            async () => {
                showToast('強制更新中...')
                try {
                    if ('serviceWorker' in navigator) {
                        const registrations = await navigator.serviceWorker.getRegistrations()
                        for (const registration of registrations) {
                            await registration.unregister()
                        }
                    }
                    const keys = await caches.keys()
                    await Promise.all(keys.map(key => caches.delete(key)))
                    window.location.reload(true)
                } catch (error) {
                    console.error('強制更新失敗:', error)
                    showToast('強制更新失敗', 'error')
                }
            }
        )
    }

    showConfirmModal(message, onConfirm) {
        const modal = document.createElement('div')
        modal.className =
            'fixed inset-0 bg-black bg-opacity-50 z-[60] flex items-center justify-center p-4 backdrop-blur-[2px]'
        modal.innerHTML = `
            <div class="bg-wabi-bg rounded-[32px] max-w-sm w-full p-6 text-center shadow-xl">
                <div class="size-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                    <i class="fa-solid fa-triangle-exclamation text-2xl text-wabi-expense"></i>
                </div>
                <h3 class="text-xl font-bold text-wabi-expense mb-2">確認操作</h3>
                <p class="text-wabi-text-primary font-medium mb-6">${escapeHTML(message)}</p>
                <div class="flex space-x-3">
                    <button id="settings-confirm-ok" class="flex-1 bg-wabi-expense hover:bg-red-600 text-wabi-surface font-bold py-3 rounded-full transition-colors shadow-sm">
                        確定
                    </button>
                    <button id="settings-confirm-cancel" class="px-6 bg-wabi-surface border border-wabi-border hover:bg-wabi-bg text-wabi-text-primary py-3 rounded-full transition-colors">
                        取消
                    </button>
                </div>
            </div>
        `
        document.body.appendChild(modal)

        modal
            .querySelector('#settings-confirm-cancel')
            .addEventListener('click', () => modal.remove())
        modal
            .querySelector('#settings-confirm-ok')
            .addEventListener('click', () => {
                modal.remove()
                onConfirm()
            })
    }

    showAlertModal(
        title,
        message,
        icon = 'fa-solid fa-circle-info',
        iconColor = 'text-wabi-primary'
    ) {
        const safeIcon = getSafeIconClass(icon, 'fa-solid fa-circle-info')
        const safeIconColor =
            typeof iconColor === 'string' &&
            /^text-[a-z0-9-]+(?:\/[0-9]+)?$/.test(iconColor.trim())
                ? iconColor.trim()
                : 'text-wabi-primary'
        const modal = document.createElement('div')
        modal.className =
            'fixed inset-0 bg-black bg-opacity-50 z-[60] flex items-center justify-center p-4 backdrop-blur-[2px]'
        modal.innerHTML = `
            <div class="bg-wabi-bg rounded-[32px] max-w-sm w-full p-6 text-center shadow-xl">
                <div class="size-12 bg-wabi-bg rounded-full flex items-center justify-center mx-auto mb-4">
                    <i class="${safeIcon} text-2xl ${safeIconColor}"></i>
                </div>
                <h3 class="text-xl font-bold text-wabi-primary mb-2">${escapeHTML(title)}</h3>
                <p class="text-wabi-text-primary font-medium mb-6">${escapeHTML(message)}</p>
                <button id="settings-alert-ok" class="w-full bg-wabi-primary hover:bg-wabi-primary-hover text-wabi-surface font-bold py-3 rounded-full transition-colors shadow-sm">
                    我知道了
                </button>
            </div>
        `
        document.body.appendChild(modal)

        modal
            .querySelector('#settings-alert-ok')
            .addEventListener('click', () => modal.remove())
    }

    showInputModal(title, message, defaultValue, onConfirm) {
        return openInputModal(title, message, defaultValue, onConfirm, {
            inputId: 'settings-input-value',
            okId: 'settings-input-ok',
            cancelId: 'settings-input-cancel',
            placeholder: '例如: /ABC1234',
        })
    }

    showUpdateAvailable(registration) {
        const toast = document.getElementById('toast')
        if (!toast) return
        if (toast._hideTimeout) {
            clearTimeout(toast._hideTimeout)
            toast._hideTimeout = null
        }
        if (toast._resetTimeout) {
            clearTimeout(toast._resetTimeout)
            toast._resetTimeout = null
        }
        toast.innerHTML = `
            <span>發現新版本！</span>
            <button id="update-now-btn" class="ml-4 font-bold underline">立即更新</button>
        `
        toast.className =
            'fixed top-5 left-1/2 -translate-x-1/2 px-6 py-3 rounded-full shadow-lg opacity-0 pointer-events-none z-[100] text-sm font-medium toast-info toast-show'

        document
            .getElementById('update-now-btn')
            .addEventListener('click', () => {
                if (registration.waiting) {
                    registration.waiting.postMessage({ type: 'SKIP_WAITING' })
                }
                toast.classList.replace('toast-show', 'toast-hide')
                // reset toast inner HTML and classes for subsequent uses
                toast._resetTimeout = setTimeout(() => {
                    toast._resetTimeout = null
                    toast.innerHTML = '<span id="toast-message"></span>'
                    toast.className =
                        'fixed top-5 left-1/2 -translate-x-1/2 px-6 py-3 rounded-full shadow-lg opacity-0 pointer-events-none z-50 text-sm font-medium'
                }, 300)
            })
    }

    async handleAdvancedModeActivation() {
        const accounts = await this.app.dataService.getAccounts()
        let defaultAccount

        if (accounts.length === 0) {
            console.log('No accounts found, creating a default account.')
            const newAccount = {
                name: '現金',
                balance: 0,
                type: 'cash',
                icon: 'fa-solid fa-money-bill-wave',
                color: 'bg-green-500',
            }
            const newAccountId =
                await this.app.dataService.addAccount(newAccount)
            defaultAccount = await this.app.dataService.getAccount(newAccountId)
            showToast('已建立預設「現金」帳戶')
        } else {
            defaultAccount = accounts[0]
        }

        if (!defaultAccount) {
            console.error('Failed to get or create a default account.')
            return
        }

        const allRecords = await this.app.dataService.getRecords()
        const recordsToUpdate = allRecords.filter(
            r => r.accountId === undefined
        )

        if (recordsToUpdate.length > 0) {
            console.log(
                `Migrating ${recordsToUpdate.length} records to default account...`
            )
            for (const record of recordsToUpdate) {
                await this.app.dataService.updateRecord(record.id, {
                    ...record,
                    accountId: defaultAccount.id,
                })
            }
            console.log('Record migration complete.')
            showToast(`${recordsToUpdate.length} 筆舊紀錄已歸入預設帳戶`)
        }
    }

    showAIDownloadModal(toggleElement) {
        const aiService = this.app.aiService
        let activeQuant = aiService.getQuantization()
        const hasUpdate = aiService.hasModelUpdate(activeQuant)
        const isCurrentDownloaded = aiService.isModelDownloaded(activeQuant)

        const getQuantBadge = quant => {
            const downloaded = aiService.isModelDownloaded(quant)
            const isActive = (quant === activeQuant)
            if (isActive) {
                return '<span class="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-md flex items-center gap-1"><i class="fa-solid fa-circle-check text-[10px]"></i> 使用中</span>'
            }
            if (downloaded) {
                return '<span class="text-xs font-bold text-slate-600 dark:text-slate-400 bg-slate-500/10 border border-slate-500/20 px-2 py-0.5 rounded-md">已下載</span>'
            }
            return ''
        }

        const modal = document.createElement('div')
        modal.className = 'fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in'
        modal.innerHTML = `
            <div class="bg-wabi-surface rounded-3xl p-6 max-w-md w-full border border-wabi-border shadow-2xl space-y-5 relative animate-modal-pop">
                <div class="flex items-center justify-between border-b border-wabi-border/60 pb-3">
                    <div class="flex items-center gap-3">
                        <div class="w-10 h-10 rounded-xl bg-wabi-accent/20 text-wabi-primary flex items-center justify-center text-xl shrink-0">
                            <i class="fa-solid fa-microchip"></i>
                        </div>
                        <div>
                            <h3 class="text-lg font-bold text-wabi-text-primary">${hasUpdate ? '更新 AI 離線記帳模型' : (isCurrentDownloaded ? '管理 AI 離線模型' : '下載 AI 離線記帳模型')}</h3>
                            <p class="text-xs text-wabi-text-secondary">使用端側輕量化 LLM，無須連網保障隱私</p>
                        </div>
                    </div>
                    <button id="close-ai-download-modal-btn" class="text-wabi-text-secondary hover:text-wabi-text-primary p-1 text-lg shrink-0 cursor-pointer" title="關閉">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                ${hasUpdate ? `
                    <div class="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                        <i class="fa-solid fa-cloud-arrow-down text-amber-500 text-sm shrink-0"></i>
                        <div>發現新版本模型！點擊下方按鈕即可重新下載並更新至最新版。</div>
                    </div>
                ` : ''}

                <div class="text-sm text-wabi-text-primary space-y-2">
                    <p>開啟此功能需下載離線 AI 模型檔至您的裝置中。請選擇適合您的量化版本：</p>
                    <div class="space-y-2 pt-1" id="quant-options">
                        <label class="flex items-center justify-between p-3 rounded-2xl border border-wabi-border hover:bg-wabi-bg/50 cursor-pointer transition-colors">
                            <div class="flex items-center gap-3">
                                <input type="radio" name="quant-choice" value="q4_0" ${activeQuant === 'q4_0' ? 'checked' : ''} class="text-wabi-primary focus:ring-wabi-primary">
                                <div>
                                    <p class="font-bold text-sm text-wabi-text-primary">Q4_0 量化版 (推薦)</p>
                                    <p class="text-xs text-wabi-text-secondary">推論極快、低記憶體消耗</p>
                                </div>
                            </div>
                            <div class="flex items-center gap-2">
                                <span id="badge-q4_0">${getQuantBadge('q4_0')}</span>
                                <span class="text-xs font-bold text-wabi-primary bg-wabi-primary/10 px-2 py-1 rounded-md">~35.2 MB</span>
                            </div>
                        </label>

                        <label class="flex items-center justify-between p-3 rounded-2xl border border-wabi-border hover:bg-wabi-bg/50 cursor-pointer transition-colors">
                            <div class="flex items-center gap-3">
                                <input type="radio" name="quant-choice" value="q8_0" ${activeQuant === 'q8_0' ? 'checked' : ''} class="text-wabi-primary focus:ring-wabi-primary">
                                <div>
                                    <p class="font-bold text-sm text-wabi-text-primary">Q8_0 量化版</p>
                                    <p class="text-xs text-wabi-text-secondary">高精確度、對複雜語意理解佳</p>
                                </div>
                            </div>
                            <div class="flex items-center gap-2">
                                <span id="badge-q8_0">${getQuantBadge('q8_0')}</span>
                                <span class="text-xs font-bold text-wabi-primary bg-wabi-primary/10 px-2 py-1 rounded-md">~65.4 MB</span>
                            </div>
                        </label>

                        <label class="flex items-center justify-between p-3 rounded-2xl border border-wabi-border hover:bg-wabi-bg/50 cursor-pointer transition-colors">
                            <div class="flex items-center gap-3">
                                <input type="radio" name="quant-choice" value="fp16" ${activeQuant === 'fp16' ? 'checked' : ''} class="text-wabi-primary focus:ring-wabi-primary">
                                <div>
                                    <p class="font-bold text-sm text-wabi-text-primary">FP16 全精度版</p>
                                    <p class="text-xs text-wabi-text-secondary">無損耗原生浮點精度</p>
                                </div>
                            </div>
                            <div class="flex items-center gap-2">
                                <span id="badge-fp16">${getQuantBadge('fp16')}</span>
                                <span class="text-xs font-bold text-wabi-primary bg-wabi-primary/10 px-2 py-1 rounded-md">~116.2 MB</span>
                            </div>
                        </label>
                    </div>
                </div>

                <!-- Download Progress Container -->
                <div id="ai-download-progress-box" class="hidden space-y-2 bg-wabi-bg/60 p-4 rounded-xl border border-wabi-border/60">
                    <div class="flex justify-between text-xs font-bold text-wabi-text-primary">
                        <span id="ai-download-status-text">正在下載模型檔案...</span>
                        <span id="ai-download-percent-text">0%</span>
                    </div>
                    <div class="w-full h-3 bg-wabi-border/60 rounded-full overflow-hidden">
                        <div id="ai-download-bar" class="h-full bg-wabi-primary transition-all duration-150" style="width: 0%"></div>
                    </div>
                    <p id="ai-download-size-text" class="text-xs text-right text-wabi-text-secondary">0.0 MB / 35.2 MB</p>
                </div>

                <div class="flex gap-3 pt-2">
                    <button id="cancel-ai-download-btn" class="flex-1 py-2.5 rounded-full border border-wabi-border text-wabi-text-secondary font-bold text-sm hover:bg-wabi-bg transition-colors cursor-pointer">
                        取消
                    </button>
                    <button id="start-ai-download-btn" class="flex-1 py-2.5 rounded-full bg-wabi-primary text-wabi-surface font-bold text-sm hover:opacity-90 transition-all cursor-pointer">
                        <i class="fa-solid fa-download mr-1"></i> 開始下載
                    </button>
                </div>
                <div id="re-download-container" class="hidden text-center pt-1">
                    <button id="re-download-btn" class="text-xs text-wabi-text-secondary hover:text-wabi-primary underline cursor-pointer transition-colors">
                        檔案損壞或需要重下載？點此重新下載
                    </button>
                </div>
            </div>
        `
        document.body.appendChild(modal)

        const cancelBtn = modal.querySelector('#cancel-ai-download-btn')
        const closeXBtn = modal.querySelector('#close-ai-download-modal-btn')
        const startBtn = modal.querySelector('#start-ai-download-btn')
        const reDownloadContainer = modal.querySelector('#re-download-container')
        const reDownloadBtn = modal.querySelector('#re-download-btn')
        const progressBox = modal.querySelector('#ai-download-progress-box')
        const percentText = modal.querySelector('#ai-download-percent-text')
        const bar = modal.querySelector('#ai-download-bar')
        const sizeText = modal.querySelector('#ai-download-size-text')
        const quantOptions = modal.querySelector('#quant-options')

        const refreshQuantBadges = () => {
            ['q4_0', 'q8_0', 'fp16'].forEach(q => {
                const el = modal.querySelector(`#badge-${q}`)
                if (el) el.innerHTML = getQuantBadge(q)
            })
        }

        const updateBtnState = selectedQuant => {
            const downloaded = aiService.isModelDownloaded(selectedQuant)
            const modelUpdate = aiService.hasModelUpdate(selectedQuant)
            const isActive = (selectedQuant === activeQuant)

            if (modelUpdate) {
                startBtn.disabled = false
                startBtn.className = 'flex-1 py-2.5 rounded-full bg-amber-500 text-white font-bold text-sm hover:bg-amber-600 transition-all cursor-pointer shadow-md'
                startBtn.innerHTML = '<i class="fa-solid fa-cloud-arrow-down mr-1"></i> 下載更新模型'
                if (reDownloadContainer) reDownloadContainer.classList.add('hidden')
            } else if (!downloaded) {
                startBtn.disabled = false
                startBtn.className = 'flex-1 py-2.5 rounded-full bg-wabi-primary text-wabi-surface font-bold text-sm hover:opacity-90 transition-all cursor-pointer shadow-md'
                startBtn.innerHTML = '<i class="fa-solid fa-download mr-1"></i> 開始下載'
                if (reDownloadContainer) reDownloadContainer.classList.add('hidden')
            } else if (isActive) {
                // 已下載 且 目前作用中 (無法重複切換 -> disabled、變淡、打勾標示)
                startBtn.disabled = true
                startBtn.className = 'flex-1 py-2.5 rounded-full bg-wabi-primary/10 text-wabi-primary/50 font-bold text-sm cursor-not-allowed border border-wabi-primary/20 opacity-60 transition-all flex items-center justify-center gap-1.5'
                startBtn.innerHTML = '<i class="fa-solid fa-circle-check text-emerald-500 text-base"></i> 目前使用中'
                if (reDownloadContainer) reDownloadContainer.classList.remove('hidden')
            } else {
                // 已下載 且 非作用中 (可點擊切換)
                startBtn.disabled = false
                startBtn.className = 'flex-1 py-2.5 rounded-full bg-wabi-primary text-wabi-surface font-bold text-sm hover:opacity-90 transition-all cursor-pointer shadow-md flex items-center justify-center gap-1.5'
                startBtn.innerHTML = '<i class="fa-solid fa-right-left mr-1"></i> 切換使用此模型'
                if (reDownloadContainer) reDownloadContainer.classList.remove('hidden')
            }
        }

        updateBtnState(activeQuant)

        // 開啟彈窗時即時連線比對 Hash，若 Hugging Face 有新版本立即提示
        if (isCurrentDownloaded) {
            aiService.checkForModelUpdate(activeQuant, { force: true }).then(res => {
                if (res && res.hasUpdate) {
                    const currentSelected = modal.querySelector('input[name="quant-choice"]:checked')?.value || activeQuant
                    updateBtnState(currentSelected)
                    const headerTitle = modal.querySelector('h3')
                    if (headerTitle) headerTitle.textContent = '更新 AI 離線記帳模型'
                    let updateNotice = modal.querySelector('#ai-update-notice-banner')
                    if (!updateNotice) {
                        updateNotice = document.createElement('div')
                        updateNotice.id = 'ai-update-notice-banner'
                        updateNotice.className = 'p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2'
                        updateNotice.innerHTML = `
                            <i class="fa-solid fa-cloud-arrow-down text-amber-500 text-sm shrink-0"></i>
                            <div>發現新版本模型！比對伺服器版本有更新，點擊下方按鈕即可重新下載並更新至最新版。</div>
                        `
                        const quantDesc = modal.querySelector('.text-sm.text-wabi-text-primary')
                        if (quantDesc && quantDesc.parentNode) {
                            quantDesc.parentNode.insertBefore(updateNotice, quantDesc)
                        }
                    }
                    const updateTagEl = document.getElementById('ai-model-update-tag')
                    if (updateTagEl) updateTagEl.classList.remove('hidden')
                }
            }).catch(() => {})
        }

        quantOptions.querySelectorAll('input[name="quant-choice"]').forEach(radio => {
            radio.addEventListener('change', e => {
                const selected = e.target.value
                updateBtnState(selected)
                if (aiService.isModelDownloaded(selected)) {
                    aiService.checkForModelUpdate(selected, { force: true }).then(res => {
                        if (res && res.hasUpdate) {
                            updateBtnState(selected)
                        }
                    }).catch(() => {})
                }
            })
        })

        const closeModal = () => {
            const card = modal.querySelector('.animate-modal-pop')
            if (card) {
                card.classList.remove('animate-modal-pop')
                card.classList.add('animate-modal-pop-down')
            }
            modal.classList.add('animate-fade-out')

            setTimeout(() => {
                modal.remove()
                if (toggleElement && !aiService.isExperimentalEnabled()) {
                    toggleElement.checked = false
                }
            }, 180)
        }

        cancelBtn.addEventListener('click', closeModal)
        if (closeXBtn) closeXBtn.addEventListener('click', closeModal)
        modal.addEventListener('click', e => {
            if (e.target === modal) closeModal()
        })

        const executeModelDownload = async selectedQuant => {
            startBtn.disabled = true
            cancelBtn.disabled = true
            if (reDownloadBtn) reDownloadBtn.disabled = true
            if (reDownloadContainer) reDownloadContainer.classList.add('hidden')
            quantOptions.classList.add('pointer-events-none', 'opacity-60')
            progressBox.classList.remove('hidden')

            try {
                await aiService.downloadModel(selectedQuant, ({ loadedBytes, totalBytes, percent }) => {
                    const loadedMB = (loadedBytes / (1024 * 1024)).toFixed(1)
                    const totalMB = (totalBytes / (1024 * 1024)).toFixed(1)
                    bar.style.width = `${percent}%`
                    percentText.textContent = `${percent}%`
                    sizeText.textContent = `${loadedMB} MB / ${totalMB} MB`
                }, {
                    // 下載完成後還要寫入裝置並載入引擎，告訴使用者不是卡住
                    onStage: stage => {
                        if (stage === 'engine') {
                            // 缺 JSPI 的瀏覽器（如 iPhone Safari）首次需取得本機相容版引擎
                            sizeText.textContent = '正在準備相容版 AI 引擎（約 14 MB，僅首次）…'
                        } else if (stage === 'fallback') {
                            sizeText.textContent = '主版引擎無法啟動，改用相容版重試…'
                        } else if (stage === 'loading') {
                            sizeText.textContent = '下載完成，正在載入模型…'
                        }
                    },
                })

                aiService.setQuantization(selectedQuant)
                activeQuant = selectedQuant
                aiService.setExperimentalEnabled(true)
                if (toggleElement) toggleElement.checked = true
                if (this.app.updateNavAddIcon) this.app.updateNavAddIcon()

                const badgeTextEl = document.getElementById('ai-model-badge-text')
                const updateTagEl = document.getElementById('ai-model-update-tag')
                if (badgeTextEl) badgeTextEl.textContent = selectedQuant.toUpperCase()
                if (updateTagEl) updateTagEl.classList.add('hidden')

                showToast('AI 離線記帳模型下載成功！已啟用 AI 功能', 'success')
                modal.remove()
            } catch (err) {
                console.error('模型下載失敗:', err);
                closeModal()
                if (['unsupported', 'load_timeout', 'engine_error'].includes(err?.code)) {
                    await customAlert(err.message, 'AI 離線模型無法使用')
                } else {
                    showToast('模型下載失敗: ' + err.message, 'error')
                }
            }
        }

        startBtn.addEventListener('click', async () => {
            const selectedRadio = modal.querySelector('input[name="quant-choice"]:checked')
            const selectedQuant = selectedRadio ? selectedRadio.value : 'q4_0'
            const downloaded = aiService.isModelDownloaded(selectedQuant)
            const modelUpdate = aiService.hasModelUpdate(selectedQuant)

            // 若選擇的模型已下載且無更新，直接進行模型切換，無須重複下載
            if (downloaded && !modelUpdate) {
                aiService.setQuantization(selectedQuant)
                aiService.setExperimentalEnabled(true)
                activeQuant = selectedQuant

                // 更新 UI 狀態：重新整理清單 Badges 並將按鈕轉為「目前使用中」(Disabled + 打勾)
                refreshQuantBadges()
                updateBtnState(selectedQuant)

                if (toggleElement) toggleElement.checked = true
                if (this.app.updateNavAddIcon) this.app.updateNavAddIcon()

                const badgeTextEl = document.getElementById('ai-model-badge-text')
                const updateTagEl = document.getElementById('ai-model-update-tag')
                if (badgeTextEl) badgeTextEl.textContent = selectedQuant.toUpperCase()
                if (updateTagEl) updateTagEl.classList.add('hidden')

                showToast(`已成功切換至 ${selectedQuant.toUpperCase()} AI 離線模型`, 'success')

                // 短暫展示切換後打勾狀態再自動關閉視窗
                setTimeout(() => {
                    closeModal()
                }, 400)
                return
            }

            await executeModelDownload(selectedQuant)
        })

        if (reDownloadBtn) {
            reDownloadBtn.addEventListener('click', async () => {
                const selectedRadio = modal.querySelector('input[name="quant-choice"]:checked')
                const selectedQuant = selectedRadio ? selectedRadio.value : 'q4_0'
                await executeModelDownload(selectedQuant)
            })
        }
    }

    destroy() {
        if (this._themeChangeListener) {
            window.removeEventListener('themechange', this._themeChangeListener)
            this._themeChangeListener = null
        }
    }
}
