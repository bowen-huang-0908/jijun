import { describe, it, expect, beforeEach } from 'vitest'
import { onRequest, safeEqual, taipeiDate, KEEP_DAYS } from '../../functions/api/backup/[[path]].js'

function makeBucket() {
    const store = new Map()
    return {
        store,
        async put(key, value, opts) {
            store.set(key, { value, customMetadata: opts?.customMetadata || {} })
        },
        async get(key) {
            const o = store.get(key)
            return o ? { body: o.value, customMetadata: o.customMetadata } : null
        },
        async list({ prefix }) {
            return { objects: [...store.keys()].filter(k => k.startsWith(prefix)).sort().map(key => ({ key, size: store.get(key).value.length, uploaded: '' })) }
        },
        async delete(keys) {
            for (const k of [].concat(keys)) store.delete(k)
        },
    }
}

const ENC = JSON.stringify({ format: 'jijun-encrypted-backup', v: 1, data: 'abc' })
const req = (method, path, { token = 'secret-token', body } = {}) =>
    ({
        request: new Request(`https://x.test/api/backup${path ? '/' + path : ''}`, {
            method,
            headers: token ? { authorization: `Bearer ${token}` } : {},
            body,
        }),
        params: { path: path ? path.split('/') : [] },
    })

describe('備份 API', () => {
    let env
    beforeEach(() => {
        env = { BACKUPS: makeBucket(), BACKUP_TOKEN: 'secret-token' }
    })

    it('未設定 R2 或權杖時回 503', async () => {
        const res = await onRequest({ ...req('GET', 'latest'), env: {} })
        expect(res.status).toBe(503)
    })
    it('權杖錯誤或缺少時回 401', async () => {
        expect((await onRequest({ ...req('GET', 'latest', { token: 'nope' }), env })).status).toBe(401)
        expect((await onRequest({ ...req('GET', 'latest', { token: '' }), env })).status).toBe(401)
    })
    it('拒收未加密內容', async () => {
        const res = await onRequest({ ...req('PUT', '', { body: '{"records":[]}' }), env })
        expect(res.status).toBe(400)
        expect(env.BACKUPS.store.size).toBe(0)
    })
    it('上傳後可下載 latest，並存一份每日備份', async () => {
        const put = await onRequest({ ...req('PUT', '', { body: ENC }), env })
        expect(put.status).toBe(200)
        expect(env.BACKUPS.store.has('latest.json')).toBe(true)
        expect(env.BACKUPS.store.has(`daily/${taipeiDate()}.json`)).toBe(true)
        const get = await onRequest({ ...req('GET', 'latest'), env })
        expect(get.status).toBe(200)
        expect(await get.text()).toBe(ENC)
        expect(get.headers.get('content-disposition')).toContain('jijun-backup-')
    })
    it(`刪除超過 ${KEEP_DAYS} 天的每日備份`, async () => {
        await env.BACKUPS.put('daily/2000-01-01.json', ENC)
        await onRequest({ ...req('PUT', '', { body: ENC }), env })
        expect(env.BACKUPS.store.has('daily/2000-01-01.json')).toBe(false)
    })
    it('沒有備份時 latest 回 404', async () => {
        expect((await onRequest({ ...req('GET', 'latest'), env })).status).toBe(404)
    })
    it('safeEqual', () => {
        expect(safeEqual('abc', 'abc')).toBe(true)
        expect(safeEqual('abc', 'abd')).toBe(false)
        expect(safeEqual('abc', 'abcd')).toBe(false)
    })
})
