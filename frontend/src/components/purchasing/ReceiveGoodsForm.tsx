import { useMemo, useRef, useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Alert } from '../ui/feedback'
import { toApiError } from '../../services/errors'
import { productService } from '../../services/productService'
import { purchaseOrderService } from '../../services/purchaseOrderService'
import { receivingSchema, toReceiptInput } from '../../validation/receiving'
import type { ReceivingFormValues } from '../../validation/receiving'
import type { GoodsReceipt, PurchaseOrder } from '../../types/api'
import { newIdempotencyKey } from '../../utils/idempotency'
import { formatQuantity } from '../../utils/format'

interface ReceiveGoodsFormProps {
  order: PurchaseOrder
  /** Called with the server's confirmed receipt: the only thing the success screen is built from. */
  onReceived: (receipt: GoodsReceipt) => void
}

const REJECTION_REASONS = ['Damaged', 'Leaking', 'Expired', 'Short-dated', 'Wrong item', 'Not ordered', 'Other']

interface LineState {
  delivered: number
  rejected: number
  reason: string
}

const round = (value: number) => Math.round(value * 1000) / 1000

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const parsed = Number(draft)
    setDraft(null)
    if (draft.trim() === '') onChange(0)
    else if (Number.isFinite(parsed) && parsed >= 0) onChange(round(parsed))
  }
  const button = 'flex h-9 w-8 items-center justify-center text-base text-ink hover:bg-slate-50 disabled:text-slate-300'
  return (
    <div className="inline-flex items-center rounded-[6px] bg-card shadow-[0_0_0_1px_#ebebeb]">
      <button type="button" aria-label={`Decrease ${label}`} disabled={value <= 0} onClick={() => onChange(Math.max(round(value - 1), 0))} className={button}>
        −
      </button>
      <input
        aria-label={label}
        inputMode="decimal"
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
        }}
        className="num h-9 w-11 bg-transparent text-center text-[15px] text-ink outline-none"
      />
      <button type="button" aria-label={`Increase ${label}`} onClick={() => onChange(round(value + 1))} className={button}>
        +
      </button>
    </div>
  )
}

/**
 * Records one delivery. Every delivered unit is accepted into stock or rejected (with a reason):
 * nothing is silently discarded. Only accepted quantities increase stock.
 */
