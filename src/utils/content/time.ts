/** 日期格式化工具，入参支持 `YYYY-MM-DD`、`YYYY-MM-DD HH:mm[:ss]`、ISO 8601 或 Date 对象 */
const DATE_ONLY_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const LOCAL_DATETIME_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/;

/** 解析文章日期：无时区的日期 / 时间按本地时间理解，带时区的 ISO 字符串按 Date 规则解析 */
export function parseDateInput(input: string | Date): Date {
  if (input instanceof Date) return input;
  const raw = String(input ?? '').trim();
  if (!raw) return new Date(NaN);

  const dateOnly = DATE_ONLY_RE.exec(raw);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }

  const local = LOCAL_DATETIME_RE.exec(raw);
  if (local) {
    return new Date(
      Number(local[1]),
      Number(local[2]) - 1,
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6] ?? 0),
    );
  }

  return new Date(raw);
}

const ensureDate = (input: string | Date): Date => parseDateInput(input);

const normalizeLocale = (lang: string) => {
  return lang?.replace('_', '-') || 'en-US';
};

function addPanguSpace(text: string): string {
  return text
    // 中英文之间加空格
    .replace(/([\u4e00-\u9fa5])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1 $2');
}

/** 返回「月 日」 */
export function formatMonthDay(dateInput: string | Date, lang: string = 'zh-CN'): string {
  const date = ensureDate(dateInput);
  const formatted = new Intl.DateTimeFormat(lang, {
    month: 'short',
    day: 'numeric',
  }).format(date);

  return lang.toLowerCase().startsWith('zh') ? addPanguSpace(formatted) : formatted;
}
/** 返回「年 月 日」 */
export function formatFullDate(dateInput: string | Date, lang: string = 'zh-CN'): string {
  const date = ensureDate(dateInput);
  const formatted = new Intl.DateTimeFormat(normalizeLocale(lang), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);

  return lang.startsWith('zh') ? addPanguSpace(formatted) : formatted;
}

/** 生成 <time datetime> 用的 ISO 时间；无效日期返回空串 */
export function toIsoDateTime(dateInput: string | Date): string {
  const date = ensureDate(dateInput);
  return Number.isNaN(date.valueOf()) ? '' : date.toISOString();
}
