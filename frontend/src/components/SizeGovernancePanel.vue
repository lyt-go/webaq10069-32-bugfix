<template>
  <section class="gov-panel" data-testid="size-governance-panel">
    <header class="gov-head">
      <div>
        <h3>尺寸核验 · 原值回查 · 版本收益</h3>
        <p class="gov-rule" data-testid="size-rule-text">
          登记校验、总体积节省、版本汇总 CSV 与版本收益共用同一份严格尺寸解析规则：
          数字只允许一个小数点，单位仅支持 KB/K、MB/M；
          <code>1.2.3KB</code> 这类非法小数一律拒绝计入，原始填写值始终保留可查，
          绝不再被错读成 <code>1.2KB</code>。
        </p>
      </div>
      <div class="gov-actions">
        <button class="btn" type="button" data-testid="export-volume-summary-csv" @click="onExportSummaryCSV">
          导出版本汇总CSV
        </button>
      </div>
    </header>

    <div class="gov-stat-row" data-testid="size-governance-stats">
      <div class="gov-stat">
        <span>总体积节省（仅合法登记）</span>
        <strong data-testid="gov-total-saved">{{ totalSaved }}KB</strong>
      </div>
      <div class="gov-stat">
        <span>合法读数登记</span>
        <strong data-testid="gov-legal-count">{{ legalCount }}</strong>
      </div>
      <div class="gov-stat warn">
        <span>非法/无效登记（保留原值、不计入）</span>
        <strong data-testid="gov-invalid-count">{{ invalidItems.length }}</strong>
      </div>
      <div class="gov-stat">
        <span>历史登记总数</span>
        <strong>{{ sizeRows.length }}</strong>
      </div>
    </div>

    <div v-if="message" class="gov-message" :class="message.ok ? 'ok' : 'bad'" data-testid="gov-message">
      {{ message.text }}
    </div>

    <details class="gov-details" open>
      <summary>登记列表原值核验（可查每笔曾填写的原始读数）</summary>
      <div class="table-scroll">
        <table class="data-table gov-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>分片编号</th>
              <th>生效版本</th>
              <th>压缩前原值</th>
              <th>压缩后原值</th>
              <th>解析结论</th>
              <th>不计入原因 / 规范化读数</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in verdicts"
              :key="String(item.row.id)"
              :data-testid="`size-original-row-${item.row.id}`"
              :data-valid="item.verdict.legal ? 'true' : 'false'"
            >
              <td>{{ item.row.id }}</td>
              <td>{{ item.row['分片编号'] ?? '—' }}</td>
              <td>{{ item.row['生效版本'] ?? '—' }}</td>
              <td><code class="raw-value" :data-testid="`size-raw-before-${item.row.id}`">{{ item.row['压缩前'] ?? '—' }}</code></td>
              <td><code class="raw-value">{{ item.row['压缩后'] ?? '—' }}</code></td>
              <td>
                <span
                  class="badge"
                  :class="item.verdict.legal ? 'badge-ok' : 'badge-bad'"
                  :data-testid="`size-verdict-${item.row.id}`"
                >
                  {{ item.verdict.legal ? '合法' : '非法·不计入' }}
                </span>
              </td>
              <td>
                <template v-if="item.verdict.legal">
                  {{ item.verdict.before.canonical }} → {{ item.verdict.after.canonical }}，
                  节省 {{ formatSaved(item.verdict.savedKB) }}KB
                </template>
                <template v-else>
                  <span class="error-text">{{ item.verdict.problems.join('；') }}</span>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

    <section class="gov-export" data-testid="version-gains-section">
      <h4>新版本收益导出（交班人选取这份结果）</h4>
      <div class="gov-export-bar">
        <label class="gov-field">
          <span>选取版本</span>
          <select v-model="selectedVersion" class="gov-select" data-testid="gains-version-select">
            <option value="" disabled>请选择版本</option>
            <option v-for="v in versionOptions" :key="v.version" :value="v.version">
              {{ v.version }}{{ v.hint }}
            </option>
          </select>
        </label>
        <button
          class="btn primary"
          type="button"
          data-testid="export-version-gains"
          :disabled="!selectedVersion || busy === 'export'"
          @click="onExportGains"
        >
          {{ busy === 'export' ? '正在生成收益文件…' : '导出版本收益' }}
        </button>
        <span v-if="selectedCorrection" class="badge" :class="selectedCorrection.status === '已受理' ? 'badge-ok' : 'badge-pending'" data-testid="selected-correction-status">
          关联更正 {{ selectedCorrection.id }}：{{ selectedCorrection.status }}
        </span>
        <span v-else-if="selectedVersion" class="badge badge-muted">该版本暂无更正记录（仅人工登记口径）</span>
      </div>
      <p class="gov-hint">
        导出文件同时提供 JSON 与 CSV：正式件含实际旧版脚本的 gzip/不压缩响应读数与订正所指原报告；
        更正仍待独立确认时会交付醒目的「待补」文件，待补数字不得当作正常收益。
      </p>
    </section>

    <section class="gov-receipts">
      <h4>已导出的收益文件 / 复查入口（{{ receipts.length }}）</h4>
      <p v-if="!receipts.length" class="gov-empty">还没有导出过版本收益文件。</p>
      <article
        v-for="receipt in receipts"
        :key="receipt.id"
        class="receipt-card"
        :class="receipt.reportStatus === '待补' ? 'receipt-pending' : 'receipt-formal'"
        :data-testid="`gain-receipt-${receipt.id}`"
      >
        <div class="receipt-head">
          <div>
            <strong>{{ receipt.filename }}</strong>
            <span class="receipt-meta">{{ fmtTime(receipt.exportedAt) }} ｜ 版本 {{ receipt.version }}</span>
          </div>
          <span
            class="badge"
            :class="receipt.reportStatus === '正式' ? 'badge-ok' : 'badge-pending'"
            :data-testid="`receipt-status-${receipt.id}`"
          >
            {{ receipt.reportStatus === '正式' ? '正式收益' : '待补（不得计入正常收益）' }}
          </span>
        </div>

        <div class="receipt-report-ref" :data-testid="`receipt-report-ref-${receipt.id}`">
          订正所指原报告：<strong>{{ receipt.reportTitle || '（未关联报告）' }}</strong>
          <span v-if="receipt.reportId">（报告 #{{ receipt.reportId }}）</span>
          ｜ 对应更正：{{ receipt.correctionId ?? '无' }}
        </div>

        <ul class="condition-list">
          <li :data-testid="`receipt-condition-accepted-${receipt.id}`" :data-met="cond(receipt)?.correctionAccepted ? 'true' : 'false'">
            ① 原确认的更正已受理：{{ cond(receipt)?.correctionAccepted ? '是' : '否' }}
          </li>
          <li :data-testid="`receipt-condition-readings-${receipt.id}`" :data-met="cond(receipt)?.oldReadingsComplete ? 'true' : 'false'">
            ② 旧版浏览器读数真实到齐（gzip + 不压缩）：{{ cond(receipt)?.oldReadingsComplete ? '是' : '否' }}
          </li>
          <li :data-testid="`receipt-condition-notdelivered-${receipt.id}`" :data-met="cond(receipt)?.handoverFileDelivered ? 'false' : 'true'">
            ③ 交班人尚未收到文件：{{ cond(receipt)?.handoverFileDelivered ? '否（已交付）' : '是（导出未触发交付）' }}
          </li>
        </ul>

        <div v-if="receipt.reportStatus === '待补'" class="pending-banner" :data-testid="`receipt-pending-banner-${receipt.id}`">
          这是过渡中的待补文件：在对原报告完成实际复查并受理前，文件中的收益为待补状态，不能读成正常收益。
        </div>

        <div v-if="recheckMessages[receipt.id]" class="gov-message" :class="recheckOk[receipt.id] ? 'ok' : 'bad'" :data-testid="`receipt-recheck-result-${receipt.id}`">
          {{ recheckMessages[receipt.id] }}
        </div>

        <div class="receipt-actions">
          <button class="btn" type="button" :data-testid="`receipt-json-${receipt.id}`" @click="downloadJSON(receipt)">下载 JSON</button>
          <button v-if="receipt.csvContent" class="btn" type="button" :data-testid="`receipt-csv-${receipt.id}`" @click="downloadCSV(receipt)">下载 CSV</button>
          <button
            v-if="receipt.correctionId"
            class="btn primary"
            type="button"
            :data-testid="`receipt-recheck-${receipt.id}`"
            :disabled="busy === receipt.id"
            @click="onRecheck(receipt)"
          >
            {{ busy === receipt.id ? '正在真实访问脚本复查…' : `从该文件对应原报告发起实际复查` }}
          </button>
        </div>
      </article>
    </section>

    <details class="gov-details audit-details">
      <summary>工作流审计回查（提交更正 / 受理 / 复查 / 导出 / 交付）</summary>
      <ul class="audit-list" data-testid="gov-audit-list">
        <li v-for="event in auditEvents" :key="event.id" :data-testid="`audit-${event.id}`">
          <span class="audit-time">{{ fmtTime(event.at) }}</span>
          <span class="badge badge-muted">{{ event.kind }}</span>
          {{ event.message }}
        </li>
        <li v-if="!auditEvents.length" class="gov-empty">暂无审计事件。</li>
      </ul>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  listAuditEvents,
  listCorrections,
  listReceipts,
  markReceiptDownloaded,
  subscribeWorkflowChanges,
  type AuditEvent,
  type CorrectionRecord,
  type GainReceipt,
} from '@/data/workflow-store'
import { rowVerdicts, totalVolumeSaved, volumeVersionSummary } from '@/domain/size'
import { downloadVolumeByVersion } from '@/api/local-service'
import { downloadTextFile } from '@/api/download'
import { exportVersionGains, performRecheck } from '@/api/correction-service'
import type { VersionGainsReport } from '@/domain/correction'

