/**
 * 更正验收与版本收益报告的纯领域逻辑（不直接读写 localStorage / DOM，便于复查与测试）。
 *
 * 业务链路：
 * 1. 一份已交给值班人的 compare2 原确认记录被发现错读（源头是 size 里 1.2.3KB 这类
 *    被宽松解析错读的登记）。
 * 2. 经办人从「原确认点」发起更正：快照原确认采用的人工输入与原值，绑定旧版真实脚本的
 *    浏览器实测（gzip + 不压缩），保留旧版申请实际提交。
 * 3. 新交班人在体积统计选取该版本导出收益：
 *    - 证据齐备且更正已受理 → 正式收益文件，含旧版响应读数与订正所指原报告；
 *    - 更正仍待独立确认 → 交付「待补」文件，任何收益数字不得被读成正常收益；
 *      从该回执可对原报告发起真实复查，复查通过后更正受理、可重新导出正式收益。
 */

import type { EntryRow } from '@/data/types'
import { evaluateSizeRow, formatKB, parseSize } from './size-format'
import type {
  CorrectionRecord,
  GainReceipt,
  OriginalConfirmationSnapshot,
  ScriptMeasurement,
} from '@/data/workflow-store'
import { uid } from '@/data/workflow-store'

export const CORRECTION_PREFIX = 'CORR'

export interface AdoptedSizeInput {
  sizeRowId: number | null
  分片编号: string
  压缩前: string
  压缩后: string
  parseNote: string
}

/** 从原确认点（compare2 行）+ 关联 size 行构建不可变的原值快照。 */
export function buildOriginalSnapshot(
  compareRow: EntryRow,
  sizeRows: EntryRow[],
  linkedSizeRowId?: number | null,
): OriginalConfirmationSnapshot {
  const rowId = Number(compareRow.id)
  const linked =
    (linkedSizeRowId != null ? sizeRows.find((r) => Number(r.id) === Number(linkedSizeRowId)) : undefined) ??
    sizeRows.find((r) => String(r['登记编号'] ?? '') === String(compareRow['登记编号'] ?? '')) ??
    sizeRows.find((r) => String(r['生效版本'] ?? '') === String(compareRow['对比版本'] ?? ''))

  const adoptedSizeInputs: AdoptedSizeInput[] = []
  if (linked) {
    const verdict = evaluateSizeRow(linked)
    adoptedSizeInputs.push({
      sizeRowId: Number(linked.id),
      分片编号: String(linked['分片编号'] ?? ''),
      压缩前: String(linked['压缩前'] ?? ''),
      压缩后: String(linked['压缩后'] ?? ''),
      parseNote: verdict.legal
        ? `严格解析合法：压缩前 ${verdict.before.canonical} / 压缩后 ${verdict.after.canonical}`
        : `原值保留但按统一规则判为非法，不计入统计：${verdict.problems.join('；')}`,
    })
  }

  return {
    moduleKey: 'compare2',
    rowId,
    登记编号: String(compareRow['登记编号'] ?? `COMP-${rowId.toString().padStart(4, '0')}`),
    基准版本: String(compareRow['基准版本'] ?? ''),
    对比版本: String(compareRow['对比版本'] ?? ''),
    体积差异: String(compareRow['体积差异'] ?? ''),
    负责人: String(compareRow['负责人'] ?? ''),
    status: String(compareRow.status ?? ''),
    附注: String(compareRow['附注'] ?? ''),
    adoptedSizeInputs,
    snapshotAt: new Date().toISOString(),
  }
}

export interface SubmitCorrectionInput {
  handler: string
  compareRow: EntryRow
  sizeRows: EntryRow[]
  reportRow: EntryRow | null
  sizeRowId: number | null
  note: string
  measurement: ScriptMeasurement | null
  /** 表单里的脚本地址/版本/固定地址；未实测时也保留，供待补文件复查 */
  scriptTarget?: { url: string; version: string; immutableUrl?: string } | null
}

/** 根据实测证据决定更正能否在提交时即确定受理（路径 A），否则进入待补（路径 B）。 */
export function evaluateSubmissionAcceptance(measurement: ScriptMeasurement | null): {
  status: CorrectionRecord['status']
  method: CorrectionRecord['acceptanceMethod']
  note: string
} {
  if (measurement?.real) {
    return {
      status: '已受理',
      method: 'submit-ready',
      note: '提交时旧版真实脚本的 gzip 与不压缩两次访问读数已真实到齐且指纹一致，订正随提交一并确定为对外可用。',
    }
  }
  return {
    status: '待补',
    method: null,
    note: '尚未取得可核验的旧版真实脚本两次访问证据，更正先登记为待补；可从导出的待补收益文件对原报告发起实际复查。',
  }
}

