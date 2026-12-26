/**
 * 私密文章的浏览器端解密工具（只依赖 Web Crypto，不要在这里 import node:*）。
 * 构建期加密见 script/build/encrypt-private-posts.mjs；两边的 KDF / 加密参数必须一致。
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

/**
 * 密码错误限制（localStorage，跨标签页共享）：从第 3 次输错起锁定 30 秒，
 * 之后每多错一次翻倍，单次最长 1 小时；连续 24 小时没有新的错误就清零。
 * 私密文章按源文件路径、加密块按密文盐各自计数，互不影响。
 */
const GUARD_KEY = 'momo:private-guard';
/** 连续输错到第几次开始锁定（第 1、2 次只提示剩余次数） */
export const GUARD_LOCK_AT = 3;
const GUARD_BASE_LOCK_MS = 30_000;
const GUARD_MAX_LOCK_MS = 60 * 60 * 1000;
/** 超过这个时间没有输错就当作重新开始 */
const GUARD_RESET_MS = 24 * 60 * 60 * 1000;

interface PasswordFailure {
    /** 连续输错次数 */
    failures: number;
    /** 锁定到期时间戳（ms），0 表示未锁定 */
    until: number;
    /** 最近一次输错时间戳（ms） */
    at: number;
}

type GuardMap = Record<string, PasswordFailure>;

/** 隐私模式 / 禁用存储时的兜底：限制只在当前页面内生效，不影响正常解锁 */
let guardFallback: GuardMap = {};

// 存储可用性只在模块加载时探测一次；中途读写抛错就永久退回内存。
// 构建期 Node 也会加载本模块：先确认是浏览器环境，避免读取 globalThis.localStorage 触发 ExperimentalWarning。
let guardStorage: Storage | null = (() => {
    if (typeof window === 'undefined' || !('localStorage' in globalThis)) return null;
    try {
        const probe = '__momo_guard_probe__';
        globalThis.localStorage.setItem(probe, '1');
        globalThis.localStorage.removeItem(probe);
        return globalThis.localStorage;
    } catch {
        return null;
    }
})();

function readGuardMap(): GuardMap {
    if (!guardStorage) return guardFallback;
    try {
        const raw = guardStorage.getItem(GUARD_KEY);
        if (!raw) return {};
        const value = JSON.parse(raw) as unknown;
        return value && typeof value === 'object' ? (value as GuardMap) : {};
    } catch {
        guardStorage = null;
        return guardFallback;
    }
}

function writeGuardMap(map: GuardMap): void {
    if (guardStorage) {
        try {
            guardStorage.setItem(GUARD_KEY, JSON.stringify(map));
            return;
        } catch {
            /* 配额满 / 存储被禁用：退回到内存，限制在当前页面里照常生效 */
            guardStorage = null;
        }
    }
    guardFallback = map;
}

/** 取某个目标的计数；超过 24 小时没输错就丢掉 */
function readFailure(id: string, now: number): PasswordFailure | null {
    const state = readGuardMap()[id];
    if (!state || typeof state !== 'object') return null;
    if (!Number.isFinite(state.failures) || !Number.isFinite(state.until) || !Number.isFinite(state.at)) {
        return null;
    }
    if (state.failures < 1 || now - state.at > GUARD_RESET_MS) return null;
    return state;
}

/** 当前锁定剩余毫秒；0 表示可以输入密码 */
export function passwordLockRemaining(id: string, now = Date.now()): number {
    const state = readFailure(id, now);
    return state && state.until > now ? state.until - now : 0;
}

/** 记一次输错密码，返回累计次数与本次触发的锁定时长（0 表示还没锁） */
export function registerPasswordFailure(
    id: string,
    now = Date.now(),
): { failures: number; lockedForMs: number } {
    const state = readFailure(id, now);
    const failures = (state?.failures ?? 0) + 1;
    // 第 3 次 30 秒，第 4 次 1 分钟，第 5 次起逐次翻倍，上限 1 小时
    const lockedForMs =
        failures >= GUARD_LOCK_AT
            ? Math.min(GUARD_BASE_LOCK_MS * 2 ** Math.min(failures - GUARD_LOCK_AT, 30), GUARD_MAX_LOCK_MS)
            : 0;
    const map = readGuardMap();
    map[id] = { failures, until: lockedForMs ? now + lockedForMs : 0, at: now };
    // 顺手清掉很久以前的记录（换字体、换密码重建后残留的块盐）
    for (const key of Object.keys(map)) {
        if (now - map[key].at > GUARD_RESET_MS) delete map[key];
    }
    writeGuardMap(map);
    return { failures, lockedForMs };
}

/** 解锁成功：清掉这个目标的计数 */
export function clearPasswordFailures(id: string, now = Date.now()): void {
    const map = readGuardMap();
    if (!(id in map)) return;
    delete map[id];
    for (const key of Object.keys(map)) {
        if (now - map[key].at > GUARD_RESET_MS) delete map[key];
    }
    writeGuardMap(map);
}

/** 解锁成功后广播：卡片等静态区块据此即时还原 */
export const PRIVATE_UNLOCKED_EVENT = 'momo:private-unlocked';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SUPPORTED_VERSION = 1;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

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

/**
 * 解析并校验页面里的密文载荷。版本 / 迭代次数 / salt / iv / 密文长度都在这里过一遍：
 * 校验不过就返回 null（界面按「内容缺失」处理），而不是拿一个畸形参数去跑 Web Crypto。
 */
export function parsePayload(raw: string | null | undefined): PrivatePayload | null {
    if (!raw) return null;

    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!value || typeof value !== 'object') return null;

    const { v, iter, salt, iv, ct } = value as Partial<PrivatePayload>;
    if (v !== SUPPORTED_VERSION) return null;
    if (typeof iter !== 'number' || !Number.isInteger(iter)) return null;
    if (iter < MIN_ITERATIONS || iter > MAX_ITERATIONS) return null;
    if (typeof salt !== 'string' || typeof iv !== 'string' || typeof ct !== 'string') return null;

    let saltBytes: Uint8Array;
    let ivBytes: Uint8Array;
    let ctBytes: Uint8Array;
    try {
        saltBytes = base64ToBytes(salt);
        ivBytes = base64ToBytes(iv);
        ctBytes = base64ToBytes(ct);
    } catch {
        return null;
    }
    if (saltBytes.length !== SALT_BYTES || ivBytes.length !== IV_BYTES || ctBytes.length <= TAG_BYTES) {
        return null;
    }

    return { v: SUPPORTED_VERSION, iter, salt, iv, ct };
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
