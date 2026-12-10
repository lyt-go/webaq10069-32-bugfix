/**
 * 更正验收工作流的本地持久化层。
 *
 * 与业务登记（local-store 的 chunk-station:entries）分开存放：
 * - script-measurements：浏览器对“同发布真实脚本”的实测响应（gzip / 不压缩两次访问）
 * - corrections：经办人从原确认点提交的更正（保留旧版申请与原值快照）
 * - gain-receipts：版本收益导出的文件回执（含待补文件与复查入口）
 * - audit-events：关键动作审计（提交更正 / 受理 / 复查 / 导出 / 交付），用于回查
 *
 * 另通过 BroadcastChannel 在“另一标签”的实测捕获页与工作台之间实时传递捕获。
 */

const MEASUREMENTS_KEY = 'chunk-station:script-measurements'
const CORRECTIONS_KEY = 'chunk-station:corrections'
const RECEIPTS_KEY = 'chunk-station:gain-receipts'
const AUDIT_KEY = 'chunk-station:audit-events'
const CAPTURE_CHANNEL = 'chunk-station-script-capture'

export interface ScriptVisitReading {
  /** 本次访问的用途：gzip（压缩传输）或 plain（不压缩） */
  mode: 'gzip' | 'plain'
  url: string
  requestedAt: string
  httpStatus: number
  /** 响应头 Content-Encoding，例如 gzip / identity */
  contentEncoding: string | null
  /** 响应头 Content-Length（跨域时需 Expose-Headers） */
  contentLengthHeader: number | null
  /** 浏览器实际收到的线路字节数：优先 ResourceTiming.encodedBodySize，其次 Content-Length */
  wireBytes: number
  /** 解压/解码后的脚本字节数（arrayBuffer.byteLength） */
  decodedBytes: number
  /** ResourceTiming.transferSize（含响应头，同源可见） */
  transferSize: number | null
  /** 解码后内容的 SHA-256 指纹 */
  sha256: string
  /** 服务器自报版本（X-Script-Version），没有则 null */
  serverVersion: string | null
  ok: boolean
  error?: string
}

export interface ScriptMeasurement {
  id: string
  /** 发起实测的脚本地址（可能是同一路径，后来被新版替换） */
  scriptUrl: string
  /** 不可变的旧版固定地址（如有，例如 /runtime/versions/1.2.3/app.js） */
  immutableUrl?: string
  /** 该响应所属发布版本，例如 1.2.3 */
  version: string
  /** 脚本路径（从 URL 解析），用于识别“同名脚本” */
  scriptPath: string
  capturedAt: string
  /** in-app：工作台内发起；capture-tab：另一标签捕获页；import：登记补录 */
  channel: 'in-app' | 'capture-tab' | 'import'
  gzip: ScriptVisitReading | null
  plain: ScriptVisitReading | null
  /** gzip 解压指纹与不压缩指纹一致，证明两次访问的是同一脚本内容 */
  fingerprintMatch: boolean
  /** 两次访问都真实成功且读数为正、指纹一致，才算“真实到齐” */
  real: boolean
  note?: string
}

export type CorrectionStatus = '待补' | '已受理'
export type DeliveryState = '未发送' | '已发送'

export interface OriginalConfirmationSnapshot {
  moduleKey: 'compare2'
  rowId: number
  登记编号: string
  基准版本: string
  对比版本: string
  /** 原确认当时采用的体积差异原值（人工输入，原样快照） */
  体积差异: string
  负责人: string
  status: string
  附注: string
  /** 原确认点关联的人工尺寸登记原值（如有），用于“回查曾采用的人工输入” */
  adoptedSizeInputs: {
    sizeRowId: number | null
    分片编号: string
    压缩前: string
    压缩后: string
    parseNote: string
  }[]
  snapshotAt: string
}

export interface RecheckRecord {
  id: string
  at: string
  triggeredFromReceiptId?: string
  reportId?: number
  reportTitle?: string
  measurementId: string
  /** 复查时重新访问得到的两次读数 */
  gzip: ScriptVisitReading | null
  plain: ScriptVisitReading | null
  /** 与更正留存的旧版指纹是否一致 */
  oldFingerprintMatch: boolean
  /** 当前同路径内容是否已变成另一版本（同名脚本替换） */
  samePathReplaced: boolean
  passed: boolean
  message: string
}

export interface CorrectionRecord {
  id: string
  createdAt: string
  /** 经办人 */
  handler: string
  /** 更正针对的旧版版本（保持旧版申请） */
  version: string
  compareRowId: number
  original: OriginalConfirmationSnapshot
  /** 订正所指原报告（report2 行） */
  reportId: number | null
  reportTitle: string
  /** 关联的体积统计登记（通常是含 1.2.3KB 的那笔） */
  sizeRowId: number | null
  /** 经办人提交时保留的旧版申请与原值（冗余存一份，防列表后续变化） */
  keptOriginalApplication: {
    基准版本: string
    对比版本: string
    体积差异: string
    sizeBefore: string
    sizeAfter: string
  }
  correctionNote: string
  /** 提交时填写的脚本目标（即使当时尚未实测，也可供待补回执发起复查） */
  scriptTarget: { url: string; version: string; immutableUrl?: string } | null
  /** 提交更正时绑定的旧版真实脚本实测（证据冻结） */
  measurementId: string | null
  measurement: ScriptMeasurement | null
  status: CorrectionStatus
  acceptedAt: string | null
  acceptanceMethod: 'submit-ready' | 'recheck' | null
  acceptanceNote: string
  delivery: { state: DeliveryState; recipient: string; deliveredAt: string | null }
  rechecks: RecheckRecord[]
  receiptIds: string[]
}

