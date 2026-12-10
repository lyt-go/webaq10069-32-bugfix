<template>
  <section class="gov-panel correction-panel" data-testid="compare-correction-panel">
    <header class="gov-head">
      <div>
        <h3>原确认点更正 · 旧版真实脚本实测验收</h3>
        <p class="gov-rule">
          已交给值班人的版本对比一旦发现错读，经办人<strong>从原确认点更正</strong>：
          系统快照原确认曾采用的人工输入与原值（不覆盖、可回查），绑定旧版发布真实脚本的
          <strong>gzip 与不压缩两次浏览器访问读数</strong>，并关联订正所指原报告后实际提交更正。
        </p>
      </div>
    </header>

    <div v-if="topMessage" class="gov-message" :class="topMessage.ok ? 'ok' : 'bad'" data-testid="correction-top-message">
      {{ topMessage.text }}
    </div>

    <details class="gov-details" open>
      <summary>已发出原确认的人工输入回查（{{ confirmedRows.length }} 份已确认版本对比）</summary>
      <div class="table-scroll">
        <table class="data-table gov-table">
          <thead>
            <tr>
              <th>原确认编号</th>
              <th>版本对（旧版申请）</th>
              <th>原确认采用的体积差异原值</th>
              <th>曾采用的尺寸人工输入（原值）</th>
              <th>负责人 / 状态</th>
              <th>更正</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in confirmedRows"
              :key="String(row.id)"
              :data-testid="`original-confirmation-row-${row.id}`"
            >
              <td>{{ row['登记编号'] ?? `COMP-${String(row.id).padStart(4, '0')}` }}</td>
              <td>{{ row['基准版本'] }} → {{ row['对比版本'] }}</td>
              <td><code class="raw-value" :data-testid="`original-delta-${row.id}`">{{ row['体积差异'] ?? '—' }}</code></td>
              <td>
                <template v-if="adoptedInputs(row).length">
                  <div v-for="(input, idx) in adoptedInputs(row)" :key="idx" class="adopted-input">
                    <code>{{ input.分片编号 }}</code>：压缩前 <code class="raw-value">{{ input.压缩前 }}</code>
                    ／压缩后 <code class="raw-value">{{ input.压缩后 }}</code>
                    <span class="badge" :class="input.parseNote.includes('非法') ? 'badge-bad' : 'badge-ok'">
                      {{ input.parseNote.includes('非法') ? '该人工值非法' : '解析合法' }}
                    </span>
                  </div>
                </template>
                <span v-else class="gov-empty">未关联体积登记</span>
              </td>
              <td>{{ row['负责人'] }} ／ {{ row.status }}</td>
              <td>
                <button class="btn primary" type="button" :data-testid="`correction-start-${row.id}`" @click="openCorrection(row)">
                  从原确认点更正
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

    <section class="correction-list">
      <h4>更正记录（{{ corrections.length }}）</h4>
      <p v-if="!corrections.length" class="gov-empty">尚未提交更正。</p>
      <article
        v-for="c in corrections"
        :key="c.id"
        class="correction-card"
        :class="c.status === '已受理' ? 'card-accepted' : 'card-pending'"
        :data-testid="`correction-card-${c.id}`"
      >
        <div class="correction-card-head">
          <strong :data-testid="`correction-id-${c.id}`">{{ c.id }}</strong>
          <span class="badge" :class="c.status === '已受理' ? 'badge-ok' : 'badge-pending'" :data-testid="`correction-status-${c.id}`">
            {{ c.status }}{{ c.acceptanceMethod === 'submit-ready' ? '（提交即受理）' : c.acceptanceMethod === 'recheck' ? '（复查受理）' : '' }}
          </span>
          <span class="receipt-meta">经办人 {{ c.handler }} ｜ {{ fmtTime(c.createdAt) }} ｜ 版本 {{ c.version }}</span>
          <span class="badge" :class="c.delivery.state === '已发送' ? 'badge-warn' : 'badge-muted'" :data-testid="`correction-delivery-${c.id}`">
            值班人收文：{{ c.delivery.state }}<template v-if="c.delivery.deliveredAt">（{{ fmtTime(c.delivery.deliveredAt) }}）</template>
          </span>
        </div>

        <dl class="correction-grid">
          <div>
            <dt>原确认点</dt>
            <dd>
              <span :data-testid="`correction-original-${c.id}`">
                {{ c.original.登记编号 }}（#{{ c.compareRowId }}，{{ c.original.status }}）
                ：{{ c.original.基准版本 }} → {{ c.original.对比版本 }}，
                体积差异原值 <code class="raw-value">{{ c.original.体积差异 }}</code>
              </span>
            </dd>
          </div>
          <div>
            <dt>保持的旧版申请与原值</dt>
            <dd>
              {{ c.keptOriginalApplication.基准版本 }} → {{ c.keptOriginalApplication.对比版本 }}，
              差异 <code class="raw-value">{{ c.keptOriginalApplication.体积差异 }}</code>；
              尺寸人工输入 压缩前 <code class="raw-value">{{ c.keptOriginalApplication.sizeBefore || '—' }}</code>
              ／压缩后 <code class="raw-value">{{ c.keptOriginalApplication.sizeAfter || '—' }}</code>
            </dd>
          </div>
          <div>
            <dt>订正所指原报告</dt>
            <dd :data-testid="`correction-report-${c.id}`">
              <strong>{{ c.reportTitle || '（未选择原报告）' }}</strong>
              <span v-if="c.reportId">（报告 #{{ c.reportId }}）</span>
            </dd>
          </div>
          <div>
            <dt>更正说明</dt>
            <dd>{{ c.correctionNote || '—' }}</dd>
          </div>
        </dl>

        <div v-if="c.measurement" class="measurement-evidence" :data-testid="`correction-measurement-${c.id}`" :data-real="c.measurement.real ? 'true' : 'false'">
          <h5>旧版真实脚本浏览器实测（来源：浏览器实际收到的同发布响应）</h5>
          <ul>
            <li v-for="(line, idx) in evidenceLines(c.measurement)" :key="idx">{{ line }}</li>
          </ul>
        </div>
        <div v-else class="measurement-evidence measurement-missing">
          <h5>旧版真实脚本浏览器实测</h5>
          <p class="error-text">尚未绑定实测响应 —— 该更正只能处于「待补」，导出的收益文件也是待补件。</p>
        </div>

        <ul class="condition-list">
          <li :data-testid="`correction-cond-accepted-${c.id}`" :data-met="c.status === '已受理' ? 'true' : 'false'">
            原确认的更正已受理：{{ c.status === '已受理' ? '是' : '否' }}
          </li>
          <li :data-testid="`correction-cond-readings-${c.id}`" :data-met="c.measurement?.real ? 'true' : 'false'">
            旧版浏览器读数真实到齐：{{ c.measurement?.real ? '是（gzip + 不压缩、指纹一致）' : '否' }}
          </li>
          <li :data-testid="`correction-cond-notdelivered-${c.id}`" :data-met="c.delivery.state === '未发送' ? 'true' : 'false'">
            交班人尚未收到文件：{{ c.delivery.state === '未发送' ? '是' : '否（已显式交付）' }}
          </li>
        </ul>

        <div v-if="actionMessages[c.id]" class="gov-message" :class="actionOk[c.id] ? 'ok' : 'bad'" :data-testid="`correction-action-result-${c.id}`">
          {{ actionMessages[c.id] }}
        </div>

        <div class="receipt-actions">
          <button class="btn primary" type="button" :data-testid="`correction-recheck-${c.id}`" :disabled="busyId === c.id" @click="onRecheck(c)">
            {{ busyId === c.id ? '两次访问复查中…' : '用同一真实脚本 gzip/不压缩发起完整复查' }}
          </button>
          <button class="btn" type="button" :data-testid="`correction-export-${c.id}`" @click="onExport(c)">导出该版本收益</button>
          <button class="btn ghost" type="button" :data-testid="`correction-deliver-${c.id}`" :disabled="c.delivery.state === '已发送'" @click="onDeliver(c)">
            显式交付值班人
          </button>
        </div>

        <details v-if="c.rechecks.length" class="recheck-history">
          <summary>复查记录（{{ c.rechecks.length }}）</summary>
          <ol>
            <li v-for="r in c.rechecks" :key="r.id" :data-testid="`recheck-${r.id}`">
              <span :class="r.passed ? 'badge badge-ok' : 'badge badge-bad'">{{ r.passed ? '通过' : '未通过' }}</span>
              {{ fmtTime(r.at) }}：{{ r.message }}
            </li>
          </ol>
        </details>
      </article>
    </section>

    <div v-if="showModal" class="modal-backdrop" data-testid="correction-modal">
      <form class="modal correction-modal-box" @submit.prevent="submitCorrectionForm">
        <h3>从原确认点提交更正</h3>

        <label class="create-field">
          <span>原确认（已交给值班人的版本对比）</span>
          <select v-model="form.compareRowId" class="gov-select" data-testid="correction-compare-select" @change="onCompareChange">
            <option v-for="row in confirmedRows" :key="String(row.id)" :value="Number(row.id)">
              {{ row['登记编号'] ?? `COMP-${String(row.id).padStart(4, '0')}` }} ｜ {{ row['基准版本'] }}→{{ row['对比版本'] }} ｜ 差异 {{ row['体积差异'] }}
            </option>
          </select>
        </label>

        <div class="snapshot-box" data-testid="correction-original-snapshot">
          <h4>原确认点快照（原值保留，不随更正改写）</h4>
          <p v-if="selectedCompare">
            编号 <strong>{{ selectedCompare['登记编号'] }}</strong>；
            版本申请 <strong>{{ selectedCompare['基准版本'] }} → {{ selectedCompare['对比版本'] }}</strong>；
            原体积差异 <code class="raw-value">{{ selectedCompare['体积差异'] }}</code>；
            负责人 {{ selectedCompare['负责人'] }}；状态 {{ selectedCompare.status }}。
          </p>
          <p v-for="(input, idx) in snapshotInputs" :key="idx">
            关联人工尺寸登记 {{ input.分片编号 }}：压缩前 <code class="raw-value">{{ input.压缩前 }}</code>、
            压缩后 <code class="raw-value">{{ input.压缩后 }}</code>（{{ input.parseNote }}）
          </p>
        </div>

        <label class="create-field">
          <span>关联的体积统计登记（含错读那笔，保持原值）</span>
          <select v-model="form.sizeRowId" class="gov-select" data-testid="correction-size-select">
            <option :value="null">不关联具体尺寸登记</option>
            <option v-for="row in sizeRows" :key="String(row.id)" :value="Number(row.id)">
              #{{ row.id }} {{ row['分片编号'] }} ｜ 版本 {{ row['生效版本'] }} ｜ {{ row['压缩前'] }} / {{ row['压缩后'] }}
              {{ verdictOf(row).legal ? '｜合法' : '｜非法' }}
            </option>
          </select>
        </label>

        <label class="create-field">
          <span>订正所指原报告（拆包报告）</span>
          <select v-model="form.reportId" class="gov-select" data-testid="correction-report-select">
            <option :value="null">不关联报告</option>
            <option v-for="row in reportRows" :key="String(row.id)" :value="Number(row.id)">
              #{{ row.id }} {{ row['报告标题'] }}（分析版本 {{ row['分析版本'] }}）
            </option>
          </select>
        </label>

        <label class="create-field">
          <span>经办人</span>
          <input v-model="form.handler" data-testid="correction-handler" placeholder="经办人姓名" />
        </label>

        <fieldset class="measure-fieldset">
          <legend>旧版真实脚本实测（同一脚本 gzip 与不压缩两次访问）</legend>
          <label class="create-field">
            <span>脚本同路径地址（该路径后来可能被新版同名脚本替换）</span>
            <input v-model="form.url" data-testid="correction-url" placeholder="/runtime/app.js 或 http://127.0.0.1:8787/runtime/app.js" />
          </label>
          <label class="create-field">
            <span>旧版不可变固定地址（可选，用于同路径被替换后的复查核验）</span>
            <input v-model="form.immutableUrl" data-testid="correction-immutable-url" placeholder="/runtime/versions/1.2.3/app.js" />
          </label>
          <label class="create-field">
            <span>该响应所属发布版本</span>
            <input v-model="form.version" data-testid="correction-version" placeholder="例如 1.2.3" />
          </label>
          <div class="measure-actions">
            <button class="btn" type="button" data-testid="measurement-run" :disabled="measuring" @click="runMeasurement">
              {{ measuring ? '正在两次访问真实脚本…' : '立即实测（gzip + 不压缩）' }}
            </button>
            <label class="pick-measurement">
              <span>或选用另一标签已捕获的实测：</span>
              <select v-model="pickedMeasurementId" class="gov-select" data-testid="measurement-select" @change="onPickMeasurement">
                <option value="">— 不选用 —</option>
                <option v-for="m in measurements" :key="m.id" :value="m.id">
                  {{ fmtTime(m.capturedAt) }} ｜ {{ m.version }} {{ m.scriptPath }} ｜ {{ m.real ? '真实到齐' : '证据不全' }}（{{ m.channel }}）
                </option>
              </select>
            </label>
          </div>
          <div v-if="measureError" class="gov-message bad" data-testid="measurement-error">{{ measureError }}</div>
          <div v-if="currentMeasurement" class="measurement-evidence" data-testid="measurement-result" :data-real="currentMeasurement.real ? 'true' : 'false'">
            <h5>实测读数（将随更正冻结）</h5>
            <ul>
              <li v-for="(line, idx) in evidenceLines(currentMeasurement)" :key="idx">{{ line }}</li>
            </ul>
          </div>
        </fieldset>

        <label class="create-field">
          <span>更正说明（错读来源与订正依据）</span>
          <textarea v-model="form.note" rows="3" data-testid="correction-note" placeholder="例如：原确认把 1.2.3KB 经宽松解析错读为 1.2KB；现按旧版真实脚本 gzip/不压缩实测与原报告提交更正。"></textarea>
        </label>

        <div class="modal-error" v-if="formError" data-testid="correction-form-error">{{ formError }}</div>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="correction-cancel" @click="closeCorrection">取消</button>
          <button class="btn primary" type="submit" data-testid="correction-submit" :disabled="submitting">
            {{ submitting ? '正在提交更正…' : '保持旧版申请与原值，实际提交更正' }}
          </button>
        </div>
      </form>
    </div>

    <ScriptCaptureHint />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  listCorrections,
  listMeasurements,
  saveMeasurement,
  subscribeWorkflowChanges,
  type CorrectionRecord,
  type ScriptMeasurement,
} from '@/data/workflow-store'
import { evaluateSizeRow } from '@/domain/size-format'
import { buildOriginalSnapshot, type AdoptedSizeInput } from '@/domain/correction'
import { measureScript, measurementEvidenceLines } from '@/api/script-measure'
import { exportVersionGains, deliverCorrection, performRecheck, submitCorrection } from '@/api/correction-service'
import ScriptCaptureHint from './ScriptCaptureHint.vue'

