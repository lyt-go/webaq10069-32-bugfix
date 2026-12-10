/**
 * 统一尺寸解析规则（唯一事实来源）。
 *
 * 登记校验（domain/size.ts validate）、总体积节省（totalVolumeSaved /
 * domainSnapshot）、版本汇总 CSV（exportVolumeByVersion / volumeByVersion）
 * 以及新版本收益导出（version-gains）都必须走这里，禁止再各自用
 * `[\d.]+` + parseFloat 之类的宽松读法。
 *
 * 历史缺陷：`/^([\d.]+)\s*kb?$/` 会把 `1.2.3KB` 匹配成数字串 `1.2.3`，
 * 再经 parseFloat 错读成 1.2KB —— 非法小数被静默当成 1.2KB 计入节省，
 * 版本汇总 CSV 也把原值改写成 1.2。严格规则要求数字部分至多一个小数点，
 * 因此 `1.2.3KB` 一律判为非法，且调用方必须保留原始字符串、不得改写。
 */

export type SizeUnit = 'KB' | 'MB'

export interface SizeParseResult {
  /** 输入原值（trim 后），永远保留，用于“查原值”与历史回查 */
  raw: string
  /** 是否为合法尺寸读数 */
  ok: boolean
  /** 规范化为 KB 的数值（MB 按 1MB = 1024KB 换算）；非法时为 null */
  kb: number | null
  /** 去掉单位前的数字值；非法时为 null */
  value: number | null
  /** 识别出的单位；裸数字按 KB 处理，unit 为 null */
  unit: SizeUnit | null
  /** 面向展示的规范化写法，例如 1.2KB / 2560KB；非法时等于 raw */
  canonical: string
  /** 非法原因（中文，可直接展示给登记人） */
  reason?: string
}

// 数字部分：整数 或 单个小数点的小数（允许 .5 这种写法），绝不允许 1.2.3。
const SIZE_PATTERN = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[ \t]*(kb|k|mb|m))?$/i

const MB_TO_KB = 1024

/** 把浮点和清理成干净的数字字符串，避免 0.1+0.2 之类噪声。 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const rounded = Math.round(value * 1000) / 1000
  return String(rounded)
}

/** 把 KB 数值格式化为展示文本（不带单位时由调用方决定）。 */
export function formatKB(kb: number): string {
  return `${formatNumber(kb)}KB`
}

/**
 * 严格解析一个体积读数。
 *
 * 接受：`1.2KB`、`0.5kb`、`128 K`、`2.5MB`、`1.8m`、裸数字 `512`（按 KB）。
 * 拒绝：`1.2.3KB`、`1.2.3`、`abc`、`12px`、`-3KB`、空串、`1.2KBx`。
 */
export function parseSize(input: unknown): SizeParseResult {
  const raw = String(input ?? '').trim()
  if (!raw) {
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: '', reason: '体积读数为空' }
  }

  const match = raw.match(SIZE_PATTERN)
  if (!match) {
    const dotCount = (raw.match(/\./g) ?? []).length
    let reason: string
    if (dotCount > 1) {
      reason = `「${raw}」不是合法小数：数字中出现了多个小数点（如 1.2.3KB）。请填写单个小数加单位，例如 1.2KB、0.5KB`
    } else if (/\d/.test(raw) && /[a-z]/i.test(raw)) {
      reason = `「${raw}」的单位无法识别，只支持 KB（或 K）与 MB（或 M），例如 1.2KB、2.5MB`
    } else if (/^[+-]/.test(raw)) {
      reason = `「${raw}」为负数，体积读数不能为负`
    } else {
      reason = `「${raw}」格式错误，应为数字加可选单位，例如 1.2KB、0.5KB、512KB`
    }
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: raw, reason }
  }

  const value = Number(match[1])
  if (!Number.isFinite(value) || value < 0) {
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: raw, reason: `「${raw}」不是有效的非负体积` }
  }

  const unitToken = (match[2] ?? '').toLowerCase()
  const unit: SizeUnit | null = unitToken
    ? unitToken.startsWith('m')
      ? 'MB'
      : 'KB'
    : null
  const kb = value * (unit === 'MB' ? MB_TO_KB : 1)

  return {
    raw,
    ok: true,
    kb,
    value,
    unit,
    canonical: `${formatNumber(kb)}KB`,
  }
}

/** 只取规范化 KB 数值；非法返回 null（严格，不再 parseFloat 错读）。 */
export function parseSizeKB(input: unknown): number | null {
  const result = parseSize(input)
  return result.ok ? result.kb : null
}

/**
 * 严格解析带符号的差值数字（供版本对比的「体积差异」复用同一套小数规则）。
 * 支持 +123KB / -45KB / 1.8MB / 123；`+1.2.3KB` 这类多小数点一律 null。
 */
export function parseStrictDelta(input: unknown): number | null {
  const trimmed = String(input ?? '').trim()
  if (!trimmed) return null
  const match = trimmed.match(/^([+-]?)([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[ \t]*(kb|k|mb|m))?$/i)
  if (!match) return null
  const sign = match[1] === '-' ? -1 : 1
  const value = Number(match[2])
  if (!Number.isFinite(value)) return null
  const unit = (match[3] ?? '').toLowerCase()
  return sign * value * (unit.startsWith('m') ? MB_TO_KB : 1)
}

/** 一行尺寸登记的解析结论，供列表核验列与导出共用。 */
export interface RowSizeVerdict {
  before: SizeParseResult
  after: SizeParseResult
  /** 两个读数都合法且压缩后不大于压缩前，才是可计入统计的合法登记 */
  legal: boolean
  /** 不能计入节省/汇总的原因（可多条） */
  problems: string[]
  savedKB: number | null
}

export function evaluateSizeRow(row: Record<string, unknown>): RowSizeVerdict {
  const before = parseSize(row['压缩前'])
  const after = parseSize(row['压缩后'])
  const problems: string[] = []
  if (!before.ok) problems.push(`压缩前：${before.reason}`)
  if (!after.ok) problems.push(`压缩后：${after.reason}`)
  if (before.ok && after.ok && after.kb! > before.kb!) {
    problems.push(`压缩后 ${after.canonical} 大于压缩前 ${before.canonical}`)
  }
  const legal = problems.length === 0
  const savedKB = legal ? Math.max(0, before.kb! - after.kb!) : null
  return { before, after, legal, problems, savedKB }
}
