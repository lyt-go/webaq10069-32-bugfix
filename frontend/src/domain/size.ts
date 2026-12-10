import type { EntryRow } from '@/data/types'
import {
  evaluateSizeRow,
  formatKB,
  parseSize,
  parseSizeKB,
  type RowSizeVerdict,
} from './size-format'

export const MODULE = 'size'
export const ENTITY = '体积统计'
export const NAME = '体积统计'
export const OPERATION_TERM = "记录统计"
export const FIELDS = ["分片编号", "压缩前", "压缩后", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["分片编号", "压缩前", "压缩后"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"记录统计": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

// 兼容旧引用：严格解析，非法（如 1.2.3KB）返回 null，绝不再 parseFloat 成 1.2。
export function parseKB(value: string): number | null {
  return parseSizeKB(value)
}

export function validate(values: Record<string, string>): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!values[field]?.trim()) {
      errors.push(`${field}不能为空`)
    }
  }
  if (values['分片编号']?.trim() && !/^SIZE-\d{4}$/.test(values['分片编号'].trim())) {
    errors.push('分片编号格式需为 SIZE-XXXX')
  }
  // 与总体积节省、版本汇总、版本收益共用同一份严格尺寸解析规则。
  const before = parseSize(values['压缩前'] ?? '')
  const after = parseSize(values['压缩后'] ?? '')
  if (values['压缩前']?.trim() && !before.ok) {
    errors.push(`压缩前体积格式错误：${before.reason}`)
  }
  if (values['压缩后']?.trim() && !after.ok) {
    errors.push(`压缩后体积格式错误：${after.reason}`)
  }
  if (before.ok && after.ok && after.kb !== null && before.kb !== null && after.kb > before.kb) {
    errors.push(`压缩后体积不能大于压缩前体积（${after.canonical} > ${before.canonical}）`)
  }
  if (values['登记编号']?.trim() && !/^SIZE-\d{4}$/.test(values['登记编号'].trim())) {
    errors.push('登记编号格式需为 SIZE-XXXX')
  }
  return errors
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 逐行核验结论（保留原值，供列表核验列 / 原值回查面板使用）。 */
export function rowVerdicts(rows: EntryRow[]): { row: EntryRow; verdict: RowSizeVerdict }[] {
  return rows.map((row) => ({ row, verdict: evaluateSizeRow(row) }))
}

/** 只统计两个读数都合法的登记；非法历史登记原样保留但不进入任何数字。 */
function legalRows(rows: EntryRow[]): { row: EntryRow; verdict: RowSizeVerdict }[] {
  return rowVerdicts(rows).filter((item) => item.verdict.legal)
}

export function invalidRows(rows: EntryRow[]): { row: EntryRow; verdict: RowSizeVerdict }[] {
  return rowVerdicts(rows).filter((item) => !item.verdict.legal)
}

export function domainSnapshot(rows: EntryRow[]) {
  const byStatus = Object.fromEntries(
    STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
  )
  let totalBefore = 0
  let totalAfter = 0
  for (const { verdict } of legalRows(rows)) {
    totalBefore += verdict.before.kb ?? 0
    totalAfter += verdict.after.kb ?? 0
  }
  const saved = totalBefore - totalAfter
  const reductionRate = totalBefore > 0 ? ((saved / totalBefore) * 100).toFixed(1) : '0'
  const invalid = invalidRows(rows)
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus,
    totalBeforeKB: Math.round(totalBefore * 1000) / 1000,
    totalAfterKB: Math.round(totalAfter * 1000) / 1000,
    totalSavedKB: Math.round(saved * 1000) / 1000,
    reductionRate: `${reductionRate}%`,
    // 被严格规则拦下、未计入统计的历史登记（原值仍在列表里可查）。
    invalidCount: invalid.length,
    invalidRowIds: invalid.map(({ row }) => Number(row.id)),
  }
}

// 计算总体积节省量：非法登记（如 1.2.3KB 那笔）整笔排除，不能按 1.2KB 计入。
export function totalVolumeSaved(rows: EntryRow[]): number {
  let saved = 0
  for (const { verdict } of legalRows(rows)) {
    saved += Math.max(0, (verdict.before.kb ?? 0) - (verdict.after.kb ?? 0))
  }
  return Math.round(saved * 1000) / 1000
}

// 计算每个分片的压缩率（非法行 ratio 记为 null，由界面标记而不是当作 0）。
export function compressionRatio(rows: EntryRow[]): { id: number; before: number | null; after: number | null; ratio: number | null; legal: boolean }[] {
  return rowVerdicts(rows)
    .map(({ row, verdict }) => {
      const beforeKB = verdict.before.kb
      const afterKB = verdict.after.kb
      return {
        id: Number(row.id),
        before: beforeKB,
        after: afterKB,
        ratio: verdict.legal && beforeKB !== null && afterKB !== null && beforeKB > 0
          ? 1 - afterKB / beforeKB
          : null,
        legal: verdict.legal,
      }
    })
    .sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))
}

