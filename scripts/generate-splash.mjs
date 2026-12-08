#!/usr/bin/env node
/**
 * 產生 iOS「加入主畫面」啟動畫面（apple-touch-startup-image）。
 *
 * 依 Apple HIG：啟動畫面應接近 App 第一個畫面，而不是品牌 Logo；
 * 這裡輸出與 App 背景一致的純色圖（淺色 #F2F2F7、深色 #000000），
 * 讓啟動→首屏之間沒有白閃。只用 Node 內建 zlib，不新增依賴。
 *
 * 用法：node scripts/generate-splash.mjs
 * 輸出：public/splash/*.png，並印出要貼進 index.html 的 <link> 標籤。
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'splash')

// [CSS 寬, CSS 高, DPR]（直式）。涵蓋 iPhone 8/SE 起到目前機型。
export const DEVICES = [
    [440, 956, 3], // 16 Pro Max / 17 Pro Max
    [420, 912, 3], // iPhone Air
    [402, 874, 3], // 16 Pro / 17 / 17 Pro
    [430, 932, 3], // 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus
    [393, 852, 3], // 14 Pro / 15 / 15 Pro / 16
    [428, 926, 3], // 12 Pro Max / 13 Pro Max / 14 Plus
    [390, 844, 3], // 12 / 13 / 14 / 16e
    [375, 812, 3], // X / XS / 11 Pro / 12 mini / 13 mini
    [414, 896, 3], // XS Max / 11 Pro Max
    [414, 896, 2], // XR / 11
    [375, 667, 2], // 8 / SE 2・3
]

const SCHEMES = {
    light: [0xf2, 0xf2, 0xf7],
    dark: [0x00, 0x00, 0x00],
}

// ---- 最小 PNG 編碼器（純色 RGB） ----
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
})
function crc32(buf) {
    let c = 0xffffffff
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
}
export function solidPng(width, height, [r, g, b]) {
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8 // bit depth
    ihdr[9] = 2 // color type: RGB
    const row = Buffer.alloc(1 + width * 3)
    for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
    const raw = Buffer.concat(Array.from({ length: height }, () => row))
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(raw, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ])
}

function main() {
    mkdirSync(outDir, { recursive: true })
    const links = []
    for (const [w, h, dpr] of DEVICES) {
        for (const [scheme, rgb] of Object.entries(SCHEMES)) {
            const pw = w * dpr
            const ph = h * dpr
            const file = `splash-${pw}x${ph}-${scheme}.png`
            writeFileSync(join(outDir, file), solidPng(pw, ph, rgb))
            links.push(
                `<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})" href="/splash/${file}" />`
            )
        }
    }
    console.log(links.join('\n'))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