export function createCorrectionRecord(input: SubmitCorrectionInput): CorrectionRecord {
  const original = buildOriginalSnapshot(input.compareRow, input.sizeRows, input.sizeRowId)
  const acceptance = evaluateSubmissionAcceptance(input.measurement)
  const linkedSize = input.sizeRowId != null
    ? input.sizeRows.find((r) => Number(r.id) === Number(input.sizeRowId)) ?? null
    : original.adoptedSizeInputs[0]
      ? input.sizeRows.find((r) => Number(r.id) === original.adoptedSizeInputs[0].sizeRowId) ?? null
      : null

  return {
    id: uid(CORRECTION_PREFIX),
    createdAt: new Date().toISOString(),
    handler: input.handler.trim() || '经办人',
    version: original.对比版本 || original.基准版本,
    compareRowId: Number(input.compareRow.id),
    original,
    reportId: input.reportRow ? Number(input.reportRow.id) : null,
    reportTitle: input.reportRow ? String(input.reportRow['报告标题'] ?? '') : '',
    sizeRowId: linkedSize ? Number(linkedSize.id) : input.sizeRowId,
    keptOriginalApplication: {
      基准版本: original.基准版本,
      对比版本: original.对比版本,
      体积差异: original.体积差异,
      sizeBefore: linkedSize ? String(linkedSize['压缩前'] ?? '') : original.adoptedSizeInputs[0]?.压缩前 ?? '',
      sizeAfter: linkedSize ? String(linkedSize['压缩后'] ?? '') : original.adoptedSizeInputs[0]?.压缩后 ?? '',
    },
    correctionNote: input.note.trim(),
    scriptTarget:
      input.scriptTarget ??
      (input.measurement
        ? { url: input.measurement.scriptUrl, version: input.measurement.version, immutableUrl: input.measurement.immutableUrl }
        : null),
    measurementId: input.measurement?.id ?? null,
    measurement: input.measurement ?? null,
    status: acceptance.status,
    acceptedAt: acceptance.status === '已受理' ? new Date().toISOString() : null,
    acceptanceMethod: acceptance.method,
    acceptanceNote: acceptance.note,
    delivery: { state: '未发送', recipient: '值班人', deliveredAt: null },
    rechecks: [],
    receiptIds: [],
  }
}

// ===== 版本收益报告 =====

export interface GainsRegistrationLine {
  id: number
  分片编号: string
  登记编号: string
  负责人: string
  生效版本: string
  压缩前原值: string
  压缩后原值: string
  压缩前KB: number | null
  压缩后KB: number | null
  合法性: '合法' | '非法'
  不计入原因: string[]
  来源: '人工登记'
}

export interface GainsBrowserReading {
  correctionId: string
  correctionStatus: CorrectionRecord['status']
  version: string
  scriptPath: string
  scriptUrl: string
  immutableUrl?: string
  channel: string
  capturedAt: string
  gzipWireBytes: number | null
  gzipKB: number | null
  plainBytes: number | null
  plainKB: number | null
  gzipSha256: string
  plainSha256: string
  fingerprintMatch: boolean
  real: boolean
  来源: '浏览器实际收到的同发布响应'
}

