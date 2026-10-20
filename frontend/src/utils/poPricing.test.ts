import { estimateLine, estimateOrder } from './poPricing'

describe('purchase order estimate', () => {
  it('matches the server maths: gross, discount, tax on the discounted amount, line total', () => {
    // 3 x 12.50 = 37.50, discount 2.50, 5% tax on 35.00 = 1.75 -> 36.75
    expect(estimateLine('3', '12.50', '2.50', '5')).toEqual({
      gross: '37.50',
      discount: '2.50',
      tax: '1.75',
      total: '36.75',
    })
  })

  it('handles fractional weights and rounds half up per line', () => {
    // 2.5 kg x 60.00 = 150.00 ; 0.333 x 1.99 = 0.66267 -> 0.66 ; 0.5 x 0.05 = 0.025 -> 0.03
    expect(estimateLine('2.5', '60.00', '', '')?.total).toBe('150.00')
    expect(estimateLine('0.333', '1.99', '', '')?.gross).toBe('0.66')
    expect(estimateLine('0.5', '0.05', '', '')?.gross).toBe('0.03')
    // tax 5% of 0.10 = 0.005 -> 0.01 (half up)
    expect(estimateLine('1', '0.10', '', '5')?.tax).toBe('0.01')
  })

  it('returns null for blank, malformed, zero or over-discounted input', () => {
    expect(estimateLine('', '5.00', '', '')).toBeNull()
    expect(estimateLine('abc', '5.00', '', '')).toBeNull()
    expect(estimateLine('1', '5.001', '', '')).toBeNull()
    expect(estimateLine('0', '5.00', '', '')).toBeNull()
    expect(estimateLine('1', '0', '', '')).toBeNull()
    expect(estimateLine('1', '5.00', '9.00', '')).toBeNull()
  })

  it('sums rounded lines into order totals and reports completeness', () => {
    const a = estimateLine('3', '12.50', '2.50', '5')
    const b = estimateLine('2.5', '60.00', '', '')

    expect(estimateOrder([a, b])).toEqual({
      subtotal: '187.50',
      discountTotal: '2.50',
      taxTotal: '1.75',
      grandTotal: '186.75',
      complete: true,
    })
    expect(estimateOrder([a, null]).complete).toBe(false)
    expect(estimateOrder([]).complete).toBe(false)
  })
})
