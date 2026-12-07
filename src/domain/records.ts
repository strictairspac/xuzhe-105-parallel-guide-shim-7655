import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {
    "key": "position",
    "label": "轴向位置",
    "type": "number",
    "unit": "mm",
    "min": 0,
    "max": 3000,
    "step": 1
  },
  {
    "key": "reference",
    "label": "基准轨高度",
    "type": "number",
    "unit": "mm",
    "min": 0,
    "max": 100,
    "step": 0.001
  },
  {
    "key": "guide",
    "label": "副轨高度",
    "type": "number",
    "unit": "mm",
    "min": 0,
    "max": 100,
    "step": 0.001
  }
]

export const seedRecords: Item[] = [
  {
    "id": "105-1",
    "name": "近端",
    "group": "试台一号",
    "note": "安装面完整。",
    "values": {
      "position": 0,
      "reference": 10,
      "guide": 9.72
    }
  },
  {
    "id": "105-2",
    "name": "一号横撑",
    "group": "试台一号",
    "note": "记录三个测头往返值的中位数。",
    "values": {
      "position": 120,
      "reference": 10.02,
      "guide": 9.81
    }
  },
  {
    "id": "105-3",
    "name": "二号横撑",
    "group": "试台一号",
    "note": "略偏离基准趋势。",
    "values": {
      "position": 240,
      "reference": 10.03,
      "guide": 9.91
    }
  },
  {
    "id": "105-4",
    "name": "三号横撑",
    "group": "试台一号",
    "note": "对中标记完整。",
    "values": {
      "position": 360,
      "reference": 10.05,
      "guide": 9.95
    }
  },
  {
    "id": "105-5",
    "name": "四号横撑",
    "group": "试台一号",
    "note": "测量后擦净接触面。",
    "values": {
      "position": 480,
      "reference": 10.065,
      "guide": 10.02
    }
  },
  {
    "id": "105-6",
    "name": "远端",
    "group": "试台一号",
    "note": "通过磁座表复核。",
    "values": {
      "position": 600,
      "reference": 10.08,
      "guide": 10.06
    }
  }
]