export interface VersionGainsReport {
  schema: 'chunk-station/version-gains@1'
  kind: 'version-gains'
  exportedAt: string
  version: string
  selectedCorrectionId: string | null
  reportStatus: '正式' | '待补'
  /** 验收固定三条件（导出时点快照） */
  conditions: {
    correctionAccepted: boolean
    oldReadingsComplete: boolean
    handoverFileDelivered: boolean
    /** 三条件是否全部按本次导出的预期成立（前两条为真，第三条为假） */
    acceptedAtExport: boolean
  }
  registrations: GainsRegistrationLine[]
  excludedInvalid: GainsRegistrationLine[]
  legalTotals: { beforeKB: number; afterKB: number; savedKB: number; rate: string; legalCount: number }
  /** 正式收益数字；待补件为 null，禁止读成正常收益 */
  formalGain: { savedKB: number; rate: string } | null
  browserReadings: GainsBrowserReading[]
  corrections: Array<{
    id: string
    status: CorrectionRecord['status']
    handler: string
    createdAt: string
    acceptedAt: string | null
    acceptanceMethod: string | null
    note: string
    originalConfirmation: {
      登记编号: string
      rowId: number
      基准版本: string
      对比版本: string
      体积差异原值: string
      负责人: string
      status: string
      附注: string
      adoptedSizeInputs: OriginalConfirmationSnapshot['adoptedSizeInputs']
    }
    originalReport: { id: number | null; title: string }
    delivery: CorrectionRecord['delivery']
    recheckCount: number
    latestRecheckPassed: boolean | null
  }>
  pendingReasons: string[]
  notes: string[]
}

export interface BuildGainsParams {
  version: string
  sizeRows: EntryRow[]
  corrections: CorrectionRecord[]
  selectedCorrectionId?: string | null
  exportedAt?: string
}

function toRegistrationLine(row: EntryRow): GainsRegistrationLine {
  const verdict = evaluateSizeRow(row)
  return {
    id: Number(row.id),
    分片编号: String(row['分片编号'] ?? ''),
    登记编号: String(row['登记编号'] ?? ''),
    负责人: String(row['负责人'] ?? ''),
    生效版本: String(row['生效版本'] ?? ''),
    压缩前原值: String(row['压缩前'] ?? ''),
    压缩后原值: String(row['压缩后'] ?? ''),
    压缩前KB: verdict.before.kb,
    压缩后KB: verdict.after.kb,
    合法性: verdict.legal ? '合法' : '非法',
    不计入原因: verdict.problems,
    来源: '人工登记',
  }
}

function toBrowserReading(correction: CorrectionRecord): GainsBrowserReading | null {
  const m = correction.measurement
  if (!m) return null
  return {
    correctionId: correction.id,
    correctionStatus: correction.status,
    version: m.version || correction.version,
    scriptPath: m.scriptPath,
    scriptUrl: m.scriptUrl,
    immutableUrl: m.immutableUrl,
    channel: m.channel,
    capturedAt: m.capturedAt,
    gzipWireBytes: m.gzip?.ok ? m.gzip.wireBytes : null,
    gzipKB: m.gzip?.ok ? Math.round((m.gzip.wireBytes / 1024) * 1000) / 1000 : null,
    plainBytes: m.plain?.ok ? m.plain.decodedBytes : null,
    plainKB: m.plain?.ok ? Math.round((m.plain.decodedBytes / 1024) * 1000) / 1000 : null,
    gzipSha256: m.gzip?.sha256 ?? '',
    plainSha256: m.plain?.sha256 ?? '',
    fingerprintMatch: m.fingerprintMatch,
    real: m.real,
    来源: '浏览器实际收到的同发布响应',
  }
}