const sizeRows = ref<EntryRow[]>([])
const corrections = ref<CorrectionRecord[]>([])
const receipts = ref<GainReceipt[]>([])
const auditEvents = ref<AuditEvent[]>([])
const selectedVersion = ref('')
const busy = ref('')
const message = ref<{ ok: boolean; text: string } | null>(null)
const recheckMessages = ref<Record<string, string>>({})
const recheckOk = ref<Record<string, boolean>>({})
let unsubscribe: (() => void) | null = null

const verdicts = computed(() => rowVerdicts(sizeRows.value))
const invalidItems = computed(() => verdicts.value.filter((item) => !item.verdict.legal))
const legalCount = computed(() => verdicts.value.filter((item) => item.verdict.legal).length)
const totalSaved = computed(() => {
  const value = totalVolumeSaved(sizeRows.value)
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
})

const versionOptions = computed(() => {
  const map = new Map<string, { version: string; hint: string }>()
  for (const item of volumeVersionSummary(sizeRows.value)) {
    map.set(item.version, {
      version: item.version,
      hint: item.invalidCount > 0 ? `（含 ${item.invalidCount} 笔无效登记）` : `（${item.legalCount} 笔合法）`,
    })
  }
  for (const c of corrections.value) {
    if (!map.has(c.version)) {
      map.set(c.version, { version: c.version, hint: `（更正 ${c.id}：${c.status}）` })
    } else {
      const existing = map.get(c.version)!
      existing.hint = `（更正 ${c.status}；${existing.hint.replace(/[（）]/g, '')}）`
    }
  }
  return [...map.values()].sort((a, b) => a.version.localeCompare(b.version, 'zh-Hans-CN', { numeric: true }))
})