// 按体积区间分组（非法读数不落入任何区间，避免被当成 0KB）。
export function sizeDistribution(rows: EntryRow[]): { range: string; count: number }[] {
  const ranges = [
    { min: 0, max: 50, label: '0-50KB' },
    { min: 51, max: 200, label: '51-200KB' },
    { min: 201, max: 500, label: '201-500KB' },
    { min: 501, max: 2000, label: '501KB-2MB' },
    { min: 2001, max: 999999, label: '2MB+' },
  ]
  return ranges.map(({ min, max, label }) => ({
    range: label,
    count: legalRows(rows).filter(({ verdict }) => {
      const before = verdict.before.kb ?? 0
      return before >= min && before <= max
    }).length,
  }))
}

// 跨模块：按负责人统计体积（仅合法登记）。
export function volumeByOwner(rows: EntryRow[]): { owner: string; totalBefore: number; totalAfter: number; saved: number }[] {
  const map = new Map<string, { totalBefore: number; totalAfter: number }>()
  for (const { row, verdict } of legalRows(rows)) {
    const owner = String(row['负责人'] ?? '未知')
    const existing = map.get(owner) || { totalBefore: 0, totalAfter: 0 }
    existing.totalBefore += verdict.before.kb ?? 0
    existing.totalAfter += verdict.after.kb ?? 0
    map.set(owner, existing)
  }
  return [...map.entries()].map(([owner, v]) => ({
    owner,
    totalBefore: Math.round(v.totalBefore * 1000) / 1000,
    totalAfter: Math.round(v.totalAfter * 1000) / 1000,
    saved: Math.round((v.totalBefore - v.totalAfter) * 1000) / 1000,
  })).sort((a, b) => b.saved - a.saved)
}

export interface VersionVolumeSummary {
  version: string
  before: number
  after: number
  saved: number
  rate: string
  legalCount: number
  invalidCount: number
  /** 非法原值明细，如 ["1.2.3KB / 0.5KB（压缩前：…多个小数点）"]，原样保留 */
  invalidOriginals: string[]
}

/**
 * 按版本统计体积变化 —— 版本汇总 CSV 与版本收益共用。
 * 非法登记不进入 before/after/saved；其原值与原因进 invalidOriginals 备查。
 */
export function volumeByVersion(rows: EntryRow[]): Record<string, { before: number; after: number }> {
  const summary = volumeVersionSummary(rows)
  return Object.fromEntries(summary.map((item) => [item.version, { before: item.before, after: item.after }]))
}

export function volumeVersionSummary(rows: EntryRow[]): VersionVolumeSummary[] {
  const map = new Map<string, VersionVolumeSummary>()
  for (const { row, verdict } of rowVerdicts(rows)) {
    const version = String(row['生效版本'] ?? '未知') || '未知'
    if (!map.has(version)) {
      map.set(version, {
        version,
        before: 0,
        after: 0,
        saved: 0,
        rate: '0',
        legalCount: 0,
        invalidCount: 0,
        invalidOriginals: [],
      })
    }
    const item = map.get(version)!
    if (verdict.legal) {
      item.before += verdict.before.kb ?? 0
      item.after += verdict.after.kb ?? 0
      item.legalCount += 1
    } else {
      item.invalidCount += 1
      item.invalidOriginals.push(
        `压缩前=${String(row['压缩前'] ?? '')} 压缩后=${String(row['压缩后'] ?? '')}｜${verdict.problems.join('；')}`,
      )
    }
  }
  const result = [...map.values()].map((item) => {
    item.before = Math.round(item.before * 1000) / 1000
    item.after = Math.round(item.after * 1000) / 1000
    item.saved = Math.round((item.before - item.after) * 1000) / 1000
    item.rate = item.before > 0 ? (((item.before - item.after) / item.before) * 100).toFixed(1) : '0'
    return item
  })
  return result.sort((a, b) => a.version.localeCompare(b.version, 'zh-Hans-CN', { numeric: true }))
}

/** 版本汇总 CSV 内容（严格规则；非法笔单独列在尾部列，绝不被改写成 1.2）。 */
export function buildVolumeVersionCSV(rows: EntryRow[]): string {
  const cell = (value: unknown): string => {
    let text = value === null || value === undefined ? '' : String(value)
    if (/^[=+@-]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
  }
  const header = ['版本', '压缩前(KB)', '压缩后(KB)', '节省(KB)', '节省率', '合法登记数', '无效登记数', '无效原值与原因']
  const lines = [header.map(cell).join(',')]
  for (const item of volumeVersionSummary(rows)) {
    lines.push([
      item.version,
      formatKB(item.before).replace('KB', ''),
      formatKB(item.after).replace('KB', ''),
      item.saved,
      `${item.rate}%`,
      item.legalCount,
      item.invalidCount,
      item.invalidOriginals.join(' | '),
    ].map(cell).join(','))
  }
  return `﻿${lines.join('\n')}`
}