export function buildVersionGainsReport(params: BuildGainsParams): VersionGainsReport {
  const { version, sizeRows, corrections } = params
  const exportedAt = params.exportedAt ?? new Date().toISOString()

  const versionRows = sizeRows.filter((row) => String(row['生效版本'] ?? '') === version)
  const registrations = versionRows.map(toRegistrationLine)
  const excludedInvalid = registrations.filter((line) => line.合法性 === '非法')
  const legalLines = registrations.filter((line) => line.合法性 === '合法')

  const beforeKB = Math.round(legalLines.reduce((sum, line) => sum + (line.压缩前KB ?? 0), 0) * 1000) / 1000
  const afterKB = Math.round(legalLines.reduce((sum, line) => sum + (line.压缩后KB ?? 0), 0) * 1000) / 1000
  const savedKB = Math.round((beforeKB - afterKB) * 1000) / 1000
  const rate = beforeKB > 0 ? (((beforeKB - afterKB) / beforeKB) * 100).toFixed(1) : '0'

  const versionCorrections = corrections
    .filter((c) => c.version === version)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const requestedCorrectionId = params.selectedCorrectionId ?? null
  const selected: CorrectionRecord | null =
    (requestedCorrectionId
      ? versionCorrections.find((c) => c.id === requestedCorrectionId) ?? null
      : null) ??
    versionCorrections[0] ??
    null

  const browserReadings = versionCorrections
    .map(toBrowserReading)
    .filter((item): item is GainsBrowserReading => item !== null)

  const pendingReasons: string[] = []
  let reportStatus: VersionGainsReport['reportStatus'] = '正式'

  if (selected) {
    if (selected.status === '待补') {
      reportStatus = '待补'
      pendingReasons.push(`更正 ${selected.id}（原确认 ${selected.original.登记编号}）尚待独立复查确认`)
    }
    if (!selected.measurement?.real) {
      reportStatus = '待补'
      pendingReasons.push('旧版真实脚本的 gzip 与不压缩读数尚未真实到齐或指纹不一致')
    }
  } else {
    pendingReasons.push(`版本 ${version} 暂无关联更正记录，本文件仅含人工登记口径的体积汇总`)
  }
  if (excludedInvalid.length > 0) {
    pendingReasons.push(
      `有 ${excludedInvalid.length} 笔登记未通过统一尺寸规则（原值保留在“无效登记”区段），未计入任何收益数字`,
    )
  }

  const correctionAccepted = selected?.status === '已受理'
  const oldReadingsComplete = Boolean(selected?.measurement?.real)
  const handoverFileDelivered = selected?.delivery.state === '已发送'

  const notes = [
    '尺寸解析统一规则：数字至多一个小数点，单位仅 KB/K、MB/M；1.2.3KB 判为非法，原值保留、不参与统计。',
    '“人工登记”为登记人填报的原始读数；“浏览器实际收到的同发布响应”为浏览器对该发布真实脚本两次访问的实测，二者分别标注来源。',
    '待补文件中的收益字段不得作为正常收益采用；须从回执对订正所指原报告发起实际复查，通过后重新导出。',
    '同一路径若后来被另一版本同名脚本替换，以旧版指纹/版本绑定的实测为准，指纹不一致的响应不得顶替。',
  ]

  return {
    schema: 'chunk-station/version-gains@1',
    kind: 'version-gains',
    exportedAt,
    version,
    selectedCorrectionId: selected?.id ?? null,
    reportStatus,
    conditions: {
      correctionAccepted: Boolean(correctionAccepted),
      oldReadingsComplete,
      handoverFileDelivered: Boolean(handoverFileDelivered),
      acceptedAtExport: Boolean(correctionAccepted && oldReadingsComplete && !handoverFileDelivered),
    },
    registrations,
    excludedInvalid,
    legalTotals: { beforeKB, afterKB, savedKB, rate: `${rate}%`, legalCount: legalLines.length },
    formalGain: reportStatus === '正式' ? { savedKB, rate: `${rate}%` } : null,
    browserReadings,
    corrections: versionCorrections.map((c) => ({
      id: c.id,
      status: c.status,
      handler: c.handler,
      createdAt: c.createdAt,
      acceptedAt: c.acceptedAt,
      acceptanceMethod: c.acceptanceMethod,
      note: c.correctionNote,
      originalConfirmation: {
        登记编号: c.original.登记编号,
        rowId: c.original.rowId,
        基准版本: c.original.基准版本,
        对比版本: c.original.对比版本,
        体积差异原值: c.original.体积差异,
        负责人: c.original.负责人,
        status: c.original.status,
        附注: c.original.附注,
        adoptedSizeInputs: c.original.adoptedSizeInputs,
      },
      originalReport: { id: c.reportId, title: c.reportTitle },
      delivery: c.delivery,
      recheckCount: c.rechecks.length,
      latestRecheckPassed: c.rechecks.length ? c.rechecks[c.rechecks.length - 1].passed : null,
    })),
    pendingReasons,
    notes,
  }
}

