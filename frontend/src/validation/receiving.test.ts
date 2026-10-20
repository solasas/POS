import { describe, expect, it } from 'vitest'
import type { PurchaseOrderItem } from '../types/api'
import { receivingSchema, toReceiptInput } from './receiving'

const item = (over: Partial<PurchaseOrderItem> = {}): PurchaseOrderItem => ({
  id: 'i1', lineNumber: 1, productId: 'p1', productName: 'Milk', sku: 'MILK', unit: 'PIECE',
  orderedQuantity: 10, receivedQuantity: 4, outstandingQuantity: 6, unitCost: 1, discountAmount: 0,
  taxRatePercent: 0, taxAmount: 0, lineTotal: 10, ...over,
})
const values = (line: Partial<{ delivered: string; accepted: string; rejected: string; reason: string }>) => ({
  deliveryNoteNumber: '', notes: '',
  lines: [{ purchaseOrderItemId: 'i1', delivered: '', accepted: '', rejected: '', reason: '', ...line }],
})
const messages = (items: PurchaseOrderItem[], v: ReturnType<typeof values>) => {
  const r = receivingSchema(items).safeParse(v)
  return r.success ? [] : r.error.issues.map((i) => i.message)
}

describe('receivingSchema', () => {
  it('accepts a balanced partial delivery', () => {
    expect(messages([item()], values({ delivered: '5', accepted: '5', rejected: '0' }))).toEqual([])
  })
  it('requires delivered = accepted + rejected', () => {
    expect(messages([item()], values({ delivered: '5', accepted: '3', rejected: '1' }))).toContain('Delivered must equal accepted plus rejected')
  })
  it('rejects accepting more than outstanding', () => {
    expect(messages([item()], values({ delivered: '7', accepted: '7' }))).toContain('Only 6 still outstanding')
  })
  it('requires a note for rejected goods', () => {
    expect(messages([item()], values({ delivered: '2', accepted: '1', rejected: '1' }))).toContain('Add a note explaining the rejection')
    expect(messages([item()], values({ delivered: '2', accepted: '1', rejected: '1', reason: 'Dented' }))).toEqual([])
  })
  it('rejects fractions for countable units but allows them for weights', () => {
    expect(messages([item()], values({ delivered: '1.5', accepted: '1.5' }))).toContain('Whole numbers only for this unit')
    expect(messages([item({ unit: 'KG' })], values({ delivered: '1.5', accepted: '1.5' }))).toEqual([])
  })
  it('needs at least one delivered line', () => {
    expect(messages([item()], values({}))).toContain('Enter a delivered quantity for at least one line')
  })
  it('maps only delivered lines into the request', () => {
    const input = toReceiptInput({ ...values({ delivered: '2', accepted: '1', rejected: '1', reason: 'Dented' }), deliveryNoteNumber: 'DN-1' })
    expect(input.lines).toEqual([{ purchaseOrderItemId: 'i1', deliveredQuantity: 2, acceptedQuantity: 1, rejectedQuantity: 1, discrepancyReason: 'Dented' }])
    expect(input.deliveryNoteNumber).toBe('DN-1')
  })
})
