import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'
import type { SheetEvaluation } from './trace'

export type ExportHandoffOptions = {
  evaluation?: SheetEvaluation
}

/**
 * 导出可追溯复核单 JSON：
 * - 凭证独立编号与签发信息；
 * - 演算当时锁定的全部测点读数（六个测点的位置/基准轨/副轨高度）；
 * - 凭证当前有效性与逐项读数差异（旧值 → 新值）；
 * - 完整演算结果，并保留旧版 run/handoff 字段结构。
 */
export function exportHandoff(run: Snapshot, handoff?: Handoff, options: ExportHandoffOptions = {}) {
  const evaluation = options.evaluation
  const status = evaluation?.status ?? (handoff ? 'valid' : undefined)
  const invalidReasons = evaluation
    ? [
        ...evaluation.deltas.map(delta =>
          `${delta.itemName}·${delta.fieldLabel}：${String(delta.oldValue)} → ${delta.newValue ?? '缺失'} ${delta.unit ?? ''}`.trim(),
        ),
        ...evaluation.missing.map(item => `${item.name}（${item.itemId}）的读数记录已删除`),
      ]
    : []

  const payload = {
    documentType: '装调交接可追溯复核单',
    workspace: meta.title,
    slug: meta.slug,
    exportedAt: new Date().toISOString(),
    release: handoff
      ? {
          certificateId: handoff.id,
          certificateNo: handoff.certNo,
          runId: handoff.runId,
          signedAt: handoff.at,
          note: handoff.note,
          status,
          releaseAllowed: status === 'valid',
          invalidReasons,
          basisHash: handoff.basisHash,
          lockedReadings: handoff.readings,
        }
      : null,
    trial: {
      scenario: run.scenario,
      runId: run.id,
      runAt: run.at,
      parameters: run.parameters,
      basisHash: run.basisHash,
      readingCount: run.readings.length,
      /** 本次试配实际使用的测点值快照（始终为演算当时的原值） */
      readings: run.readings,
      result: run.result,
    },
    /** 兼容旧版导出结构 */
    run,
    handoff: handoff ?? null,
  }

  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
