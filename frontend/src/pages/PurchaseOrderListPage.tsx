import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, EmptyState, TableSkeleton } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { errorMessage } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import { supplierService } from '../services/supplierService'
import type { PurchaseOrderStatus } from '../types/api'
import { formatMoney } from '../utils/format'

const PAGE_SIZE = 10
const STATUSES: PurchaseOrderStatus[] = ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED']
const LABEL: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'Draft',
  APPROVED: 'Approved',
  PARTIALLY_RECEIVED: 'Partially received',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
}
const field =
  'h-10 rounded-[10px] border border-slate-300 bg-card px-3 text-sm text-ink transition hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none'
const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

export default function PurchaseOrderListPage() {
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') as PurchaseOrderStatus | null) ?? ''
  const supplierId = params.get('supplier') ?? ''
  const search = params.get('q') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const page = Math.max(Number(params.get('page') ?? '1') - 1, 0) || 0

  const [text, setText] = useState(search)
  const debounced = useDebouncedValue(text, 300)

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
    if (debounced.trim() !== search) update({ q: debounced.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const query = {
    status: status || undefined,
    supplierId: supplierId || undefined,
    search: search || undefined,
    from: from || undefined,
    to: to || undefined,
    page,
    size: PAGE_SIZE,
  }
  const orders = useQuery({
    queryKey: ['purchase-orders', query],
    queryFn: () => purchaseOrderService.list(query),
    placeholderData: keepPreviousData,
  })
  const suppliers = useQuery({ queryKey: ['suppliers', 'all-choices'], queryFn: () => supplierService.list({ size: 100 }) })

  const filtered = Boolean(status || supplierId || search || from || to)

  return (
    <div>
      <PageHeader
        eyebrow="Purchasing"
        title="Purchase orders"
        description="Order stock from suppliers, then receive deliveries against the order."
        actions={
          <Link
            to="/purchase-orders/new"
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-emerald-700 px-4 text-sm font-medium text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-emerald-800"
          >
            <Icon name="plus" size={17} strokeWidth={2.25} />
            New purchase order
          </Link>
        }
      />

      <div className="card mb-5 flex flex-wrap items-end gap-3 p-3.5">
        <div className="relative min-w-52 flex-1">
          <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search by PO number"
            placeholder="PO number…"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className={`${field} w-full pl-10`}
          />
        </div>
        <select aria-label="Filter by status" value={status} onChange={(event) => update({ status: event.target.value })} className={field}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {LABEL[s]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by supplier" value={supplierId} onChange={(event) => update({ supplier: event.target.value })} className={field}>
          <option value="">All suppliers</option>
          {suppliers.data?.content.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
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

      {orders.isError && <Alert>Could not load purchase orders: {errorMessage(orders.error)}</Alert>}
      {orders.isPending && <TableSkeleton rows={6} label="Loading purchase orders…" />}

      {orders.data && orders.data.content.length === 0 && (
        <EmptyState title={filtered ? 'No purchase orders match your filters' : 'No purchase orders yet'} illustration="receipt">
          {filtered ? (
            <Button
              variant="secondary"
              onClick={() => {
                setText('')
                setParams({}, { replace: true })
              }}
            >
              Clear filters
            </Button>
          ) : (
            <Link to="/purchase-orders/new" className="font-medium text-emerald-700 hover:underline">
              Create your first purchase order
            </Link>
          )}
        </EmptyState>
      )}

      {orders.data && orders.data.content.length > 0 && (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Order</th>
                  <th scope="col" className="px-4 py-3.5">Supplier</th>
                  <th scope="col" className="hidden px-4 py-3.5 md:table-cell">Expected</th>
                  <th scope="col" className="px-4 py-3.5">Status</th>
                  <th scope="col" className="hidden px-4 py-3.5 text-right md:table-cell">Lines owed</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.data.content.map((order) => (
                  <tr key={order.id} className="transition hover:bg-slate-100/50">
                    <td className="px-5 py-3.5">
                      <Link to={`/purchase-orders/${order.id}`} className="font-mono text-[13px] font-medium text-ink hover:underline">
                        {order.poNumber}
                      </Link>
                      <div className="text-xs text-slate-500">{dateFormat.format(new Date(order.orderDate))}</div>
                    </td>
                    <td className="px-4 py-3.5">{order.supplierName}</td>
                    <td className="hidden px-4 py-3.5 text-slate-600 md:table-cell">
                      {order.expectedDeliveryDate ? dateFormat.format(new Date(order.expectedDeliveryDate)) : '—'}
                    </td>
                    <td className="px-4 py-3.5"><PurchaseOrderStatusBadge status={order.status} /></td>
                    <td className="num hidden px-4 py-3.5 text-right md:table-cell">
                      {order.status === 'APPROVED' || order.status === 'PARTIALLY_RECEIVED'
                        ? `${order.outstandingLines} of ${order.lineCount}`
                        : '—'}
                    </td>
                    <td className="num px-5 py-3.5 text-right font-display font-semibold">{formatMoney(order.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={orders.data.page}
            totalPages={orders.data.totalPages}
            totalElements={orders.data.totalElements}
            onPageChange={(next) => update({ page: String(next + 1) }, false)}
          />
        </>
      )}
    </div>
  )
}
