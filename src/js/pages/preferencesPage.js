import { showToast, showInputModal as openInputModal } from '../utils.js'

export class PreferencesPage {
    constructor(app) {
        this.app = app
    }

    async render() {
        const isAndroidApk = typeof window !== 'undefined' && 
                             window.Capacitor && 
                             window.Capacitor.isNativePlatform?.() && 
                             window.Capacitor.getPlatform?.() === 'android';

        const icon = (iconClass, color) =>
            `<div class="ios-settings-icon" style="background-color: ${color}"><i class="fa-solid ${iconClass}" aria-hidden="true"></i></div>`
        const toggleRow = (iconClass, color, title, subtitle, inputId) => `
            <div class="ios-row ios-settings-row">
                ${icon(iconClass, color)}
                <div class="flex-1 min-w-0">
                    <p class="ios-settings-title">${title}</p>
                    <p class="ios-settings-subtitle">${subtitle}</p>
                </div>
                <label class="ios-switch"><input type="checkbox" id="${inputId}" role="switch" aria-label="${title}"><span class="ios-switch-track" aria-hidden="true"></span></label>
            </div>`

        this.app.appContainer.innerHTML = `
            <div class="page active ios-grouped-page ios-settings preferences-page px-5 py-4 pb-24 md:pb-8 max-w-3xl mx-auto">
                <div class="flex items-center justify-between mb-6">
                    <a href="#settings" class="app-sheet__btn" aria-label="返回設定"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></a>
                    <h1 class="app-sheet__title">記帳與提醒</h1>
                    <span class="app-sheet__btn-spacer"></span>
                </div>

                <section>
                    <h3 class="ios-section-header">記帳與明細</h3>
                    <div class="ios-group">
                        ${toggleRow('fa-calculator', '#FF9500', '隱藏運算鍵', '小鍵盤不顯示加減乘除與等於', 'calculator-mode-toggle')}
                        <label class="ios-row ios-settings-row">
                            ${icon('fa-clock-rotate-left', '#007AFF')}
                            <span class="ios-settings-title shrink-0">明細預設期間</span>
                            <select id="default-period-select" class="app-sheet__field">
                                <option value="week">本週</option>
                                <option value="month">本月</option>
                                <option value="today">今天</option>
                                <option value="last7days">近 7 天</option>
                                <option value="last30days">近 30 天</option>
                                <option value="last">上次的期間</option>
                            </select>
                        </label>
                    </div>
                    <p id="calculator-mode-info" class="ios-section-footer hidden">運算鍵已隱藏，小鍵盤只用來輸入數字。</p>
                </section>

                <section>
                    <h3 class="ios-section-header">提醒</h3>
                    <div class="ios-group">
                        ${toggleRow('fa-bell', '#FF3B30', '每日提醒', '定時通知你記帳', 'reminder-toggle')}
                        <div id="reminder-settings-container" class="hidden">
                            <label class="ios-row ios-settings-row">
                                <span class="ios-settings-title shrink-0">時間</span>
                                <input type="time" id="reminder-time" class="app-sheet__field">
                            </label>
                            <label class="ios-row ios-settings-row">
                                <span class="ios-settings-title shrink-0">條件</span>
                                <select id="reminder-condition" class="app-sheet__field">
                                    <option value="always">每天都提醒</option>
                                    <option value="no_records">當天沒記帳才提醒</option>
                                </select>
                            </label>
                        </div>
                    </div>
                </section>

                <section>
                    <h3 class="ios-section-header">帳戶與信用卡</h3>
                    <div class="ios-group">
                        ${toggleRow('fa-triangle-exclamation', '#FFCC00', '餘額不足提醒', '透支或刷卡超額時警示', 'low-balance-warning-toggle')}
                        ${toggleRow('fa-calendar-day', '#AF52DE', '行事曆繳款圓點', '標示繳款日與出帳日', 'calendar-bill-dots-toggle')}
                    </div>
                    <p class="ios-section-footer">需要先在「功能開關」開啟多帳戶。</p>
                    <p id="low-balance-warning-info" class="ios-section-footer hidden">餘額不足時只會警示，不會阻擋記帳。</p>
                    <p id="calendar-bill-dots-info" class="ios-section-footer hidden">圓點已關閉，收支分析的行事曆不會標示繳款日與出帳日。</p>
                </section>

                ${isAndroidApk ? `
                <section>
                    <h3 class="ios-section-header">電子發票</h3>
                    <div class="ios-group">
                        <button type="button" id="set-invoice-carrier-btn" class="ios-row ios-settings-row ios-settings-link w-full text-left">
                            ${icon('fa-barcode', '#8E8E93')}
                            <div class="flex-1 min-w-0">
                                <p class="ios-settings-title">設定發票載具</p>
                                <p id="current-invoice-carrier-text" class="ios-settings-subtitle">點擊設定或修改發票手機條碼</p>
                            </div>
                            <i class="fa-solid fa-chevron-right ios-chevron" aria-hidden="true"></i>
                        </button>
                    </div>
                </section>
                ` : ''}
            </div>
        `

        // 初始狀態套用後才開啟開關動畫
        setTimeout(() => {
            this.app.appContainer
                .querySelector('.preferences-page')
                ?.classList.add('is-ready')
        }, 50)

        await this.setupPreferencesListeners(isAndroidApk)
    }

