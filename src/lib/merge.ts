import { db, remove, save, saveMany } from '@/db'
import type { Rec } from '@/db/types'
import { uid } from './id'
import { compareRecords } from './order'

export type MergePlan =
  | { error: string }
  | {
      /** the record that stays, now holding every item */
      merged: Rec
      /** the others, which go away */
      rest: Rec[]
      /** the records named different merchants: the first one's is kept */
      merchantDiffers: boolean
    }

/** Fold several records of one receipt into the first of them (the topmost of the day), which then has many items. */
export function planMerge(recs: Rec[]): MergePlan {
  if (recs.length < 2) return { error: '請選兩筆以上的記錄' }
  const [first, ...rest] = [...recs].sort(compareRecords) as [Rec, ...Rec[]]
  if (recs.some((r) => r.type === 'transfer')) return { error: '轉帳不能合併' }
  if (recs.some((r) => r.adjust)) return { error: '餘額調整不能合併' }
  if (recs.some((r) => r.type !== first.type)) return { error: '收入和支出不能合併，請分開選取' }
  if (recs.some((r) => r.split)) return { error: '有分帳的記錄不能合併' }
  if (recs.some((r) => r.recurringId)) return { error: '週期或分期產生的記錄不能合併' }
  if (recs.some((r) => r.date !== first.date)) return { error: '日期不同的記錄不能合併' }
  if (recs.some((r) => r.ledgerId !== first.ledgerId)) return { error: '帳本不同的記錄不能合併' }
  if (recs.some((r) => r.accountId !== first.accountId)) return { error: '帳戶不同的記錄不能合併' }

  const all = [first, ...rest]
  const merchants = [...new Set(all.map((r) => r.merchantId).filter(Boolean))]
  const notes = [...new Set(all.map((r) => r.note?.trim()).filter(Boolean))] as string[]
  const companions = [...new Set(all.flatMap((r) => r.companions ?? []))]
  const lines = all.flatMap((r) => r.lines)
  const merged: Rec = {
    ...first,
    merchantId: first.merchantId ?? (merchants[0] as string | undefined),
    lines,
    total: lines.reduce((n, l) => n + l.amount, 0),
    note: notes.length ? notes.join('、') : undefined,
    companions: companions.length ? companions : undefined,
  }
  return { merged, rest, merchantDiffers: merchants.length > 1 }
}

/** Write a plan: the first record takes every item and photo, the others are deleted. */
export async function applyMerge(plan: Extract<MergePlan, { merged: Rec }>) {
  const { merged, rest } = plan
  for (const r of rest) {
    // photos get new ids under the kept record, so the cloud copies follow without being moved
    const photos = await db.images.where('recordId').equals(r.id).toArray()
    const now = Date.now()
    await db.images.bulkPut(photos.map((p, i) => ({ id: uid(), recordId: merged.id, blob: p.blob, createdAt: now + i })))
    await db.images.bulkDelete(photos.map((p) => p.id))
    await db.imageTrash.bulkPut(photos.map((p) => ({ id: p.id })))
  }
  await save('records', merged)
  for (const r of rest) await remove('records', r.id)
}

export type SplitPlan = { error: string } | { keep: Rec; added: Rec[] }

/**
 * Take a many-item record apart: the first item stays in the record (which keeps its note and photos), every other item
 * becomes a record of its own on the same day, in the same ledger and account, with the same merchant and companions.
 */
export function planSplit(r: Rec): SplitPlan {
  if (r.type === 'transfer' || r.adjust) return { error: '這種記錄沒有品項可以拆' }
  if (r.lines.length < 2) return { error: '只有一個品項，不用拆' }
  if (r.split) return { error: '有分帳的記錄不能拆開' }
  if (r.recurringId) return { error: '週期或分期產生的記錄不能拆開' }
  const [first, ...others] = r.lines as [Rec['lines'][number], ...Rec['lines']]
  const at = r.createdAt ?? r.updatedAt
  const keep: Rec = { ...r, lines: [first], total: first.amount }
  // each one sits just under the one before it, as the items were listed
  const added = others.map((l, i): Rec => ({
    ...r,
    id: uid(),
    lines: [l],
    total: l.amount,
    note: undefined,
    createdAt: at - (i + 1),
    // a record placed by hand: the new ones go between it and the next, in order
    ...(r.pos === undefined ? {} : { pos: r.pos + (i + 1) / (others.length + 1) }),
  }))
  return { keep, added }
}

/** Write a split. */
export async function applySplit(plan: Extract<SplitPlan, { keep: Rec }>) {
  await saveMany('records', [plan.keep, ...plan.added])
}
