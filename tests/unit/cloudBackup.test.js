import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
    encryptBackup,
    decryptBackup,
    isEncryptedBackup,
    uploadCloudBackup,
    fetchLatestCloudBackup,
    getCloudConfig,
    saveCloudConfig,
    getCloudLastAt,
    isCloudReady,
    ENCRYPTED_FORMAT,
} from '../../src/js/cloudBackup.js'

const FAST = { iterations: 1000 }
const sample = JSON.stringify({ version: '2.3.0', records: [{ id: 1, amount: 120, description: '午餐' }] })

describe('加密／解密', () => {
    it('來回一致，且密文不含明文', async () => {
        const env = await encryptBackup(sample, 'correct horse', FAST)
        expect(isEncryptedBackup(env)).toBe(true)
        expect(env).not.toContain('午餐')
        expect(JSON.parse(env).format).toBe(ENCRYPTED_FORMAT)
        await expect(decryptBackup(env, 'correct horse')).resolves.toBe(sample)
    })
    it('密碼錯誤時丟出「備份密碼不正確」', async () => {
        const env = await encryptBackup(sample, 'correct horse', FAST)
        await expect(decryptBackup(env, 'wrong')).rejects.toThrow('備份密碼不正確')
    })
    it('一般備份 JSON 不會被當成加密檔', () => {
        expect(isEncryptedBackup(sample)).toBe(false)
        expect(isEncryptedBackup('not json')).toBe(false)
    })
})

describe('設定儲存', () => {
    beforeEach(() => localStorage.clear())
    it('預設關閉；三項都填才算 ready', () => {
        expect(getCloudConfig()).toEqual({ enabled: false, token: '', passphrase: '' })
        saveCloudConfig({ enabled: true, token: 't', passphrase: '' })
        expect(isCloudReady(getCloudConfig())).toBe(false)
        saveCloudConfig({ enabled: true, token: 't', passphrase: 'p' })
        expect(isCloudReady(getCloudConfig())).toBe(true)
    })
})

describe('上傳與下載', () => {
    beforeEach(() => localStorage.clear())
    const ds = { exportData: vi.fn(async () => ({ blob: new Blob([sample]), filename: 'x.json' })) }
    const cfg = { enabled: true, token: 'tok', passphrase: 'pass1234' }

    it('上傳時帶權杖、只送密文，成功後記錄時間', async () => {
        const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
        await uploadCloudBackup(ds, cfg, { fetchImpl })
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('/api/backup')
        expect(init.method).toBe('PUT')
        expect(init.headers.authorization).toBe('Bearer tok')
        expect(init.body).not.toContain('午餐')
        expect(getCloudLastAt()).not.toBeNull()
    })

    it('權杖錯誤時回報「存取權杖不正確」且不記錄時間', async () => {
        const fetchImpl = vi.fn(async () => new Response('{}', { status: 401 }))
        await expect(uploadCloudBackup(ds, cfg, { fetchImpl })).rejects.toThrow('存取權杖不正確')
        expect(getCloudLastAt()).toBeNull()
    })

    it('下載最新備份並解密成 File', async () => {
        const env = await encryptBackup(sample, cfg.passphrase, FAST)
        const fetchImpl = vi.fn(async () => new Response(env, { status: 200 }))
        const file = await fetchLatestCloudBackup(cfg, { fetchImpl })
        expect(await file.text()).toBe(sample)
        expect(fetchImpl.mock.calls[0][0]).toBe('/api/backup/latest')
    })
})
