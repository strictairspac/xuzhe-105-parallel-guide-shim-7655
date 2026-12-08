<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { controls } from '../domain/controls'
import { useWorkspace, workspace } from '../store'
import { evaluateReadings, type SheetEvaluation } from '../core/trace'
import type { Handoff, Snapshot } from '../core/types'
import ReadingTrace from '../components/ReadingTrace.vue'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selectedRunId = ref(app.state.runs[0]?.id ?? '')
const note = ref('')
const error = ref('')

const runs = computed<Snapshot[]>(() => app.state.runs)
const selectedRun = computed<Snapshot | undefined>(() =>
  runs.value.find(run => run.id === selectedRunId.value) ?? runs.value[0],
)
const cert = computed<Handoff | undefined>(() =>
  selectedRun.value ? app.state.handoffs.find(item => item.runId === selectedRun.value?.id) : undefined,
)
/** 选中单的有效性：已签发看凭证快照，待签发看演算快照（两者读数一致） */
const evaluation = computed(() =>
  selectedRun.value ? evaluateReadings(cert.value?.readings ?? selectedRun.value.readings, app.state.items) : undefined,
)
/** 同一试配依据是否已存在有效凭证（防止重新运行后重复签发） */
const duplicateCert = computed<Handoff | undefined>(() => {
  if (!selectedRun.value || cert.value) return undefined
  return app.state.handoffs.find(item => item.basisHash === selectedRun.value?.basisHash)
})

const validCertCount = computed(() =>
  app.state.handoffs.filter(item => evaluateReadings(item.readings, app.state.items).status === 'valid').length,
)
const staleCertCount = computed(() => app.state.handoffs.length - validCertCount.value)
const unsignedCount = computed(() => runs.value.filter(run => !app.state.handoffs.some(item => item.runId === run.id)).length)

const isReviewer = computed(() => app.state.role === 'reviewer')
const isReader = computed(() => app.state.role === 'reader')
const signBlocked = computed(() =>
  !selectedRun.value ||
  !isReviewer.value ||
  evaluation.value?.status === 'stale' ||
  Boolean(duplicateCert.value),
)
const rerunTo = computed(() => ({ path: '/workbench', query: { rerun: selectedRun.value?.id ?? '' } }))

type RowInfo = {
  cert?: Handoff
  ev: SheetEvaluation
  tone: 'good' | 'warn' | 'neutral'
  label: string
  stale: boolean
}

function rowInfo(run: Snapshot): RowInfo {
  const linked = app.state.handoffs.find(item => item.runId === run.id)
  const ev = evaluateReadings(linked?.readings ?? run.readings, app.state.items)
  if (linked) {
    return {
      cert: linked,
      ev,
      tone: ev.status === 'valid' ? 'good' : 'warn',
      stale: ev.status === 'stale',
      label: ev.status === 'valid' ? `${linked.certNo} · 可放行` : `${linked.certNo} · 已失效`,
    }
  }
  return {
    ev,
    tone: ev.status === 'stale' ? 'warn' : 'neutral',
    stale: ev.status === 'stale',
    label: ev.status === 'stale' ? '演算已失效 · 需重算' : '待签发',
  }
}

function choose(runId: string) {
  selectedRunId.value = runId
  note.value = ''
  error.value = ''
}

function submitSign() {
  if (!selectedRun.value) return
  error.value = workspace.sign(selectedRun.value.id, note.value)
  if (!error.value) note.value = ''
}

function doExport() {
  if (selectedRun.value && cert.value && evaluation.value) {
    exportHandoff(selectedRun.value, cert.value, { evaluation: evaluation.value })
  }
}

function parameterLabel(key: string) {
  return controls.find(field => field.key === key)?.label ?? key
}

