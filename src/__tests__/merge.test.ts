import { describe, expect, it } from 'vitest'
import { planMerge, planSplit } from '@/lib/merge'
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

describe('planSplit', () => {
  it('第一個品項留在原記錄，其餘各成一筆', () => {
    const r = rec({ lines: [line(50), line(30), line(20)], note: '午餐', merchantId: 'm1', companions: ['x'], createdAt: 1000 })
    const plan = planSplit(r)
    if ('error' in plan) throw new Error(plan.error)
    expect(plan.keep.id).toBe(r.id)
    expect(plan.keep.total).toBe(50)
    expect(plan.keep.note).toBe('午餐')
    expect(plan.added.map((a) => a.total)).toEqual([30, 20])
    expect(plan.added.every((a) => a.id !== r.id && a.note === undefined && a.merchantId === 'm1' && a.date === r.date)).toBe(true)
    expect(plan.added.map((a) => a.createdAt)).toEqual([999, 998])
  })

  it('手動排過位置的記錄，拆出來的排在它後面、下一筆前面', () => {
    const plan = planSplit(rec({ lines: [line(1), line(2), line(3)], pos: 4 }))
    if ('error' in plan) throw new Error(plan.error)
    const ps = plan.added.map((a) => a.pos!)
    expect(ps[0]).toBeGreaterThan(4)
    expect(ps[1]).toBeGreaterThan(ps[0]!)
    expect(ps[1]).toBeLessThan(5)
  })

  it('單品項、轉帳、分帳、週期產生的不能拆', () => {
    expect('error' in planSplit(rec())).toBe(true)
    expect('error' in planSplit(rec({ type: 'transfer', lines: [line(1), line(2)] }))).toBe(true)
    expect('error' in planSplit(rec({ lines: [line(1), line(2)], split: { mode: 'even', shares: [] } }))).toBe(true)
    expect('error' in planSplit(rec({ lines: [line(1), line(2)], recurringId: 'x' }))).toBe(true)
  })
})