/** 把收益报告渲染成长表 CSV（人/机均可核；与 JSON 报告同源）。 */
export function renderGainsCSV(report: VersionGainsReport): string {
  const cell = (value: unknown): string => {
    let text = value === null || value === undefined ? '' : String(value)
    if (/^[=+@-]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
  }
  const rows: string[][] = []
  rows.push(['区段', '项目', '值'])
  rows.push(['报告', 'schema', report.schema])
  rows.push(['报告', '导出时间', report.exportedAt])
  rows.push(['报告', '版本', report.version])
  rows.push(['报告', '收益状态', report.reportStatus])
  rows.push(['验收条件', '原确认的更正已受理', String(report.conditions.correctionAccepted)])
  rows.push(['验收条件', '旧版浏览器读数真实到齐', String(report.conditions.oldReadingsComplete)])
  rows.push(['验收条件', '交班人尚未收到文件', String(!report.conditions.handoverFileDelivered)])
  rows.push(['收益汇总', '合法登记数', String(report.legalTotals.legalCount)])
  rows.push(['收益汇总', '压缩前合计KB', String(report.legalTotals.beforeKB)])
  rows.push(['收益汇总', '压缩后合计KB', String(report.legalTotals.afterKB)])
  rows.push(['收益汇总', '正式节省KB', report.formalGain ? String(report.formalGain.savedKB) : '待补（复查通过前不得计入正常收益）'])
  rows.push(['收益汇总', '节省率', report.formalGain ? report.formalGain.rate : '待补'])

  for (const line of report.registrations) {
    rows.push([
      line.合法性 === '非法' ? '无效登记(不计入收益)' : '人工登记',
      `#${line.id} ${line.分片编号}`,
      [
        `来源=${line.来源}`,
        `压缩前原值=${line.压缩前原值}(${line.压缩前KB === null ? '非法' : formatKB(line.压缩前KB)})`,
        `压缩后原值=${line.压缩后原值}(${line.压缩后KB === null ? '非法' : formatKB(line.压缩后KB)})`,
        `登记编号=${line.登记编号}`,
        `负责人=${line.负责人}`,
        line.不计入原因.length ? `原因=${line.不计入原因.join('；')}` : '合法计入',
      ].join('｜'),
    ])
  }

  for (const reading of report.browserReadings) {
    rows.push([
      '浏览器实测响应',
      `${reading.correctionId} ${reading.version} ${reading.scriptPath}`,
      [
        `来源=${reading.来源}`,
        `地址=${reading.scriptUrl}`,
        reading.immutableUrl ? `旧版固定地址=${reading.immutableUrl}` : '',
        `捕获时间=${reading.capturedAt}`,
        `gzip实收=${reading.gzipWireBytes ?? '—'}字节(${reading.gzipKB ?? '—'}KB)`,
        `不压缩=${reading.plainBytes ?? '—'}字节(${reading.plainKB ?? '—'}KB)`,
        `指纹一致=${reading.fingerprintMatch}`,
        `真实到齐=${reading.real}`,
        `gzipSha=${reading.gzipSha256}`,
        `plainSha=${reading.plainSha256}`,
      ].filter(Boolean).join('｜'),
    ])
  }

  for (const c of report.corrections) {
    rows.push([
      '更正记录',
      c.id,
      [
        `状态=${c.status}`,
        `经办人=${c.handler}`,
        `提交时间=${c.createdAt}`,
        `受理方式=${c.acceptanceMethod ?? '未受理'}`,
        `原确认=${c.originalConfirmation.登记编号}(${c.originalConfirmation.基准版本}->${c.originalConfirmation.对比版本})`,
        `原确认采用体积差异原值=${c.originalConfirmation.体积差异原值}`,
        `原报告=${c.originalReport.id ?? '无'}《${String(c.originalReport.title).replace(/^[《【\[]+|[》】\]]+$/g, '')}》`,
        `交付状态=${c.delivery.state}`,
        `复查次数=${c.recheckCount}`,
        `最近复查通过=${c.latestRecheckPassed === null ? '无' : String(c.latestRecheckPassed)}`,
        `更正说明=${c.note}`,
      ].join('｜'),
    ])
    for (const adopted of c.originalConfirmation.adoptedSizeInputs) {
      rows.push([
        '原确认曾采用的人工输入',
        `${c.id} / ${adopted.分片编号}`,
        `压缩前=${adopted.压缩前}；压缩后=${adopted.压缩后}；${adopted.parseNote}`,
      ])
    }
  }

  for (const reason of report.pendingReasons) {
    rows.push(['待补原因', '', reason])
  }
  for (const note of report.notes) {
    rows.push(['规则说明', '', note])
  }

  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\n')}`
}

export function receiptSummary(receipt: GainReceipt): string {
  const report = receipt.report as VersionGainsReport
  return `${receipt.filename}｜${receipt.version}｜${receipt.reportStatus}｜${report?.conditions?.acceptedAtExport ? '三条件成立' : '条件未齐'}`
}

/** 供界面展示：把 parseSize 的结论再导出给组件使用。 */
export { parseSize }
