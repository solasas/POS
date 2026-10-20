import { z } from 'zod'
import type { GoodsReceiptInput, PurchaseOrderItem } from '../types/api'

const quantity = z
  .string()
  .trim()
  .regex(/^\d{0,9}(\.\d{0,3})?$/, 'Enter a number (max 3 decimals)')

const lineSchema = z.object({
  purchaseOrderItemId: z.string(),
  delivered: quantity,
  accepted: quantity,
  rejected: quantity,
  reason: z.string().trim().max(500, 'At most 500 characters'),
})

const num = (value: string): number => (value.trim() === '' ? 0 : Number(value))

/**
 * Builds the form schema for one order's outstanding lines. The rules mirror the server's:
 * every delivered unit is accepted or rejected, accepted never exceeds what is still outstanding,
 * countable units are whole numbers, and a rejection needs an explanation. (The server re-checks
 * everything against the locked database rows.)
 */
export function receivingSchema(items: PurchaseOrderItem[]) {
  const byId = new Map(items.map((item) => [item.id, item]))
  return z
    .object({
      deliveryNoteNumber: z.string().trim().max(60, 'At most 60 characters'),
      notes: z.string().trim().max(1000, 'At most 1000 characters'),
      lines: z.array(lineSchema),
    })
    .superRefine((values, ctx) => {
      let anyDelivered = false
      values.lines.forEach((line, index) => {
        const item = byId.get(line.purchaseOrderItemId)
        if (!item) return
        const delivered = num(line.delivered)
        const accepted = num(line.accepted)
        const rejected = num(line.rejected)
        const issue = (field: string, message: string) =>
          ctx.addIssue({ code: 'custom', path: ['lines', index, field], message })

        if (delivered > 0) anyDelivered = true
        const whole = item.unit === 'PIECE' || item.unit === 'PACKET' || item.unit === 'BOX' || item.unit === 'DOZEN'
        if (whole) {
          if (!Number.isInteger(delivered)) issue('delivered', 'Whole numbers only for this unit')
          if (!Number.isInteger(accepted)) issue('accepted', 'Whole numbers only for this unit')
          if (!Number.isInteger(rejected)) issue('rejected', 'Whole numbers only for this unit')
        }
        if (Math.abs(delivered - (accepted + rejected)) > 1e-9) {
          issue('delivered', 'Delivered must equal accepted plus rejected')
        }
        if (accepted > item.outstandingQuantity + 1e-9) {
          issue('accepted', `Only ${item.outstandingQuantity} still outstanding`)
        }
        if (rejected > 0 && line.reason.trim() === '') {
          issue('reason', 'Add a note explaining the rejection')
        }
      })
      if (!anyDelivered) {
        ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Enter a delivered quantity for at least one line' })
      }
    })
}

export type ReceivingFormValues = z.infer<ReturnType<typeof receivingSchema>>

export function toReceiptInput(values: ReceivingFormValues): GoodsReceiptInput {
  return {
    deliveryNoteNumber: values.deliveryNoteNumber || null,
    notes: values.notes || null,
    lines: values.lines
      .filter((line) => num(line.delivered) > 0)
      .map((line) => ({
        purchaseOrderItemId: line.purchaseOrderItemId,
        deliveredQuantity: num(line.delivered),
        acceptedQuantity: num(line.accepted),
        rejectedQuantity: num(line.rejected),
        discrepancyReason: line.reason || null,
      })),
  }
}
