import { meta } from './workspace'
import type { Handoff, ItemsSlice, MetaSlice, ReadingChange, Role, Snapshot } from './types'

/**
 * 持久化按集合分片：读数、演算、凭证、变更日志、元信息各自一个键。
 * 两个页面并发保存不同业务对象时，不会再用整块 State 互相覆盖；
 * 同集合写入前由 state 层按 id 合并。
 */
const PREFIX = meta.slug + ':v2:'

export const KEYS = {
  items: PREFIX + 'items',
  runs: PREFIX + 'runs',
  certs: PREFIX + 'certs',
  changes: PREFIX + 'changes',
  meta: PREFIX + 'meta',
} as const

/** 旧版整块状态键，仅用于一次性迁移 */
export const LEGACY_KEY = meta.slug + ':workspace:v1'

export function readSlice<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return undefined
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

export function writeSlice(key: string, value: unknown): string {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

export function hasSlice(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

export function isWorkspaceStorageKey(key: string | null): boolean {
  return key !== null && (Object.values(KEYS) as string[]).includes(key)
}

export type LegacyState = {
  items: ItemsSlice['items']
  runs: Snapshot[]
  handoffs: Array<{ runId: string; at: string; note: string }>
  role: Role
}

/** 读取旧版 v1 整块状态；结构不合法时返回 undefined */
export function readLegacyState(): LegacyState | undefined {
  const data = readSlice<Partial<LegacyState>>(LEGACY_KEY)
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) {
    return undefined
  }
  if (!['operator', 'reviewer', 'reader'].includes(data.role ?? '')) return undefined
  return data as LegacyState
}
