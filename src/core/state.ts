import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { KEYS, hasSlice, isWorkspaceStorageKey, readLegacyState, readSlice, writeSlice } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { meta } from './workspace'
import {
  basisFingerprint,
  captureReadings,
  certSequenceOf,
  evaluateReadings,
  sameReadingValue,
} from './trace'
import type {
  Handoff,
  Item,
  ItemsSlice,
  MetaSlice,
  Parameters,
  ReadingChange,
  Role,
  Snapshot,
  State,
  Tombstone,
} from './types'

const SEED_UPDATED_AT = '2026-12-07T09:00:00+08:00'

const nowIso = () => new Date().toISOString()
const newId = () => crypto.randomUUID()

function seedItems(): Item[] {
  return structuredClone(seedRecords).map(item => ({ ...item, updatedAt: SEED_UPDATED_AT }))
}

function defaultMeta(): MetaSlice {
  return { role: 'operator', revision: 1, certSeq: 0 }
}

type DiskParts = {
  itemsSlice: ItemsSlice
  runs: Snapshot[]
  certs: Handoff[]
  changes: ReadingChange[]
  meta: MetaSlice
}

function readDiskParts(): DiskParts {
  return {
    itemsSlice: readSlice<ItemsSlice>(KEYS.items) ?? { items: [], tombstones: [] },
    runs: readSlice<Snapshot[]>(KEYS.runs) ?? [],
    certs: readSlice<Handoff[]>(KEYS.certs) ?? [],
    changes: readSlice<ReadingChange[]>(KEYS.changes) ?? [],
    meta: readSlice<MetaSlice>(KEYS.meta) ?? defaultMeta(),
  }
}

function assemble(parts: DiskParts): State {
  const tombstoneIds = new Set(parts.itemsSlice.tombstones.map(tomb => tomb.id))
  const items = parts.itemsSlice.items.filter(item => !tombstoneIds.has(item.id))
  const byTimeDesc = <T extends { at: string }>(first: T, second: T) => second.at.localeCompare(first.at)
  return {
    version: 2,
    revision: parts.meta.revision,
    items,
    tombstones: parts.itemsSlice.tombstones,
    runs: [...parts.runs].sort(byTimeDesc),
    handoffs: [...parts.certs].sort(byTimeDesc),
    changes: [...parts.changes].sort(byTimeDesc),
    role: parts.meta.role,
    certSeq: parts.meta.certSeq,
  }
}

/** 把合并后的各分片一次性落盘（用于首次装载与 v1 迁移） */
function persistAll(state: State): string {
  const itemError = writeSlice(KEYS.items, { items: state.items, tombstones: state.tombstones } satisfies ItemsSlice)
  if (itemError) return itemError
  const runError = writeSlice(KEYS.runs, state.runs)
  if (runError) return runError
  const certError = writeSlice(KEYS.certs, state.handoffs)
  if (certError) return certError
  const changeError = writeSlice(KEYS.changes, state.changes)
  if (changeError) return changeError
  return writeSlice(KEYS.meta, { role: state.role, revision: state.revision, certSeq: state.certSeq } satisfies MetaSlice)
}

/** 旧版整块状态迁移：用旧记录重建读数快照，凭证获得独立编号 */
function migrateLegacy(): State {
  const legacy = readLegacyState()
  if (!legacy) return assemble(readDiskParts())

  const items: Item[] = legacy.items.map(item => ({ ...item, updatedAt: item.updatedAt ?? SEED_UPDATED_AT }))
  const runs: Snapshot[] = legacy.runs.map(run => {
    const parsedIds = (run.inputs ?? [])
      .map(line => (line.includes(' · ') ? line.split(' · ').pop() ?? '' : ''))
      .filter(Boolean)
    const selectedIds: string[] = Array.isArray(run.selectedIds) && run.selectedIds.length ? run.selectedIds : parsedIds
    const readings = captureReadings(items, selectedIds)
    const parameters = run.parameters ?? {}
    return {
      id: run.id,
      at: run.at,
      scenario: run.scenario ?? '历史演算',
      parameters,
      selectedIds: readings.map(reading => reading.itemId),
      inputs: run.inputs?.length ? run.inputs : readings.map(reading => `${reading.name} · ${reading.itemId}`),
      readings,
      basisHash: run.basisHash ?? basisFingerprint(readings, parameters),
      result: run.result,
    }
  })
  const runById = new Map(runs.map(run => [run.id, run]))
  const handoffs: Handoff[] = legacy.handoffs.map((handoff, index) => {
    const run = runById.get(handoff.runId)
    const readings = run?.readings ?? []
    return {
      id: `legacy-cert-${handoff.runId}`,
      certNo: `HD-${meta.number}-${String(index + 1).padStart(4, '0')}`,
      runId: handoff.runId,
      at: handoff.at,
      note: handoff.note ?? '',
      readings,
      basisHash: run?.basisHash ?? basisFingerprint(readings, {}),
    }
  })

  const state = assemble({
    itemsSlice: { items, tombstones: [] },
    runs,
    certs: handoffs,
    changes: [],
    meta: { role: legacy.role, revision: 2, certSeq: handoffs.length },
  })
  persistAll(state)
  return state
}

