import { z } from 'zod'
import { UNITS } from '../types/api'
import type { PurchaseOrderInput, UnitOfMeasure } from '../types/api'
import { estimateLine } from '../utils/poPricing'

const WHOLE: UnitOfMeasure[] = ['PIECE', 'PACKET', 'BOX', 'DOZEN']

const lineSchema = z
  .object({
    productId: z.string().min(1),
    productName: z.string(),
    sku: z.string(),
    unit: z.enum(UNITS),
    quantity: z.string().trim(),
    unitCost: z.string().trim(),
    discountAmount: z.string().trim(),
    taxRatePercent: z.string().trim(),
  })
  .superRefine((line, ctx) => {
    let issues = 0
    const issue = (path: string, message: string) => {
      issues += 1
      ctx.addIssue({ code: 'custom', path: [path], message })
    }

    if (!/^\d+(\.\d{1,3})?$/.test(line.quantity) || Number(line.quantity) <= 0) {
      issue('quantity', 'Enter a quantity above 0 (max 3 decimals)')
    } else if (WHOLE.includes(line.unit) && !Number.isInteger(Number(line.quantity))) {
      issue('quantity', 'Whole numbers only for this unit')
    }
    if (!/^\d+(\.\d{1,2})?$/.test(line.unitCost) || Number(line.unitCost) <= 0) {
      issue('unitCost', 'Enter the supplier cost above 0 (max 2 decimals)')
    }
    if (line.discountAmount !== '' && !/^\d+(\.\d{1,2})?$/.test(line.discountAmount)) {
      issue('discountAmount', 'Enter an amount (max 2 decimals)')
    }
    if (line.taxRatePercent !== '' && (!/^\d+(\.\d{1,2})?$/.test(line.taxRatePercent) || Number(line.taxRatePercent) > 100)) {
      issue('taxRatePercent', 'Enter 0–100 (max 2 decimals)')
    }
    // an over-large discount is the one case where every field is individually valid
    if (
      issues === 0 &&
      estimateLine(line.quantity, line.unitCost, line.discountAmount, line.taxRatePercent) === null
    ) {
      issue('discountAmount', 'Discount cannot exceed the line amount')
    }
  })

export const purchaseOrderFormSchema = z.object({
  supplierId: z.string().min(1, 'Choose a supplier'),
  expectedDeliveryDate: z.string(),
  notes: z.string().trim().max(1000, 'At most 1000 characters'),
  items: z.array(lineSchema).min(1, 'Add at least one product'),
})

export type PurchaseOrderFormValues = z.infer<typeof purchaseOrderFormSchema>
export type PurchaseOrderLineValues = PurchaseOrderFormValues['items'][number]

/** Status, totals and approval details are never sent: the server decides them. */
export function toPurchaseOrderInput(values: PurchaseOrderFormValues): PurchaseOrderInput {
  return {
    supplierId: values.supplierId,
    expectedDeliveryDate: values.expectedDeliveryDate || null,
    notes: values.notes || null,
    items: values.items.map((line) => ({
      productId: line.productId,
      quantity: Number(line.quantity),
      unitCost: Number(line.unitCost),
      ...(line.discountAmount !== '' ? { discountAmount: Number(line.discountAmount) } : {}),
      ...(line.taxRatePercent !== '' ? { taxRatePercent: Number(line.taxRatePercent) } : {}),
    })),
  }
}
