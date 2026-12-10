/**
 * 评论表单校验（主表单与回复表单共用）。
 *
 * 与 `@utils/content/markdown` 同一口径：**返回错误码，不返回文案**，调用方再用
 * `t('comments.' + code)` 映射成当前语言的提示，避免 util 里耦合 i18n。
 * 错误码与中英文案见 `src/i18n/key.ts` 的 `comments` 段。
 *
 * 规则：
 * - 所有字段先 `trim`（trim 属于自动修正，不算错误）；
 * - `author` 必填，UTF-16 长度 ≤ 100；
 * - `email` 必填，格式合法且长度 ≤ 254；
 * - `url` 可空，非空时须匹配 `^https?://\\S+$`（不自动补协议）、长度 ≤ 500；
 * - `content` trim 后必填，沿用 2000 字符 / 1000 单词上限。
 */

export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;
export const URL_MAX_LENGTH = 500;
export const CONTENT_MAX_CHARS = 2000;
export const CONTENT_MAX_WORDS = 1000;

/** 邮箱格式：本地部分 + @ + 域名 + 至少 2 位后缀（与后端口径一致） */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** 网址格式：只接受 http/https，且不含空白（不自动补协议） */
export const URL_PATTERN = /^https?:\/\/\S+$/i;

/** 校验错误码（对应 `comments.<code>` 的 i18n 键） */
export type CommentFieldError =
  | ''
  | 'fillRequired'
  | 'nameRequired'
  | 'emailRequired'
  | 'contentRequired'
  | 'nameTooLong'
  | 'invalidEmail'
  | 'emailTooLong'
  | 'invalidUrl'
  | 'urlTooLong'
  | 'contentTooLong';

export interface CommentFormValues {
  author: string;
  email: string;
  url: string;
  content: string;
}

export interface CommentFormFieldErrors {
  author: CommentFieldError;
  email: CommentFieldError;
  url: CommentFieldError;
  content: CommentFieldError;
}

export interface CommentFormValidation {
  /** trim 之后的值：提交 payload 与 localStorage 都应当用这份 */
  values: CommentFormValues;
  errors: CommentFormFieldErrors;
  valid: boolean;
  /** 第一个非法字段（按 author → email → url → content 顺序），用于聚焦 */
  firstInvalidField: keyof CommentFormValues | null;
}

/** 把任意输入安全地转成 trim 后的字符串（null/undefined/数字都按空串处理） */
export function trimField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 一次 trim 四个字段 */
export function trimCommentForm(values: Partial<CommentFormValues>): CommentFormValues {
  return {
    author: trimField(values.author),
    email: trimField(values.email),
    url: trimField(values.url),
    content: trimField(values.content),
  };
}

/** 昵称：必填 + 长度上限（UTF-16 长度，与后端 `String.length` 口径一致） */
export function validateAuthor(author: unknown): CommentFieldError {
  const value = trimField(author);
  if (value === '') return 'nameRequired';
  if (value.length > NAME_MAX_LENGTH) return 'nameTooLong';
  return '';
}

/** 邮箱：必填 + 格式 + 长度上限 */
export function validateEmail(email: unknown): CommentFieldError {
  const value = trimField(email);
  if (value === '') return 'emailRequired';
  if (value.length > EMAIL_MAX_LENGTH) return 'emailTooLong';
  if (!EMAIL_PATTERN.test(value)) return 'invalidEmail';
  return '';
}

/** 网址：可空；非空时协议/空格与长度都要过 */
export function validateUrl(url: unknown): CommentFieldError {
  const value = trimField(url);
  if (value === '') return '';
  if (value.length > URL_MAX_LENGTH) return 'urlTooLong';
  if (!URL_PATTERN.test(value)) return 'invalidUrl';
  return '';
}

/** 正文字符数 / 单词数（trim 后统计；空白正文按 0 字 0 词） */
export function getWordCount(content: unknown): { chars: number; words: number } {
  const text = typeof content === 'string' ? content : '';
  const trimmed = text.trim();
  const chars = text.length;
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return { chars, words };
}

/** 正文长度是否在限制内（2000 字符 / 1000 单词，任一超出即 false） */
export function isContentWithinLimit(content: unknown): boolean {
  const { chars, words } = getWordCount(content);
  return chars <= CONTENT_MAX_CHARS && words <= CONTENT_MAX_WORDS;
}

/** 正文：trim 后必填 + 长度上限 */
export function validateContent(content: unknown): CommentFieldError {
  const value = trimField(content);
  if (value === '') return 'contentRequired';
  if (!isContentWithinLimit(content)) return 'contentTooLong';
  return '';
}

/** 逐字段校验整张表单；主表单与回复表单共用同一套规则与顺序 */
export function validateCommentForm(values: Partial<CommentFormValues>): CommentFormValidation {
  const trimmed = trimCommentForm(values);
  const errors: CommentFormFieldErrors = {
    author: validateAuthor(values.author),
    email: validateEmail(values.email),
    url: validateUrl(values.url),
    content: validateContent(values.content),
  };

  const order: Array<keyof CommentFormValues> = ['author', 'email', 'url', 'content'];
  const firstInvalidField = order.find((field) => errors[field] !== '') ?? null;

  return {
    values: trimmed,
    errors,
    valid: firstInvalidField === null,
    firstInvalidField,
  };
}