const selectedCorrection = computed(() =>
  corrections.value
    .filter((c) => c.version === selectedVersion.value)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null,
)

function cond(receipt: GainReceipt): VersionGainsReport['conditions'] | null {
  return (receipt.report as VersionGainsReport | null)?.conditions ?? null
}

function formatSaved(kb: number | null): string {
  if (kb === null) return '—'
  return Number.isInteger(kb) ? String(kb) : kb.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

function fmtTime(iso: string): string {
  if (!iso) return ''
  return iso.replace('T', ' ').slice(0, 19)
}

function refresh(): void {
  sizeRows.value = listRows('size')
  corrections.value = listCorrections()
  receipts.value = listReceipts()
  auditEvents.value = listAuditEvents().slice(0, 30)
  if (!selectedVersion.value) {
    const withInvalid = volumeVersionSummary(sizeRows.value).find((item) => item.invalidCount > 0)
    const latestCorrectionVersion = corrections.value[0]?.version
    selectedVersion.value = withInvalid?.version ?? latestCorrectionVersion ?? versionOptions.value[0]?.version ?? ''
  }
}

function onEntriesChanged(event: Event): void {
  const detail = (event as CustomEvent<{ key?: string }>).detail
  if (!detail?.key || detail.key === 'size') refresh()
}

function onExportSummaryCSV(): void {
  try {
    downloadVolumeByVersion()
    message.value = { ok: true, text: '已导出 volume-by-version.csv：版本汇总使用严格解析规则，1.2.3KB 笔在“无效原值与原因”列保留原值且未计入数字。' }
  } catch (error) {
    message.value = { ok: false, text: error instanceof Error ? error.message : '版本汇总 CSV 导出失败' }
  }
}

function onExportGains(): void {
  if (!selectedVersion.value) return
  busy.value = 'export'
  message.value = null
  try {
    const result = exportVersionGains(selectedVersion.value, selectedCorrection.value?.id ?? null)
    message.value = {
      ok: result.report.reportStatus === '正式',
      text:
        result.report.reportStatus === '正式'
          ? `已导出 ${result.jsonFilename} 与 ${result.csvFilename}：正式收益含旧版实测读数与原报告引用，三条件快照 ${result.report.conditions.acceptedAtExport ? '成立' : '未齐'}。`
          : `已交付待补文件 ${result.jsonFilename}：复查通过前不得作为正常收益；可在下方回执上发起实际复查。`,
    }
    refresh()
  } catch (error) {
    message.value = { ok: false, text: error instanceof Error ? error.message : '版本收益导出失败' }
  } finally {
    busy.value = ''
  }
}

function downloadJSON(receipt: GainReceipt): void {
  downloadTextFile(receipt.filename, receipt.content, 'application/json;charset=utf-8')
  markReceiptDownloaded(receipt.id)
  refresh()
}

function downloadCSV(receipt: GainReceipt): void {
  if (receipt.csvContent && receipt.csvFilename) {
    downloadTextFile(receipt.csvFilename, receipt.csvContent, 'text/csv;charset=utf-8')
  }
}

async function onRecheck(receipt: GainReceipt): Promise<void> {
  if (!receipt.correctionId) return
  busy.value = receipt.id
  recheckMessages.value[receipt.id] = '正在用同一真实脚本执行 gzip 与不压缩两次访问…'
  recheckOk.value[receipt.id] = false
  try {
    const outcome = await performRecheck(receipt.correctionId, receipt.id)
    recheckMessages.value[receipt.id] = outcome.recheck.message
    recheckOk.value[receipt.id] = outcome.passed
    refresh()
    if (outcome.passed) {
      message.value = { ok: true, text: `复查通过，更正 ${outcome.correction.id} 已受理。请重新点“导出版本收益”取得正式文件。` }
    } else {
      message.value = { ok: false, text: '复查未通过：已阻止另一版本同名脚本顶替旧版实测。' }
    }
  } catch (error) {
    recheckMessages.value[receipt.id] = error instanceof Error ? error.message : '复查失败'
    recheckOk.value[receipt.id] = false
  } finally {
    busy.value = ''
  }
}

onMounted(() => {
  refresh()
  unsubscribe = subscribeWorkflowChanges(refresh)
  window.addEventListener('chunk-station:entries-changed', onEntriesChanged)
})

onUnmounted(() => {
  unsubscribe?.()
  window.removeEventListener('chunk-station:entries-changed', onEntriesChanged)
})
</script>
