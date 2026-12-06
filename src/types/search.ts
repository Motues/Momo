/**
 * 站内搜索的数据结构：索引由 `script/build/build-search-index.mjs` 在构建后生成，字段名刻意压短。
 */

/** 索引里的一篇文章 / 一个正文页 */
export interface SearchIndexPage {
    /** 页面路径（含 base，末尾带 /） */
    u: string
    /** 页面标题 */
    t: string
    /** meta description，可能为空 */
    d?: string
    /** 分类（仅文章页，来自 article:section） */
    c?: string
    /** 发布日期 YYYY-MM-DD（仅文章页），用于「最近文章」推荐 */
    p?: string
    /** 标题全拼（音节用空格分隔，如 `zhong guo`），只在含中文时写入 */
    pt?: string
    /** 标题首字母（如 `z g`） */
    pi?: string
    /** 描述全拼 */
    pd?: string
    /** 描述首字母 */
    di?: string
}

/** 索引里的一个正文块（段落 / 列表项 / 提示块 / 标题……） */
export interface SearchIndexBlock {
    /** 所属页面在 pages 里的下标 */
    p: number
    /** 锚点 id；标题是 slug，其它块是 s-1、s-2…… */
    a: string
    /** 标题路径，如「安装 › macOS」 */
    h?: string
    /** 块内可读文本 */
    x: string
    /** 标题路径全拼 */
    ph?: string
    /** 标题路径首字母 */
    hi?: string
    /** 正文全拼 */
    px?: string
    /** 正文首字母 */
    xi?: string
}

export interface SearchIndexFile {
    /** 索引格式版本：2 起带拼音字段，客户端仍兼容旧的 1 */
    v: number
    /** 语言代码（zh-cn / en） */
    lang: string
    pages: SearchIndexPage[]
    blocks: SearchIndexBlock[]
}

/** 摘要按「普通文本 / 命中」切片，UI 据此生成 <mark> */
export interface SnippetPart {
    text: string
    hit: boolean
}

/** 一条搜索结果（已经指向具体段落） */
export interface SearchHit {
    /** 带 #锚点 的站内路径 */
    url: string
    /** 所属页面在索引 pages 里的下标（UI 按文章聚合结果用） */
    page: number
    /** 页面级路径（不含锚点），聚合时的分组键 */
    pageUrl: string
    /** 页面标题 */
    title: string
    /** 标题路径（页面级结果为真实标题本身时为空） */
    trail: string
    /** 带高亮切片的摘要 */
    parts: SnippetPart[]
    /** 标题的高亮切片（拼音 / 首字母命中时用于标出命中字；未命中为 undefined） */
    titleParts?: SnippetPart[]
    /** 标题路径的高亮切片（同上） */
    trailParts?: SnippetPart[]
    score: number
    /** 锚点 id，页面级结果为 '' */
    anchor: string
}
