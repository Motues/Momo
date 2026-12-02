/**
 * 私密文章的浏览器端解密工具（只依赖 Web Crypto，不要在这里 import node:*）。
 * 构建期加密见 script/encrypt-private-posts.mjs；两边的 KDF / 加密参数必须一致。
 */

/** 构建期写入页面的密文载荷 */
export interface PrivatePayload {
    /** 载荷格式版本 */
    v: number;
    /** PBKDF2 迭代次数 */
    iter: number;
    /** base64：16 字节盐 */
    salt: string;
    /** base64：12 字节 IV */
    iv: string;
    /** base64：AES-GCM 密文 + 16 字节认证标签 */
    ct: string;
}

/** 解锁后写入会话的标题 / 摘要 / 字数，供同一次浏览里的卡片等位置还原真实文案 */
export interface PrivatePostMeta {
    title?: string;
    description?: string;
    /** 真实字数（解锁前显示 xx） */
    words?: number;
    /** 真实预计阅读时间（分钟，解锁前显示 xx） */
    minutes?: number;
}

const SESSION_PREFIX = 'momo:private-post:';
const META_PREFIX = 'momo:private-meta:';

/** 解锁成功后广播：卡片等静态区块据此即时还原 */
export const PRIVATE_UNLOCKED_EVENT = 'momo:private-unlocked';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64ToBytes(value: string): Uint8Array {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    // 大 payload 不能一次性 spread，按 32KB 分块
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

/** PBKDF2-SHA256 → 256 位原始密钥字节 */
export async function deriveKeyBits(password: string, payload: PrivatePayload): Promise<Uint8Array> {
    // 与构建期一致：统一 NFC，避免 macOS 输入法组合字符和文件里的写法对不上
    const baseKey = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password.normalize('NFC')),
        'PBKDF2',
        false,
        ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: base64ToBytes(payload.salt) as BufferSource,
            iterations: payload.iter,
            hash: 'SHA-256',
        },
        baseKey,
        256,
    );
    return new Uint8Array(bits);
}

/** 把原始密钥字节导入成 AES-GCM 解密 key */
export function importAesKey(bits: Uint8Array): Promise<CryptoKey> {
    return crypto.subtle.importKey('raw', bits as BufferSource, { name: 'AES-GCM' }, false, ['decrypt']);
}

/** 解密并返回 UTF-8 明文（JSON 字符串） */
export async function decryptWithKey(payload: PrivatePayload, key: CryptoKey): Promise<string> {
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(payload.iv) as BufferSource },
        key,
        base64ToBytes(payload.ct) as BufferSource,
    );
    return decoder.decode(plain);
}

/** 本次浏览器会话里记住的派生密钥（base64）；读不到 / 被禁用时返回 null */
export function readSessionKey(id: string): string | null {
    try {
        return sessionStorage.getItem(SESSION_PREFIX + id);
    } catch {
        return null;
    }
}

export function writeSessionKey(id: string, value: string): void {
    try {
        sessionStorage.setItem(SESSION_PREFIX + id, value);
    } catch {
        /* 隐私模式禁用了 storage：只是不能免密，不影响本次解锁 */
    }
}

export function clearSessionKey(id: string): void {
    try {
        sessionStorage.removeItem(SESSION_PREFIX + id);
    } catch {
        /* 同上 */
    }
}

/** 读取本次会话里记录的真实标题 / 摘要（只有解锁过的标签页才有） */
export function readSessionMeta(id: string): PrivatePostMeta | null {
    try {
        const raw = sessionStorage.getItem(META_PREFIX + id);
        if (!raw) return null;
        const value = JSON.parse(raw) as unknown;
        if (!value || typeof value !== 'object') return null;
        return value as PrivatePostMeta;
    } catch {
        return null;
    }
}

export function writeSessionMeta(id: string, meta: PrivatePostMeta): void {
    try {
        sessionStorage.setItem(META_PREFIX + id, JSON.stringify(meta));
    } catch {
        /* 隐私模式禁用了 storage：卡片保持占位文案，不影响正文 */
    }
}

export function clearSessionMeta(id: string): void {
    try {
        sessionStorage.removeItem(META_PREFIX + id);
    } catch {
        /* 同上 */
    }
}
