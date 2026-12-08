export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string; updatedAt?: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'

/** 演算当时锁定的一条测点读数快照（六个测点值的可追溯依据） */
export type ReadingSnapshot = {
  itemId: string
  name: string
  group: string
  /** 该测点全部字段在演算时刻的值（轴向位置、基准轨高度、副轨高度等） */
  values: Record<string, InputValue>
  /** 对应记录的最后更新时间 */
  updatedAt: string
  /** 读数内容指纹 */
  hash: string
}

export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  /** 本次演算实际选用的记录 id（按选择顺序） */
  selectedIds: string[]
  /** 兼容对照页的展示文本：名称 · 编号 */
  inputs: string[]
  /** 本次试配实际使用的读数快照，更新记录不会改写这里 */
  readings: ReadingSnapshot[]
  /** 读数 + 参数的试配依据指纹；同一依据只允许一份有效凭证 */
  basisHash: string
  result: Result
}

/** 装调交接凭证（可追溯复核单）。凭证独立编号，关联演算编号并锁定当时读数。 */
export type Handoff = {
  id: string
  /** 凭证编号，如 HD-105-0001 */
  certNo: string
  runId: string
  at: string
  note: string
  /** 签发时从演算锁定的读数副本，历史凭证始终保留原读数 */
  readings: ReadingSnapshot[]
  basisHash: string
}

/** 读数修正留痕（9.91 → 9.93 这类变更） */
export type ReadingChange = {
  id: string
  at: string
  itemId: string
  itemName: string
  fieldKey: string
  fieldLabel: string
  unit?: string
  oldValue: InputValue | ''
  newValue: InputValue | ''
}

export type Tombstone = { id: string; at: string }

export type MetaSlice = { role: Role; revision: number; certSeq: number }
export type ItemsSlice = { items: Item[]; tombstones: Tombstone[] }

export type State = {
  version: 2
  revision: number
  items: Item[]
  tombstones: Tombstone[]
  runs: Snapshot[]
  handoffs: Handoff[]
  changes: ReadingChange[]
  role: Role
  certSeq: number
}
