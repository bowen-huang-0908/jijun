/**
 * Chart.js 的 iOS 主題：系統字型、主題色（跟隨 --theme-* 變數與深色模式）、
 * 柔和格線、圓角長條、甜甜圈分段間隙、反色 tooltip，並尊重 prefers-reduced-motion。
 *
 * - 在任何建立圖表的模組 import 本檔即會套用 Chart.defaults（只做一次）。
 * - 資料集用 themedColor('income' | 'expense' | ...) 取色；資料集若帶 `themeKey`
 *   （與可選 `themeFillAlpha`），主題切換時會自動重算顏色並重繪。
 */
import { Chart } from 'chart.js'

const FONT_STACK =
    "-apple-system, BlinkMacSystemFont, system-ui, 'SF Pro Text', 'PingFang TC', 'Noto Sans TC', sans-serif"

// 與 main.css :where(:root) 的淺色預設一致；讀不到 CSS 變數時使用
const FALLBACK_TRIPLETS = {
    bg: '242 242 247',
    surface: '255 255 255',
    primary: '0 122 255',
    accent: '0 122 255',
    expense: '255 59 48',
    income: '36 138 61',
    'text-primary': '0 0 0',
    'text-secondary': '108 108 112',
    border: '229 229 234',
}

function readTriplet(name) {
    const fallback = FALLBACK_TRIPLETS[name] || '142 142 147'
    if (typeof document === 'undefined') return fallback
    const raw = getComputedStyle(document.documentElement)
        .getPropertyValue(`--theme-${name}`)
        .trim()
    // 自訂主題可能塞非 RGB 三元組的值，無法套 alpha：退回預設
    return /^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(raw) ? raw : fallback
}

/** 取主題色為 Chart.js / canvas 都能解析的 rgba() 字串 */
export function themedColor(name, alpha = 1) {
    const [r, g, b] = readTriplet(name).split(/\s+/)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function isDarkMode() {
    return (
        typeof document !== 'undefined' &&
        document.documentElement.classList.contains('dark')
    )
}

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
}

// iOS 系統色（淺 / 深），以 Tailwind 色名對應，讓分類甜甜圈與 iOS 色系一致
const IOS_SYSTEM_COLORS = {
    red: ['#FF3B30', '#FF453A'],
    rose: ['#FF2D55', '#FF375F'],
    pink: ['#FF2D55', '#FF375F'],
    orange: ['#FF9500', '#FF9F0A'],
    amber: ['#FFCC00', '#FFD60A'],
    yellow: ['#FFCC00', '#FFD60A'],
    lime: ['#34C759', '#30D158'],
    green: ['#34C759', '#30D158'],
    emerald: ['#00C7BE', '#63E6E2'],
    teal: ['#30B0C7', '#40C8E0'],
    cyan: ['#32ADE6', '#64D2FF'],
    sky: ['#32ADE6', '#64D2FF'],
    blue: ['#007AFF', '#0A84FF'],
    indigo: ['#5856D6', '#5E5CE6'],
    violet: ['#AF52DE', '#BF5AF2'],
    purple: ['#AF52DE', '#BF5AF2'],
    fuchsia: ['#AF52DE', '#BF5AF2'],
    stone: ['#A2845E', '#AC8E68'],
    slate: ['#8E8E93', '#98989D'],
    gray: ['#8E8E93', '#98989D'],
    zinc: ['#8E8E93', '#98989D'],
    neutral: ['#8E8E93', '#98989D'],
}

/**
 * 分類色（Tailwind class 如 `bg-red-500`）→ iOS 系統色 hex。
 * 已是安全 hex 的自訂色由呼叫端先行處理；無法辨識時回傳 null，由呼叫端決定退回色。
 */
export function categoryChartColor(colorClass) {
    const match = String(colorClass || '').match(/bg-([a-z]+)-\d+/)
    const pair = match && IOS_SYSTEM_COLORS[match[1]]
    if (!pair) return null
    return pair[isDarkMode() ? 1 : 0]
}

export function applyChartTheme() {
    try {
        setChartDefaults()
    } catch (e) {
        // 測試環境可能只 mock 了部分 Chart.defaults；主題設定失敗不應影響圖表本身
        console.warn('Chart theme not applied:', e)
    }
}

function setChartDefaults() {
    const d = Chart?.defaults
    if (!d) return
    const reduced = prefersReducedMotion()

    d.font.family = FONT_STACK
    d.font.size = 12
    d.color = themedColor('text-secondary')
    d.borderColor = themedColor('text-primary', 0.08)

    d.animation.duration = reduced ? 0 : 600
    d.animation.easing = 'easeOutQuart'

    // 反色 tooltip（淺色模式黑底白字、深色模式白底黑字），iOS 圓角
    const tip = d.plugins.tooltip
    tip.backgroundColor = themedColor('text-primary', 0.88)
    tip.titleColor = themedColor('surface')
    tip.bodyColor = themedColor('surface')
    tip.cornerRadius = 10
    tip.padding = 10
    tip.boxPadding = 4
    tip.usePointStyle = true
    tip.titleFont = { weight: '600' }

    const legendLabels = d.plugins.legend.labels
    legendLabels.usePointStyle = true
    legendLabels.pointStyle = 'circle'
    legendLabels.boxWidth = 8
    legendLabels.boxHeight = 8

    d.elements.line.borderWidth = 2
    d.elements.line.tension = 0.35
    // 資料點少（≤ 7）時顯示小圓點，否則只畫線；避免只有一天資料時整條線看不見
    d.elements.point.radius = ctx =>
        (ctx.chart?.data?.labels?.length ?? 0) <= 7 ? 3 : 0
    d.elements.point.hoverRadius = 4
    d.elements.point.hitRadius = 10
    d.elements.bar.borderRadius = 6
    d.elements.arc.borderWidth = 2
    d.elements.arc.borderColor = themedColor('surface')
    d.elements.arc.borderRadius = 4
    d.elements.arc.hoverOffset = 4
}

/** 主題切換時：重設 defaults，並重算帶 themeKey 的資料集顏色後重繪 */
export function refreshChartsForTheme() {
    applyChartTheme()
    Object.values(Chart.instances || {}).forEach(chart => {
        chart.data?.datasets?.forEach(ds => {
            if (!ds.themeKey) return
            ds.borderColor = themedColor(ds.themeKey)
            ds.backgroundColor =
                ds.themeFillAlpha != null
                    ? themedColor(ds.themeKey, ds.themeFillAlpha)
                    : themedColor(ds.themeKey)
        })
        chart.update('none')
    })
}

let installed = false
function install() {
    if (installed) return
    installed = true
    applyChartTheme()
    if (typeof window !== 'undefined') {
        window.addEventListener('themechange', refreshChartsForTheme)
    }
}

install()
