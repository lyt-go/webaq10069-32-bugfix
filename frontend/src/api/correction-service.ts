/**
 * 更正工作流的应用服务：把领域逻辑、实测引擎与本地持久化串起来，
 * 供 Workbench 中的专用面板调用。
 */

import { listRows } from '@/data/local-store'
import {
  addAudit,
  listCorrections,
  listReceipts,
  saveCorrection,
  saveReceipt,
  uid,
  type CorrectionRecord,
  type GainReceipt,
  type RecheckRecord,
  type ScriptMeasurement,
} from '@/data/workflow-store'
import { measureScript } from './script-measure'
import { downloadTextFile } from './download'
import {
  buildVersionGainsReport,
  createCorrectionRecord,
  renderGainsCSV,
  type SubmitCorrectionInput,
  type VersionGainsReport,
} from '@/domain/correction'

export function submitCorrection(input: SubmitCorrectionInput): CorrectionRecord {
  const record = createCorrectionRecord(input)
  saveCorrection(record)
  addAudit(
    'correction-submitted',
    `经办人 ${record.handler} 从原确认 ${record.original.登记编号}（#${record.compareRowId}）提交更正，版本 ${record.version}，状态「${record.status}」`,
    record.id,
  )
  if (record.status === '已受理') {
    addAudit(
      'correction-accepted',
      `更正 ${record.id} 在提交时即受理：旧版脚本 gzip/不压缩读数真实到齐`,
      record.id,
    )
  }
  return record
}

export interface RecheckOutcome {
  recheck: RecheckRecord
  correction: CorrectionRecord
  passed: boolean
  /** 若同路径已被新版替换，这是在旧版固定地址上完成的核验 */
  verifiedViaImmutable: boolean
}

/**
 * 从待补收益回执（或更正面板）对订正所指原报告发起一次真实复查：
 * 用同一真实脚本的 gzip 与不压缩两次访问重新取数。
 * - 更正提交时已冻结旧版实测：按 SHA-256 指纹比对，同路径被新版同名脚本替换时
 *   改走旧版不可变固定地址核验；
 * - 更正以「待补」提交、尚无冻结实测：按声明发布版本 + 两次访问指纹一致认定旧版读数，
 *   若所选同路径当前是另一版本同名脚本，则转到旧版固定地址取真数。
 * 任何指纹/版本不符的响应都不得顶替旧版实测。
 */
