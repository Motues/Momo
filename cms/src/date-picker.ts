// 自研日期选择（替换原生 <input type="date"> 的浏览器默认样式）
//
// 用法：
//   const picker = createDatePicker({ id: 'f-pubdate', value: '2026-12-04' })
//   label.append(picker)        // 根节点是 .input.cms-date 容器，宽度跟随父容器
//   picker.input                // 真正的输入框（id 挂在它身上，父页面照旧按 id 读写 .value）
//   picker.closePanel()         // 关弹窗 / 换页时收起面板，避免面板残留在 body 上
//
// 值默认统一成 YYYY-MM-DD（空字符串表示未填）；传 `time: true` 时可附加 HH:mm:ss，
// 变成 YYYY-MM-DD HH:mm:ss（只填日期时仍是 YYYY-MM-DD）。点输入框或右侧日历按钮展开面板：
// 日 → 月 → 年 三级视图（点标题逐级往上），支持方向键 / PgUp / PgDn / Home / End / Enter / Esc。
// 输入框也可以直接键入（接受 2026/1/2、2026.1.2、2026年1月2日、20260102），失焦 / 回车时归一化。
//
// ⚠️ 键入过程中不把半截文本抛给外部：父页面把 input 事件直接写进 state，自动保存会把
// "2026-1" 这种中间态写进 frontmatter。原生 input / change 一律拦下（本监听在组件创建时
// 就挂上，早于父页面按 id 绑定），只在「失焦 / 回车 / 选中日期 / 收起面板」时归一化后
// 合成 input + change 两个事件，父页面的绑定因此完全不用改。
import { el } from './dom'
import { claimOpenPanel, releaseOpenPanel } from './select'
import { intlLocale, t } from './i18n'

export interface DatePickerConfig {
  id?: string
  /** 追加在根节点上的额外类（.input / .cms-date 始终会加） */
  class?: string
  /** 初始值 YYYY-MM-DD；其他写法先归一化，无法识别按空值处理 */
  value?: string
  /** 是否支持可选的时间（时:分:秒）；为 true 时值可以是 YYYY-MM-DD HH:mm:ss */
  time?: boolean
  title?: string
}

export interface DatePickerControl extends HTMLDivElement {
  /** 真正的输入框（读写 .value、聚焦都用它） */
  readonly input: HTMLInputElement
  value: string
  /** 收起面板（会先归一化输入框里的文本）；弹窗关闭 / 换页时调用 */
  closePanel(): void
}

function weekdays(): string[] {
  return t('common.date.weekdays').split(',')
}

function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, 1),
  )
}

// 日历按钮图标：静态内联 SVG（不接任何外部输入）
const CALENDAR_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="2.2" y="3.2" width="11.6" height="10.4" rx="2" />' +
  '<path d="M2.2 6.4h11.6M5.6 1.9v2.6M10.4 1.9v2.6" />' +
  '</svg>'

let uid = 0

const pad2 = (n: number) => String(n).padStart(2, '0')

const TIME_PARTS = ['hour', 'minute', 'second'] as const
type TimePart = (typeof TIME_PARTS)[number]
const TIME_PART_INDEX: Record<TimePart, number> = { hour: 0, minute: 1, second: 2 }
const TIME_VALUES: Record<TimePart, readonly string[]> = {
  hour: Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')),
  minute: Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')),
  second: Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')),
}

function timePartLabel(part: TimePart): string {
  if (part === 'hour') return t('common.date.hour')
  if (part === 'minute') return t('common.date.minute')
  return t('common.date.second')
}

function isoOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

// 一周从周一开始：getDay() 的周日是 0，换算成 — 周日 = 6
function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7
}

const FULL_RE = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/
const COMPACT_RE = /^(\d{4})(\d{2})(\d{2})$/

interface ParsedDateText {
  date: Date
  /** HH:mm:ss；只填了日期时为 null */
  time: string | null
}

