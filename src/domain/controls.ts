import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {
    "key": "near",
    "label": "近端增厚",
    "type": "number",
    "unit": "mm",
    "min": 0,
    "max": 10,
    "step": 0.01
  },
  {
    "key": "far",
    "label": "远端增厚",
    "type": "number",
    "unit": "mm",
    "min": 0,
    "max": 10,
    "step": 0.01
  },
  {
    "key": "limit",
    "label": "目标绝对残差",
    "type": "number",
    "unit": "mm",
    "min": 0.001,
    "max": 2,
    "step": 0.001
  }
]

export const scenarios: Scenario[] = [
  {
    "name": "原始测量",
    "description": "确认原安装面的低点。",
    "values": {
      "near": 0,
      "far": 0,
      "limit": 0.06
    }
  },
  {
    "name": "渐变垫片",
    "description": "近端增厚，远端保留薄调片。",
    "values": {
      "near": 0.28,
      "far": 0.02,
      "limit": 0.06
    }
  },
  {
    "name": "等厚对照",
    "description": "验证等厚调整的端点偏差。",
    "values": {
      "near": 0.15,
      "far": 0.15,
      "limit": 0.06
    }
  }
]
