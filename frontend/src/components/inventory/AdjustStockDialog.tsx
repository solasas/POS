import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Alert } from '../ui/feedback'
import { SelectField, TextField } from '../ui/fields'
import { inventoryService } from '../../services/inventoryService'
import { toApiError } from '../../services/errors'
import { REASONS, toAdjustmentInput, validateAdjustment } from '../../validation/adjustment'
import type { AdjustmentFormValues } from '../../validation/adjustment'
import type { AdjustmentReason, InventoryMovement, UnitOfMeasure } from '../../types/api'
import { formatQuantity, UNIT_SHORT } from '../../utils/format'

export interface AdjustableProduct {
  id: string
  name: string
  unit: UnitOfMeasure
  stockQuantity: number
}

interface AdjustStockDialogProps {
  product: AdjustableProduct
  onClose: () => void
  onAdjusted: (movement: InventoryMovement) => void
}

/**
 * Two steps: enter the correction, then explicitly confirm it. The preview of "on hand before → after"
 * is arithmetic on the number shown; the server recalculates under a row lock and records the truth.
 */
export function AdjustStockDialog({ product, onClose, onAdjusted }: AdjustStockDialogProps) {
  const [values, setValues] = useState<AdjustmentFormValues>({ reasonCode: 'DAMAGED', mode: 'change', amount: '', note: '' })
  const [errors, setErrors] = useState<Partial<Record<'amount' | 'note', string>>>({})
  const [confirming, setConfirming] = useState(false)

  const reason = REASONS.find((r) => r.value === values.reasonCode)!
  const amount = Number(values.amount)
  const after =
    values.mode === 'count' ? amount : Math.round((product.stockQuantity + amount) * 1000) / 1000

  const mutation = useMutation({
    mutationFn: () => inventoryService.adjust(toAdjustmentInput(product.id, values)),
    onSuccess: onAdjusted,
    onError: (error) => {
      const apiError = toApiError(error)
      setConfirming(false)
      setErrors({
        amount: apiError.fieldErrors.quantityChange ?? apiError.fieldErrors.countedQuantity,
        note: apiError.fieldErrors.note,
      })
    },
  })

  const setReason = (code: AdjustmentReason) =>
    setValues((current) => ({
      ...current,
      reasonCode: code,
      mode: code === 'COUNT_CORRECTION' ? current.mode : 'change',
    }))

  const review = () => {
    const found = validateAdjustment(values, product.unit, product.stockQuantity)
    setErrors(found)
    if (Object.keys(found).length === 0) setConfirming(true)
  }

  const serverError =
    mutation.isError && !errors.amount && !errors.note ? toApiError(mutation.error).message : null

  return (
    <Modal title={`Adjust stock: ${product.name}`} onClose={onClose} locked={mutation.isPending}>
      {!confirming ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            review()
          }}
          className="space-y-4"
        >
          <p className="text-sm text-slate-600">
            On hand now:{' '}
            <strong className="num">
              {formatQuantity(product.stockQuantity)} {UNIT_SHORT[product.unit]}
            </strong>
          </p>

          <SelectField
            label="Reason"
            hint={reason.hint}
            value={values.reasonCode}
            onChange={(event) => setReason(event.target.value as AdjustmentReason)}
          >
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </SelectField>

          {values.reasonCode === 'COUNT_CORRECTION' && (
            <fieldset className="flex gap-4 text-sm">
              <legend className="sr-only">How to enter the correction</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="adjust-mode"
                  checked={values.mode === 'count'}
                  onChange={() => setValues((c) => ({ ...c, mode: 'count', amount: '' }))}
                />
                I counted the shelf
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="adjust-mode"
                  checked={values.mode === 'change'}
                  onChange={() => setValues((c) => ({ ...c, mode: 'change', amount: '' }))}
                />
                Enter the difference
              </label>
            </fieldset>
          )}

          <TextField
            label={values.mode === 'count' ? 'Counted quantity' : 'Quantity change'}
            hint={
              values.mode === 'count'
                ? 'The system works out the difference from what is on hand.'
                : reason.direction === 'decrease'
                  ? 'Enter a negative number, e.g. -3.'
                  : reason.direction === 'increase'
                    ? 'Enter a positive number.'
                    : 'Positive adds stock, negative removes it.'
            }
            inputMode="decimal"
            value={values.amount}
            onChange={(event) => setValues((c) => ({ ...c, amount: event.target.value }))}
            error={errors.amount}
          />

          <TextField
            label={reason.noteRequired ? 'Note (required)' : 'Note (optional)'}
            value={values.note}
            maxLength={255}
            onChange={(event) => setValues((c) => ({ ...c, note: event.target.value }))}
            error={errors.note}
          />

          {serverError && <Alert>{serverError}</Alert>}

          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Review adjustment</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="rounded-lg bg-slate-100 p-4 text-center">
            <p className="text-xs tracking-wide text-slate-500 uppercase">{product.name}</p>
            <p className="num mt-2 font-display text-3xl font-bold text-ink">
              {formatQuantity(product.stockQuantity)}
              <span className="mx-3 text-slate-400">→</span>
              {formatQuantity(after)} {UNIT_SHORT[product.unit]}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              {reason.label}
              {values.note.trim() && ` · ${values.note.trim()}`}
            </p>
          </div>
          <p className="text-sm text-slate-600">
            This writes a permanent entry to the inventory history. It cannot be edited or deleted; a mistake is
            fixed with another adjustment.
          </p>
          {mutation.isError && <Alert>{toApiError(mutation.error).message}</Alert>}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={mutation.isPending}>
              Back
            </Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Confirm adjustment'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