export interface GainReceipt {
  id: string
  filename: string
  exportedAt: string
  version: string
  correctionId: string | null
  /** 导出时报告的状态快照：正式 / 待补 */
  reportStatus: '正式' | '待补'
  /** 完整报告对象（JSON 导出内容同源） */
  report: unknown
  content: string
  contentType: string
  /** 同源 CSV 长表内容与文件名（与 JSON 报告一起导出/留档） */
  csvContent?: string
  csvFilename?: string
  /** 该文件对应原报告（复查入口用） */
  reportId: number | null
  reportTitle: string
  downloaded: boolean
}

export interface AuditEvent {
  id: string
  at: string
  kind:
    | 'correction-submitted'
    | 'correction-accepted'
    | 'recheck-passed'
    | 'recheck-failed'
    | 'gain-exported'
    | 'gain-recheck-triggered'
    | 'file-delivered'
    | 'measurement-captured'
  message: string
  refId?: string
}

function readJSON<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(key, JSON.stringify(value))
  // 同标签内的响应式更新由调用方 reload 保证；这里通知其它标签。
  try {
    const channel = getChannel()
    channel?.postMessage({ key, at: new Date().toISOString() })
  } catch {
    /* BroadcastChannel 不可用时忽略 */
  }
}

let channel: BroadcastChannel | null | undefined
function getChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    try {
      channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CAPTURE_CHANNEL) : null
    } catch {
      channel = null
    }
  }
  return channel
}

export function uid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${rand}`.toUpperCase()
}

// ===== 实测记录 =====
export function listMeasurements(): ScriptMeasurement[] {
  return readJSON<ScriptMeasurement[]>(MEASUREMENTS_KEY, [])
}
export function saveMeasurement(measurement: ScriptMeasurement): ScriptMeasurement {
  const all = listMeasurements().filter((item) => item.id !== measurement.id)
  all.unshift(measurement)
  writeJSON(MEASUREMENTS_KEY, all.slice(0, 100))
  addAudit('measurement-captured', `捕获脚本实测：${measurement.version} ${measurement.scriptPath}（${measurement.real ? '两次读数真实到齐' : '证据不完整'}）`, measurement.id)
  return measurement
}
export function getMeasurement(id: string | null | undefined): ScriptMeasurement | null {
  if (!id) return null
  return listMeasurements().find((item) => item.id === id) ?? null
}

// ===== 更正记录 =====
export function listCorrections(): CorrectionRecord[] {
  return readJSON<CorrectionRecord[]>(CORRECTIONS_KEY, [])
}
export function getCorrection(id: string): CorrectionRecord | null {
  return listCorrections().find((item) => item.id === id) ?? null
}
export function saveCorrection(correction: CorrectionRecord): CorrectionRecord {
  const all = listCorrections().filter((item) => item.id !== correction.id)
  all.unshift(correction)
  writeJSON(CORRECTIONS_KEY, all)
  return correction
}
export function correctionsForVersion(version: string): CorrectionRecord[] {
  return listCorrections()
    .filter((item) => item.version === version)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// ===== 导出回执 =====
export function listReceipts(): GainReceipt[] {
  return readJSON<GainReceipt[]>(RECEIPTS_KEY, [])
}
export function getReceipt(id: string): GainReceipt | null {
  return listReceipts().find((item) => item.id === id) ?? null
}
export function saveReceipt(receipt: GainReceipt): GainReceipt {
  const all = listReceipts().filter((item) => item.id !== receipt.id)
  all.unshift(receipt)
  writeJSON(RECEIPTS_KEY, all.slice(0, 50))
  return receipt
}
export function markReceiptDownloaded(id: string): void {
  const all = listReceipts()
  const target = all.find((item) => item.id === id)
  if (target) {
    target.downloaded = true
    writeJSON(RECEIPTS_KEY, all)
  }
}

// ===== 审计 =====
export function listAuditEvents(): AuditEvent[] {
  return readJSON<AuditEvent[]>(AUDIT_KEY, [])
}
export function addAudit(kind: AuditEvent['kind'], message: string, refId?: string): AuditEvent {
  const event: AuditEvent = { id: uid('AUD'), at: new Date().toISOString(), kind, message, refId }
  const all = listAuditEvents()
  all.unshift(event)
  writeJSON(AUDIT_KEY, all.slice(0, 200))
  return event
}

/** 订阅其它标签写入（捕获页 -> 工作台）。返回取消订阅函数。 */
export function subscribeWorkflowChanges(listener: () => void): () => void {
  const ch = getChannel()
  if (!ch) return () => {}
  const handler = () => listener()
  ch.addEventListener('message', handler)
  // 同标签 storage 事件也兜底（不同 key 场景）
  window.addEventListener('storage', handler)
  return () => {
    ch.removeEventListener('message', handler)
    window.removeEventListener('storage', handler)
  }
}

/** 仅供测试 / 重置使用。 */
export function resetWorkflowStore(): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.removeItem(MEASUREMENTS_KEY)
  window.localStorage.removeItem(CORRECTIONS_KEY)
  window.localStorage.removeItem(RECEIPTS_KEY)
  window.localStorage.removeItem(AUDIT_KEY)
}
