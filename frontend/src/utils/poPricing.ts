/**
 * Browser-side ESTIMATE of a purchase order line, mirroring the server's rules (scale 2, HALF_UP,
 * per line) with integer arithmetic so no floating point is involved. The server's figures are
 * authoritative and replace this estimate once the order is saved.
 */

const toScaled = (value: string, decimals: number): bigint | null => {
  const trimmed = value.trim()
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null
  const [whole, frac = ''] = trimmed.split('.')
  if (frac.length > decimals) return null
  return BigInt(whole + frac.padEnd(decimals, '0'))
}

/** Integer division rounding half up (operands are non-negative). */
const divRound = (numerator: bigint, denominator: bigint): bigint => (numerator * 2n + denominator) / (denominator * 2n)

const format = (paise: bigint): string => {
  const whole = paise / 100n
  const frac = (paise % 100n).toString().padStart(2, '0')
  return `${whole}.${frac}`
}

export interface LineEstimate {
  gross: string
  discount: string
  tax: string
  total: string
}

/** Returns null while any input is blank, malformed or out of range (e.g. discount above the gross). */
export function estimateLine(
  quantity: string,
  unitCost: string,
  discount: string,
  taxRatePercent: string,
): LineEstimate | null {
  const qty = toScaled(quantity, 3)
  const cost = toScaled(unitCost, 2)
  const disc = toScaled(discount.trim() === '' ? '0' : discount, 2)
  const rate = toScaled(taxRatePercent.trim() === '' ? '0' : taxRatePercent, 2)
  if (qty === null || cost === null || disc === null || rate === null || qty === 0n || cost === 0n) return null

  const gross = divRound(qty * cost, 1000n) // qty has 3 decimals
  if (disc > gross) return null
  const taxable = gross - disc
  const tax = divRound(taxable * rate, 10000n) // rate has 2 decimals, expressed in percent
  return { gross: format(gross), discount: format(disc), tax: format(tax), total: format(taxable + tax) }
}

export interface OrderEstimate {
  subtotal: string
  discountTotal: string
  taxTotal: string
  grandTotal: string
  /** True when every line was valid; otherwise the figures cover only the valid lines. */
  complete: boolean
}

export function estimateOrder(lines: (LineEstimate | null)[]): OrderEstimate {
  const parse = (value: string): bigint => BigInt(value.replace('.', ''))
  let subtotal = 0n
  let discount = 0n
  let tax = 0n
  let total = 0n
  let complete = lines.length > 0
  for (const line of lines) {
    if (!line) {
      complete = false
      continue
    }
    subtotal += parse(line.gross)
    discount += parse(line.discount)
    tax += parse(line.tax)
    total += parse(line.total)
  }
  return {
    subtotal: format(subtotal),
    discountTotal: format(discount),
    taxTotal: format(tax),
    grandTotal: format(total),
    complete,
  }
}