function bootstrap(): State {
  const hasV2 = hasSlice(KEYS.meta) || hasSlice(KEYS.items)
  if (hasV2) return assemble(readDiskParts())
  if (readLegacyState()) return migrateLegacy()
  const state = assemble({
    itemsSlice: { items: seedItems(), tombstones: [] },
    runs: [],
    certs: [],
    changes: [],
    meta: defaultMeta(),
  })
  persistAll(state)
  return state
}

function mergeById<T>(disk: T[], incoming: T[], keyOf: (row: T) => string): T[] {
  const merged = new Map<string, T>()
  for (const row of disk) merged.set(keyOf(row), row)
  for (const row of incoming) merged.set(keyOf(row), row)
  return [...merged.values()]
}

/** 项目分片写入：与磁盘最新按 id 合并，同一记录按 updatedAt 后写胜出，墓碑优先 */
function writeItemsSlice(state: State): string {
  const disk = readSlice<ItemsSlice>(KEYS.items) ?? { items: [], tombstones: [] }
  const tombstones: Tombstone[] = mergeById(disk.tombstones, state.tombstones, tomb => tomb.id)
  const tombstoneIds = new Set(tombstones.map(tomb => tomb.id))
  const merged = new Map<string, Item>()
  for (const item of disk.items) {
    if (!tombstoneIds.has(item.id)) merged.set(item.id, item)
  }
  for (const item of state.items) {
    if (tombstoneIds.has(item.id)) continue
    const previous = merged.get(item.id)
    if (!previous || (item.updatedAt ?? '') >= (previous.updatedAt ?? '')) merged.set(item.id, item)
  }
  return writeSlice(KEYS.items, { items: [...merged.values()], tombstones } satisfies ItemsSlice)
}

function writeRunsSlice(state: State): string {
  const disk = readSlice<Snapshot[]>(KEYS.runs) ?? []
  return writeSlice(KEYS.runs, mergeById(disk, state.runs, run => run.id))
}

/** 凭证分片写入：按凭证 id 与演算 id 双重去重，同一演算只保留首份凭证；凭证编号去重 */
function writeCertsSlice(state: State): string {
  const disk = readSlice<Handoff[]>(KEYS.certs) ?? []
  const byRun = new Map<string, Handoff>()
  for (const cert of [...disk, ...state.handoffs]) {
    if (!byRun.has(cert.runId)) byRun.set(cert.runId, cert)
  }
  const merged = [...byRun.values()].sort((first, second) => first.at.localeCompare(second.at))
  const usedSequences = new Set<number>()
  let nextSequence = merged.reduce((max, cert) => Math.max(max, certSequenceOf(cert.certNo)), 0)
  for (const cert of merged) {
    let sequence = certSequenceOf(cert.certNo)
    if (!sequence || usedSequences.has(sequence)) {
      nextSequence += 1
      sequence = nextSequence
      cert.certNo = `HD-${meta.number}-${String(sequence).padStart(4, '0')}`
    }
    usedSequences.add(sequence)
  }
  merged.sort((first, second) => second.at.localeCompare(first.at))
  return writeSlice(KEYS.certs, merged)
}

function writeChangesSlice(state: State): string {
  const disk = readSlice<ReadingChange[]>(KEYS.changes) ?? []
  return writeSlice(KEYS.changes, mergeById(disk, state.changes, change => change.id))
}

function writeMetaSlice(state: State): string {
  return writeSlice(KEYS.meta, {
    role: state.role,
    revision: state.revision,
    certSeq: state.certSeq,
  } satisfies MetaSlice)
}

