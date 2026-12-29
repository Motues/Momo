import { s } from 'hastscript';
import { SKIP, visit } from 'unist-util-visit';
import type { Element, ElementContent, Root } from 'hast';
import type { VFile } from 'vfile';

/**
 * 正文内加密块：`:::encrypt{password="xxx"}` … `:::`（指令名由 remark-directive 解析，
 * 这里拿到的是已经转成 <encrypt> 的元素，见 remark-directive-rehype.ts）。
 *
 * 构建（astro build）时输出「锁卡片 + 明文 <momo-encrypt-body hidden>」，再由
 * script/build/encrypt-private-posts.mjs 在构建后把占位元素换成密文，并把 data-private-block-key
 * 从 HTML 里删掉；算法与私密文章完全一致（PBKDF2 + AES-256-GCM）。
 * 开发服务器与 CMS 预览（encrypt: false）直接把内容展开，方便写作，见 AGENTS.md。
 *
 * ⚠️ 容器指令不能嵌套：块里要再写 :::note 之类的容器，外层用 4 个冒号（`::::encrypt`），
 * 否则内层的 `:::` 会提前关掉加密块，后面的内容会跑到块外变成公开正文。
 */
export interface PrivateBlockMessages {
    title: string;
    description: string;
    placeholder: string;
    unlock: string;
    unlocking: string;
    wrongAttempts: string;
    locked: string;
    lockedMinutes: string;
    missing: string;
    unsupported: string;
    noJs: string;
}

export interface PrivateEncryptOptions {
    /** true：加密链路（astro build）；false：直接展开明文（pnpm dev / CMS 预览） */
    encrypt: boolean;
    /** 语言 → 文案：使用方从 src/i18n/language 读出来传入（插件自身不 import i18n：CMS 用 Node 原生加载它） */
    messages: Record<string, PrivateBlockMessages>;
    defaultLocale: string;
}

/** 语言文件命名与正文一致：<lang>.md / <lang>.mdx */
const LANG_IN_PATH = /(?:^|[\\/])([a-z]{2}(?:-[a-z]{2})?)\.mdx?$/i;

/** 按源文件路径取语言；插件拿不到页面语言，只能靠文件名的语言后缀 */
function localeOf(path: string | undefined, options: PrivateEncryptOptions): string {
    const available = Object.keys(options.messages);
    const hit = path ? LANG_IN_PATH.exec(path)?.[1]?.toLowerCase() : undefined;
    if (hit) {
        const key = available.find((item) => item.toLowerCase() === hit);
        if (key) return key;
    }
    return options.messages[options.defaultLocale] ? options.defaultLocale : available[0] ?? options.defaultLocale;
}

/** 锁卡片上的小图标：手写 SVG，避免插件依赖 astro-icon（CMS 预览同样要能渲染） */
function lockIcon(): Element {
    return s(
        'svg',
        {
            viewBox: '0 0 24 24',
            width: 22,
            height: 22,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            ariaHidden: 'true',
            focusable: 'false',
        },
        [
            s('rect', { x: 4, y: 10.5, width: 16, height: 9.5, rx: 2 }),
            s('path', { d: 'M8 10.5V7a4 4 0 0 1 8 0v3.5' }),
        ],
    );
}

/**
 * 块内标题降级成普通 div：Astro 的 rehypeHeadingIds 在本插件之后运行，只看 h1-h6，
 * 这样块内标题既不会进目录（目录在解锁前点不到），标题文字也不会以明文出现在页面的 TOC 里。
 * 解锁后由客户端脚本还原成真实的 hN，正文样式照旧。
 */
function demoteHeadings(nodes: ElementContent[]): ElementContent[] {
    const root: Root = { type: 'root', children: nodes };
    visit(root, 'element', (node) => {
        const match = /^h([1-6])$/.exec(node.tagName);
        if (!match) return;
        node.tagName = 'div';
        node.properties = { ...node.properties, dataPrivateBlockHeading: match[1] };
    });
    return nodes;
}

/** 锁卡片：居中图标、标题、说明与表单，与整篇私密文章的锁面板共用样式 */
function lockCard(messages: PrivateBlockMessages): Element {
    const copy: Element[] = [
        s('div', { class: 'private-card-title' }, messages.title),
    ];
    if (messages.description) {
        copy.push(s('p', { class: 'private-card-desc' }, messages.description));
    }
    return s('div', { class: 'private-card', 'data-private-block-lock': '' }, [
        s('div', { class: 'private-card-icon', ariaHidden: 'true' }, [lockIcon()]),
        s('div', { class: 'private-card-copy' }, copy),
        s('form', { class: 'private-card-form', 'data-private-block-form': '', method: 'post', action: '' }, [
            s('input', {
                class: 'private-card-field',
                name: 'password',
                type: 'password',
                'data-private-block-input': '',
                placeholder: messages.placeholder,
                'aria-label': messages.placeholder,
                autocomplete: 'current-password',
                autocapitalize: 'off',
                spellcheck: 'false',
                required: true,
            }),
            s(
                'button',
                {
                    class: 'momo-btn momo-btn--primary private-card-submit',
                    type: 'submit',
                    'data-private-block-submit': '',
                },
                [s('span', { 'data-private-unlock-label': '' }, messages.unlock)],
            ),
        ]),
        s('p', {
            class: 'private-card-error',
            'data-private-block-error': '',
            role: 'status',
            ariaLive: 'polite',
        }),
        s('noscript', {}, [s('p', { class: 'private-card-noscript' }, messages.noJs)]),
    ]);
}

