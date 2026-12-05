import { describe, expect, it } from 'vitest'
import { toAdjustmentInput, validateAdjustment, type AdjustmentFormValues } from './adjustment'

const v = (over: Partial<AdjustmentFormValues>): AdjustmentFormValues => ({ reasonCode: 'DAMAGED', mode: 'change', amount: '-1', note: '', ...over })

describe('validateAdjustment', () => {
  it('requires the sign to match the reason', () => {
    expect(validateAdjustment(v({ amount: '2' }), 'PIECE').amount).toMatch(/removes stock/)
    expect(validateAdjustment(v({ reasonCode: 'FOUND', amount: '-2' }), 'PIECE').amount).toMatch(/adds stock/)
    expect(validateAdjustment(v({ amount: '-2' }), 'PIECE')).toEqual({})
  })
  it('rejects zero and blank changes', () => {
    expect(validateAdjustment(v({ amount: '0' }), 'PIECE').amount).toMatch(/zero/)
    expect(validateAdjustment(v({ amount: '' }), 'PIECE').amount).toBeDefined()
  })
  it('requires a note only for Other', () => {
    expect(validateAdjustment(v({ reasonCode: 'COUNT_CORRECTION', amount: '3' }), 'PIECE')).toEqual({})
    expect(validateAdjustment(v({ reasonCode: 'OTHER', amount: '3' }), 'PIECE').note).toBeDefined()
    expect(validateAdjustment(v({ reasonCode: 'OTHER', amount: '3', note: 'why' }), 'PIECE')).toEqual({})
  })
  it('enforces whole units and non-negative counts', () => {
    expect(validateAdjustment(v({ amount: '-1.5' }), 'BOX').amount).toMatch(/whole/)
    expect(validateAdjustment(v({ amount: '-1.5' }), 'KG')).toEqual({})
    expect(validateAdjustment(v({ reasonCode: 'COUNT_CORRECTION', mode: 'count', amount: '-1', note: 'n' }), 'PIECE').amount).toMatch(/negative/)
  })
  it('builds count and change requests with confirmation', () => {
    expect(toAdjustmentInput('p', v({ mode: 'count', reasonCode: 'COUNT_CORRECTION', amount: '7', note: 'n' }))).toMatchObject({ countedQuantity: 7, confirmed: true })
    expect(toAdjustmentInput('p', v({}))).toMatchObject({ quantityChange: -1, confirmed: true })
  })
})