const HANDLER_KEY = 'chunk-station:handler-name'

const compareRows = ref<EntryRow[]>([])
const sizeRows = ref<EntryRow[]>([])
const reportRows = ref<EntryRow[]>([])
const corrections = ref<CorrectionRecord[]>([])
const measurements = ref<ScriptMeasurement[]>([])

const showModal = ref(false)
const submitting = ref(false)
const measuring = ref(false)
const formError = ref('')
const measureError = ref('')
const topMessage = ref<{ ok: boolean; text: string } | null>(null)
const busyId = ref('')
const actionMessages = ref<Record<string, string>>({})
const actionOk = ref<Record<string, boolean>>({})
const pickedMeasurementId = ref('')
const currentMeasurement = ref<ScriptMeasurement | null>(null)
let unsubscribe: (() => void) | null = null

const form = reactive({
  compareRowId: null as number | null,
  sizeRowId: null as number | null,
  reportId: null as number | null,
  handler: localStorage.getItem(HANDLER_KEY) ?? '经办人',
  url: '/runtime/app.js',
  immutableUrl: '',
  version: '',
  note: '',
})

const confirmedRows = computed(() => compareRows.value.filter((r) => r.status === '已确认'))
const selectedCompare = computed(() => compareRows.value.find((r) => Number(r.id) === form.compareRowId) ?? null)
const selectedSizeRow = computed(() => sizeRows.value.find((r) => Number(r.id) === form.sizeRowId) ?? null)
const snapshotInputs = computed<AdoptedSizeInput[]>(() => {
  if (!selectedCompare.value) return []
  return buildOriginalSnapshot(selectedCompare.value, sizeRows.value, form.sizeRowId).adoptedSizeInputs
})

