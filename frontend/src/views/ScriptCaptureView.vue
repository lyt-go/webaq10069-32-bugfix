<template>
  <section class="page capture-page" data-testid="script-capture-page">
    <header class="page-head">
      <div>
        <h2>旧版脚本响应捕获（另一标签）</h2>
        <p class="page-desc">
          对同一真实脚本执行 gzip 与不压缩两次访问，记录浏览器实际收到的字节与 SHA-256 指纹。
          捕获结果写入本地工作流，供「版本对比 → 原确认点更正」绑定；同一路径之后被新版替换也不影响这份旧版证据。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/compare2">前往版本对比更正</RouterLink>
        <RouterLink class="btn primary" to="/size">前往体积统计导出收益</RouterLink>
      </div>
    </header>

    <div class="capture-form card-like">
      <label class="create-field">
        <span>脚本地址</span>
        <input v-model="url" data-testid="capture-url" placeholder="http://127.0.0.1:8787/runtime/app.js" />
      </label>
      <label class="create-field">
        <span>发布版本</span>
        <input v-model="version" data-testid="capture-version-input" placeholder="1.2.3" />
      </label>
      <label class="create-field">
        <span>旧版固定地址（可选）</span>
        <input v-model="immutableUrl" data-testid="capture-immutable-url" placeholder="/runtime/versions/1.2.3/app.js" />
      </label>
      <button class="btn primary" type="button" data-testid="capture-run" :disabled="running" @click="run">
        {{ running ? '正在执行 gzip / 不压缩两次访问…' : '执行两次访问并捕获' }}
      </button>
      <p v-if="error" class="error-text" data-testid="capture-error">{{ error }}</p>
    </div>

    <div v-if="result" class="capture-result" :data-testid="`capture-result-${result.id}`" :data-real="result.real ? 'true' : 'false'">
      <h3>捕获完成：<span class="badge" :class="result.real ? 'badge-ok' : 'badge-bad'">{{ result.real ? '真实到齐 · 指纹一致' : '证据不完整' }}</span></h3>
      <ul class="evidence-lines">
        <li v-for="(line, idx) in lines" :key="idx">{{ line }}</li>
      </ul>
      <p class="gov-hint">该捕获已保存（来源 capture-tab）。回到主标签的版本对比更正表单，在“选用另一标签已捕获的实测”中选择它即可提交更正。</p>
    </div>

    <details class="gov-details" open>
      <summary>已捕获实测（{{ measurements.length }}）</summary>
      <table class="data-table">
        <thead>
          <tr><th>时间</th><th>版本</th><th>路径</th><th>gzip 实收</th><th>不压缩</th><th>指纹一致</th><th>来源</th></tr>
        </thead>
        <tbody>
          <tr v-for="m in measurements" :key="m.id" :data-testid="`capture-table-row-${m.id}`">
            <td>{{ fmtTime(m.capturedAt) }}</td>
            <td>{{ m.version }}</td>
            <td><code>{{ m.scriptPath }}</code></td>
            <td>{{ m.gzip?.ok ? `${m.gzip.wireBytes} B` : '—' }}</td>
            <td>{{ m.plain?.ok ? `${m.plain.decodedBytes} B` : '—' }}</td>
            <td>{{ m.fingerprintMatch ? '是' : '否' }}</td>
            <td>{{ m.channel }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listMeasurements, saveMeasurement, subscribeWorkflowChanges, type ScriptMeasurement } from '@/data/workflow-store'
import { measureScript, measurementEvidenceLines } from '@/api/script-measure'

const route = useRoute()
const url = ref(String(route.query.url ?? '/runtime/app.js'))
const version = ref(String(route.query.version ?? '1.2.3'))
const immutableUrl = ref(String(route.query.immutable ?? ''))
const running = ref(false)
const error = ref('')
const result = ref<ScriptMeasurement | null>(null)
const measurements = ref<ScriptMeasurement[]>([])
const lines = computed(() => (result.value ? measurementEvidenceLines(result.value) : []))

function fmtTime(iso: string): string {
  return iso ? iso.replace('T', ' ').slice(0, 19) : ''
}

function refresh(): void {
  measurements.value = listMeasurements()
}

async function run(): Promise<void> {
  error.value = ''
  if (!url.value.trim() || !version.value.trim()) {
    error.value = '请填写脚本地址与发布版本。'
    return
  }
  running.value = true
  try {
    const measurement = await measureScript({
      url: url.value,
      version: version.value,
      immutableUrl: immutableUrl.value || undefined,
      channel: 'capture-tab',
    })
    result.value = saveMeasurement(measurement)
    refresh()
    if (!measurement.real) {
      error.value = '两次访问读数不完整或指纹不一致，请检查地址与服务器编码支持。'
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '捕获失败'
  } finally {
    running.value = false
  }
}

onMounted(() => {
  refresh()
  subscribeWorkflowChanges(refresh)
  // 带参数从“另一标签”入口打开时自动执行一次捕获。
  if (route.query.url) {
    void run()
  }
})
</script>

<style scoped>
.capture-form { display: grid; grid-template-columns: 1fr 1fr 1fr auto; gap: 12px; align-items: end; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin: 16px 0; }
.capture-form .create-field { margin-bottom: 0; }
.capture-result { background: #fff; border: 1px solid var(--border); border-left: 4px solid #1f6feb; border-radius: 10px; padding: 16px; margin: 16px 0; }
.evidence-lines { margin: 8px 0; padding-left: 18px; font-size: 13px; line-height: 1.8; word-break: break-all; }
@media (max-width: 900px) { .capture-form { grid-template-columns: 1fr; } }
</style>
