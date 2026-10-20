import { useEffect, useMemo, useRef, useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ProductPicker } from '../components/purchasing/ProductPicker'
import { Alert, Spinner } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { SelectField, TextAreaField, TextField } from '../components/ui/fields'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { useToast } from '../hooks/useToast'
import { toApiError } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import { supplierService } from '../services/supplierService'
import { purchaseOrderFormSchema, toPurchaseOrderInput } from '../validation/purchaseOrder'
import type { PurchaseOrderFormValues } from '../validation/purchaseOrder'
import type { Product, PurchaseOrder } from '../types/api'
import { estimateLine, estimateOrder } from '../utils/poPricing'
import { formatMoney, UNIT_SHORT } from '../utils/format'

const emptyValues = (supplierId: string): PurchaseOrderFormValues => ({
  supplierId,
  expectedDeliveryDate: '',
  notes: '',
  items: [],
})

function fromOrder(po: PurchaseOrder): PurchaseOrderFormValues {
  return {
    supplierId: po.supplier.id,
    expectedDeliveryDate: po.expectedDeliveryDate ?? '',
    notes: po.notes ?? '',
    items: po.items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      unit: item.unit,
      quantity: String(item.orderedQuantity),
      unitCost: item.unitCost.toFixed(2),
      discountAmount: item.discountAmount > 0 ? item.discountAmount.toFixed(2) : '',
      taxRatePercent: item.taxRatePercent > 0 ? String(item.taxRatePercent) : '',
    })),
  }
}

const todayIso = () => new Date().toISOString().slice(0, 10)
const money = (value: string) => formatMoney(Number(value))