function verdictOf(row: EntryRow) {
  return evaluateSizeRow(row)
}

function adoptedInputs(row: EntryRow): AdoptedSizeInput[] {
  return buildOriginalSnapshot(row, sizeRows.value).adoptedSizeInputs
}

function evidenceLines(m: ScriptMeasurement): string[] {
  return measurementEvidenceLines(m)
}

function fmtTime(iso: string): string {
  if (!iso) return ''
  return iso.replace('T', ' ').slice(0, 19)
}

function refresh(): void {
  compareRows.value = listRows('compare2')
  sizeRows.value = listRows('size')
  reportRows.value = listRows('report2')
  corrections.value = listCorrections()
  measurements.value = listMeasurements()
}

function onEntriesChanged(event: Event): void {
  const detail = (event as CustomEvent<{ key?: string }>).detail
  if (!detail?.key || ['compare2', 'size', 'report2'].includes(detail.key)) refresh()
}

function openCorrection(row: EntryRow): void {
  formError.value = ''
  measureError.value = ''
  topMessage.value = null
  form.compareRowId = Number(row.id)
  const version = String(row['对比版本'] ?? '')
  form.version = version
  form.url = '/runtime/app.js'
  form.immutableUrl = `/runtime/versions/${version}/app.js`
  form.note = ''
  // 自动关联同版本的尺寸登记；优先非法那笔（错读源头）。
  const sameVersion = sizeRows.value.filter((r) => String(r['生效版本'] ?? '') === version)
  const invalidOne = sameVersion.find((r) => !evaluateSizeRow(r).legal)
  form.sizeRowId = invalidOne ? Number(invalidOne.id) : sameVersion[0] ? Number(sameVersion[0].id) : null
  const report = reportRows.value.find((r) => String(r['分析版本'] ?? '') === version)
  form.reportId = report ? Number(report.id) : null
  pickedMeasurementId.value = ''
  currentMeasurement.value = null
  showModal.value = true
}