function buildBlock(
    children: ElementContent[],
    password: string,
    messages: PrivateBlockMessages,
): Element {
    return s(
        'momo-encrypt',
        {
            class: 'private-block',
            'data-private-block': '',
            // 构建后脚本读走它并删掉，密码不会留在产物里
            'data-private-block-key': Buffer.from(password, 'utf8').toString('base64'),
            'data-search-ignore': '',
            'data-msg-unlocking': messages.unlocking,
            'data-msg-wrong-attempts': messages.wrongAttempts,
            'data-msg-locked': messages.locked,
            'data-msg-locked-minutes': messages.lockedMinutes,
            'data-msg-missing': messages.missing,
            'data-msg-unsupported': messages.unsupported,
            'data-msg-unlock': messages.unlock,
        },
        [
            lockCard(messages),
            // 明文先放 momo-encrypt-body：构建后脚本读出来加密，整段替换成 JSON 密文。
            // ⚠️ 不能用 <template>：Astro 的 rehype-raw 会把模板内容搬到 node.content，
            // 序列化时整段丢掉（正文会凭空消失）。自定义元素 + hidden 才是安全的占位。
            s('momo-encrypt-body', { 'data-private-block-body': '', hidden: true }, demoteHeadings(children)),
        ],
    );
}

/** 元素内的纯文本（判断残留的 ::: 用） */
function textOf(node: ElementContent): string {
    if (node.type === 'text') return node.value;
    if (node.type !== 'element') return '';
    return node.children.map(textOf).join('');
}

/**
 * 容器指令不能嵌套：块里再写 :::note，内层的 ::: 会提前关掉加密块，
 * 后面的内容掉到块外就成了公开正文（构建期必须报错，不能悄悄发布出去）。
 */
function assertNoStrayFence(tree: Root, file: VFile): void {
    visit(tree, 'element', (node) => {
        if (node.tagName !== 'p') return;
        if (!/(^|\n):::[ \t]*$/.test(textOf(node).trim())) return;
        throw new Error(
            `:::encrypt 被块内的 ::: 提前闭合（${file?.path ?? '未知文件'}）：` +
                '容器指令不能嵌套，块里再写 :::note 之类的容器时，外层加密块要用 4 个冒号（::::encrypt … ::::）',
        );
    });
}

export function rehypePrivateEncrypt(options: PrivateEncryptOptions) {
    // 明文模式不需要文案（CMS 预览用 Node 直接加载本插件，拿不到 i18n 的运行时依赖）
    if (options.encrypt && Object.keys(options.messages).length === 0) {
        throw new Error('[private-encrypt] 缺少界面文案：请把 src/i18n/language 的 privateBlock 传进来');
    }

    return (tree: Root, file: VFile) => {
        const locale = localeOf(file?.path, options);
        const messages = options.messages[locale];
        // 只有构建期（要发布）才校验：开发 / 预览里内容不外泄，嵌套写坏了也能先把文章写完
        if (options.encrypt) {
            let hasEncrypt = false;
            visit(tree, 'element', (node) => {
                if (node.tagName === 'encrypt') hasEncrypt = true;
            });
            if (hasEncrypt) assertNoStrayFence(tree, file);
        }

        visit(tree, 'element', (node, index, parent) => {
            if (node.tagName !== 'encrypt' || !parent || index == null) return;

            if (!options.encrypt) {
                // 开发 / CMS 预览：整段展开成明文。data-private-block-plain 是给构建脚本的保险：
                // 万一用 NODE_ENV=development 构建，构建后脚本见到这个标记会直接报错
                parent.children.splice(
                    index,
                    1,
                    s('div', { class: 'private-block-plain', 'data-private-block-plain': '' }, node.children),
                );
                return SKIP;
            }

            if (!messages) {
                throw new Error(`[private-encrypt] 语言 ${locale} 缺少 privateBlock 文案`);
            }

            const raw = node.properties?.password;
            const password = typeof raw === 'string' ? raw.trim() : '';
            if (!password) {
                throw new Error(
                    `:::encrypt 缺少 password 属性（${file?.path ?? '未知文件'}）：` +
                        '写法为 :::encrypt{password="访问密码"} … :::',
                );
            }

            parent.children.splice(index, 1, buildBlock(node.children, password, messages));
            // 内容已进占位元素：不再向下遍历（嵌套加密块不支持，构建后脚本会报错）
            return SKIP;
        });
    };
}
