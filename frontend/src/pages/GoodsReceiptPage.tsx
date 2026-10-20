import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, Spinner } from '../components/ui/feedback'
import { Icon } from '../components/ui/Icon'
import { errorMessage } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import { formatDateTimeLong, formatMoney, formatQuantity } from '../utils/format'

/** Read-only history: a confirmed receipt is never edited. */
export default function GoodsReceiptPage() {
  const { id = '' } = useParams<{ id: string }>()
  const receipt = useQuery({ queryKey: ['goods-receipt', id], queryFn: () => purchaseOrderService.receipt(id) })
  const r = receipt.data

  return (
    <div className="mx-auto max-w-5xl">
      {r && (
        <Link to={`/purchase-orders/${r.purchaseOrderId}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink">
          <Icon name="arrowLeft" size={16} />
          Back to {r.poNumber}
        </Link>
      )}
      {receipt.isPending && <Spinner label="Loading goods receipt…" />}
      {receipt.isError && <Alert>Could not load this receipt: {errorMessage(receipt.error)}</Alert>}

      {r && (
        <div className="space-y-6">
          <header>
            <p className="eyebrow mb-1.5">Goods receipt</p>
            <h1 className="font-mono text-[1.75rem] leading-tight font-semibold tracking-tight text-ink">{r.receiptNumber}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {formatDateTimeLong(r.receivedAt)} · received by {r.receivedByName} · {r.supplierName}
            </p>
            <p className="mt-1.5 text-sm text-slate-500">
              Order {r.poNumber} is now <PurchaseOrderStatusBadge status={r.orderStatus} />
              {r.deliveryNoteNumber && <> · Delivery note <strong className="text-ink">{r.deliveryNoteNumber}</strong></>}
            </p>
            {r.notes && <p className="mt-2 text-sm text-slate-600">{r.notes}</p>}
          </header>

          <section aria-label="Receipt lines" className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Product</th>
                  <th scope="col" className="px-3 py-3.5 text-right">Ordered</th>
                  <th scope="col" className="px-3 py-3.5 text-right">Received before</th>
                  <th scope="col" className="px-3 py-3.5 text-right">Delivered</th>
                  <th scope="col" className="px-3 py-3.5 text-right">Accepted</th>
                  <th scope="col" className="px-3 py-3.5 text-right">Rejected</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Unit cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.lines.map((line) => (
                  <tr key={line.purchaseOrderItemId}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-ink">{line.productName}</div>
                      <div className="font-mono text-xs text-slate-500">{line.sku}</div>
                      {line.discrepancyReason && <div className="mt-1 text-xs text-amber-700">Note: {line.discrepancyReason}</div>}
                    </td>
                    <td className="num px-3 py-3.5 text-right">{formatQuantity(line.orderedQuantity)}</td>
                    <td className="num px-3 py-3.5 text-right">{formatQuantity(line.previouslyReceivedQuantity)}</td>
                    <td className="num px-3 py-3.5 text-right">{formatQuantity(line.deliveredQuantity)}</td>
                    <td className="num px-3 py-3.5 text-right font-semibold text-emerald-700">{formatQuantity(line.acceptedQuantity)}</td>
                    <td className={`num px-3 py-3.5 text-right ${line.rejectedQuantity > 0 ? 'font-semibold text-red-600' : ''}`}>
                      {formatQuantity(line.rejectedQuantity)}
                    </td>
                    <td className="num px-5 py-3.5 text-right">{formatMoney(line.unitCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-label="Stock changes" className="card p-6">
            <h2 className="font-display text-lg font-bold text-ink">Inventory ledger entries</h2>
            {r.stockChanges.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No stock was added by this receipt.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {r.stockChanges.map((change) => (
                  <li key={change.movementId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      {change.productName}
                      {change.movementNo !== null && (
                        <Link to={`/inventory/movements?movement=${change.movementId}`} className="ml-2 font-mono text-xs text-emerald-700 hover:underline">
                          MV-{String(change.movementNo).padStart(6, '0')}
                        </Link>
                      )}
                    </span>
                    <span className="num text-slate-600">
                      {formatQuantity(change.stockBefore)} → <strong className="text-ink">{formatQuantity(change.stockAfter)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
