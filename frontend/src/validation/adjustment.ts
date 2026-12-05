import { z } from 'zod'
import type { AdjustmentInput, AdjustmentReason, UnitOfMeasure } from '../types/api'

export const REASONS: { value: AdjustmentReason; label: string; direction: 'decrease' | 'increase' | 'either'; noteRequired: boolean; hint: string }[] = [
  { value: 'RECEIVED', label: 'Received', direction: 'increase', noteRequired: false, hint: 'A delivery or new stock arrived' },
  { value: 'DAMAGED', label: 'Damaged', direction: 'decrease', noteRequired: false, hint: 'Broken or spoiled in store or in transit' },
  { value: 'EXPIRED', label: 'Expired', direction: 'decrease', noteRequired: false, hint: 'Past its date' },
  { value: 'LOST', label: 'Lost or stolen', direction: 'decrease', noteRequired: false, hint: 'Missing from the shelf or stockroom' },
  { value: 'FOUND', label: 'Found', direction: 'increase', noteRequired: false, hint: 'Stock turned up that was not recorded' },
  { value: 'COUNT_CORRECTION', label: 'Stock count correction', direction: 'either', noteRequired: false, hint: 'Match the system to a physical count' },
  { value: 'OTHER', label: 'Other', direction: 'either', noteRequired: true, hint: 'Anything else; explain below' },
]

const decimal = z
  .string()
  .trim()
  .regex(/^-?\d{0,8}(\.\d{0,3})?$/, 'Enter a number (max 3 decimals)')

export const adjustmentSchema = z.object({
  reasonCode: z.enum(['RECEIVED', 'DAMAGED', 'EXPIRED', 'LOST', 'FOUND', 'COUNT_CORRECTION', 'OTHER']),
  mode: z.enum(['change', 'count']),
  amount: decimal,
  note: z.string().trim().max(255, 'At most 255 characters'),
})

export type AdjustmentFormValues = z.infer<typeof adjustmentSchema>

const WHOLE: UnitOfMeasure[] = ['PIECE', 'PACKET', 'BOX', 'DOZEN']

/**
 * Client-side checks that mirror the server; returns field errors or an empty object. Pass the
 * stock on hand to also refuse a change that would take stock below zero.
 */
export function validateAdjustment(
  values: AdjustmentFormValues,
  unit: UnitOfMeasure,
  stockOnHand?: number,
): Partial<Record<'amount' | 'note', string>> {
  const errors: Partial<Record<'amount' | 'note', string>> = {}
  const reason = REASONS.find((r) => r.value === values.reasonCode)!
  const amount = Number(values.amount)

  if (values.amount.trim() === '' || Number.isNaN(amount)) {
    errors.amount = values.mode === 'count' ? 'Enter the counted quantity' : 'Enter the quantity'
  } else if (values.mode === 'count') {
    if (amount < 0) errors.amount = 'A count cannot be negative'
  } else {
    if (amount === 0) errors.amount = 'The change cannot be zero'
    else if (reason.direction === 'decrease' && amount > 0) errors.amount = `${reason.label} removes stock: enter a negative number`
    else if (reason.direction === 'increase' && amount < 0) errors.amount = `${reason.label} adds stock: enter a positive number`
    else if (stockOnHand !== undefined && stockOnHand + amount < 0)
      errors.amount = `Only ${stockOnHand} in stock: stock cannot go below zero`
  }
  if (!errors.amount && WHOLE.includes(unit) && !Number.isInteger(amount)) {
    errors.amount = 'This product is counted in whole units'
  }
  if (reason.noteRequired && values.note.trim() === '') errors.note = 'An explanatory note is required'
  return errors
}

export function toAdjustmentInput(productId: string, values: AdjustmentFormValues): AdjustmentInput {
  const amount = Number(values.amount)
  return {
    productId,
    reasonCode: values.reasonCode,
    ...(values.mode === 'count' ? { countedQuantity: amount } : { quantityChange: amount }),
    note: values.note || null,
    confirmed: true,
  }
}