function closeCorrection(): void {
  showModal.value = false
}

function onCompareChange(): void {
  const row = selectedCompare.value
  if (!row) return
  const version = String(row['对比版本'] ?? '')
  form.version = version
  form.immutableUrl = `/runtime/versions/${version}/app.js`
  const sameVersion = sizeRows.value.filter((r) => String(r['生效版本'] ?? '') === version)
  const invalidOne = sameVersion.find((r) => !evaluateSizeRow(r).legal)
  form.sizeRowId = invalidOne ? Number(invalidOne.id) : sameVersion[0] ? Number(sameVersion[0].id) : null
  const report = reportRows.value.find((r) => String(r['分析版本'] ?? '') === version)
  form.reportId = report ? Number(report.id) : null
}

async function runMeasurement(): Promise<void> {
  measureError.value = ''
  if (!form.url.trim() || !form.version.trim()) {
    measureError.value = '请先填写脚本地址与所属发布版本。'
    return
  }
  measuring.value = true
  try {
    const measurement = await measureScript({
      url: form.url,
      version: form.version,
      immutableUrl: form.immutableUrl || undefined,
      channel: 'in-app',
    })
    const saved = saveMeasurement(measurement)
    currentMeasurement.value = saved
    pickedMeasurementId.value = saved.id
    refresh()
    if (!saved.real) {
      measureError.value = '两次访问未取得完整一致的真实读数（请确认脚本地址可访问且 gzip/不压缩内容为同一脚本）。'
    }
  } catch (error) {
    measureError.value = error instanceof Error ? error.message : '实测失败'
  } finally {
    measuring.value = false
  }
}