    async setupPreferencesListeners(isAndroidApk) {
        // 1. Calculator Mode Toggle
        const calculatorModeToggle = document.getElementById('calculator-mode-toggle')
        if (calculatorModeToggle) {
            this.app.dataService.getSetting('calculatorModeEnabled').then(setting => {
                const isEnabled = setting ? !!setting.value : true // 預設為 true (開啟)
                calculatorModeToggle.checked = !isEnabled // 關閉按鈕勾選代表 disabled (!isEnabled)
                if (!isEnabled) {
                    document.getElementById('calculator-mode-info')?.classList.remove('hidden')
                }
            })

            calculatorModeToggle.addEventListener('change', async e => {
                const isDisabled = e.target.checked // 勾選 = 關閉
                const isEnabled = !isDisabled
                await this.app.dataService.saveSetting({
                    key: 'calculatorModeEnabled',
                    value: isEnabled,
                })
                if (isDisabled) {
                    document.getElementById('calculator-mode-info')?.classList.remove('hidden')
                } else {
                    document.getElementById('calculator-mode-info')?.classList.add('hidden')
                }
                showToast(`小鍵盤計算機模式已${isEnabled ? '啟用' : '停用'}`)
            })
        }

        // 2. Default Records Period Setting
        const defaultPeriodSelect = document.getElementById('default-period-select')
        if (defaultPeriodSelect) {
            this.app.dataService.getSetting('defaultRecordsPeriod').then(setting => {
                const periodValue = setting?.value || 'month'
                defaultPeriodSelect.value = periodValue
            })

            defaultPeriodSelect.addEventListener('change', async e => {
                await this.app.dataService.saveSetting({
                    key: 'defaultRecordsPeriod',
                    value: e.target.value,
                })
                showToast('已設定明細預設時間範圍')
            })
        }

        // 3. Daily Reminder UI Setup
        const reminderToggle = document.getElementById('reminder-toggle')
        const reminderSettingsContainer = document.getElementById('reminder-settings-container')
        const reminderTimeInput = document.getElementById('reminder-time')
        const reminderConditionSelect = document.getElementById('reminder-condition')

        if (reminderToggle) {
            Promise.all([
                this.app.dataService.getSetting('reminderEnabled'),
                this.app.dataService.getSetting('reminderTime'),
                this.app.dataService.getSetting('reminderCondition'),
            ]).then(([enabledSetting, timeSetting, conditionSetting]) => {
                const isEnabled = !!enabledSetting?.value
                reminderToggle.checked = isEnabled
                reminderTimeInput.value = timeSetting?.value || '20:00'
                reminderConditionSelect.value = conditionSetting?.value || 'no_records'

                if (isEnabled) {
                    reminderSettingsContainer.classList.remove('hidden')
                }
            })

            const updateReminderLogic = async () => {
                const isEnabled = reminderToggle.checked
                const timeStr = reminderTimeInput.value || '20:00'
                const condition = reminderConditionSelect.value || 'always'

                await this.app.dataService.saveSetting({
                    key: 'reminderEnabled',
                    value: isEnabled,
                })
                await this.app.dataService.saveSetting({
                    key: 'reminderTime',
                    value: timeStr,
                })
                await this.app.dataService.saveSetting({
                    key: 'reminderCondition',
                    value: condition,
                })

                if (isEnabled) {
                    const hasPerm = await this.app.notificationService.requestPermission()
                    if (!hasPerm) {
                        showToast('請允許通知權限以使用此功能', 'warning')
                        reminderToggle.checked = false
                        reminderSettingsContainer.classList.add('hidden')
                        await this.app.dataService.saveSetting({
                            key: 'reminderEnabled',
                            value: false,
                        })
                        return
                    }
                }

                await this.app.notificationService.applyCurrentSettings()
            }

            reminderToggle.addEventListener('change', e => {
                if (e.target.checked) {
                    reminderSettingsContainer.classList.remove('hidden')
                } else {
                    reminderSettingsContainer.classList.add('hidden')
                }
                updateReminderLogic()
            })

            reminderTimeInput.addEventListener('change', updateReminderLogic)
            reminderConditionSelect.addEventListener('change', updateReminderLogic)
        }

        // 4. Low Balance Warning Toggle
        const lowBalanceWarningToggle = document.getElementById('low-balance-warning-toggle')
        if (lowBalanceWarningToggle) {
            this.app.dataService.getSetting('lowBalanceWarningEnabled').then(setting => {
                const isEnabled = !!setting?.value
                lowBalanceWarningToggle.checked = isEnabled
                if (isEnabled) {
                    document.getElementById('low-balance-warning-info')?.classList.remove('hidden')
                }
            })

            lowBalanceWarningToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'lowBalanceWarningEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    document.getElementById('low-balance-warning-info')?.classList.remove('hidden')
                    // 導覽系統：開關開啟瞬間在偏好頁彈功能介紹氣泡
                    if (this.app.guideManager) {
                        this.app.guideManager.showToggleTour('lowBalance')
                    }
                } else {
                    document.getElementById('low-balance-warning-info')?.classList.add('hidden')
                }
                showToast(`餘額不足提醒已${isEnabled ? '啟用' : '停用'}`)
            })
        }

        // 5. Calendar Bill Dots Toggle
        const calendarBillDotsToggle = document.getElementById('calendar-bill-dots-toggle')
        if (calendarBillDotsToggle) {
            this.app.dataService.getSetting('calendarBillDotsEnabled').then(setting => {
                const isEnabled = !(setting && setting.value === false)
                calendarBillDotsToggle.checked = isEnabled
                if (!isEnabled) {
                    document.getElementById('calendar-bill-dots-info')?.classList.remove('hidden')
                }
            })

            calendarBillDotsToggle.addEventListener('change', async e => {
                const isEnabled = e.target.checked
                await this.app.dataService.saveSetting({
                    key: 'calendarBillDotsEnabled',
                    value: isEnabled,
                })
                if (isEnabled) {
                    document.getElementById('calendar-bill-dots-info')?.classList.add('hidden')
                } else {
                    document.getElementById('calendar-bill-dots-info')?.classList.remove('hidden')
                }
                showToast(`行事曆繳款圓點已${isEnabled ? '啟用' : '停用'}`)
            })
        }

        // 6. Invoice Carrier Setting Button (Android APK)
        if (isAndroidApk) {
            const setInvoiceCarrierBtn = document.getElementById('set-invoice-carrier-btn')
            const currentCarrierText = document.getElementById('current-invoice-carrier-text')
            const savedCarrier = localStorage.getItem('invoice_carrier_code') || ''
            if (currentCarrierText && savedCarrier) {
                currentCarrierText.textContent = `目前載具：${savedCarrier}`
            }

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
                            if (currentCarrierText) {
                                currentCarrierText.textContent = trimmed ? `目前載具：${trimmed}` : '點擊設定或修改發票手機條碼'
                            }
                            showToast('發票載具設定成功！', 'success')
                            
                            const { updateAndroidWidget } = await import('../widgetHelper.js')
                            updateAndroidWidget(this.app.dataService, this.app.budgetManager)
                        }
                    )
                })
            }
        }
    }

    showInputModal(title, message, defaultValue, onConfirm) {
        return openInputModal(title, message, defaultValue, onConfirm, {
            inputId: 'pref-input-value',
            okId: 'pref-input-ok',
            cancelId: 'pref-input-cancel',
            placeholder: '例如: /ABC1234',
        })
    }
}