/** 解析文本，返回日期与可选时间；无法识别或日期不存在（2026-02-31）时返回 null */
function parseDateTimeText(text: string): ParsedDateText | null {
  const raw = text.trim()
  if (!raw) return null
  const matched = FULL_RE.exec(raw) || COMPACT_RE.exec(raw)
  if (!matched) return null
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(year, month - 1, day)
  // Date 会把 2 月 31 日进位成 3 月，回读校验拦掉
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  let time: string | null = null
  if (matched[4] !== undefined) {
    const hour = Number(matched[4])
    const minute = Number(matched[5])
    const second = Number(matched[6] ?? 0)
    if (hour > 23 || minute > 59 || second > 59) return null
    time = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`
  }
  return { date, time }
}

function parseDateText(text: string): Date | null {
  return parseDateTimeText(text)?.date ?? null
}

function normalizePickerText(text: string, withTime: boolean): string {
  const parsed = parseDateTimeText(text)
  if (!parsed) return ''
  return withTime && parsed.time ? `${isoOf(parsed.date)} ${parsed.time}` : isoOf(parsed.date)
}

/** 归一化成 YYYY-MM-DD；无法识别时返回空字符串 */
export function normalizeDateText(text: string): string {
  return normalizePickerText(text, false)
}

export function createDatePicker(config: DatePickerConfig = {}): DatePickerControl {
  const panelId = `cms-date-${++uid}`
  const withTime = !!config.time
  let open = false
  // 合成事件标记：置位期间不拦截，事件才会传到父页面
  let emitting = false
  const normalize = (text: string) => normalizePickerText(text, withTime)
  let committed = normalize(config.value ?? '')
  let mode: 'day' | 'month' | 'year' = 'day'
  let viewYear = new Date().getFullYear()
  let viewMonth = new Date().getMonth()
  // 年份视图每页 12 年
  let yearStart = Math.floor(viewYear / 12) * 12
  let cursor = startOfDay(new Date())
  let dayCells: HTMLButtonElement[] = []

  const input = el('input', {
    type: 'text',
    class: 'cms-date-input',
    id: config.id,
    title: config.title,
    placeholder: withTime ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD',
    autocomplete: 'off',
    spellcheck: false,
    role: 'combobox',
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    'aria-controls': panelId,
  }) as HTMLInputElement
  input.value = committed

  const toggle = el('button', {
    type: 'button',
    class: 'cms-date-toggle',
    'aria-label': t('common.date.openCalendar'),
    title: t('common.date.selectDate'),
    tabindex: '-1',
    // 不让按钮抢走输入框焦点：抢走会触发 blur，面板还没开就先收起了
    onmousedown: (event: Event) => event.preventDefault(),
  })
  toggle.innerHTML = CALENDAR_ICON

  const root = el(
    'div',
    { class: `input cms-date${withTime ? ' cms-date--time' : ''}${config.class ? ` ${config.class}` : ''}` },
    [input, toggle],
  ) as DatePickerControl

  Object.defineProperty(root, 'input', { value: input })
  Object.defineProperty(root, 'value', {
    configurable: true,
    get: () => input.value,
    set: (next: string) => {
      committed = normalize(String(next ?? ''))
      input.value = String(next ?? '')
      paintTimeControls()
      if (openTimePart) renderTimeGrid()
    },
  })

  // ---------------- 面板 ----------------

  const titleBtn = el('button', {
    type: 'button',
    class: 'cms-date-title',
    tabindex: '-1',
    onmousedown: (event: Event) => event.preventDefault(),
  })
  const prevBtn = el('button', {
    type: 'button',
    class: 'cms-date-nav',
    tabindex: '-1',
    'aria-label': t('common.date.prev'),
    onmousedown: (event: Event) => event.preventDefault(),
  }, ['‹'])
  const nextBtn = el('button', {
    type: 'button',
    class: 'cms-date-nav',
    tabindex: '-1',
    'aria-label': t('common.date.next'),
    onmousedown: (event: Event) => event.preventDefault(),
  }, ['›'])
  const head = el('div', { class: 'cms-date-head' }, [prevBtn, titleBtn, nextBtn])
  const bodyEl = el('div', { class: 'cms-date-body' })
  const timeRow = withTime ? el('div', { class: 'cms-date-time-row' }) : null
  const timeGrid = withTime
    ? (el('div', {
        class: 'cms-date-time-grid',
        id: `${panelId}-time`,
        role: 'listbox',
        hidden: true,
      }) as HTMLDivElement)
    : null
  const timeFields: {
    part: TimePart
    trigger: HTMLButtonElement
    valueEl: HTMLSpanElement
  }[] = []
  let clearTimeBtn: HTMLButtonElement | null = null
  let openTimePart: TimePart | null = null

  if (timeRow && timeGrid) {
    const fieldsWrap = el('div', { class: 'cms-date-time-fields' })
    for (const part of TIME_PARTS) {
      if (timeFields.length) {
        fieldsWrap.append(el('span', { class: 'cms-date-time-sep', 'aria-hidden': 'true' }, [':']))
      }
      const valueEl = el('span', { class: 'cms-date-time-value' })
      const trigger = el(
        'button',
        {
          type: 'button',
          class: 'cms-date-time-select',
          'aria-haspopup': 'listbox',
          'aria-expanded': 'false',
          'aria-controls': `${panelId}-time`,
          title: timePartLabel(part),
          'aria-label': timePartLabel(part),
        },
        [valueEl, el('span', { class: 'cms-select-arrow', 'aria-hidden': 'true' })],
      ) as HTMLButtonElement
      trigger.addEventListener('click', () => toggleTimeGrid(part))
      trigger.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          openTimeGrid(part)
        } else if (event.key === 'Escape' && openTimePart) {
          event.preventDefault()
          event.stopPropagation()
          closeTimeGrid(true)
        }
      })
      timeFields.push({ part, trigger, valueEl })
      fieldsWrap.append(trigger)
    }
    clearTimeBtn = el(
      'button',
      {
        type: 'button',
        class: 'cms-date-time-clear',
        title: t('common.date.clearTime'),
        'aria-label': t('common.date.clearTime'),
      },
      ['×'],
    ) as HTMLButtonElement
    clearTimeBtn.addEventListener('click', () => clearCommittedTime())
    timeRow.append(
      el('span', { class: 'cms-date-time-label' }, [t('common.date.timeLabel')]),
      fieldsWrap,
      clearTimeBtn,
    )
    timeGrid.addEventListener('keydown', onTimeGridKey)
  }
  const todayBtn = el(
    'button',
    {
      type: 'button',
      class: 'cms-date-today',
      tabindex: '-1',
      onmousedown: (event: Event) => event.preventDefault(),
    },
    [t('common.date.today')],
  )
  const footText = el('span', { class: 'cms-date-foot-text' })
  const foot = el('div', { class: 'cms-date-foot' }, [todayBtn, footText])
  const panel = el(
    'div',
    {
      class: 'cms-date-panel',
      id: panelId,
      role: 'dialog',
      'aria-label': t('common.date.selectDate'),
      hidden: true,
    },
    [head, bodyEl, timeRow, timeGrid, foot].filter(Boolean),
  )
  // 面板内按下鼠标不要抢焦点：焦点留在输入框上，键入和键盘操作才连得上
  panel.addEventListener('mousedown', (event) => {
    // 时间选择控件需要正常聚焦；其余按钮 / 空白仍不抢焦点
    const target = event.target as Node
    if (timeRow?.contains(target) || timeGrid?.contains(target)) return
    event.preventDefault()
  })

  function labelOf(date: Date): string {
    const formatted = new Intl.DateTimeFormat(intlLocale(), {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date)
    return t('common.date.fullLabel', {
      date: formatted,
      weekday: weekdays()[mondayIndex(date)],
    })
  }

  function committedDate(): Date | null {
    return parseDateText(committed)
  }

  function committedTime(): string {
    return parseDateTimeText(committed)?.time ?? ''
  }

  /** 同步时间选择器的显示值与清除按钮的可见性 */
  function paintTimeControls() {
    if (!timeRow) return
    const time = committedTime()
    const parts = time ? time.split(':') : ['--', '--', '--']
    timeFields.forEach((field, index) => {
      const text = parts[index] ?? '--'
      const label = `${timePartLabel(field.part)} ${text}`
      field.valueEl.textContent = text
      field.trigger.title = label
      field.trigger.setAttribute('aria-label', label)
      field.trigger.classList.toggle('has-value', !!time)
      const openNow = openTimePart === field.part
      field.trigger.classList.toggle('is-open', openNow)
      field.trigger.setAttribute('aria-expanded', String(openNow))
    })
    if (clearTimeBtn) clearTimeBtn.hidden = !time
  }

  function renderTimeGrid() {
    if (!timeGrid) return
    timeGrid.textContent = ''
    if (!openTimePart) {
      timeGrid.hidden = true
      return
    }
    const time = committedTime()
    const selected = time ? time.split(':')[TIME_PART_INDEX[openTimePart]] : null
    timeGrid.setAttribute('aria-label', timePartLabel(openTimePart))
    for (const value of TIME_VALUES[openTimePart]) {
      const option = el(
        'button',
        {
          type: 'button',
          class: `cms-date-time-option${value === selected ? ' is-selected' : ''}`,
          role: 'option',
          'aria-selected': value === selected ? 'true' : 'false',
          tabindex: '-1',
        },
        [value],
      ) as HTMLButtonElement
      option.addEventListener('click', () => {
        if (openTimePart) chooseTimeValue(openTimePart, value)
      })
      timeGrid.append(option)
    }
    timeGrid.hidden = false
  }

  function scrollTimeOption(option: HTMLElement) {
    if (!timeGrid) return
    const top = option.offsetTop
    const bottom = top + option.offsetHeight
    if (top < timeGrid.scrollTop) timeGrid.scrollTop = top
    else if (bottom > timeGrid.scrollTop + timeGrid.clientHeight) {
      timeGrid.scrollTop = bottom - timeGrid.clientHeight
    }
  }

  function openTimeGrid(part: TimePart) {
    if (!timeGrid) return
    if (openTimePart === part && !timeGrid.hidden) return
    openTimePart = part
    renderTimeGrid()
    paintTimeControls()
    if (open) place()
    const option =
      timeGrid.querySelector<HTMLButtonElement>('.cms-date-time-option.is-selected') ||
      timeGrid.querySelector<HTMLButtonElement>('.cms-date-time-option')
    if (option) {
      option.focus({ preventScroll: true })
      scrollTimeOption(option)
    }
  }

  function closeTimeGrid(focusTrigger = false) {
    if (!openTimePart) return
    const part = openTimePart
    openTimePart = null
    if (timeGrid) {
      timeGrid.hidden = true
      timeGrid.textContent = ''
    }
    paintTimeControls()
    if (open) place()
    if (focusTrigger) {
      timeFields.find((field) => field.part === part)?.trigger.focus({ preventScroll: true })
    }
  }

  function toggleTimeGrid(part: TimePart) {
    if (openTimePart === part) closeTimeGrid(true)
    else openTimeGrid(part)
  }

  function chooseTimeValue(part: TimePart, value: string) {
    const current = committedTime() || '00:00:00'
    const parts = current.split(':')
    parts[TIME_PART_INDEX[part]] = value
    const date = committedDate() ?? cursor
    const next = `${isoOf(date)} ${parts.join(':')}`
    const changed = next !== committed
    committed = next
    input.value = next
    closeTimeGrid(true)
    paintTimeControls()
    if (changed && input.isConnected) emit()
  }

  function clearCommittedTime() {
    const date = committedDate()
    if (!date) return
    closeTimeGrid()
    const next = isoOf(date)
    if (next === committed) {
      paintTimeControls()
      return
    }
    committed = next
    input.value = next
    paintTimeControls()
    if (input.isConnected) emit()
    input.focus({ preventScroll: true })
  }

  function onTimeGridKey(event: KeyboardEvent) {
    if (!timeGrid) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeTimeGrid(true)
      return
    }
    if (event.key === 'Tab') {
      closeTimeGrid(true)
      return
    }
    const options = [...timeGrid.querySelectorAll<HTMLButtonElement>('.cms-date-time-option')]
    const current = options.indexOf(document.activeElement as HTMLButtonElement)
    if (current < 0) return
    let next = current
    if (event.key === 'ArrowLeft') next = current - 1
    else if (event.key === 'ArrowRight') next = current + 1
    else if (event.key === 'ArrowUp') next = current - 6
    else if (event.key === 'ArrowDown') next = current + 6
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = options.length - 1
    else return
    event.preventDefault()
    next = Math.max(0, Math.min(options.length - 1, next))
    const option = options[next]
    if (!option) return
    option.focus({ preventScroll: true })
    scrollTimeOption(option)
  }

  /** 渲染当前视图（日 / 月 / 年） */
  function render() {
    const horizontal =
      mode === 'day'
        ? [t('common.date.prevMonth'), t('common.date.nextMonth')]
        : mode === 'month'
          ? [t('common.date.prevYear'), t('common.date.nextYear')]
          : [t('common.date.prevYears'), t('common.date.nextYears')]
    prevBtn.setAttribute('aria-label', horizontal[0])
    nextBtn.setAttribute('aria-label', horizontal[1])
    bodyEl.textContent = ''
    dayCells = []
    if (mode === 'day') renderDays()
    else if (mode === 'month') renderMonths()
    else renderYears()
    paintActive()
    if (open) place()
  }

  function renderDays() {
    const title = monthTitle(viewYear, viewMonth)
    titleBtn.textContent = title
    const week = el('div', { class: 'cms-date-week', 'aria-hidden': 'true' })
    for (const name of weekdays()) week.append(el('span', {}, [name]))
    const grid = el('div', { class: 'cms-date-grid', role: 'group', 'aria-label': title })
    const first = new Date(viewYear, viewMonth, 1)
    const start = new Date(viewYear, viewMonth, 1 - mondayIndex(first))
    const todayIso = isoOf(new Date())
    const selected = committedDate()
    const selectedIso = selected ? isoOf(selected) : ''
    for (let i = 0; i < 42; i++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      const value = isoOf(date)
      const cell = el(
        'button',
        {
          type: 'button',
          class: 'cms-date-day',
          tabindex: '-1',
          'aria-label': labelOf(date),
          'aria-pressed': value === selectedIso ? 'true' : 'false',
        },
        [String(date.getDate())],
      ) as HTMLButtonElement
      cell.dataset.date = value
      if (value === selectedIso) cell.classList.add('is-selected')
      if (date.getMonth() !== viewMonth) cell.classList.add('is-outside')
      if (value === todayIso) cell.classList.add('is-today')
      cell.addEventListener('click', () => pick(value))
      cell.addEventListener('mouseenter', () => {
        cursor = date
        paintActive()
      })
      dayCells.push(cell)
      grid.append(cell)
    }
    bodyEl.append(week, grid)
  }

  function renderMonths() {
    titleBtn.textContent = t('common.date.yearTitle', { year: viewYear })
    const grid = el('div', {
      class: 'cms-date-months',
      role: 'group',
      'aria-label': t('common.date.yearTitle', { year: viewYear }),
    })
    const selected = committedDate()
    const short = new Intl.DateTimeFormat(intlLocale(), { month: 'short' })
    const long = new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'long' })
    for (let month = 0; month < 12; month++) {
      const active = !!selected && selected.getFullYear() === viewYear && selected.getMonth() === month
      const date = new Date(viewYear, month, 1)
      const cell = el(
        'button',
        {
          type: 'button',
          class: `cms-date-month${active ? ' is-selected' : ''}`,
          tabindex: '-1',
          'aria-label': long.format(date),
          'aria-pressed': active ? 'true' : 'false',
        },
        [short.format(date)],
      )
      cell.addEventListener('click', () => {
        viewMonth = month
        mode = 'day'
        render()
      })
      grid.append(cell)
    }
    bodyEl.append(grid)
  }

  function renderYears() {
    titleBtn.textContent = `${yearStart} – ${yearStart + 11}`
    const grid = el('div', {
      class: 'cms-date-years',
      role: 'group',
      'aria-label': t('common.date.yearRange', { start: yearStart, end: yearStart + 11 }),
    })
    const selected = committedDate()
    for (let i = 0; i < 12; i++) {
      const year = yearStart + i
      const active = !!selected && selected.getFullYear() === year
      const cell = el(
        'button',
        {
          type: 'button',
          class: `cms-date-year${active ? ' is-selected' : ''}`,
          tabindex: '-1',
          'aria-label': t('common.date.yearAria', { year }),
          'aria-pressed': active ? 'true' : 'false',
        },
        [String(year)],
      )
      cell.addEventListener('click', () => {
        viewYear = year
        mode = 'month'
        render()
      })
      grid.append(cell)
    }
    bodyEl.append(grid)
  }

  /** 只刷新高亮（悬停日期时不重建 42 个格子） */
  function paintActive() {
    const activeIso = isoOf(cursor)
    for (const cell of dayCells) cell.classList.toggle('is-active', cell.dataset.date === activeIso)
    footText.textContent = labelOf(cursor)
  }

  function pick(next: string) {
    let value = next
    if (withTime) {
      const time = committedTime()
      if (time) value = `${next} ${time}`
    }
    const changed = value !== committed
    committed = value
    input.value = value
    paintTimeControls()
    closeTimeGrid()
    close()
    input.focus({ preventScroll: true })
    if (changed) emit()
  }

  /** 合成 input + change：父页面的既有绑定（state 同步、脏标记）继续生效 */
  function emit() {
    if (!input.isConnected) return
    emitting = true
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    } finally {
      emitting = false
    }
  }

  /** 把输入框里的文本归一化；非法文本回退到上一次有效值 */
  function commitTyped() {
    const raw = input.value.trim()
    if (!raw) {
      if (committed) {
        committed = ''
        paintTimeControls()
        if (input.isConnected) emit()
      }
      return
    }
    const next = normalize(raw)
    if (!next) {
      input.value = committed
      paintTimeControls()
      return
    }
    if (next !== committed) {
      committed = next
      input.value = next
      paintTimeControls()
      emit()
    } else {
      // 写法不同但同一天（2026/1/2）：只把文本框归一化，不惊动父页面
      input.value = next
      paintTimeControls()
    }
  }

  function step(delta: number) {
    if (mode === 'day') {
      viewMonth += delta
      if (viewMonth < 0) {
        viewMonth = 11
        viewYear--
      } else if (viewMonth > 11) {
        viewMonth = 0
        viewYear++
      }
    } else if (mode === 'month') {
      viewYear += delta
    } else {
      yearStart += delta * 12
    }
    render()
  }

  function moveCursor(days: number) {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + days)
    const monthChanged = cursor.getFullYear() !== viewYear || cursor.getMonth() !== viewMonth
    if (monthChanged) {
      viewYear = cursor.getFullYear()
      viewMonth = cursor.getMonth()
      render()
    } else {
      paintActive()
    }
  }

  function moveMonths(delta: number) {
    const target = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1)
    // 1 月 31 日 + 1 个月要落到 2 月最后一天，不能溢出到 3 月
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
    cursor = new Date(target.getFullYear(), target.getMonth(), Math.min(cursor.getDate(), lastDay))
    viewYear = cursor.getFullYear()
    viewMonth = cursor.getMonth()
    render()
  }

  function jumpToWeek(edge: number) {
    const offset = mondayIndex(cursor)
    moveCursor(edge === 0 ? -offset : 6 - offset)
  }

  // 键入时让面板跟着走（光标 / 月份），但不提交
  function followTyped() {
    const parsed = parseDateText(input.value)
    if (!parsed) return
    cursor = parsed
    if (parsed.getFullYear() !== viewYear || parsed.getMonth() !== viewMonth) {
      viewYear = parsed.getFullYear()
      viewMonth = parsed.getMonth()
      dayCells = []
      bodyEl.textContent = ''
      renderDays()
      paintActive()
      if (open) place()
    } else {
      paintActive()
    }
  }

  // ---------------- 定位与开关 ----------------

  function place() {
    const rect = root.getBoundingClientRect()
    const gap = 6
    const edge = 8
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    const below = window.innerHeight - rect.bottom - gap - edge
    const above = rect.top - gap - edge
    const up = height > below && above > below
    panel.classList.toggle('is-drop-up', up)
    panel.style.maxHeight = `${Math.round(Math.max(220, up ? above : below))}px`
    panel.style.left = `${Math.round(Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge)))}px`
    if (up) {
      panel.style.top = 'auto'
      panel.style.bottom = `${Math.round(window.innerHeight - rect.top + gap)}px`
    } else {
      panel.style.top = `${Math.round(rect.bottom + gap)}px`
      panel.style.bottom = 'auto'
    }
  }

  function onDocPointerDown(event: PointerEvent) {
    const target = event.target as Node
    if (panel.contains(target) || root.contains(target)) {
      // 点了面板里时间控件之外的地方（日期格、标题等）：只收时间列表
      if (openTimePart && !timeRow?.contains(target) && !timeGrid?.contains(target)) {
        closeTimeGrid()
      }
      return
    }
    // 点包着根节点的 <label> 文字：浏览器会把 click 转发给输入框（等于点它本身），不算点到外面
    const label = root.closest('label')
    if (label && label.contains(target)) return
    closePanel()
  }

  function onScroll(event: Event) {
    // 面板自己的滚动（内容超高时）不算「页面滚了」
    const target = event.target as Node | null
    if (target && (target === panel || panel.contains(target))) return
    closePanel()
  }

  // Esc 兜底：焦点万一不在输入框上（脚本点击、焦点被别的东西拿走）也要能收起，
  // 而且只收面板，别让弹窗跟着关掉
  function onDocKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (openTimePart) closeTimeGrid(true)
    else closePanel()
  }

  function openPanel() {
    if (open || !root.isConnected) return
    claimOpenPanel(close) // 关掉别的下拉 / 日历面板
    // 外部可能刚改过 .value（syncForm / 切换语言），以输入框为准重算「已提交值」
    const parsedInput = parseDateTimeText(input.value)
    committed = parsedInput ? normalize(input.value) : input.value
    paintTimeControls()
    const base = parsedInput?.date ?? new Date()
    cursor = startOfDay(base)
    viewYear = cursor.getFullYear()
    viewMonth = cursor.getMonth()
    yearStart = Math.floor(viewYear / 12) * 12
    mode = 'day'
    document.body.append(panel)
    panel.hidden = false
    open = true
    root.classList.add('is-open')
    input.setAttribute('aria-expanded', 'true')
    toggle.setAttribute('aria-label', t('common.date.closeCalendar'))
    render()
    document.addEventListener('pointerdown', onDocPointerDown, true)
    document.addEventListener('keydown', onDocKeyDown, true)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('hashchange', close)
  }

  // 只收起面板，不动文本（选中日期、外部强制收起走这里）
  function close() {
    if (!open) return
    open = false
    openTimePart = null
    if (timeGrid) {
      timeGrid.hidden = true
      timeGrid.textContent = ''
    }
    releaseOpenPanel(close)
    root.classList.remove('is-open')
    input.setAttribute('aria-expanded', 'false')
    toggle.setAttribute('aria-label', t('common.date.openCalendar'))
    panel.hidden = true
    panel.remove()
    document.removeEventListener('pointerdown', onDocPointerDown, true)
    document.removeEventListener('keydown', onDocKeyDown, true)
    window.removeEventListener('resize', close)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('hashchange', close)
  }

  /** 收起面板（先把文本框里的内容归一化，避免留下半截日期） */
  function closePanel() {
    commitTyped()
    close()
  }

  // ---------------- 事件 ----------------

  toggle.addEventListener('click', () => {
    if (open) closePanel()
    else {
      input.focus({ preventScroll: true })
      openPanel()
    }
  })

  input.addEventListener('click', () => {
    openPanel()
  })

  // 外部（syncForm / 切换语言）直接改过 .value 时，以它为准
  input.addEventListener('focus', () => {
    const parsed = parseDateTimeText(input.value)
    committed = parsed ? normalize(input.value) : input.value
    paintTimeControls()
  })

  // 原生 input / change 一律拦下：半截日期不能流到父页面的 state（自动保存会写坏 frontmatter）。
  // 本监听在组件创建时就挂上，早于父页面按 id 绑定的事件，因此 stopImmediatePropagation 生效。
  input.addEventListener('input', (event) => {
    if (emitting) return
    event.stopImmediatePropagation()
    if (open && mode === 'day') followTyped()
  })

  input.addEventListener('change', (event) => {
    if (emitting) return
    event.stopImmediatePropagation()
  })

  input.addEventListener('blur', (event) => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    // 焦点移进面板（比如时间选择控件）时先别收起
    if (next && panel.contains(next)) {
      commitTyped()
      return
    }
    commitTyped()
    close()
  })

  input.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
    if (!open) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        openPanel()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        commitTyped()
      }
      return
    }
    if (event.key === 'Tab') {
      commitTyped()
      close()
      return
    }
    if (event.key === 'Escape') {
      // 文档级捕获监听会先处理（stopPropagation），这里只是兜底
      event.preventDefault()
      event.stopPropagation()
      closePanel()
      return
    }
    if (mode !== 'day') return
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        moveCursor(-1)
        return
      case 'ArrowRight':
        event.preventDefault()
        moveCursor(1)
        return
      case 'ArrowUp':
        event.preventDefault()
        moveCursor(-7)
        return
      case 'ArrowDown':
        event.preventDefault()
        moveCursor(7)
        return
      case 'Home':
        event.preventDefault()
        jumpToWeek(0)
        return
      case 'End':
        event.preventDefault()
        jumpToWeek(1)
        return
      case 'PageUp':
        event.preventDefault()
        // Shift 一次跳一年
        moveMonths(event.shiftKey ? -12 : -1)
        return
      case 'PageDown':
        event.preventDefault()
        moveMonths(event.shiftKey ? 12 : 1)
        return
      case 'Enter':
        event.preventDefault()
        pick(isoOf(cursor))
        return
    }
  })

  // 标题逐级往上：日 → 月 → 年 → 日
  titleBtn.addEventListener('click', () => {
    if (mode === 'day') mode = 'month'
    else if (mode === 'month') {
      mode = 'year'
      yearStart = Math.floor(viewYear / 12) * 12
    } else mode = 'day'
    render()
  })

  prevBtn.addEventListener('click', () => step(-1))
  nextBtn.addEventListener('click', () => step(1))
  todayBtn.addEventListener('click', () => pick(isoOf(new Date())))

  root.closePanel = closePanel
  return root
}