function onPickMeasurement(): void {
  if (!pickedMeasurementId.value) {
    currentMeasurement.value = null
    return
  }
  currentMeasurement.value = measurements.value.find((m) => m.id === pickedMeasurementId.value) ?? null
}

async function submitCorrectionForm(): Promise<void> {
  formError.value = ''
  if (!selectedCompare.value) {
    formError.value = '请选择要更正的原确认记录。'
    return
  }
  if (!form.handler.trim()) {
    formError.value = '请填写经办人。'
    return
  }
  submitting.value = true
  try {
    localStorage.setItem(HANDLER_KEY, form.handler.trim())
    // 下拉选择的已捕获实测优先；若刚跑完实测 currentMeasurement 已保存。
    let measurement = currentMeasurement.value
    if (pickedMeasurementId.value) {
      measurement = measurements.value.find((m) => m.id === pickedMeasurementId.value) ?? measurement
    }
    const record = submitCorrection({
      handler: form.handler,
      compareRow: selectedCompare.value,
      sizeRows: sizeRows.value,
      reportRow: reportRows.value.find((r) => Number(r.id) === form.reportId) ?? null,
      sizeRowId: form.sizeRowId,
      note: form.note,
      measurement,
      scriptTarget: {
        url: form.url.trim(),
        version: form.version.trim(),
        immutableUrl: form.immutableUrl.trim() || undefined,
      },
    })
    showModal.value = false
    refresh()
    topMessage.value = {
      ok: record.status === '已受理',
      text:
        record.status === '已受理'
          ? `更正 ${record.id} 已受理（提交时一并确定对外可用）：原确认 ${record.original.登记编号} 的更正已受理，旧版申请与原值已保留，旧版脚本两次实测读数已冻结。`
          : `更正 ${record.id} 已实际提交，状态「待补」：可到体积统计导出该版本收益并从待补文件发起实际复查。`,
    }
  } catch (error) {
    formError.value = error instanceof Error ? error.message : '更正提交失败'
  } finally {
    submitting.value = false
  }
}

