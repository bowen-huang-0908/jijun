/**
 * Tailwind 本地 build 管線的 theme config（取代 Play CDN runtime JIT）。
 * 由 PostCSS 在 `npm run build` 時執行，產出靜態 CSS。
 *
 * 注意：本檔與舊的 public/tailwind.config.js 內容一致（wabi-* 主題 + font-display），
 * 但用途改為 build-time，不再是 runtime `tailwind.config = {...}` 賦值。
 */
import formsPlugin from '@tailwindcss/forms'

const colors = [
    'slate',
    'gray',
    'zinc',
    'neutral',
    'stone',
    'red',
    'orange',
    'amber',
    'yellow',
    'lime',
    'green',
    'emerald',
    'teal',
    'cyan',
    'sky',
    'blue',
    'indigo',
    'violet',
    'purple',
    'fuchsia',
    'pink',
    'rose',
]

const colorRegex = colors.join('|')

export default {
    darkMode: 'class',
    // 觸控裝置不套用 hover:（避免 iOS 點擊後 hover 樣式黏住）
    future: {
        hoverOnlyWhenSupported: true,
    },
    content: ['./index.html', './src/**/*.{js,html,css}'],
    safelist: [
        {
            pattern: new RegExp(
                `^bg-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)$`
            ),
            variants: ['hover', 'focus'],
        },
        {
            pattern: new RegExp(
                `^text-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)$`
            ),
            variants: ['hover'],
        },
        {
            pattern: new RegExp(
                `^border-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)$`
            ),
            variants: ['hover'],
        },
        {
            pattern: new RegExp(
                `^bg-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)/(5|10|20|30|40|50|60|70|80|90)$`
            ),
            variants: ['hover'],
        },
        {
            pattern: new RegExp(
                `^text-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)/(5|10|20|30|40|50|60|70|80|90)$`
            ),
        },
        {
            pattern: new RegExp(
                `^border-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)/(5|10|20|30|40|50|60|70|80|90)$`
            ),
        },
        {
            pattern: new RegExp(
                `^ring-(${colorRegex})-(50|100|200|300|400|500|600|700|800|900|950)(/(5|10|20|30|40|50|60|70|80|90))?$`
            ),
        },
    ],
    theme: {
        extend: {
            colors: {
                'wabi-bg':
                    'rgb(var(--theme-bg, 242 242 247) / <alpha-value>)',
                'wabi-primary':
                    'rgb(var(--theme-primary, 0 122 255) / <alpha-value>)',
                'wabi-expense':
                    'rgb(var(--theme-expense, 255 59 48) / <alpha-value>)',
                'wabi-income':
                    'rgb(var(--theme-income, 36 138 61) / <alpha-value>)',
                'wabi-accent':
                    'rgb(var(--theme-accent, 0 122 255) / <alpha-value>)',
                'wabi-text-primary':
                    'rgb(var(--theme-text-primary, 0 0 0) / <alpha-value>)',
                'wabi-text-secondary':
                    'rgb(var(--theme-text-secondary, 108 108 112) / <alpha-value>)',
                'wabi-surface':
                    'rgb(var(--theme-surface, 255 255 255) / <alpha-value>)',
                'wabi-border':
                    'rgb(var(--theme-border, 229 229 234) / <alpha-value>)',
                'wabi-keypad':
                    'rgb(var(--theme-keypad, 209 209 214) / <alpha-value>)',
            },
            // iOS HIG：系統字型優先（SF Pro / PingFang TC），非 Apple 平台退回各自系統字型
            fontFamily: {
                display: [
                    '-apple-system',
                    'BlinkMacSystemFont',
                    'system-ui',
                    '"SF Pro Text"',
                    '"PingFang TC"',
                    '"Heiti TC"',
                    '"Noto Sans TC"',
                    '"Microsoft JhengHei"',
                    'sans-serif',
                ],
            },
            // iOS 慣用圓角：小元件 10、卡片 14、大卡片/sheet 20
            borderRadius: {
                lg: '10px',
                xl: '14px',
                '2xl': '20px',
                '3xl': '26px',
            },
            // iOS 少用重陰影：全部改為低不透明度、柔和擴散
            boxShadow: {
                sm: '0 1px 2px rgb(0 0 0 / 0.04)',
                DEFAULT: '0 1px 3px rgb(0 0 0 / 0.06)',
                md: '0 2px 8px rgb(0 0 0 / 0.06)',
                lg: '0 4px 16px rgb(0 0 0 / 0.08)',
                xl: '0 8px 28px rgb(0 0 0 / 0.10)',
                '2xl': '0 16px 48px rgb(0 0 0 / 0.14)',
            },
        },
    },
    // forms 插件：與 Play CDN 的 ?plugins=forms 一致（統一 select/input 外觀）
    // container-queries 插件已移除：全專案無 @container 用法
    plugins: [formsPlugin],
}