function parameterUnit(key: string) {
  return controls.find(field => field.key === key)?.unit
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="可追溯复核单：核对本次试配取用的六个测点读数；读数更新后相关演算与凭证自动失效，重算重签后方可放行。" />

    <div v-if="selectedRun" class="work-grid handoff-grid">
      <aside class="handoff-list-col">
        <section class="panel">
          <h2>复核单与演算</h2>
          <p class="sheet-counts" data-testid="handoff-summary">
            <StatusPill tone="good">有效凭证 {{ validCertCount }}</StatusPill>
            <StatusPill tone="warn">已失效 {{ staleCertCount }}</StatusPill>
            <StatusPill tone="neutral">待签发 {{ unsignedCount }}</StatusPill>
          </p>
          <div class="run-list" data-testid="sheet-list">
            <button
              v-for="row in runs"
              :key="row.id"
              type="button"
              class="run-choice sheet-choice"
              :aria-pressed="selectedRun.id === row.id"
              :data-testid="'run-choice'"
              :data-run-id="row.id"
              @click="choose(row.id)"
            >
              <span class="sheet-top">
                <strong>{{ row.scenario }}</strong>
                <StatusPill :tone="rowInfo(row).tone" :data-testid="`row-status-${row.id}`">{{ rowInfo(row).label }}</StatusPill>
              </span>
              <small>{{ rowTime(row.at) }} · 演算 {{ row.id.slice(0, 8) }} · {{ row.readings.length }} 个测点</small>
              <small v-if="rowInfo(row).stale" class="sheet-drift">{{ rowInfo(row).ev.summary }}</small>
            </button>
          </div>
        </section>

        <section v-if="app.state.changes.length" class="panel change-panel">
          <h2>读数修正留痕</h2>
          <ul class="change-list" data-testid="change-log">
            <li v-for="change in app.state.changes.slice(0, 8)" :key="change.id">
              <span class="change-time">{{ rowTime(change.at) }}</span>
              <span>{{ change.itemName }} · {{ change.fieldLabel }}：
                <del>{{ change.oldValue === '' ? '—' : change.oldValue }}</del>
                → <strong>{{ change.newValue === '' ? '已删除' : change.newValue }}</strong>
                <small v-if="change.unit">{{ change.unit }}</small>
              </span>
            </li>
          </ul>
          <RouterLink class="app-link" to="/records">前往配对测点核对</RouterLink>
        </section>
      </aside>

      <div class="result-stack handoff-detail">
        <section class="panel sheet-header-panel" data-testid="review-sheet">
          <div class="actions sheet-heading">
            <div>
              <h2>装调交接复核单</h2>
              <p class="sheet-sub">
                <template v-if="cert">凭证编号 <code class="mono" data-testid="cert-no">{{ cert.certNo }}</code> · </template>
                演算编号 <code class="mono">{{ selectedRun.id }}</code>
              </p>
            </div>
            <StatusPill
              :tone="evaluation?.status === 'valid' ? 'good' : 'warn'"
              data-testid="sheet-status"
            >
              {{ cert ? (evaluation?.status === 'valid' ? '已签发 · 可放行' : '已签发 · 已失效') : (evaluation?.status === 'stale' ? '演算已失效' : '待签发') }}
            </StatusPill>
          </div>

          <dl class="sheet-meta">
            <div><dt>试配方案</dt><dd>{{ selectedRun.scenario }}</dd></div>
            <div><dt>{{ cert ? '签发时间' : '演算时间' }}</dt><dd>{{ rowTime(cert?.at ?? selectedRun.at) }}</dd></div>
            <div><dt>取用测点</dt><dd>{{ selectedRun.readings.length }} 个同位测点</dd></div>
            <div v-if="cert"><dt>交接说明</dt><dd>{{ cert.note || '—' }}</dd></div>
          </dl>

          <div
            v-if="evaluation?.status === 'stale'"
            class="notice-banner invalid-banner"
            data-testid="invalid-banner"
            role="alert"
          >
            <h3>已用读数更新，相关演算和凭证即失效</h3>
            <p>本单使用的以下读数与当前记录不一致（或测点已删除）。旧凭证不能再作为放行依据，必须用最新读数重新演算并重新签发。历史凭证与原读数仍可随时查看和导出存档。</p>
            <ul class="delta-list" data-testid="delta-list">
              <li v-for="delta in evaluation.deltas" :key="`${delta.itemId}-${delta.fieldKey}`" data-testid="delta-item">
                <strong>{{ delta.itemName }} · {{ delta.fieldLabel }}</strong>：
                <del>{{ delta.oldValue }}</del> → <strong>{{ delta.newValue ?? '记录已删除' }}</strong>
                <small v-if="delta.unit">{{ delta.unit }}</small>
              </li>
              <li v-for="missing in evaluation.missing" :key="missing.itemId" data-testid="missing-item">
                <strong>{{ missing.name }}</strong>（{{ missing.itemId }}）的读数记录已删除
              </li>
            </ul>
            <div class="actions action-row">
              <RouterLink class="app-button primary button-link" :to="rerunTo" data-testid="rerun-link">用最新读数重新演算</RouterLink>
              <AppButton v-if="cert" :disabled="isReader" data-testid="export-cert" title="导出含六个测点当时值与有效性状态的复核单 JSON" @click="doExport">导出凭证</AppButton>
            </div>
            <p class="banner-foot">重算并重签后才能放行；未使用该读数的其他演算不受影响，仍可继续交接。失效凭证仍可导出为历史存档，原读数完整保留。</p>
          </div>

          <div v-else-if="cert" class="notice-banner valid-banner" data-testid="valid-banner">
            <h3>复核单有效，可放行</h3>
            <p>本凭证锁定的 {{ cert.readings.length }} 个测点读数与当前记录完全一致，演算依据和签发记录均可追溯。</p>
            <div class="actions action-row">
              <AppButton :disabled="isReader" data-testid="export-cert" title="导出含六个测点当时值的复核单 JSON" @click="doExport">导出凭证</AppButton>
              <RouterLink class="app-link" :to="rerunTo">按相同读数与参数重新演算</RouterLink>
            </div>
          </div>

          <div v-else-if="duplicateCert" class="notice-banner info-banner" data-testid="duplicate-banner">
            <h3>该试配已有有效凭证</h3>
            <p>相同读数与参数的演算已签发 <strong>{{ duplicateCert.certNo }}</strong>，有效凭证不能重复。可查看已有凭证，或调整读数/参数后重新演算。</p>
            <div class="actions action-row">
              <AppButton @click="choose(duplicateCert.runId)">查看已有凭证</AppButton>
              <RouterLink class="app-link" to="/workbench">前往垫片试配</RouterLink>
            </div>
          </div>

          <div v-else class="sign-block">
            <label class="field"><span>交接说明</span>
              <textarea v-model="note" rows="3" :disabled="!isReviewer" placeholder="记录班次交接、现场复测安排等" />
            </label>
            <div class="actions action-row">
              <AppButton
                primary
                :disabled="signBlocked"
                data-testid="sign-button"
                @click="submitSign"
              >{{ meta.handoff }}</AppButton>
            </div>
            <p v-if="error" class="feedback" role="alert" data-testid="sign-error">{{ error }}</p>
            <p v-if="!isReviewer" class="role-hint">请切换到复核员后签发。</p>
          </div>
        </section>

        <section class="panel" data-testid="trace-panel">
          <h2>本次试配用了哪些读数</h2>
          <ReadingTrace :readings="cert?.readings ?? selectedRun.readings" :delta-map="evaluation?.deltaMap" />
        </section>

        <section class="panel">
          <h2>试配参数</h2>
          <table class="param-table" aria-label="试配参数">
            <thead><tr><th scope="col">参数</th><th scope="col">取值</th></tr></thead>
            <tbody>
              <tr v-for="field in controls" :key="field.key">
                <th scope="row">{{ parameterLabel(field.key) }}</th>
                <td class="mono">{{ selectedRun.parameters[field.key] ?? '—' }}<small v-if="parameterUnit(field.key)"> {{ parameterUnit(field.key) }}</small></td>
              </tr>
              <tr><th scope="row">方案预设</th><td>{{ selectedRun.scenario }}</td></tr>
            </tbody>
          </table>
        </section>

        <ResultPanel :result="selectedRun.result" />
      </div>
    </div>

    <section v-else class="empty">
      暂无演算结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink>
    </section>
  </main>
</template>
