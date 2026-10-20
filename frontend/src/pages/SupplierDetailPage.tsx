import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, Badge, EmptyState, Spinner } from '../components/ui/feedback'
import { Icon } from '../components/ui/Icon'
import { Pagination } from '../components/ui/Pagination'
import { useToast } from '../hooks/useToast'
import { errorMessage } from '../services/errors'
import { supplierService } from '../services/supplierService'
import { formatMoney } from '../utils/format'

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="text-sm text-ink">{children}</dd>
    </div>
  )
}

export default function SupplierDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [page, setPage] = useState(0)

  const supplier = useQuery({ queryKey: ['supplier', id], queryFn: () => supplierService.get(id) })
  const orders = useQuery({
    queryKey: ['supplier', id, 'orders', page],
    queryFn: () => supplierService.purchaseOrders(id, page, 8),
    placeholderData: keepPreviousData,
  })

  const toggle = useMutation({
    mutationFn: (active: boolean) => supplierService.setActive(id, active),
    onSuccess: (updated) => {
      toast.success(`${updated.name} ${updated.active ? 'activated' : 'deactivated'}.`)
      queryClient.invalidateQueries({ queryKey: ['supplier', id] })
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const s = supplier.data

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/suppliers" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink">
        <Icon name="arrowLeft" size={16} />
        Back to suppliers
      </Link>

      {supplier.isPending && <Spinner label="Loading supplier…" />}
      {supplier.isError && <Alert>Could not load this supplier: {errorMessage(supplier.error)}</Alert>}

      {s && (
        <div className="space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow mb-1.5">Supplier</p>
              <h1 className="font-display text-[1.9rem] leading-tight font-bold text-ink">{s.name}</h1>
              <p className="mt-1 flex items-center gap-3 text-sm text-slate-500">
                <span className="font-mono">{s.code}</span>
                <Badge tone={s.active ? 'green' : 'gray'}>{s.active ? 'Active' : 'Inactive'}</Badge>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={`/suppliers/${s.id}/edit`}
                className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:border-slate-400 hover:bg-white"
              >
                Edit
              </Link>
              <button
                type="button"
                disabled={toggle.isPending}
                onClick={() => {
                  if (s.active && !window.confirm(`Deactivate ${s.name}? It can no longer receive new purchase orders.`)) return
                  toggle.mutate(!s.active)
                }}
                className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:border-slate-400 hover:bg-white disabled:opacity-50"
              >
                {s.active ? 'Deactivate' : 'Activate'}
              </button>
              {s.active && (
                <Link
                  to={`/purchase-orders/new?supplier=${s.id}`}
                  className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-emerald-700 px-4 text-sm font-medium text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-emerald-800"
                >
                  <Icon name="plus" size={17} strokeWidth={2.25} />
                  New purchase order
                </Link>
              )}
            </div>
          </header>

          {!s.active && <Alert tone="info">This supplier is inactive. Its history stays available, but it cannot receive new purchase orders.</Alert>}

          <section aria-label="Supplier details" className="card p-6">
            <dl className="divide-y divide-slate-100">
              <Row label="Contact person">{s.contactPerson}</Row>
              <Row label="Phone">{s.phone}</Row>
              <Row label="Email">{s.email}</Row>
              <Row label="Address">{s.address}</Row>
              <Row label="Tax number">{s.taxNumber ?? '—'}</Row>
              <Row label="Notes">{s.notes ?? '—'}</Row>
            </dl>
          </section>

          <section aria-label="Purchase order history">
            <h2 className="mb-3 font-display text-lg font-bold text-ink">Purchase order history</h2>
            {orders.isError && <Alert>Could not load orders: {errorMessage(orders.error)}</Alert>}
            {orders.isPending && <Spinner label="Loading orders…" />}
            {orders.data && orders.data.content.length === 0 && (
              <EmptyState title="No purchase orders yet" illustration="receipt">
                Orders placed with this supplier will be listed here.
              </EmptyState>
            )}
            {orders.data && orders.data.content.length > 0 && (
              <>
                <div className="card overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                        <th scope="col" className="px-5 py-3.5">Order</th>
                        <th scope="col" className="px-4 py-3.5">Date</th>
                        <th scope="col" className="px-4 py-3.5">Status</th>
                        <th scope="col" className="px-4 py-3.5 text-right">Lines</th>
                        <th scope="col" className="px-5 py-3.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orders.data.content.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-100/50">
                          <td className="px-5 py-3.5">
                            <Link to={`/purchase-orders/${order.id}`} className="font-mono text-[13px] font-medium text-ink hover:underline">
                              {order.poNumber}
                            </Link>
                          </td>
                          <td className="px-4 py-3.5 text-slate-600">{dateFormat.format(new Date(order.orderDate))}</td>
                          <td className="px-4 py-3.5"><PurchaseOrderStatusBadge status={order.status} /></td>
                          <td className="num px-4 py-3.5 text-right">{order.lineCount}</td>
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
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
