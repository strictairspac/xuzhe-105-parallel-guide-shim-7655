import type { Item, Parameters, Result } from '../core/types'
import { numberLabel as format } from '../core/workspace'

export function evaluate(items: Item[], parameters: Parameters): Result {
  const sorted = items.map(item => ({ item, x: Number(item.values.position), reference: Number(item.values.reference), guide: Number(item.values.guide) }))
    .sort((first, second) => first.x - second.x)
  const [near, far, limit] = ['near', 'far', 'limit'].map(key => Number(parameters[key]))
  const coincident = sorted.some((row, index) => index > 0 && row.x === sorted[index - 1].x)
  if (sorted.length < 2 || coincident) {
    return {
      headline: '需核对配对位置', summary: coincident ? '测点位置重复。请在同位测量中核对有效值。' : '至少选中两个不同位置的配对测点。',
      metrics: [
        { label: '配对测点', value: String(sorted.length), detail: '同时包含两根导轨的读数' },
        { label: '目标残差', value: `${limit} mm`, detail: '由试配方案指定' },
      ], findings: [], plot: { title: '导轨残差', unit: 'mm', marks: [], variant: 'range' },
    }
  }

  const start = sorted[0].x
  const end = sorted[sorted.length - 1].x
  const meanX = sorted.reduce((sum, row) => sum + row.x, 0) / sorted.length
  const meanHeight = sorted.reduce((sum, row) => sum + row.reference, 0) / sorted.length
  const squared = sorted.reduce((sum, row) => sum + (row.x - meanX)**2, 0)
  const slope = sorted.reduce((sum, row) => sum + (row.x - meanX)*(row.reference - meanHeight), 0) / squared
  const offsets = sorted.map(row => {
    const predicted = meanHeight + slope*(row.x - meanX)
    const raw = row.guide - predicted
    const shift = near + (far - near)*(row.x - start)/(end - start)
    return { ...row, predicted, raw, shift, corrected: raw + shift }
  })
  const before = Math.max(...offsets.map(row => Math.abs(row.raw)))
  const after = Math.max(...offsets.map(row => Math.abs(row.corrected)))
  const peak = Math.max(before, after, limit)
  const x = (position: number) => 24 + 352 * (position - start) / (end - start)
  const y = (residual: number) => 100 - 76 * residual / peak
  return {
    headline: after <= limit ? '试配进入容差' : '仍有配对测点超差',
    summary: `以 ${format(start)}–${format(end)} mm 测区拟合基准。灰线为原始残差，彩线为试配结果，中间色带为允许区间。`,
    metrics: [
      { label: '原始最大残差', value: `${before.toFixed(3)} mm`, detail: '副轨相对基准拟合线的绝对峰值' },
      { label: '试配最大残差', value: `${after.toFixed(3)} mm`, detail: `目标不超过 ${limit.toFixed(3)} mm` },
      { label: '基准轨坡度', value: `${format(slope * 1000)} mm/m`, detail: '基准轨全测区拟合' },
    ],
    findings: offsets.map(row => ({
      id: row.item.id, title: row.item.name, value: `${row.corrected.toFixed(3)} mm`, tone: Math.abs(row.corrected) > limit ? 'warn' : 'good',
      detail: `基准估算 ${row.predicted.toFixed(3)} mm。原始残差 ${row.raw.toFixed(3)} mm，按位置补偿 ${row.shift.toFixed(3)} mm。`,
    })),
    plot: { title: '试配前后残差带', unit: 'mm', variant: 'range',
      marks: offsets.map(row => ({ label: row.item.name, value: row.corrected, limit })),
      layout: { width: 400, height: 200, blocks: [{ x: 24, y: y(limit), width: 352, height: y(-limit) - y(limit), tone: 'good' }],
        paths: [{ points: offsets.map(row => [x(row.x), y(row.raw)]), tone: 'neutral' },
          { points: offsets.map(row => [x(row.x), y(row.corrected)]), tone: after <= limit ? 'good' : 'warn' }] } },
  }
}
