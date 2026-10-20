import { useMemo, useRef, useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert } from '../ui/feedback'
import { Button } from '../ui/Button'
import { TextAreaField, TextField } from '../ui/fields'
import { toApiError } from '../../services/errors'
import { purchaseOrderService } from '../../services/purchaseOrderService'
import { receivingSchema, toReceiptInput } from '../../validation/receiving'
import type { ReceivingFormValues } from '../../validation/receiving'
import type { GoodsReceipt, PurchaseOrder, PurchaseOrderItem } from '../../types/api'
import { newIdempotencyKey } from '../../utils/idempotency'
import { formatQuantity, UNIT_SHORT } from '../../utils/format'

interface ReceiveGoodsFormProps {
  order: PurchaseOrder
  /** Called with the server's confirmed receipt: the only thing the success screen is built from. */
  onReceived: (receipt: GoodsReceipt) => void
}

const num = (value: string) => (value.trim() === '' ? 0 : Number(value))
const fmt = (value: number) => String(Math.round(value * 1000) / 1000)

/**
 * Records one delivery. Every delivered unit must be accepted into stock or rejected (with a note):
 * nothing is silently discarded. Only accepted quantities increase stock.
 */
export function ReceiveGoodsForm({ order, onReceived }: ReceiveGoodsFormProps) {
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const submitting = useRef(false)
  const attempt = useRef<{ signature: string; key: string } | null>(null)

  const outstandingItems = useMemo(() => order.items.filter((item) => item.outstandingQuantity > 0), [order.items])
  const completedItems = order.items.filter((item) => item.outstandingQuantity <= 0)
  const itemById = useMemo(() => new Map(order.items.map((item) => [item.id, item])), [order.items])
  const schema = useMemo(() => receivingSchema(order.items), [order.items])

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    setError,
    watch,
    formState: { errors },
  } = useForm<ReceivingFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      deliveryNoteNumber: '',
      notes: '',
      lines: outstandingItems.map((item) => ({
        purchaseOrderItemId: item.id,
        delivered: '',
        accepted: '',
        rejected: '',
        reason: '',
      })),
    },
  })
  const { fields } = useFieldArray({ control, name: 'lines' })
  const lines = watch('lines')

  const mutation = useMutation({
    mutationFn: async (values: ReceivingFormValues) => {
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
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = handleSubmit(async (values) => {
    if (submitting.current) return
    submitting.current = true
    setFormError(null)
    try {
      await mutation.mutateAsync(values)
    } catch (error) {
      const apiError = toApiError(error)
      let mapped = false
      for (const [field, message] of Object.entries(apiError.fieldErrors)) {
        const match = /^lines\.(.+)$/.exec(field)
        if (!match) continue
        const index = values.lines.findIndex((line) => line.purchaseOrderItemId === match[1])
        if (index >= 0) {
          setError(`lines.${index}.accepted`, { type: 'server', message })
          mapped = true
        }
      }
      if (!mapped) {
        setFormError(
          apiError.status === 409
            ? `${apiError.message} The order may have changed; reload it and check the outstanding quantities.`
            : apiError.message,
        )
      }
    }
  })

  // keep the equation delivered = accepted + rejected balanced as the user types
  const onDelivered = (index: number, value: string) => {
    setValue(`lines.${index}.delivered`, value, { shouldValidate: false })
    const rejected = num(getValues(`lines.${index}.rejected`))
    setValue(`lines.${index}.accepted`, value.trim() === '' ? '' : fmt(Math.max(num(value) - rejected, 0)))
  }
  const onRejected = (index: number, value: string) => {
    setValue(`lines.${index}.rejected`, value, { shouldValidate: false })
    const delivered = num(getValues(`lines.${index}.delivered`))
    if (delivered > 0) setValue(`lines.${index}.accepted`, fmt(Math.max(delivered - num(value), 0)))
  }
  const receiveAllOutstanding = () => {
    outstandingItems.forEach((item, index) => {
      setValue(`lines.${index}.delivered`, fmt(item.outstandingQuantity))
      setValue(`lines.${index}.accepted`, fmt(item.outstandingQuantity))
      setValue(`lines.${index}.rejected`, '')
      setValue(`lines.${index}.reason`, '')
    })
  }

  // review: what this delivery would do to stock (accepted goods only)
  const increases = lines
    .map((line, index) => ({ item: itemById.get(line.purchaseOrderItemId) as PurchaseOrderItem, accepted: num(line.accepted), index }))
    .filter((entry) => entry.accepted > 0)
  const rejectedLines = lines.filter((line) => num(line.rejected) > 0).length

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {formError && <Alert>{formError}</Alert>}

      <section className="card grid gap-4 p-6 md:grid-cols-2">
        <TextField
          label="Supplier delivery note number"
          hint="Optional: the number printed on the supplier's paperwork."
          error={errors.deliveryNoteNumber?.message}
          {...register('deliveryNoteNumber')}
        />
        <TextAreaField label="Notes" hint="Optional." error={errors.notes?.message} {...register('notes')} />
      </section>

      <section className="space-y-4" aria-label="Lines to receive">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-ink">What arrived</h2>
          <Button variant="secondary" size="sm" onClick={receiveAllOutstanding}>
            Accept everything outstanding
          </Button>
        </div>
        {errors.lines?.message && <p role="alert" className="text-sm font-medium text-red-600">{errors.lines.message}</p>}
        {errors.lines?.root?.message && <p role="alert" className="text-sm font-medium text-red-600">{errors.lines.root.message}</p>}

        {fields.map((field, index) => {
          const item = itemById.get(field.purchaseOrderItemId) as PurchaseOrderItem
          const lineErrors = errors.lines?.[index]
          const rejected = num(lines[index]?.rejected ?? '')
          return (
            <article key={field.id} className="card p-5" aria-label={`Receive ${item.productName}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-display text-base font-semibold text-ink">{item.productName}</h3>
                  <p className="font-mono text-xs text-slate-500">{item.sku}</p>
                </div>
                <dl className="num flex gap-5 text-right text-xs text-slate-500">
                  <div><dt>Ordered</dt><dd className="text-sm font-semibold text-ink">{formatQuantity(item.orderedQuantity)}</dd></div>
                  <div><dt>Received before</dt><dd className="text-sm font-semibold text-ink">{formatQuantity(item.receivedQuantity)}</dd></div>
                  <div><dt>Outstanding</dt><dd className="text-sm font-semibold text-amber-700">{formatQuantity(item.outstandingQuantity)} {UNIT_SHORT[item.unit]}</dd></div>
                  <div><dt>Unit cost</dt><dd className="text-sm font-semibold text-ink">₹{item.unitCost.toFixed(2)}</dd></div>
                </dl>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <TextField
                  label="Delivered"
                  inputMode="decimal"
                  hint="Physically arrived"
                  error={lineErrors?.delivered?.message}
                  {...register(`lines.${index}.delivered`, { onChange: (event) => onDelivered(index, event.target.value) })}
                  aria-label={`Delivered for ${item.productName}`}
                />
                <TextField
                  label="Accepted"
                  inputMode="decimal"
                  hint="Goes into sellable stock"
                  error={lineErrors?.accepted?.message}
                  {...register(`lines.${index}.accepted`)}
                  aria-label={`Accepted for ${item.productName}`}
                />
                <TextField
                  label="Rejected"
                  inputMode="decimal"
                  hint="Damaged or wrong; not added to stock"
                  error={lineErrors?.rejected?.message}
                  {...register(`lines.${index}.rejected`, { onChange: (event) => onRejected(index, event.target.value) })}
                  aria-label={`Rejected for ${item.productName}`}
                />
              </div>
              {(rejected > 0 || lineErrors?.reason) && (
                <div className="mt-3">
                  <TextField
                    label="Discrepancy note"
                    hint="Required when goods are rejected."
                    error={lineErrors?.reason?.message}
                    {...register(`lines.${index}.reason`)}
                    aria-label={`Discrepancy note for ${item.productName}`}
                  />
                </div>
              )}
            </article>
          )
        })}

        {completedItems.length > 0 && (
          <p className="text-sm text-slate-500">
            Already fully received: {completedItems.map((item) => item.productName).join(', ')}.
          </p>
        )}
      </section>

      <section aria-label="Review" className="card p-6">
        <h2 className="font-display text-lg font-bold text-ink">Review the stock increase</h2>
        {increases.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            {rejectedLines > 0
              ? 'Nothing accepted yet: rejected goods are recorded for audit but never added to stock.'
              : 'Enter what arrived to see how stock will change.'}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {increases.map(({ item, accepted }) => (
              <li key={item.id} className="flex items-center justify-between py-2 text-sm">
                <span>{item.productName}</span>
                <span className="num font-semibold text-emerald-700">
                  +{formatQuantity(accepted)} {UNIT_SHORT[item.unit]}
                </span>
              </li>
            ))}
          </ul>
        )}
        {rejectedLines > 0 && increases.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            {rejectedLines} {rejectedLines === 1 ? 'line has' : 'lines have'} rejected goods: recorded, not added to stock.
          </p>
        )}
        <div className="mt-5 flex gap-3">
          <Button type="submit" size="lg" disabled={mutation.isPending}>
            {mutation.isPending ? 'Confirming…' : 'Confirm receipt'}
          </Button>
        </div>
      </section>
    </form>
  )
}
