import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { inventoryService } from '../../services/inventoryService'
import { toApiError } from '../../services/errors'
import { REASONS, toAdjustmentInput, validateAdjustment } from '../../validation/adjustment'
import type { AdjustmentFormValues } from '../../validation/adjustment'
import type { AdjustmentReason, InventoryMovement } from '../../types/api'
import { formatQuantity, UNIT_SHORT } from '../../utils/format'
import type { AdjustableProduct } from './AdjustStockDialog'

const SHORT_LABEL: Record<AdjustmentReason, string> = {
  RECEIVED: 'Received',
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  LOST: 'Lost',
  FOUND: 'Found',
  COUNT_CORRECTION: 'Count correction',
  OTHER: 'Other',
}

const DIRECTION_HINT = { decrease: 'Removes stock.', increase: 'Adds stock.', either: 'Either direction.' } as const

const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * Side panel for one product: reason, amount, note and an explicit "I've checked this" before
 * posting. The before → after preview is arithmetic on the number shown; the server recalculates
 * under a row lock and records the truth.
 */
export function AdjustStockPanel({
  product,
  onAdjusted,
}: {
  product: AdjustableProduct
  onAdjusted: (movement: InventoryMovement) => void
}) {
  // receiving a delivery is the everyday case, so the panel opens ready for it
  const [values, setValues] = useState<AdjustmentFormValues>({ reasonCode: 'RECEIVED', mode: 'change', amount: '', note: '' })
  const [checked, setChecked] = useState(false)

  const reason = REASONS.find((r) => r.value === values.reasonCode)!
  const amount = Number(values.amount)
  const after = values.mode === 'count' ? amount : round(product.stockQuantity + (Number.isNaN(amount) ? 0 : amount))
  const errors = validateAdjustment(values, product.unit, product.stockQuantity)
  // don't greet an empty field with an error; complain once something is typed
  const amountError = values.amount.trim() === '' ? null : errors.amount
  const firstError = amountError ?? (errors.note ? `Add a note — it is required for ${SHORT_LABEL[values.reasonCode].toLowerCase()}.` : null)

  const mutation = useMutation({
    mutationFn: () => inventoryService.adjust(toAdjustmentInput(product.id, values)),
    onSuccess: onAdjusted,
  })
  const serverError = mutation.isError ? toApiError(mutation.error) : null

  const setReason = (code: AdjustmentReason) => {
    setChecked(false)
    setValues((current) => {
      // a count starts from what the system thinks is on the shelf, so only the difference needs typing
      if (code === 'COUNT_CORRECTION')
        return { ...current, reasonCode: code, mode: 'count', amount: String(Math.max(product.stockQuantity, 0)) }
      // other reasons enter a difference; start from nothing so the sign is a deliberate choice
      return { ...current, reasonCode: code, mode: 'change', amount: current.mode === 'change' ? current.amount : '' }
    })
  }

  const setMode = (mode: 'change' | 'count') => {
    setChecked(false)
    setValues((c) => ({ ...c, mode, amount: mode === 'count' ? String(Math.max(product.stockQuantity, 0)) : '' }))
  }

  const step = (delta: number) => {
    setChecked(false)
    const current = Number.isNaN(amount) ? 0 : amount
    let next = round(current + delta)
    if (values.mode === 'count') next = Math.max(next, 0)
    setValues((c) => ({ ...c, amount: String(next) }))
  }

  // adding received stock is low-risk; removals and corrections still need the explicit tick
  const needsCheck = values.reasonCode !== 'RECEIVED'
  const canPost = Object.keys(errors).length === 0 && (checked || !needsCheck) && !mutation.isPending
  const receiving = values.reasonCode === 'RECEIVED'
  const segment = (active: boolean) =>
    `h-9 flex-1 rounded-[6px] text-sm transition ${active ? 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)]' : 'text-slate-600 hover:text-ink'}`

  return (
    <form
      aria-label={`Adjust stock: ${product.name}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (canPost) mutation.mutate()
      }}
      className="card flex flex-col gap-4 p-5"
    >
      <div>
        <p className="eyebrow !text-slate-600">Adjust stock</p>
        <h2 className="mt-1.5 text-[19px] leading-snug font-semibold tracking-[-0.03em]">{product.name}</h2>
        <p className="mt-1 font-mono text-xs text-slate-500 uppercase">
          On hand <span className="num">{formatQuantity(product.stockQuantity)}</span> {UNIT_SHORT[product.unit]}
        </p>
      </div>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Reason</legend>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={values.reasonCode === r.value}
              onClick={() => setReason(r.value)}
              className={`h-9 rounded-full px-3.5 text-sm transition ${
                values.reasonCode === r.value ? 'bg-ink text-white' : 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50'
              }`}
            >
              {SHORT_LABEL[r.value]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {DIRECTION_HINT[reason.direction]} {reason.noteRequired ? 'Note required.' : reason.hint + '.'}
        </p>
      </fieldset>

      {values.reasonCode === 'COUNT_CORRECTION' && (
        <div role="group" aria-label="How to enter the correction" className="flex gap-1 rounded-[8px] bg-slate-100 p-1">
          <button type="button" aria-pressed={values.mode === 'change'} className={segment(values.mode === 'change')} onClick={() => setMode('change')}>
            Change by
          </button>
          <button type="button" aria-pressed={values.mode === 'count'} className={segment(values.mode === 'count')} onClick={() => setMode('count')}>
            Counted quantity
          </button>
        </div>
      )}

      <div>
        <div className="flex h-12 items-center rounded-[8px] bg-card shadow-[0_0_0_1px_var(--color-slate-200)]">
          <button type="button" aria-label="Decrease" onClick={() => step(-1)} className="h-full w-11 text-lg text-ink hover:bg-slate-50">
            −
          </button>
          <input
            aria-label={values.mode === 'count' ? 'Counted quantity' : receiving ? 'Quantity received' : 'Quantity change'}
            inputMode="decimal"
            placeholder={receiving ? 'How many arrived?' : '0'}
            value={values.amount}
            onChange={(event) => {
              setChecked(false)
              setValues((c) => ({ ...c, amount: event.target.value }))
            }}
            className="num h-full min-w-0 flex-1 bg-transparent text-center text-2xl font-semibold text-ink outline-none placeholder:text-base placeholder:font-normal placeholder:text-slate-400"
          />
          <button type="button" aria-label="Increase" onClick={() => step(1)} className="h-full w-11 text-lg text-ink hover:bg-slate-50">
            +
          </button>
        </div>
        {receiving && (
          <div className="mt-2 flex gap-1.5" role="group" aria-label="Quick add">
            {[1, 6, 12, 24].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => step(n)}
                className="num h-8 flex-1 rounded-[6px] bg-card text-[13px] text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50"
              >
                +{n}
              </button>
            ))}
          </div>
        )}
        <p className="num mt-2.5 flex justify-between text-sm">
          <span className="text-slate-600">{receiving ? 'New stock' : 'Result'}</span>
          <span>
            <span className="text-slate-400">{formatQuantity(product.stockQuantity)}</span>
            <span className="mx-1.5 text-slate-400">→</span>
            <strong className="font-semibold">{Number.isNaN(after) ? '—' : formatQuantity(after)}</strong>
          </span>
        </p>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">
          Note <span className="block font-normal text-slate-500">{reason.noteRequired ? '(required)' : '(optional)'}</span>
        </span>
        <textarea
          rows={receiving ? 1 : 3}
          maxLength={255}
          placeholder={receiving ? 'Supplier or invoice number' : 'What happened?'}
          value={values.note}
          onChange={(event) => setValues((c) => ({ ...c, note: event.target.value }))}
          className="resize-y rounded-[6px] border border-slate-200 bg-card px-3 py-2.5 text-sm text-ink placeholder:text-slate-400 focus:border-ink focus:ring-4 focus:ring-[#0062d1]/15 focus:outline-none"
        />
      </label>

      {needsCheck && (
        <label className="flex items-start gap-2.5 text-[13px] leading-snug text-slate-600">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
          />
          I've checked this. It posts a ledger movement under my name and can't be undone.
        </label>
      )}

      {(firstError || serverError) && (
        <p role="alert" className="flex gap-2 text-[13px] leading-snug text-red-600">
          <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
          {serverError ? serverError.message : firstError}
        </p>
      )}

      <button
        type="submit"
        disabled={!canPost}
        className="h-11 rounded-[8px] bg-ink text-[15px] font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
      >
        {mutation.isPending ? 'Posting…' : receiving ? 'Add to stock' : 'Post adjustment'}
      </button>
    </form>
  )
}
