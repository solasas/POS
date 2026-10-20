import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, EmptyState, TableSkeleton } from '../components/ui/feedback'
import { PageHeader } from '../components/ui/PageHeader'
import { errorMessage } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import type { PurchaseOrderSummary } from '../types/api'

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

/** Orders that can have goods received: approved, or already partly received. */
export default function ReceivingQueuePage() {
  const orders = useQuery({
    queryKey: ['purchase-orders', 'awaiting-goods'],
    queryFn: async () => {
      const [approved, partial] = await Promise.all([
        purchaseOrderService.list({ status: 'APPROVED', size: 100 }),
        purchaseOrderService.list({ status: 'PARTIALLY_RECEIVED', size: 100 }),
      ])
      const all: PurchaseOrderSummary[] = [...partial.content, ...approved.content]
      // soonest expected delivery first; undated orders last
      return all.sort((a, b) => {
        if (a.expectedDeliveryDate && b.expectedDeliveryDate) return a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate)
        if (a.expectedDeliveryDate) return -1
        if (b.expectedDeliveryDate) return 1
        return a.createdAt.localeCompare(b.createdAt)
      })
    },
  })

  return (
    <div>
      <PageHeader
        eyebrow="Stock"
        title="Receiving"
        description="Orders waiting for a delivery. Open one to record what arrived."
      />

      {orders.isError && <Alert>Could not load orders: {errorMessage(orders.error)}</Alert>}
      {orders.isPending && <TableSkeleton rows={5} label="Loading orders awaiting goods…" />}

      {orders.data && orders.data.length === 0 && (
        <EmptyState title="Nothing is waiting for delivery" illustration="receipt">
          Approved purchase orders appear here until everything has been received.
          <div className="mt-3">
            <Link to="/purchase-orders/new" className="font-medium text-emerald-700 hover:underline">
              Create a purchase order
            </Link>
          </div>
        </EmptyState>
      )}

      {orders.data && orders.data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                <th scope="col" className="px-5 py-3.5">Order</th>
                <th scope="col" className="px-4 py-3.5">Supplier</th>
                <th scope="col" className="px-4 py-3.5">Expected</th>
                <th scope="col" className="px-4 py-3.5">Status</th>
                <th scope="col" className="px-4 py-3.5 text-right">Lines owed</th>
                <th scope="col" className="px-5 py-3.5 text-right">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.data.map((order) => (
                <tr key={order.id} className="hover:bg-slate-100/50">
                  <td className="px-5 py-3.5">
                    <Link to={`/purchase-orders/${order.id}`} className="font-mono text-[13px] font-medium text-ink hover:underline">
                      {order.poNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3.5">{order.supplierName}</td>
                  <td className="px-4 py-3.5 text-slate-600">
                    {order.expectedDeliveryDate ? dateFormat.format(new Date(order.expectedDeliveryDate)) : '—'}
                  </td>
                  <td className="px-4 py-3.5"><PurchaseOrderStatusBadge status={order.status} /></td>
                  <td className="num px-4 py-3.5 text-right">{order.outstandingLines} of {order.lineCount}</td>
                  <td className="px-5 py-3.5 text-right">
                    <Link
                      to={`/purchase-orders/${order.id}/receive`}
                      className="inline-flex h-8 items-center rounded-[9px] bg-amber-400 px-3 text-[13px] font-semibold text-ink hover:bg-amber-300"
                    >
                      Receive goods
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