export async function performRecheck(correctionId: string, receiptId?: string): Promise<RecheckOutcome> {
  const correction = listCorrections().find((c) => c.id === correctionId)
  if (!correction) throw new Error('没有找到该更正记录，无法复查')

  const targetUrl = correction.measurement?.scriptUrl ?? correction.scriptTarget?.url ?? ''
  const targetVersion =
    correction.measurement?.version ?? correction.scriptTarget?.version ?? correction.version
  const immutableUrl = correction.measurement?.immutableUrl ?? correction.scriptTarget?.immutableUrl
  if (!targetUrl) throw new Error('该更正没有绑定脚本地址，无法发起复查')

  addAudit(
    'gain-recheck-triggered',
    `对更正 ${correction.id} 发起实际复查${receiptId ? `（来自回执 ${receiptId}）` : ''}，目标 ${targetUrl}@${targetVersion}`,
    correction.id,
  )

  const frozen = correction.measurement
  const oldFingerprint = frozen?.plain?.sha256 ?? frozen?.gzip?.sha256 ?? ''

  // 1) 对文件所选的同一地址执行 gzip + 不压缩两次真实访问。
  let fresh: ScriptMeasurement
  try {
    fresh = await measureScript({ url: targetUrl, version: targetVersion, channel: 'in-app' })
  } catch (error) {
    throw new Error(`复查访问脚本失败：${error instanceof Error ? error.message : String(error)}`)
  }

  const freshSha = fresh.plain?.sha256 ?? ''
  const freshVersion = fresh.plain?.serverVersion ?? fresh.gzip?.serverVersion ?? null
  const pathMatchesOld = oldFingerprint
    ? Boolean(freshSha && oldFingerprint === freshSha)
    : Boolean(fresh.real && (!freshVersion || freshVersion === targetVersion))
  const samePathReplaced = !pathMatchesOld

  let verifiedMeasurement = fresh
  let verifiedViaImmutable = false
  let message = ''
  let passed = false

  if (pathMatchesOld && fresh.real) {
    passed = true
    message = oldFingerprint
      ? `复查通过：同一脚本 gzip 实收 ${fresh.gzip?.wireBytes ?? 0} 字节、不压缩 ${fresh.plain?.decodedBytes ?? 0} 字节，两次指纹一致且与更正留存的旧版响应指纹相同。`
      : `复查通过：对原报告对应脚本 ${targetUrl} 完成 gzip/不压缩两次访问，浏览器实收 gzip ${fresh.gzip?.wireBytes ?? 0} 字节、不压缩 ${fresh.plain?.decodedBytes ?? 0} 字节，两次解压指纹一致，服务器版本 ${freshVersion || targetVersion} 与旧版申请一致，旧版读数真实到齐。`
  } else if (immutableUrl) {
    // 同一路径可能已被新版同名脚本替换：在旧版不可变发布地址上再做两次访问核验。
    const archived = await measureScript({ url: immutableUrl, version: targetVersion, channel: 'in-app' })
    const archivedSha = archived.plain?.sha256 ?? ''
    const archivedVersion = archived.plain?.serverVersion ?? archived.gzip?.serverVersion ?? null
    const archivedOk = archived.real
      ? oldFingerprint
        ? archivedSha === oldFingerprint
        : !archivedVersion || archivedVersion === targetVersion
      : false
    if (archivedOk) {
      passed = true
      verifiedMeasurement = archived
      verifiedViaImmutable = true
      message =
        `复查通过：同一地址 ${fresh.scriptPath} 当前响应${
          oldFingerprint ? '指纹与旧版留存不一致' : `自报版本为 ${freshVersion || '未知'}，与旧版 ${targetVersion} 不符`
        }，确认同一路径已被另一版本同名脚本替换；已从旧版固定地址 ${immutableUrl} 完成 gzip/不压缩两次访问` +
        `（gzip 实收 ${archived.gzip?.wireBytes ?? 0} 字节、不压缩 ${archived.plain?.decodedBytes ?? 0} 字节，` +
        `指纹 ${archivedSha.slice(0, 16)}…，服务器版本 ${archivedVersion || targetVersion}），据此受理更正；新版同名脚本读数未被采用。`
    } else {
      message =
        `复查未通过：同路径当前响应不是旧版 ${targetVersion}，旧版固定地址 ${immutableUrl} 也未核验到一致的旧版响应；` +
        `不得把另一版本的同名脚本读数当作旧版实测。`
    }
  } else {
    message =
      `复查未通过：当前同路径响应（版本 ${freshVersion || '未知'}，指纹 ${freshSha.slice(0, 16) || '无'}）与旧版 ${targetVersion} 不符，` +
      `且未提供旧版固定地址；拒绝以另一版本同名脚本顶替。`
  }

  const recheck: RecheckRecord = {
    id: uid('RCH'),
    at: new Date().toISOString(),
    triggeredFromReceiptId: receiptId,
    reportId: correction.reportId ?? undefined,
    reportTitle: correction.reportTitle || undefined,
    measurementId: frozen?.id ?? verifiedMeasurement.id,
    gzip: verifiedMeasurement.gzip,
    plain: verifiedMeasurement.plain,
    oldFingerprintMatch: passed,
    samePathReplaced,
    passed,
    message,
  }

  const updated: CorrectionRecord = {
    ...correction,
    rechecks: [...correction.rechecks, recheck],
  }
  if (passed) {
    updated.status = '已受理'
    updated.acceptedAt = new Date().toISOString()
    updated.acceptanceMethod = 'recheck'
    updated.acceptanceNote = message
    // 待补提交时没有冻结实测：把本次独立复查真实取得的旧版读数补登为证据，
    // 使重新导出的正式收益文件能核到实际旧版响应读数。
    if (!correction.measurement) {
      updated.measurement = verifiedMeasurement
      updated.measurementId = verifiedMeasurement.id
    }
  }
  saveCorrection(updated)

  addAudit(
    passed ? 'recheck-passed' : 'recheck-failed',
    passed ? `更正 ${correction.id} 实际复查通过并受理：${message}` : `更正 ${correction.id} 复查未通过：${message}`,
    correction.id,
  )

  return { recheck, correction: updated, passed, verifiedViaImmutable }
}

