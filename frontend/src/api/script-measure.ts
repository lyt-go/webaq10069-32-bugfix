/**
 * 浏览器对“真实脚本响应”的实测：同一脚本走 gzip 与不压缩两次访问，
 * 记录浏览器实际收到的线路字节、解压后字节、Content-Encoding/Length、
 * SHA-256 指纹与服务器自报版本。所有读数都来自真实 fetch，不接受手填数字
 * 冒充实测；另一版本的同名脚本因指纹/版本不一致会被识别并拒绝顶替。
 */

import { uid, type ScriptMeasurement, type ScriptVisitReading } from '@/data/workflow-store'

export function resolveScriptUrl(input: string): string {
  const raw = input.trim()
  if (!raw) throw new Error('请填写真实脚本地址，例如 http://127.0.0.1:8787/runtime/app.js')
  if (/^https?:\/\//i.test(raw)) return raw
  // 相对地址按当前站点解析（Vite 夹具挂在 /runtime 下时同源可测）。
  if (typeof window !== 'undefined') return new URL(raw, window.location.origin).toString()
  return raw
}

export function scriptPathOf(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  // 极端环境兜底（Node 测试）：由调用方环境提供不了 subtle 时不应静默伪造。
  throw new Error('当前浏览器不支持 SHA-256 摘要，无法绑定脚本指纹')
}

function timingBytes(url: string): { encodedBodySize: number | null; transferSize: number | null } {
  try {
    const entries = performance.getEntriesByName(url) as PerformanceResourceTiming[]
    const entry = entries[entries.length - 1]
    if (!entry) return { encodedBodySize: null, transferSize: null }
    // 跨域未暴露 Timing-Allow-Origin 时这些值为 0。
    return {
      encodedBodySize: entry.encodedBodySize > 0 ? entry.encodedBodySize : null,
      transferSize: entry.transferSize > 0 ? entry.transferSize : null,
    }
  } catch {
    return { encodedBodySize: null, transferSize: null }
  }
}

interface VisitOptions {
  mode: 'gzip' | 'plain'
  /** 夹具约定的强制编码查询参数；普通静态服务器会忽略未知参数但仍按协商返回。 */
  encHint: 'gzip' | 'identity'
}

async function visitOnce(baseUrl: string, options: VisitOptions): Promise<ScriptVisitReading> {
  const url = new URL(baseUrl)
  url.searchParams.set('__visit', options.mode)
  url.searchParams.set('__enc', options.encHint)
  url.searchParams.set('__t', `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const finalUrl = url.toString()
  const requestedAt = new Date().toISOString()

  let response: Response
  try {
    // 注意：Accept-Encoding 是浏览器禁止脚本设置的头，gzip 协商由浏览器自动完成；
    // __enc 提示由配套夹具 / 受控服务器尊重，普通服务器则按其默认协商返回。
    response = await fetch(finalUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: '*/*' },
    })
  } catch (error) {
    return {
      mode: options.mode,
      url: finalUrl,
      requestedAt,
      httpStatus: 0,
      contentEncoding: null,
      contentLengthHeader: null,
      wireBytes: 0,
      decodedBytes: 0,
      transferSize: null,
      sha256: '',
      serverVersion: null,
      ok: false,
      error: error instanceof Error ? error.message : '网络访问失败',
    }
  }

  if (!response.ok) {
    return {
      mode: options.mode,
      url: finalUrl,
      requestedAt,
      httpStatus: response.status,
      contentEncoding: response.headers.get('content-encoding'),
      contentLengthHeader: Number(response.headers.get('content-length')) || null,
      wireBytes: 0,
      decodedBytes: 0,
      transferSize: null,
      sha256: '',
      serverVersion: response.headers.get('x-script-version'),
      ok: false,
      error: `HTTP ${response.status}`,
    }
  }

  const buffer = await response.arrayBuffer()
  const decodedBytes = buffer.byteLength
  const sha = await sha256Hex(buffer)
  const { encodedBodySize, transferSize } = timingBytes(finalUrl)
  const contentEncoding = response.headers.get('content-encoding')
  const contentLengthHeader = Number(response.headers.get('content-length')) || null

  // 线路字节优先级：ResourceTiming.encodedBodySize（浏览器实测编码体）>
  // Content-Length（gzip 预压缩时即压缩体长度）> 解码字节（identity 时相等）。
  let wireBytes = encodedBodySize ?? contentLengthHeader ?? decodedBytes
  // 若响应是 gzip 但拿到的 Content-Length 明显等于解码长度（服务器未压缩声明），
  // 仍以 timing 为准；都没有时 wireBytes 退化为解码长度并在调用方标注。
  if (options.mode === 'gzip' && contentEncoding === 'gzip') {
    wireBytes = encodedBodySize ?? contentLengthHeader ?? wireBytes
  }
  if (options.mode === 'plain' && (!contentEncoding || contentEncoding === 'identity')) {
    wireBytes = decodedBytes
  }

  return {
    mode: options.mode,
    url: finalUrl,
    requestedAt,
    httpStatus: response.status,
    contentEncoding,
    contentLengthHeader,
    wireBytes,
    decodedBytes,
    transferSize,
    sha256: sha,
    serverVersion: response.headers.get('x-script-version'),
    ok: true,
  }
}

export interface MeasureScriptOptions {
  url: string
  version: string
  immutableUrl?: string
  channel?: ScriptMeasurement['channel']
  note?: string
  /** 只跑指定模式（复查时可分别调用）；默认两次都跑。 */
  modes?: ('gzip' | 'plain')[]
}

export async function measureScript(options: MeasureScriptOptions): Promise<ScriptMeasurement> {
  const scriptUrl = resolveScriptUrl(options.url)
  const scriptPath = scriptPathOf(scriptUrl)
  const modes = options.modes ?? ['gzip', 'plain']

  const gzip = modes.includes('gzip')
    ? await visitOnce(scriptUrl, { mode: 'gzip', encHint: 'gzip' })
    : null
  const plain = modes.includes('plain')
    ? await visitOnce(scriptUrl, { mode: 'plain', encHint: 'identity' })
    : null

  const fingerprintMatch = Boolean(
    gzip?.ok && plain?.ok && gzip.sha256 && plain.sha256 && gzip.sha256 === plain.sha256,
  )
  const readingsComplete = Boolean(gzip?.ok && plain?.ok && gzip.wireBytes > 0 && plain.decodedBytes > 0)
  const real = readingsComplete && fingerprintMatch

  return {
    id: uid('MEA'),
    scriptUrl,
    immutableUrl: options.immutableUrl ? resolveScriptUrl(options.immutableUrl) : undefined,
    version: options.version.trim(),
    scriptPath,
    capturedAt: new Date().toISOString(),
    channel: options.channel ?? 'in-app',
    gzip,
    plain,
    fingerprintMatch,
    real,
    note: options.note,
  }
}

/** 把实测读数格式化为可核文本（CSV / 报告共用）。 */
export function measurementEvidenceLines(m: ScriptMeasurement): string[] {
  const lines: string[] = []
  lines.push(`脚本路径：${m.scriptPath}（声明版本 ${m.version || '未填'}）`)
  if (m.immutableUrl) lines.push(`旧版固定地址：${m.immutableUrl}`)
  lines.push(`捕获时间：${m.capturedAt}（来源：${m.channel}）`)
  if (m.gzip) {
    lines.push(
      `gzip 访问：HTTP ${m.gzip.httpStatus}，Content-Encoding=${m.gzip.contentEncoding ?? '无'}，` +
        `浏览器实收 ${m.gzip.wireBytes} 字节（${(m.gzip.wireBytes / 1024).toFixed(3)}KB），` +
        `解压后 ${m.gzip.decodedBytes} 字节，指纹 ${m.gzip.sha256.slice(0, 16)}…`,
    )
  }
  if (m.plain) {
    lines.push(
      `不压缩访问：HTTP ${m.plain.httpStatus}，Content-Encoding=${m.plain.contentEncoding ?? 'identity'}，` +
        `实收 ${m.plain.wireBytes} 字节（${(m.plain.wireBytes / 1024).toFixed(3)}KB），指纹 ${m.plain.sha256.slice(0, 16)}…`,
    )
  }
  lines.push(`两次访问指纹一致：${m.fingerprintMatch ? '是（同一真实脚本）' : '否/不完整'}；实测真实到齐：${m.real ? '是' : '否'}`)
  return lines
}
