import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ReceiveGoodsForm } from '../components/purchasing/ReceiveGoodsForm'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, Spinner } from '../components/ui/feedback'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { errorMessage } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import type { GoodsReceipt } from '../types/api'
import { formatQuantity } from '../utils/format'

export default function ReceiveGoodsPage() {
  const { id = '' } = useParams<{ id: string }>()
  const [receipt, setReceipt] = useState<GoodsReceipt | null>(null)
  const order = useQuery({ queryKey: ['purchase-order', id], queryFn: () => purchaseOrderService.get(id) })
  const po = order.data
  const receivable = po && (po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED')

  return (
    <div className="mx-auto max-w-4xl">
      <Link to={`/purchase-orders/${id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink">
        <Icon name="arrowLeft" size={16} />
        Back to order
      </Link>

      <PageHeader
        eyebrow="Receiving"
        title={po ? `Receive goods for ${po.poNumber}` : 'Receive goods'}
        description={po ? `${po.supplier.name} · record what physically arrived in this delivery.` : undefined}
        actions={po && <PurchaseOrderStatusBadge status={po.status} />}
      />

      {order.isPending && <Spinner label="Loading purchase order…" />}
      {order.isError && <Alert>Could not load this order: {errorMessage(order.error)}</Alert>}

      {po && !receivable && !receipt && (
        <Alert>
          Goods cannot be received against an order that is {po.status.toLowerCase().replace('_', ' ')}.{' '}
          <Link to={`/purchase-orders/${po.id}`} className="font-medium underline">
            View the order
          </Link>
        </Alert>
      )}

      {po && receivable && !receipt && <ReceiveGoodsForm order={po} onReceived={setReceipt} />}

      {receipt && (
        <section aria-label="Receipt confirmed" className="space-y-5">
          <div className="card p-8 text-center">
            <div className="animate-pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-700 text-white shadow-[0_0_0_8px_var(--color-emerald-100)]">
              <Icon name="check" size={30} strokeWidth={2.5} />
            </div>
            <h2 className="mt-5 font-display text-2xl font-bold text-ink">Receipt confirmed</h2>
            <p className="mt-1 text-sm text-slate-500">
              Goods receipt <span className="font-mono font-semibold text-ink">{receipt.receiptNumber}</span>
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Order is now <PurchaseOrderStatusBadge status={receipt.orderStatus} />
            </p>
          </div>

          {receipt.stockChanges.length > 0 ? (
            <div className="card p-6">
              <h3 className="font-display text-lg font-bold text-ink">Stock updated</h3>
              <ul className="mt-3 divide-y divide-slate-100">
                {receipt.stockChanges.map((change) => (
                  <li key={change.movementId} className="flex items-center justify-between py-2 text-sm">
                    <span>{change.productName}</span>
                    <span className="num text-slate-600">
                      {formatQuantity(change.stockBefore)} → <strong className="text-ink">{formatQuantity(change.stockAfter)}</strong>{' '}
                      <span className="font-semibold text-emerald-700">(+{formatQuantity(change.quantityChange)})</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Alert tone="info">Nothing was accepted, so stock did not change. The rejected goods are recorded on the receipt.</Alert>
          )}

          <div className="card p-6">
            <h3 className="font-display text-lg font-bold text-ink">Still outstanding</h3>
            {receipt.outstanding.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Everything on this order has been received.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {receipt.outstanding.map((line) => (
                  <li key={line.purchaseOrderItemId} className="flex justify-between py-2 text-sm">
                    <span>{line.productName}</span>
                    <span className="num font-semibold text-amber-700">{formatQuantity(line.outstandingQuantity)} still to come</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to={`/goods-receipts/${receipt.id}`}
              className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:bg-white"
            >
              View receipt
            </Link>
            <Link
              to={`/purchase-orders/${receipt.purchaseOrderId}`}
              className="inline-flex h-10 items-center rounded-[10px] bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Back to order
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}
