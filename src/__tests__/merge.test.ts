import { describe, expect, it } from 'vitest'
import { planMerge } from '@/lib/merge'
import { line, rec } from './helpers'

describe('planMerge', () => {
  it('把多筆單項記錄併成一筆多品項', () => {
    const a = rec({ lines: [line(50)], pos: 0, note: '早餐' })
    const b = rec({ lines: [line(30), line(20)], pos: 1, companions: ['m1'] })
    const plan = planMerge([b, a])
    if ('error' in plan) throw new Error(plan.error)
    expect(plan.merged.id).toBe(a.id)
    expect(plan.merged.lines).toHaveLength(3)
    expect(plan.merged.total).toBe(100)
    expect(plan.merged.note).toBe('早餐')
    expect(plan.merged.companions).toEqual(['m1'])
    expect(plan.rest.map((r) => r.id)).toEqual([b.id])
  })

  it('日期、帳本、帳戶、類型不同時拒絕', () => {
    const a = rec()
    expect('error' in planMerge([a, rec({ date: '2026-03-16' })])).toBe(true)
    expect('error' in planMerge([a, rec({ ledgerId: 'L2' })])).toBe(true)
    expect('error' in planMerge([a, rec({ accountId: 'a2' })])).toBe(true)
    expect('error' in planMerge([a, rec({ type: 'income' })])).toBe(true)
    expect('error' in planMerge([a])).toBe(true)
  })

  it('轉帳、調整、分帳、週期產生的不能合併', () => {
    const a = rec()
    expect('error' in planMerge([a, rec({ type: 'transfer' })])).toBe(true)
    expect('error' in planMerge([a, rec({ adjust: true })])).toBe(true)
    expect('error' in planMerge([a, rec({ recurringId: 'x' })])).toBe(true)
    expect('error' in planMerge([a, rec({ split: { mode: 'even', shares: [] } })])).toBe(true)
  })

  it('商家不同時標記出來', () => {
    const plan = planMerge([rec({ merchantId: 'm1' }), rec({ merchantId: 'm2' })])
    expect('error' in plan).toBe(false)
    if (!('error' in plan)) expect(plan.merchantDiffers).toBe(true)
  })
})
