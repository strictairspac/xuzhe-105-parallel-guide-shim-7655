<script setup lang="ts">
import { fields } from '../domain/records'
import type { ReadingSnapshot } from '../core/types'
import { formatReadingValue, type ReadingDelta } from '../core/trace'

const props = defineProps<{
  readings: ReadingSnapshot[]
  deltaMap?: Map<string, ReadingDelta>
}>()

const columns = fields

function deltaOf(itemId: string, key: string): ReadingDelta | undefined {
  return props.deltaMap?.get(`${itemId}:${key}`)
}

function cellClass(itemId: string, key: string) {
  return { 'cell-drift': Boolean(deltaOf(itemId, key)) }
}
</script>

<template>
  <div class="reading-trace" data-testid="reading-trace">
    <p class="trace-caption">
      本次试配锁定 <strong>{{ readings.length }}</strong> 个同位测点的读数快照；
      记录随后被修正时，这里仍保留演算当时的原值。
    </p>
    <div class="table-scroll">
      <table aria-label="本次试配使用的测点读数">
        <thead>
          <tr>
            <th scope="col">测点</th>
            <th scope="col">测点编号</th>
            <th v-for="field in columns" :key="field.key" scope="col">
              {{ field.label }}<small v-if="field.unit">（{{ field.unit }}）</small>
            </th>
            <th scope="col">读数指纹</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="reading in readings" :key="reading.itemId" data-testid="reading-row" :data-item-id="reading.itemId">
            <th scope="row">{{ reading.name }}</th>
            <td class="mono">{{ reading.itemId }}</td>
            <td
              v-for="field in columns"
              :key="field.key"
              :class="cellClass(reading.itemId, field.key)"
              data-testid="reading-cell"
              :data-field="field.key"
            >
              <span class="locked-value">{{ formatReadingValue(reading.values[field.key]) }}</span>
              <span v-if="deltaOf(reading.itemId, field.key)" class="drift-current" data-testid="drift-current">
                已更新为 {{ formatReadingValue(deltaOf(reading.itemId, field.key)?.newValue) }}
              </span>
            </td>
            <td><code class="hash-code">{{ reading.hash.slice(0, 8) }}</code></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
