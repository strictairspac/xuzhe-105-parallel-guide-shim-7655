import { fields as recordFields } from '../domain/records'
import type {
  Handoff,
  InputValue,
  Item,
  Parameters,
  ReadingSnapshot,
  Snapshot,
} from './types'

const fieldMeta = new Map(recordFields.map(field => [field.key, field]))

export function fieldLabel(key: string): string {
  return fieldMeta.get(key)?.label ?? key
}

export function fieldUnit(key: string): string | undefined {
  return fieldMeta.get(key)?.unit
}

/** 把读数归一为可比较的稳定文本（数值保留到 1e-9，消除 9.910000 之类的抖动） */
export function stableValue(value: InputValue | undefined | null): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value)
    return String(Math.round(value * 1e9) / 1e9)
  }
  return String(value).trim()
}

export function sameReadingValue(a: InputValue | undefined, b: InputValue | undefined): boolean {
  if (a === undefined && b === undefined) return true
  if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
    return Math.abs(a - b) <= 1e-9
  }
  return stableValue(a) === stableValue(b)
}

/** FNV-1a 32 位指纹，返回 8 位十六进制 */
export function hashText(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function canonicalValues(values: Record<string, InputValue>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of Object.keys(values).sort()) out[key] = stableValue(values[key])
  return out
}

export function readingHash(item: Pick<Item, 'id' | 'values'>): string {
  return hashText(JSON.stringify({ id: item.id, values: canonicalValues(item.values) }))
}

export function snapshotItem(item: Item): ReadingSnapshot {
  return {
    itemId: item.id,
    name: item.name,
    group: item.group,
    values: { ...item.values },
    updatedAt: item.updatedAt ?? '',
    hash: readingHash(item),
  }
}

/** 按选择顺序捕获本次试配实际使用的读数快照 */
export function captureReadings(items: Item[], selectedIds: string[]): ReadingSnapshot[] {
  const byId = new Map(items.map(item => [item.id, item]))
  const order = selectedIds.length ? selectedIds : items.map(item => item.id)
  const seen = new Set<string>()
  const snapshots: ReadingSnapshot[] = []
  for (const id of order) {
    const item = byId.get(id)
    if (item && !seen.has(id)) {
      seen.add(id)
      snapshots.push(snapshotItem(item))
    }
  }
  return snapshots
}

/** 试配依据指纹：测点读数内容 + 方案参数；同一依据的重算不应产生重复有效凭证 */
export function basisFingerprint(readings: ReadingSnapshot[], parameters: Parameters): string {
  const params = Object.keys(parameters).sort().map(key => [key, stableValue(parameters[key])])
  const payload = {
    readings: readings.map(reading => [reading.itemId, canonicalValues(reading.values)]),
    parameters: params,
  }
  return 'b' + hashText(JSON.stringify(payload))
}

export type ReadingDelta = {
  itemId: string
  itemName: string
  fieldKey: string
  fieldLabel: string
  unit?: string
  oldValue: InputValue | ''
  newValue: InputValue | undefined
}

export type MissingReading = { itemId: string; name: string }

export type SheetEvaluation = {
  status: 'valid' | 'stale'
  deltas: ReadingDelta[]
  missing: MissingReading[]
  /** 键为 `${itemId}:${fieldKey}`，供读数表高亮变更单元格 */
  deltaMap: Map<string, ReadingDelta>
  summary: string
}

export function formatReadingValue(value: InputValue | undefined | ''): string {
  if (value === undefined || value === '') return '—'
  return String(value)
}

function summarizeDeltas(deltas: ReadingDelta[], missing: MissingReading[]): string {
  const parts = deltas.slice(0, 4).map(delta =>
    `${delta.itemName}·${delta.fieldLabel} ${formatReadingValue(delta.oldValue)}→${formatReadingValue(delta.newValue)}`,
  )
  if (deltas.length > 4) parts.push(`共 ${deltas.length} 处读数变化`)
  for (const item of missing) parts.push(`${item.name}（${item.itemId}）已删除`)
  return parts.join('；')
}

/**
 * 把凭证/演算锁定的读数快照与当前记录逐字段比对。
 * 任一已用读数被修正或记录被删除，整份演算与凭证即失效。
 */
export function evaluateReadings(snapshots: ReadingSnapshot[], items: Item[]): SheetEvaluation {
  const byId = new Map(items.map(item => [item.id, item]))
  const deltas: ReadingDelta[] = []
  const missing: MissingReading[] = []
  const deltaMap = new Map<string, ReadingDelta>()

  for (const snapshot of snapshots) {
    const item = byId.get(snapshot.itemId)
    if (!item) {
      missing.push({ itemId: snapshot.itemId, name: snapshot.name })
      continue
    }
    const keys = new Set([...Object.keys(snapshot.values), ...Object.keys(item.values)])
    for (const key of keys) {
      const oldValue = snapshot.values[key]
      const newValue = item.values[key]
      if (!sameReadingValue(oldValue, newValue)) {
        const delta: ReadingDelta = {
          itemId: snapshot.itemId,
          itemName: snapshot.name,
          fieldKey: key,
          fieldLabel: fieldLabel(key),
          unit: fieldUnit(key),
          oldValue: oldValue ?? '',
          newValue,
        }
        deltas.push(delta)
        deltaMap.set(`${snapshot.itemId}:${key}`, delta)
      }
    }
  }

  return {
    status: deltas.length > 0 || missing.length > 0 ? 'stale' : 'valid',
    deltas,
    missing,
    deltaMap,
    summary: summarizeDeltas(deltas, missing),
  }
}

export function evaluateRun(run: Snapshot, items: Item[]): SheetEvaluation {
  return evaluateReadings(run.readings, items)
}

export function evaluateCertificate(cert: Handoff, items: Item[]): SheetEvaluation {
  return evaluateReadings(cert.readings, items)
}

/** 从凭证编号尾部取序号，用于并发/迁移时的编号兜底 */
export function certSequenceOf(certNo: string): number {
  const match = /(\d+)\s*$/.exec(certNo)
  return match ? Number(match[1]) : 0
}