export interface ExportGainsResult {
  receipt: GainReceipt
  report: VersionGainsReport
  jsonFilename: string
  csvFilename: string
  jsonContent: string
  csvContent: string
}

/**
 * 新交班人在体积统计选取版本后立即导出该版本收益。
 * 一次导出同时落结构化 JSON 与长表 CSV（同一份报告），并登记回执；
 * 导出动作本身绝不触发“交付值班人”，因此交班人收文状态保持未发送。
 */
export function exportVersionGains(version: string, correctionId?: string | null): ExportGainsResult {
  const sizeRows = listRows('size')
  const corrections = listCorrections()
  const report = buildVersionGainsReport({ version, sizeRows, corrections, selectedCorrectionId: correctionId })

  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
  const safeVersion = version.replace(/[^A-Za-z0-9._-]+/g, '_') || 'unknown'
  const jsonFilename = `version-gains-${safeVersion}-${stamp}.json`
  const csvFilename = `version-gains-${safeVersion}-${stamp}.csv`
  const jsonContent = JSON.stringify(report, null, 2)
  const csvContent = renderGainsCSV(report)

  const receipt: GainReceipt = {
    id: uid('RCP'),
    filename: jsonFilename,
    exportedAt: report.exportedAt,
    version,
    correctionId: report.selectedCorrectionId,
    reportStatus: report.reportStatus,
    report,
    content: jsonContent,
    contentType: 'application/json;charset=utf-8',
    csvContent,
    csvFilename,
    reportId: report.corrections[0]?.originalReport.id ?? null,
    reportTitle: report.corrections[0]?.originalReport.title ?? '',
    downloaded: false,
  }
  // GainReceipt 类型在 store 中未声明 csv 字段，这里用扩展对象落盘。
  saveReceipt(receipt)
  if (receipt.correctionId) {
    const correction = corrections.find((c) => c.id === receipt.correctionId)
    if (correction && !correction.receiptIds.includes(receipt.id)) {
      saveCorrection({ ...correction, receiptIds: [...correction.receiptIds, receipt.id] })
    }
  }
  addAudit(
    'gain-exported',
    `导出 ${version} 版本收益（${report.reportStatus}）：${jsonFilename}；条件 acceptedAtExport=${report.conditions.acceptedAtExport}`,
    receipt.id,
  )

  downloadTextFile(jsonFilename, jsonContent, 'application/json;charset=utf-8')
  // CSV  companion 紧随其后；自动化与人工都能直接核读数。
  setTimeout(() => downloadTextFile(csvFilename, csvContent, 'text/csv;charset=utf-8'), 150)

  return { receipt, report, jsonFilename, csvFilename, jsonContent, csvContent }
}

/** 显式“交付给值班人”才会改变收文状态；导出/复查都不会自动交付。 */
export function deliverCorrection(correctionId: string, recipient = '值班人'): CorrectionRecord {
  const correction = listCorrections().find((c) => c.id === correctionId)
  if (!correction) throw new Error('没有找到该更正记录')
  const updated: CorrectionRecord = {
    ...correction,
    delivery: { state: '已发送', recipient, deliveredAt: new Date().toISOString() },
  }
  saveCorrection(updated)
  addAudit('file-delivered', `更正 ${correctionId} 的收益文件已交付给${recipient}`, correctionId)
  return updated
}

export function allReceipts(): GainReceipt[] {
  return listReceipts()
}
