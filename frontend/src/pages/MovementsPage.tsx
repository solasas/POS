import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { MOVEMENT_LABEL, MovementTypeBadge } from '../components/purchasing/StatusBadges'
import { Alert, EmptyState, Spinner, TableSkeleton } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { errorMessage } from '../services/errors'
import { inventoryService } from '../services/inventoryService'
import type { InventoryMovement, MovementType } from '../types/api'
import { formatDateTime, formatDateTimeLong, formatQuantity } from '../utils/format'

const PAGE_SIZE = 15
const field =
  'h-10 rounded-[10px] border border-slate-300 bg-card px-3 text-sm text-ink transition hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none'

const startOfDay = (date: string) => new Date(`${date}T00:00:00`).toISOString()
const startOfNextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00`)
  d.setDate(d.getDate() + 1)
  return d.toISOString()
}

function Related({ movement }: { movement: InventoryMovement }) {
  const { related } = movement
  if (related.type === 'SALE') {
    return <Link to={`/sales/${related.id}`} className="font-mono text-xs text-emerald-700 hover:underline">{related.number}</Link>
  }
  if (related.type === 'GOODS_RECEIPT') {
    return <Link to={`/goods-receipts/${related.id}`} className="font-mono text-xs text-emerald-700 hover:underline">{related.number}</Link>
  }
  return <span className="text-xs text-slate-500">{movement.reasonCode ?? 'Adjustment'}</span>
}

const change = (value: number) => `${value > 0 ? '+' : ''}${formatQuantity(value)}`

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="text-sm text-ink">{children}</dd>
    </div>
  )
}

export default function MovementsPage() {
  const [params, setParams] = useSearchParams()
  const productId = params.get('product') ?? ''
  const productName = params.get('name') ?? ''
  const sku = params.get('sku') ?? ''
  const reference = params.get('ref') ?? ''
  const type = (params.get('type') as MovementType | null) ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const openId = params.get('movement') ?? ''
  const page = Math.max(Number(params.get('page') ?? '1') - 1, 0) || 0

  const [skuText, setSkuText] = useState(sku)
  const [refText, setRefText] = useState(reference)
  const debouncedSku = useDebouncedValue(skuText, 300)
  const debouncedRef = useDebouncedValue(refText, 300)

  const update = (changes: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key)
      else next.set(key, value)
    }
    if (resetPage) next.delete('page')
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (debouncedSku.trim() !== sku) update({ sku: debouncedSku.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSku])
  useEffect(() => {
    if (debouncedRef.trim() !== reference) update({ ref: debouncedRef.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedRef])

  const query = {
    productId: productId || undefined,
    sku: sku || undefined,
    reference: reference || undefined,
    type: type || undefined,
    from: from ? startOfDay(from) : undefined,
    to: to ? startOfNextDay(to) : undefined,
    page,
    size: PAGE_SIZE,
  }
  const movements = useQuery({
    queryKey: ['inventory', 'movements', query],
    queryFn: () => inventoryService.movements(query),
    placeholderData: keepPreviousData,
  })
  const detail = useQuery({
    queryKey: ['inventory', 'movement', openId],
    queryFn: () => inventoryService.movement(openId),
    enabled: Boolean(openId),
  })

  const filtered = Boolean(productId || sku || reference || type || from || to)

  return (
    <div>
      <PageHeader
        eyebrow="Stock"
        title="Inventory movements"
        description="Every change to stock, from sales, deliveries and adjustments, in one permanent history."
        actions={
          <Link
            to="/inventory"
            className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:border-slate-400 hover:bg-white"
          >
            Back to inventory
          </Link>
        }
      />

      <div className="card mb-5 flex flex-wrap items-end gap-3 p-3.5">
        <div className="relative min-w-44 flex-1">
          <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
          <input type="search" aria-label="Filter by SKU" placeholder="SKU…" value={skuText} onChange={(event) => setSkuText(event.target.value)} className={`${field} w-full pl-10`} />
        </div>
        <input
          type="search"
          aria-label="Filter by reference"
          placeholder="Sale, receipt, PO or MV number…"
          value={refText}
          onChange={(event) => setRefText(event.target.value)}
          className={`${field} min-w-56 flex-1`}
        />
        <select aria-label="Movement type" value={type} onChange={(event) => update({ type: event.target.value })} className={field}>
          <option value="">All types</option>
          {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((t) => (
            <option key={t} value={t}>{MOVEMENT_LABEL[t]}</option>
          ))}
        </select>
        <label className="text-sm text-slate-700">
          <span className="eyebrow mb-1.5 block">From</span>
          <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(event) => update({ from: event.target.value })} className={field} />
        </label>
        <label className="text-sm text-slate-700">
          <span className="eyebrow mb-1.5 block">To</span>
          <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(event) => update({ to: event.target.value })} className={field} />
        </label>
      </div>

      {productId && (
        <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-sm text-emerald-900">
          Product: <strong>{productName || productId}</strong>
          <button type="button" aria-label="Clear product filter" onClick={() => update({ product: null, name: null })} className="rounded-full p-0.5 hover:bg-emerald-200">
            <Icon name="close" size={14} />
          </button>
        </p>
      )}

      {movements.isError && <Alert>Could not load movements: {errorMessage(movements.error)}</Alert>}
      {movements.isPending && <TableSkeleton rows={8} label="Loading movements…" />}

      {movements.data && movements.data.content.length === 0 && (
        <EmptyState title={filtered ? 'No movements match your filters' : 'No inventory movements yet'} illustration="receipt">
          {filtered && (
            <Button variant="secondary" onClick={() => { setSkuText(''); setRefText(''); setParams({}, { replace: true }) }}>
              Clear filters
            </Button>
          )}
        </EmptyState>
      )}

      {movements.data && movements.data.content.length > 0 && (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Reference</th>
                  <th scope="col" className="px-4 py-3.5">When</th>
                  <th scope="col" className="px-4 py-3.5">Product</th>
                  <th scope="col" className="px-4 py-3.5">Type</th>
                  <th scope="col" className="px-4 py-3.5 text-right">Change</th>
                  <th scope="col" className="hidden px-4 py-3.5 text-right md:table-cell">Before → after</th>
                  <th scope="col" className="hidden px-4 py-3.5 lg:table-cell">Related</th>
                  <th scope="col" className="hidden px-4 py-3.5 xl:table-cell">By</th>
                  <th scope="col" className="px-5 py-3.5"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.data.content.map((m) => (
                  <tr key={m.id} className="transition hover:bg-slate-100/50">
                    <td className="px-5 py-3.5 font-mono text-[13px] font-medium text-ink">{m.reference}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">{formatDateTime(m.createdAt)}</td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-ink">{m.product.name}</div>
                      <div className="font-mono text-xs text-slate-500">{m.product.sku}</div>
                    </td>
                    <td className="px-4 py-3.5"><MovementTypeBadge type={m.movementType} /></td>
                    <td className={`num px-4 py-3.5 text-right font-display text-[15px] font-semibold ${m.quantityChange < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {change(m.quantityChange)}
                    </td>
                    <td className="num hidden px-4 py-3.5 text-right text-slate-600 md:table-cell">
                      {formatQuantity(m.stockBefore)} → {formatQuantity(m.stockAfter)}
                    </td>
                    <td className="hidden px-4 py-3.5 lg:table-cell"><Related movement={m} /></td>
                    <td className="hidden px-4 py-3.5 text-slate-600 xl:table-cell">{m.actor.name}</td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        aria-label={`Details for ${m.reference}`}
                        onClick={() => update({ movement: m.id }, false)}
                        className="rounded-md px-2 py-1 text-[13px] font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={movements.data.page}
            totalPages={movements.data.totalPages}
            totalElements={movements.data.totalElements}
            onPageChange={(next) => update({ page: String(next + 1) }, false)}
          />
        </>
      )}

      {openId && (
        <Modal title="Movement details" onClose={() => update({ movement: null }, false)} size="lg">
          {detail.isPending && <Spinner label="Loading movement…" />}
          {detail.isError && <Alert>Could not load this movement: {errorMessage(detail.error)}</Alert>}
          {detail.data && (
            <dl className="divide-y divide-slate-100">
              <Detail label="Reference"><span className="font-mono">{detail.data.reference}</span></Detail>
              <Detail label="When">{formatDateTimeLong(detail.data.createdAt)}</Detail>
              <Detail label="Product">{detail.data.product.name} <span className="font-mono text-xs text-slate-500">({detail.data.product.sku})</span></Detail>
              <Detail label="Type"><MovementTypeBadge type={detail.data.movementType} /></Detail>
              <Detail label="Quantity change"><strong className="num">{change(detail.data.quantityChange)}</strong></Detail>
              <Detail label="Stock before"><span className="num">{formatQuantity(detail.data.stockBefore)}</span></Detail>
              <Detail label="Stock after"><span className="num">{formatQuantity(detail.data.stockAfter)}</span></Detail>
              {detail.data.reasonCode && <Detail label="Reason code">{detail.data.reasonCode}</Detail>}
              {detail.data.reason && <Detail label="Note">{detail.data.reason}</Detail>}
              <Detail label="Related"><Related movement={detail.data} /></Detail>
              {detail.data.purchaseOrderNumber && <Detail label="Purchase order"><span className="font-mono">{detail.data.purchaseOrderNumber}</span></Detail>}
              <Detail label="Recorded by">{detail.data.actor.name}</Detail>
            </dl>
          )}
        </Modal>
      )}
    </div>
  )
}
