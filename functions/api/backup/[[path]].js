/**
 * Cloudflare Pages Function：個人雲端備份（存到你自己的 R2）。
 *
 * 需要在 Cloudflare Pages 專案設定：
 *   - R2 綁定：變數名稱 BACKUPS → 你的 R2 bucket
 *   - 環境變數（Secret）：BACKUP_TOKEN → 一串夠長的隨機字串
 *
 * 端點（都需要 Authorization: Bearer <BACKUP_TOKEN>）：
 *   PUT /api/backup          上傳備份（App 端已加密的 JSON，伺服器看不到內容）
 *   GET /api/backup/latest   下載最新備份（給 App 還原、給 iOS 捷徑存到 iCloud）
 *   GET /api/backup/list     列出每日備份
 *
 * 保存方式：latest.json ＋ daily/YYYY-MM-DD.json（每天一份，保留最近 KEEP_DAYS 天）。
 */
export const MAX_BYTES = 50 * 1024 * 1024
export const KEEP_DAYS = 60
const LATEST_KEY = 'latest.json'
const DAILY_PREFIX = 'daily/'

const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })

/** 固定時間比較，避免從回應時間猜出 token */
export function safeEqual(a, b) {
    const enc = new TextEncoder()
    const x = enc.encode(String(a))
    const y = enc.encode(String(b))
    let diff = x.length ^ y.length
    for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0)
    return diff === 0
}

export function taipeiDate(now = new Date()) {
    return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

async function pruneOld(bucket, today) {
    const cutoff = new Date(`${today}T00:00:00Z`)
    cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS)
    const cutoffKey = `${DAILY_PREFIX}${cutoff.toISOString().slice(0, 10)}.json`
    const listed = await bucket.list({ prefix: DAILY_PREFIX })
    const old = (listed.objects || []).map(o => o.key).filter(k => k < cutoffKey)
    if (old.length) await bucket.delete(old)
}

export async function onRequest(context) {
    const { request, env, params } = context
    const path = (Array.isArray(params?.path) ? params.path : params?.path ? [params.path] : []).join('/')

    if (!env.BACKUPS || !env.BACKUP_TOKEN) {
        return json({ error: 'not_configured', message: '伺服器尚未設定 BACKUPS（R2）或 BACKUP_TOKEN' }, 503)
    }
    const auth = request.headers.get('authorization') || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    if (!token || !safeEqual(token, env.BACKUP_TOKEN)) {
        return json({ error: 'unauthorized' }, 401)
    }

    if (request.method === 'PUT' && path === '') {
        const len = Number(request.headers.get('content-length') || 0)
        if (len > MAX_BYTES) return json({ error: 'too_large' }, 413)
        const body = await request.text()
        if (body.length > MAX_BYTES) return json({ error: 'too_large' }, 413)
        let parsed
        try {
            parsed = JSON.parse(body)
        } catch {
            return json({ error: 'invalid_json' }, 400)
        }
        // 只接受 App 端加密後的格式，避免誤傳明文
        if (parsed?.format !== 'jijun-encrypted-backup') return json({ error: 'not_encrypted' }, 400)
        const today = taipeiDate()
        const meta = { httpMetadata: { contentType: 'application/json' }, customMetadata: { uploadedAt: new Date().toISOString() } }
        await env.BACKUPS.put(LATEST_KEY, body, meta)
        await env.BACKUPS.put(`${DAILY_PREFIX}${today}.json`, body, meta)
        await pruneOld(env.BACKUPS, today)
        return json({ ok: true, date: today, bytes: body.length })
    }

    if (request.method === 'GET' && path === 'latest') {
        const obj = await env.BACKUPS.get(LATEST_KEY)
        if (!obj) return json({ error: 'no_backup' }, 404)
        const uploadedAt = obj.customMetadata?.uploadedAt || ''
        const date = uploadedAt ? taipeiDate(new Date(uploadedAt)) : taipeiDate()
        return new Response(obj.body, {
            headers: {
                'content-type': 'application/json',
                'cache-control': 'no-store',
                'content-disposition': `attachment; filename="jijun-backup-${date}.json"`,
                'x-uploaded-at': uploadedAt,
            },
        })
    }

    if (request.method === 'GET' && path === 'list') {
        const listed = await env.BACKUPS.list({ prefix: DAILY_PREFIX })
        const items = (listed.objects || []).map(o => ({ key: o.key, size: o.size, uploaded: o.uploaded })).reverse()
        return json({ items })
    }

    return json({ error: 'not_found' }, 404)
}