/** Builds or edits a DRAFT purchase order. Nothing here touches stock. */
export default function PurchaseOrderFormPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [formError, setFormError] = useState<string | null>(null)

  const suppliers = useQuery({
    queryKey: ['suppliers', 'active-choices'],
    queryFn: () => supplierService.list({ active: true, size: 100 }),
  })
  const existing = useQuery({
    queryKey: ['purchase-order', id],
    queryFn: () => purchaseOrderService.get(id as string),
    enabled: isEdit,
  })

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PurchaseOrderFormValues>({
    resolver: zodResolver(purchaseOrderFormSchema),
    defaultValues: emptyValues(searchParams.get('supplier') ?? ''),
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })

  // load an existing draft into the form once it arrives
  const loaded = useRef(false)
  useEffect(() => {
    if (existing.data && !loaded.current) {
      loaded.current = true
      reset(fromOrder(existing.data))
    }
  }, [existing.data, reset])

  const items = watch('items')
  const estimate = useMemo(
    () => estimateOrder(items.map((l) => estimateLine(l.quantity, l.unitCost, l.discountAmount, l.taxRatePercent))),
    [items],
  )

  const save = useMutation({
    mutationFn: (values: PurchaseOrderFormValues) => {
      const input = toPurchaseOrderInput(values)
      return isEdit ? purchaseOrderService.update(id as string, input) : purchaseOrderService.create(input)
    },
    onSuccess: (saved) => {
      toast.success(`${saved.poNumber} saved as a draft.`)
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
      queryClient.invalidateQueries({ queryKey: ['purchase-order', saved.id] })
      navigate(`/purchase-orders/${saved.id}`)
    },
  })

  const addProduct = (product: Product) => {
    append({
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      unit: product.unit,
      quantity: '',
      unitCost: '',
      discountAmount: '',
      taxRatePercent: '',
    })
  }

  const submit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await save.mutateAsync(values)
    } catch (error) {
      const apiError = toApiError(error)
      let mapped = false
      for (const [field, message] of Object.entries(apiError.fieldErrors)) {
        if (field === 'supplierId' || field === 'expectedDeliveryDate' || field === 'notes') {
          setError(field, { type: 'server', message })
          mapped = true
        } else if (field.startsWith('items.')) {
          const index = values.items.findIndex((line) => `items.${line.productId}` === field)
          if (index >= 0) {
            setError(`items.${index}.quantity`, { type: 'server', message })
            mapped = true
          }
        }
      }
      if (!mapped) setFormError(apiError.message)
    }
  })

  const notDraft = isEdit && existing.data && existing.data.status !== 'DRAFT'
  const supplierChoices = suppliers.data?.content ?? []
  // keep the draft's current supplier selectable even if it has since been deactivated
  const currentSupplier = existing.data?.supplier
  const choices =
    currentSupplier && !supplierChoices.some((s) => s.id === currentSupplier.id)
      ? [...supplierChoices, { id: currentSupplier.id, name: `${currentSupplier.name} (inactive)`, code: currentSupplier.code }]
      : supplierChoices

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to={isEdit ? `/purchase-orders/${id}` : '/purchase-orders'}
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink"
      >
        <Icon name="arrowLeft" size={16} />
        {isEdit ? 'Back to order' : 'Back to purchase orders'}
      </Link>
      <PageHeader
        eyebrow="Purchasing"
        title={isEdit ? `Edit draft ${existing.data?.poNumber ?? ''}` : 'New purchase order'}
        description="Saved as a draft: it can be changed freely and has no effect on stock until it is approved and goods are received."
      />

      {(suppliers.isPending || (isEdit && existing.isPending)) && <Spinner label="Loading…" />}
      {existing.isError && <Alert>Could not load this order: {toApiError(existing.error).message}</Alert>}
      {notDraft && (
        <Alert>
          This order is {existing.data?.status.toLowerCase().replace('_', ' ')} and can no longer be edited. To change it,
          cancel it (if nothing was received) and create a replacement.
        </Alert>
      )}

      {!notDraft && !suppliers.isPending && !(isEdit && existing.isPending) && (
        <form onSubmit={submit} noValidate className="space-y-6">
          {formError && <Alert>{formError}</Alert>}

          <section className="card grid gap-4 p-6 md:grid-cols-2">
            <SelectField label="Supplier" error={errors.supplierId?.message} {...register('supplierId')}>
              <option value="">Select an active supplier…</option>
              {choices.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} ({supplier.code})
                </option>
              ))}
            </SelectField>
            <TextField
              label="Expected delivery date"
              type="date"
              min={todayIso()}
              hint="Optional."
              error={errors.expectedDeliveryDate?.message}
              {...register('expectedDeliveryDate')}
            />
            <div className="md:col-span-2">
              <TextAreaField label="Notes" hint="Optional: shown on the order." error={errors.notes?.message} {...register('notes')} />
            </div>
          </section>

          <section className="card space-y-5 p-6" aria-label="Order lines">
            <ProductPicker onSelect={addProduct} selectedIds={fields.map((f) => f.productId)} />

            {errors.items?.message && <p role="alert" className="text-sm font-medium text-red-600">{errors.items.message}</p>}
            {fields.length === 0 && !errors.items?.message && (
              <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                No products yet. Search above to add what you want to order.
              </p>
            )}

            <ul className="divide-y divide-slate-100">
              {fields.map((field, index) => {
                const line = items[index]
                const est = line ? estimateLine(line.quantity, line.unitCost, line.discountAmount, line.taxRatePercent) : null
                const lineErrors = errors.items?.[index]
                return (
                  <li key={field.id} className="py-5" aria-label={`Line ${index + 1}: ${field.productName}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{field.productName}</p>
                        <p className="font-mono text-xs text-slate-500">
                          {field.sku} · ordered in {UNIT_SHORT[field.unit]}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        aria-label={`Remove ${field.productName}`}
                        className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Icon name="trash" size={15} />
                        Remove
                      </button>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <TextField
                        label={`Quantity (${UNIT_SHORT[field.unit]})`}
                        inputMode="decimal"
                        error={lineErrors?.quantity?.message}
                        {...register(`items.${index}.quantity`)}
                        aria-label={`Quantity for ${field.productName}`}
                      />
                      <TextField
                        label="Unit cost (₹)"
                        inputMode="decimal"
                        hint="Supplier's price"
                        error={lineErrors?.unitCost?.message}
                        {...register(`items.${index}.unitCost`)}
                        aria-label={`Unit cost for ${field.productName}`}
                      />
                      <TextField
                        label="Discount (₹)"
                        inputMode="decimal"
                        error={lineErrors?.discountAmount?.message}
                        {...register(`items.${index}.discountAmount`)}
                        aria-label={`Discount for ${field.productName}`}
                      />
                      <TextField
                        label="Tax (%)"
                        inputMode="decimal"
                        error={lineErrors?.taxRatePercent?.message}
                        {...register(`items.${index}.taxRatePercent`)}
                        aria-label={`Tax percent for ${field.productName}`}
                      />
                    </div>
                    <p className="num mt-2 text-right text-sm text-slate-600">
                      Line total{' '}
                      <span className="font-display text-base font-semibold text-ink">{est ? money(est.total) : '—'}</span>
                    </p>
                  </li>
                )
              })}
            </ul>

            {fields.length > 0 && (
              <dl className="ml-auto max-w-xs space-y-1.5 border-t border-dashed border-slate-300 pt-4" aria-label="Estimated totals">
                <div className="flex justify-between text-sm text-slate-600">
                  <dt>Subtotal</dt>
                  <dd className="num">{money(estimate.subtotal)}</dd>
                </div>
                <div className="flex justify-between text-sm text-slate-600">
                  <dt>Discount</dt>
                  <dd className="num">−{money(estimate.discountTotal)}</dd>
                </div>
                <div className="flex justify-between text-sm text-slate-600">
                  <dt>Tax</dt>
                  <dd className="num">{money(estimate.taxTotal)}</dd>
                </div>
                <div className="flex items-end justify-between pt-1">
                  <dt className="text-sm font-semibold tracking-wide text-slate-700 uppercase">Order total</dt>
                  <dd className="num font-display text-2xl font-bold text-ink" aria-label="Estimated order total">
                    {money(estimate.grandTotal)}
                  </dd>
                </div>
                <p className="text-[11px] text-slate-500">
                  {estimate.complete
                    ? 'Estimate. The final amounts are calculated by the server when you save.'
                    : 'Complete every line to see the full estimate.'}
                </p>
              </dl>
            )}
          </section>

          <div className="flex gap-3">
            <Button type="submit" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save draft'}
            </Button>
            <Button variant="secondary" size="lg" onClick={() => navigate(isEdit ? `/purchase-orders/${id}` : '/purchase-orders')} disabled={isSubmitting}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
