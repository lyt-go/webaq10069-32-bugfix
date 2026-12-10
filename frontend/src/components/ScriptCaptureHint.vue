<template>
  <details class="gov-details capture-hint" data-testid="script-capture-hint">
    <summary>另一标签捕获旧版真实脚本响应（同路径后来被替换也不怕）</summary>
    <div class="capture-hint-body">
      <p class="gov-hint">
        若另一个标签已经访问过旧版真实脚本并取得响应，可在该标签打开专用捕获页执行
        gzip / 不压缩两次访问，读数与指纹会写入本地工作流并实时出现在上方更正表单的
        “选用另一标签已捕获的实测”下拉中；即使同一路径之后被新版同名脚本替换，
        更正仍绑定捕获到的旧版指纹，不会被顶替。
      </p>
      <div class="capture-launch">
        <label class="create-field">
          <span>旧版脚本地址</span>
          <input v-model="url" data-testid="capture-hint-url" placeholder="/runtime/app.js" />
        </label>
        <label class="create-field">
          <span>发布版本</span>
          <input v-model="version" data-testid="capture-hint-version" placeholder="1.2.3" />
        </label>
        <button class="btn primary" type="button" data-testid="capture-hint-open" @click="openCaptureTab">
          在另一标签打开捕获页
        </button>
        <RouterLink class="btn" to="/script-capture">或直接进入捕获页</RouterLink>
      </div>
      <ul class="capture-recent" data-testid="capture-recent-list">
        <li v-for="m in measurements.slice(0, 5)" :key="m.id" :data-testid="`capture-recent-${m.id}`">
          {{ fmtTime(m.capturedAt) }} ｜ {{ m.version }} {{ m.scriptPath }} ｜
          <span :class="m.real ? 'badge badge-ok' : 'badge badge-bad'">{{ m.real ? '真实到齐' : '证据不全' }}</span>
          ｜ 来源 {{ m.channel }}
        </li>
        <li v-if="!measurements.length" class="gov-empty">暂无捕获记录。</li>
      </ul>
    </div>
  </details>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { listMeasurements, subscribeWorkflowChanges, type ScriptMeasurement } from '@/data/workflow-store'

const url = ref('/runtime/app.js')
const version = ref('1.2.3')
const measurements = ref<ScriptMeasurement[]>([])
let unsubscribe: (() => void) | null = null

function fmtTime(iso: string): string {
  return iso ? iso.replace('T', ' ').slice(0, 19) : ''
}

function refresh(): void {
  measurements.value = listMeasurements()
}

function openCaptureTab(): void {
  const params = new URLSearchParams({ url: url.value.trim(), version: version.value.trim() })
  window.open(`/script-capture?${params.toString()}`, '_blank', 'noopener')
}

onMounted(() => {
  refresh()
  unsubscribe = subscribeWorkflowChanges(refresh)
})
onUnmounted(() => unsubscribe?.())
</script>