export function ReceiveGoodsForm({ order, onReceived }: ReceiveGoodsFormProps) {
  const queryClient = useQueryClient()
  const submitting = useRef(false)
  const attempt = useRef<{ signature: string; key: string } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [serverLineErrors, setServerLineErrors] = useState<Record<string, string>>({})

  const owedItems = useMemo(() => order.items.filter((item) => item.outstandingQuantity > 0), [order.items])
  const schema = useMemo(() => receivingSchema(order.items), [order.items])
  const [deliveryNote, setDeliveryNote] = useState('')
  const [lines, setLines] = useState<Record<string, LineState>>(() =>
    Object.fromEntries(owedItems.map((item) => [item.id, { delivered: 0, rejected: 0, reason: '' }])),
  )

  // current stock, so the cashier sees what posting will do ("31 → 43")
  const stock = useQueries({
    queries: owedItems.map((item) => ({
      queryKey: ['products', 'detail', item.productId],
      queryFn: () => productService.get(item.productId),
      staleTime: 30_000,
    })),
  })
  const stockById = new Map(owedItems.map((item, index) => [item.id, stock[index]?.data?.stockQuantity]))

  const values: ReceivingFormValues = {
    deliveryNoteNumber: deliveryNote,
    notes: '',
    lines: owedItems.map((item) => {
      const line = lines[item.id]
      return {
        purchaseOrderItemId: item.id,
        delivered: line.delivered ? String(line.delivered) : '',
        accepted: line.delivered ? String(round(Math.max(line.delivered - line.rejected, 0))) : '',
        rejected: line.rejected ? String(line.rejected) : '',
        reason: line.rejected > 0 ? line.reason : '',
      }
    }),
  }
  const parsed = schema.safeParse(values)
  const lineErrors: Record<string, string> = { ...serverLineErrors }
  let nothingDelivered = false
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path.length === 1 && issue.path[0] === 'lines') nothingDelivered = true
      const index = issue.path[1]
      if (issue.path[0] === 'lines' && typeof index === 'number') {
        const item = owedItems[index]
        const line = lines[item.id]
        const message =
          issue.path[2] === 'reason'
            ? `Pick a reason for the ${formatQuantity(line.rejected)} rejected.`
            : line.rejected > line.delivered
              ? 'Rejected cannot be more than delivered.'
              : issue.path[2] === 'accepted'
                ? `Only ${formatQuantity(item.outstandingQuantity)} still owed: reject the extra or reduce delivered.`
                : issue.message
        lineErrors[item.id] ??= message
      }
    }
  }
  const invalidLines = Object.keys(lineErrors).length

  const mutation = useMutation({
    mutationFn: async () => {
      const input = toReceiptInput(values)
      const signature = JSON.stringify(input)
      // one key per logical delivery: retrying the same entries returns the original receipt
      if (attempt.current?.signature !== signature) attempt.current = { signature, key: newIdempotencyKey() }
      return purchaseOrderService.receive(order.id, input, attempt.current.key)
    },
    onSuccess: (receipt) => {
      attempt.current = null
      queryClient.invalidateQueries({ queryKey: ['purchase-order', order.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
      queryClient.invalidateQueries({ queryKey: ['inventory'] })
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onReceived(receipt)
    },
    onError: (error) => {
      const apiError = toApiError(error)
      const mapped: Record<string, string> = {}
      for (const [field, message] of Object.entries(apiError.fieldErrors)) {
        const match = /^lines\.(.+)$/.exec(field)
        if (match && lines[match[1]]) mapped[match[1]] = message
      }
      setServerLineErrors(mapped)
      if (Object.keys(mapped).length === 0) {
        setFormError(
          apiError.status === 409
            ? `${apiError.message} The order may have changed; reload it and check what is still owed.`
            : apiError.message,
        )
      }
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const canPost = parsed.success && Object.keys(serverLineErrors).length === 0 && !mutation.isPending
  const post = () => {
    if (!canPost || submitting.current) return
    submitting.current = true
    setFormError(null)
    mutation.mutate()
  }

  const update = (id: string, change: Partial<LineState>) => {
    setServerLineErrors((current) => {
      if (!current[id]) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    setLines((current) => ({ ...current, [id]: { ...current[id], ...change } }))
  }
  const fillOwed = () =>
    setLines(Object.fromEntries(owedItems.map((item) => [item.id, { delivered: item.outstandingQuantity, rejected: 0, reason: '' }])))

  const accepted = (id: string) => round(Math.max(lines[id].delivered - lines[id].rejected, 0))
  const increases = owedItems.filter((item) => accepted(item.id) > 0)
  const stillOwed = owedItems
    .map((item) => round(item.outstandingQuantity - Math.min(accepted(item.id), item.outstandingQuantity)))
    .filter((owed) => owed > 0)
  const unitsStillOwed = round(stillOwed.reduce((sum, owed) => sum + owed, 0))

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        post()
      }}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs text-slate-600 uppercase">
            <Link to={`/purchase-orders/${order.id}`} className="text-link hover:underline">
              {order.poNumber}
            </Link>{' '}
            · {order.supplier.name}
          </span>
          <h1 className="text-4xl leading-tight font-semibold tracking-[-0.05em]">Receive delivery</h1>
        </div>
        <label className="flex w-full max-w-[226px] flex-col gap-1.5">
          <span className="text-[13px] font-medium">Delivery note (optional)</span>
          <input
            value={deliveryNote}
            maxLength={60}
            onChange={(event) => setDeliveryNote(event.target.value)}
            placeholder="DN-"
            className="h-10 rounded-[6px] border border-slate-200 bg-card px-3 font-mono text-sm text-ink placeholder:text-slate-300 focus:border-ink focus:ring-4 focus:ring-[#0062d1]/15 focus:outline-none"
          />
        </label>
      </div>

      {formError && <Alert>{formError}</Alert>}

      <section aria-label="Lines to receive" className="card overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 font-mono text-xs text-slate-500 uppercase">
              <th scope="col" className="px-5 py-3 font-normal">Product</th>
              <th scope="col" className="px-2 py-3 text-right font-normal">Owed</th>
              <th scope="col" className="px-3 py-3 font-normal">Delivered</th>
              <th scope="col" className="px-3 py-3 font-normal">Rejected</th>
              <th scope="col" className="px-2 py-3 text-right font-normal">Accept</th>
              <th scope="col" className="px-5 py-3 font-normal">
                <span className="flex items-center justify-between gap-3">
                  Reason if rejected
                  <button type="button" onClick={fillOwed} className="font-sans text-[13px] normal-case text-link hover:underline">
                    Fill all owed
                  </button>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {owedItems.map((item) => {
              const line = lines[item.id]
              const error = lineErrors[item.id]
              const accept = accepted(item.id)
              return (
                <tr key={item.id} aria-invalid={error ? true : undefined} className={`border-b border-slate-100 last:border-b-0 ${error ? 'bg-red-50/60' : ''}`}>
                  <td className="px-5 py-3 align-top">
                    <div className="text-[15px] text-ink">{item.productName}</div>
                    <div className="font-mono text-xs text-slate-500">
                      {item.sku} · ORD <span className="num">{formatQuantity(item.orderedQuantity)}</span>
                    </div>
                    {error && (
                      <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[13px] text-red-600">
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-red-500" />
                        {error}
                      </p>
                    )}
                  </td>
                  <td className="num px-2 py-3 pt-4 text-right align-top text-[15px] text-slate-600">{formatQuantity(item.outstandingQuantity)}</td>
                  <td className="px-3 py-3 align-top">
                    <Stepper label={`Delivered for ${item.productName}`} value={line.delivered} onChange={(delivered) => update(item.id, { delivered })} />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Stepper label={`Rejected for ${item.productName}`} value={line.rejected} onChange={(rejected) => update(item.id, { rejected })} />
                  </td>
                  <td
                    className={`num px-2 py-3 pt-4 text-right align-top text-[15px] font-semibold ${
                      error ? 'text-red-600' : accept > 0 ? 'text-success' : 'font-normal text-slate-300'
                    }`}
                  >
                    {formatQuantity(accept)}
                  </td>
                  <td className="px-5 py-3 align-top">
                    <select
                      aria-label={`Reason for rejecting ${item.productName}`}
                      disabled={line.rejected <= 0}
                      value={line.rejected > 0 ? line.reason : ''}
                      onChange={(event) => update(item.id, { reason: event.target.value })}
                      className={`h-9 w-full min-w-[180px] rounded-[6px] border bg-card px-2.5 text-sm text-ink disabled:text-slate-600 ${
                        error && line.rejected > 0 && !line.reason ? 'border-red-500' : 'border-slate-200'
                      }`}
                    >
                      <option value="">{line.rejected > 0 ? 'Choose a reason…' : 'No rejections'}</option>
                      {REJECTION_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <section aria-label="Stock after posting" className="card min-w-0 flex-[3_1_420px]">
          <div className="flex justify-between px-5 py-3.5 font-mono text-xs text-slate-600 uppercase">
            <span>Stock after posting</span>
            <span className="text-slate-500">Accepted only</span>
          </div>
          {increases.length === 0 && (
            <p className="border-t border-slate-100 px-5 py-3.5 text-sm text-slate-500">Enter what arrived to see how stock will change.</p>
          )}
          {increases.map((item) => {
            const before = stockById.get(item.id)
            const add = Math.min(accepted(item.id), item.outstandingQuantity)
            return (
              <div key={item.id} className="num grid grid-cols-[minmax(0,1fr)_72px_88px] items-center gap-3 border-t border-slate-100 px-5 py-2.5 text-[15px]">
                <span className="truncate">{item.productName}</span>
                <span className="text-right text-success">+{formatQuantity(add)}</span>
                <span className="text-right font-mono text-xs text-slate-500">
                  {before === undefined ? '' : (
                    <>
                      {formatQuantity(before)} → <span className="text-ink">{formatQuantity(round(before + add))}</span>
                    </>
                  )}
                </span>
              </div>
            )
          })}
          <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
            {unitsStillOwed > 0 ? (
              <>
                Still owed after this: <strong className="num font-semibold text-ink">{formatQuantity(unitsStillOwed)}</strong> units on{' '}
                {stillOwed.length === 1 ? '1 line' : `${stillOwed.length} lines`}
              </>
            ) : (
              'Nothing will be owed after this: the order completes.'
            )}
          </p>
        </section>

        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-3">
          <button
            type="submit"
            disabled={!canPost}
            className="h-12 rounded-[8px] bg-ink text-[15px] font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
          >
            {mutation.isPending
              ? 'Posting…'
              : invalidLines > 0
                ? 'Fix the highlighted lines'
                : nothingDelivered
                  ? 'Enter what was delivered'
                  : 'Post receipt'}
          </button>
          <p className="text-[13px] leading-snug text-slate-600">
            Receipts can't be edited once posted. If the connection drops, posting again is safe — nothing is counted twice.
          </p>
          <div className="rounded-[8px] bg-card px-3 py-3 font-mono text-xs leading-[1.9] text-slate-600 uppercase shadow-[0_0_0_1px_#ebebeb]">
            Delivered = accepted + rejected
            <br />
            Accepted ≤ owed
            <br />
            Rejected goods stay owed
          </div>
        </div>
      </div>
    </form>
  )
}