async function onRecheck(c: CorrectionRecord): Promise<void> {
  busyId.value = c.id
  actionMessages.value[c.id] = '正在对同一真实脚本执行 gzip 与不压缩两次访问复查…'
  actionOk.value[c.id] = false
  try {
    const outcome = await performRecheck(c.id)
    actionMessages.value[c.id] = outcome.recheck.message
    actionOk.value[c.id] = outcome.passed
    refresh()
  } catch (error) {
    actionMessages.value[c.id] = error instanceof Error ? error.message : '复查失败'
    actionOk.value[c.id] = false
  } finally {
    busyId.value = ''
  }
}

function onExport(c: CorrectionRecord): void {
  try {
    const result = exportVersionGains(c.version, c.id)
    actionMessages.value[c.id] = `已导出 ${result.jsonFilename}（${result.report.reportStatus}）；请到「体积统计」页面的收益回执查看并发起复查。`
    actionOk.value[c.id] = result.report.reportStatus === '正式'
    refresh()
  } catch (error) {
    actionMessages.value[c.id] = error instanceof Error ? error.message : '导出失败'
    actionOk.value[c.id] = false
  }
}

function onDeliver(c: CorrectionRecord): void {
  try {
    const updated = deliverCorrection(c.id, '值班人')
    actionMessages.value[c.id] = `已显式将更正 ${c.id} 的收益文件交付给${updated.delivery.recipient}（${fmtTime(updated.delivery.deliveredAt ?? '')}）。`
    actionOk.value[c.id] = true
    refresh()
  } catch (error) {
    actionMessages.value[c.id] = error instanceof Error ? error.message : '交付失败'
    actionOk.value[c.id] = false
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
