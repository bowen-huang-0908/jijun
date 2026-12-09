/**
 * 自動雲端備份（存到自己 Cloudflare Pages 專案綁定的 R2）。
 *
 * - 備份內容在 App 端先 gzip（瀏覽器支援時）再用「備份密碼」加密（PBKDF2-SHA256 → AES-256-GCM），
 *   伺服器與 Cloudflare 只看得到密文。
 * - 設定（權杖、備份密碼）只存在這台裝置的 localStorage，不進資料庫、不進匯出檔。
 * - 加密檔仍是 .json（iOS「檔案」可直接選取），匯入時會自動辨識並詢問備份密碼。
 */
export const CLOUD_CONFIG_KEY = 'cloud_backup_config'
export const CLOUD_LAST_KEY = 'cloud_backup_last_at'
export const ENCRYPTED_FORMAT = 'jijun-encrypted-backup'
export const PBKDF2_ITERATIONS = 310000
export const API_PATH = '/api/backup'
export const AUTO_INTERVAL_MS = 30 * 60 * 1000

const enc = new TextEncoder()
const dec = new TextDecoder()

const toB64 = bytes => {
    let s = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk))
    return btoa(s)
}
const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0))

export function getCloudConfig(storage = globalThis.localStorage) {
    try {
        const v = JSON.parse(storage?.getItem(CLOUD_CONFIG_KEY) || 'null')
        return v && typeof v === 'object' ? { enabled: !!v.enabled, token: v.token || '', passphrase: v.passphrase || '' } : { enabled: false, token: '', passphrase: '' }
    } catch {
        return { enabled: false, token: '', passphrase: '' }
    }
}

export function saveCloudConfig(cfg, storage = globalThis.localStorage) {
    storage?.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ enabled: !!cfg.enabled, token: cfg.token || '', passphrase: cfg.passphrase || '' }))
}

export function getCloudLastAt(storage = globalThis.localStorage) {
    const v = Number(storage?.getItem(CLOUD_LAST_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
}

export function isCloudReady(cfg) {
    return !!(cfg && cfg.enabled && cfg.token && cfg.passphrase)
}

async function deriveKey(passphrase, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function pipeBytes(bytes, stream) {
    const out = new Response(new Response(bytes).body.pipeThrough(stream))
    return new Uint8Array(await out.arrayBuffer())
}

export function isEncryptedBackup(text) {
    if (typeof text !== 'string' || !text.includes(ENCRYPTED_FORMAT)) return false
    try {
        return JSON.parse(text)?.format === ENCRYPTED_FORMAT
    } catch {
        return false
    }
}

/** 明文 JSON 字串 → 加密封包（JSON 字串） */
export async function encryptBackup(plainText, passphrase, { iterations = PBKDF2_ITERATIONS } = {}) {
    if (!passphrase) throw new Error('缺少備份密碼')
    let bytes = enc.encode(plainText)
    const gzip = typeof CompressionStream === 'function'
    if (gzip) bytes = await pipeBytes(bytes, new CompressionStream('gzip'))
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveKey(passphrase, salt, iterations)
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
    return JSON.stringify({
        format: ENCRYPTED_FORMAT,
        v: 1,
        kdf: 'PBKDF2-SHA256',
        iterations,
        gzip,
        createdAt: new Date().toISOString(),
        salt: toB64(salt),
        iv: toB64(iv),
        data: toB64(cipher),
    })
}

/** 加密封包（JSON 字串）→ 明文 JSON 字串；密碼錯誤時丟出「備份密碼不正確」 */
export async function decryptBackup(envelopeText, passphrase) {
    const env = JSON.parse(envelopeText)
    if (env?.format !== ENCRYPTED_FORMAT) throw new Error('不是加密備份檔')
    const key = await deriveKey(passphrase, fromB64(env.salt), env.iterations || PBKDF2_ITERATIONS)
    let bytes
    try {
        bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.data)))
    } catch {
        throw new Error('備份密碼不正確')
    }
    if (env.gzip) {
        if (typeof DecompressionStream !== 'function') throw new Error('此瀏覽器無法解壓縮備份')
        bytes = await pipeBytes(bytes, new DecompressionStream('gzip'))
    }
    return dec.decode(bytes)
}

/** 立即上傳一次加密備份。回傳 { ok, bytes } 或丟錯。 */
export async function uploadCloudBackup(dataService, cfg = getCloudConfig(), { fetchImpl = globalThis.fetch, storage = globalThis.localStorage } = {}) {
    if (!cfg.token || !cfg.passphrase) throw new Error('尚未設定存取權杖或備份密碼')
    const { blob } = await dataService.exportData({ returnBlob: true })
    const envelope = await encryptBackup(await blob.text(), cfg.passphrase)
    const res = await fetchImpl(API_PATH, {
        method: 'PUT',
        headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
        body: envelope,
    })
    if (!res.ok) throw new Error(await describeError(res))
    storage?.setItem(CLOUD_LAST_KEY, String(Date.now()))
    return { ok: true, bytes: envelope.length }
}

/** 下載最新雲端備份並解密，回傳可交給 importData 的 File */
export async function fetchLatestCloudBackup(cfg = getCloudConfig(), { fetchImpl = globalThis.fetch } = {}) {
    if (!cfg.token || !cfg.passphrase) throw new Error('尚未設定存取權杖或備份密碼')
    const res = await fetchImpl(`${API_PATH}/latest`, { headers: { authorization: `Bearer ${cfg.token}` }, cache: 'no-store' })
    if (!res.ok) throw new Error(await describeError(res))
    const plain = await decryptBackup(await res.text(), cfg.passphrase)
    return new File([plain], 'cloud-backup.json', { type: 'application/json' })
}

async function describeError(res) {
    if (res.status === 401) return '存取權杖不正確'
    if (res.status === 404) return '雲端還沒有備份'
    if (res.status === 503) return '伺服器尚未設定 R2 或 BACKUP_TOKEN'
    if (res.status === 413) return '備份檔太大'
    return `上傳失敗（HTTP ${res.status}）`
}

/**
 * 自動備份：App 開啟時與切到背景時，距上次成功上傳超過 AUTO_INTERVAL_MS 就上傳。
 * 失敗安靜略過（只記 console），下次再試。
 */
export function setupCloudAutoBackup(dataService, { intervalMs = AUTO_INTERVAL_MS, startDelayMs = 5000 } = {}) {
    let running = false
    const tick = async () => {
        const cfg = getCloudConfig()
        if (!isCloudReady(cfg) || running) return
        const last = getCloudLastAt()
        if (last && Date.now() - last < intervalMs) return
        running = true
        try {
            await uploadCloudBackup(dataService, cfg)
            console.log('[CloudBackup] 已自動上傳加密備份')
        } catch (e) {
            console.warn('[CloudBackup] 自動備份失敗（下次再試）:', e?.message || e)
        } finally {
            running = false
        }
    }
    const timer = setTimeout(tick, startDelayMs)
    const onVis = () => {
        if (document.visibilityState === 'hidden') tick()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', onVis)
    }
}
