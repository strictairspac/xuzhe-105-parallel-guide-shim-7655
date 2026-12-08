<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { evaluateRun } from '../core/trace'
import { useWorkspace, workspace } from '../store'
import FieldInput from '../components/FieldInput.vue'
import ReadingTrace from '../components/ReadingTrace.vue'
import ResultPanel from '../components/ResultPanel.vue'
import ScenarioPicker from '../components/ScenarioPicker.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const route = useRoute()
const scenarioIndex = ref(0)
const values = ref({ ...scenarios[0].values })
const excluded = ref<string[]>([])
const error = ref('')
const rerunRunId = ref('')
const rerunNotice = ref('')
const run = computed(() => app.state.runs[0])
const latestEvaluation = computed(() => (run.value ? evaluateRun(run.value, app.state.items) : undefined))

function choose(index: number) {
  scenarioIndex.value = index
  values.value = { ...scenarios[index].values }
  error.value = ''
}
function toggle(id: string) {
  excluded.value = excluded.value.includes(id) ? excluded.value.filter(value => value !== id) : [...excluded.value, id]
}
function submit() {
  const selected = app.state.items.filter(item => !excluded.value.includes(item.id)).map(item => item.id)
  error.value = workspace.run(values.value, scenarios[scenarioIndex.value].name, selected)
  if (!error.value) {
    rerunRunId.value = ''
    rerunNotice.value = ''
  }
}

onMounted(() => {
  const rerunId = route.query.rerun
  if (typeof rerunId !== 'string' || !rerunId) return
  const source = app.state.runs.find(item => item.id === rerunId)
  if (!source) return
  rerunRunId.value = source.id
  const index = scenarios.findIndex(scenario => scenario.name === source.scenario)
  if (index >= 0) scenarioIndex.value = index
  values.value = {
    near: Number(source.parameters.near ?? scenarios[scenarioIndex.value].values.near),
    far: Number(source.parameters.far ?? scenarios[scenarioIndex.value].values.far),
    limit: Number(source.parameters.limit ?? scenarios[scenarioIndex.value].values.limit),
  }
  excluded.value = app.state.items.map(item => item.id).filter(id => !source.selectedIds.includes(id))
  rerunNotice.value = `已按失效演算 ${source.id.slice(0, 8)} 还原当时的读数选择与方案参数（${source.readings.length} 个测点），请核对最新读数后重新运行演算。`
})
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[2]" hint="选择方案与输入记录，生成可以复核的结果；每次演算都会锁定当时的测点读数。" />
    <div class="work-grid">
      <form class="panel" novalidate @submit.prevent="submit">
        <h2>演算方案</h2><ScenarioPicker :active="scenarioIndex" @choose="choose" />
        <div class="form-grid compact">
          <FieldInput v-for="field in controls" :key="field.key" :field="field" :value="values[field.key] ?? ''"
            @change="values[field.key] = $event" />
        </div>
        <fieldset class="checklist"><legend>输入记录</legend>
          <label v-for="item in app.state.items" :key="item.id" :title="`${item.name}：副轨高度 ${item.values.guide} mm`">
            <input type="checkbox" :checked="!excluded.includes(item.id)" @change="toggle(item.id)" />{{ item.name }}
            <small class="check-value">{{ item.values.guide }} mm</small>
          </label>
        </fieldset>
        <div class="actions"><AppButton primary type="submit" :disabled="app.state.role === 'reader'">{{ meta.action }}</AppButton>
          <RouterLink v-if="app.state.runs.length >= 2" class="app-link" to="/compare">{{ meta.modules[4] }}</RouterLink>
          <RouterLink v-if="run" class="app-link" to="/handoff">转到{{ meta.modules[3] }}</RouterLink>
        </div>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      </form>
      <div class="result-stack">
        <section v-if="rerunNotice" class="notice-banner info-banner" data-testid="rerun-notice">
          <h3>重算模式</h3><p>{{ rerunNotice }}</p>
        </section>
        <section v-if="run && latestEvaluation?.status === 'stale'" class="notice-banner invalid-banner" data-testid="latest-run-stale">
          <h3>最新演算已随读数更新失效</h3>
          <p>{{ latestEvaluation.summary }}。该演算及其凭证不能放行，请使用当前读数重新运行演算。</p>
          <div class="actions"><RouterLink class="app-link" to="/handoff">前往装调交接</RouterLink></div>
        </section>
        <section v-if="run" class="panel">
          <h2>本次演算取用的测点读数</h2>
          <ReadingTrace :readings="run.readings" />
        </section>
        <ResultPanel v-if="run" :result="run.result" />
        <section v-else class="panel"><h2>等待演算</h2><p>{{ meta.method }}</p></section>
      </div>
    </div>
  </main>
</template>