export function createWorkspace() {
  let current: State = bootstrap()
  const observers = new Set<() => void>()

  function emit() {
    for (const refresh of observers) refresh()
  }

  /** 其它页面写入分片后，重新装配并通知界面，保证刷新前后同一套状态 */
  function syncFromDisk() {
    current = assemble(readDiskParts())
    emit()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (isWorkspaceStorageKey(event.key)) syncFromDisk()
    })
  }

  /** 依次写入涉及的分片，然后以磁盘合并结果为准刷新内存状态 */
  function commit(writers: Array<() => string>): string {
    for (const write of writers) {
      const error = write()
      if (error) return error
    }
    current = assemble(readDiskParts())
    emit()
    return ''
  }

  function bumpMeta(meta: MetaSlice): MetaSlice {
    return { ...meta, revision: meta.revision + 1 }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },

    role(role: Role) {
      if (!['operator', 'reviewer', 'reader'].includes(role)) return '未知演示身份。'
      const meta = readSlice<MetaSlice>(KEYS.meta) ?? defaultMeta()
      const nextMeta: MetaSlice = { ...meta, role, revision: meta.revision + 1 }
      return commit([() => writeSlice(KEYS.meta, nextMeta)])
    },

    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item: Item = {
        ...source,
        name: source.name.trim(),
        group: source.group.trim(),
        values: { ...source.values },
      }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error

      const parts = readDiskParts()
      const timestamp = nowIso()
      const existing = parts.itemsSlice.items.find(candidate => candidate.id === item.id)
      const newChanges: ReadingChange[] = []

      if (existing) {
        item.updatedAt = timestamp
        for (const field of fields) {
          const oldValue = existing.values[field.key]
          const newValue = item.values[field.key]
          if (!sameReadingValue(oldValue, newValue)) {
            newChanges.push({
              id: newId(),
              at: timestamp,
              itemId: item.id,
              itemName: item.name,
              fieldKey: field.key,
              fieldLabel: field.label,
              unit: field.unit,
              oldValue: oldValue ?? '',
              newValue: newValue ?? '',
            })
          }
        }
      } else {
        item.id = newId()
        item.updatedAt = timestamp
      }

      const nextItems = existing
        ? parts.itemsSlice.items.map(candidate => (candidate.id === item.id ? item : candidate))
        : [...parts.itemsSlice.items, item]
      const state = assemble({
        itemsSlice: { items: nextItems, tombstones: parts.itemsSlice.tombstones },
        runs: parts.runs,
        certs: parts.certs,
        changes: [...newChanges, ...parts.changes],
        meta: bumpMeta(parts.meta),
      })

      return commit([
        () => writeItemsSlice(state),
        () => writeChangesSlice(state),
        () => writeMetaSlice(state),
      ])
    },

    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const parts = readDiskParts()
      const target = parts.itemsSlice.items.find(item => item.id === id)
      const timestamp = nowIso()
      const tombstone: Tombstone = { id, at: timestamp }
      const change: ReadingChange | null = target
        ? {
            id: newId(),
            at: timestamp,
            itemId: id,
            itemName: target.name,
            fieldKey: '_deleted',
            fieldLabel: '测点记录',
            oldValue: target.name,
            newValue: '',
          }
        : null
      const state = assemble({
        itemsSlice: {
          items: parts.itemsSlice.items.filter(item => item.id !== id),
          tombstones: [...parts.itemsSlice.tombstones.filter(tomb => tomb.id !== id), tombstone],
        },
        runs: parts.runs,
        certs: parts.certs,
        changes: change ? [change, ...parts.changes] : parts.changes,
        meta: bumpMeta(parts.meta),
      })
      return commit([
        () => writeItemsSlice(state),
        () => writeChangesSlice(state),
        () => writeMetaSlice(state),
      ])
    },

    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (!Array.isArray(selected) || selected.length === 0) return '请至少选择一条记录。'
      const parameterError = validateFields(controls, parameters)
      if (parameterError) return parameterError

      const parts = readDiskParts()
      const readings = captureReadings(parts.itemsSlice.items, selected)
      if (!readings.length) return '请至少选择一条当前存在的记录。'
      const chosenItems = readings
        .map(reading => parts.itemsSlice.items.find(item => item.id === reading.itemId))
        .filter((item): item is Item => Boolean(item))

      try {
        const run: Snapshot = {
          id: newId(),
          at: nowIso(),
          scenario,
          parameters: { ...parameters },
          selectedIds: readings.map(reading => reading.itemId),
          inputs: readings.map(reading => `${reading.name} · ${reading.itemId}`),
          readings,
          basisHash: basisFingerprint(readings, parameters),
          result: evaluate(chosenItems, parameters),
        }
        const state = assemble({
          itemsSlice: parts.itemsSlice,
          runs: [run, ...parts.runs],
          certs: parts.certs,
          changes: parts.changes,
          meta: bumpMeta(parts.meta),
        })
        return commit([() => writeRunsSlice(state), () => writeMetaSlice(state)])
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },

    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'

      const parts = readDiskParts()
      const run = parts.runs.find(candidate => candidate.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (parts.certs.some(cert => cert.runId === runId)) {
        return '这份演算已签发过凭证，不能重复签发。'
      }

      const evaluation = evaluateReadings(run.readings, parts.itemsSlice.items)
      if (evaluation.status === 'stale') {
        return '该演算使用的读数已更新，相关演算与凭证已失效；请使用最新读数重新演算并重新签发。' +
          (evaluation.summary ? `（${evaluation.summary}）` : '')
      }

      const duplicate = parts.certs.find(cert => cert.basisHash === run.basisHash)
      if (duplicate) {
        return `相同读数与参数的试配已有有效凭证 ${duplicate.certNo}，有效凭证不能重复签发。`
      }

      const sequence = Math.max(
        parts.meta.certSeq || 0,
        ...parts.certs.map(cert => certSequenceOf(cert.certNo)),
        0,
      ) + 1
      const cert: Handoff = {
        id: newId(),
        certNo: `HD-${meta.number}-${String(sequence).padStart(4, '0')}`,
        runId,
        at: nowIso(),
        note: note.trim(),
        readings: structuredClone(run.readings),
        basisHash: run.basisHash,
      }
      const state = assemble({
        itemsSlice: parts.itemsSlice,
        runs: parts.runs,
        certs: [cert, ...parts.certs],
        changes: parts.changes,
        meta: { ...parts.meta, revision: parts.meta.revision + 1, certSeq: sequence },
      })
      return commit([() => writeCertsSlice(state), () => writeMetaSlice(state)])
    },
  }
}

export const workspace = createWorkspace()
