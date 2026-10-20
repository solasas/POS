import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { PurchaseOrderStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, Spinner } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { Modal } from '../components/ui/Modal'
import { ProgressBar } from '../components/ui/ProgressBar'
import { useToast } from '../hooks/useToast'
import { errorMessage, toApiError } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import { formatDateTime, formatMoney, formatQuantity, UNIT_SHORT } from '../utils/format'

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  )
}

export default function PurchaseOrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [dialog, setDialog] = useState<'approve' | 'cancel' | null>(null)
  const [reason, setReason] = useState('')

  const order = useQuery({ queryKey: ['purchase-order', id], queryFn: () => purchaseOrderService.get(id) })
  const receipts = useQuery({
    queryKey: ['purchase-order', id, 'receipts'],
    queryFn: () => purchaseOrderService.receipts(id),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['purchase-order', id] })
    queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
    queryClient.invalidateQueries({ queryKey: ['inventory'] })
  }

  const approve = useMutation({
    mutationFn: () => purchaseOrderService.approve(id),
    onSuccess: (po) => {
      toast.success(`${po.poNumber} approved.`)
      setDialog(null)
      refresh()
    },
  })
  const cancel = useMutation({
    mutationFn: () => purchaseOrderService.cancel(id, reason.trim() || null),
    onSuccess: (po) => {
      toast.success(`${po.poNumber} cancelled.`)
      setDialog(null)
      setReason('')
      refresh()
    },
  })

  const po = order.data
  const canReceive = po && (po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED')
  const canCancel = po && (po.status === 'DRAFT' || (po.status === 'APPROVED' && po.receiptCount === 0))
  const lineProgress = po && po.items.length > 0
    ? po.items.reduce((sum, i) => sum + Math.min(i.receivedQuantity / i.orderedQuantity, 1), 0) / po.items.length
    : 0
  const closeDialog = () => {
    setDialog(null)
    approve.reset()
    cancel.reset()
  }

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/purchase-orders" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink">
        <Icon name="arrowLeft" size={16} />
        Back to purchase orders
      </Link>

      {order.isPending && <Spinner label="Loading purchase order…" />}
      {order.isError && <Alert>Could not load this purchase order: {errorMessage(order.error)}</Alert>}

      {po && (
        <div className="space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow mb-1.5">Purchase order</p>
              <h1 className="font-mono text-[1.75rem] leading-tight font-semibold tracking-tight text-ink">{po.poNumber}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                <PurchaseOrderStatusBadge status={po.status} />
                <Link to={`/suppliers/${po.supplier.id}`} className="font-medium text-slate-700 hover:underline">
                  {po.supplier.name}
                </Link>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {po.status === 'DRAFT' && (
                <>
                  <Link
                    to={`/purchase-orders/${po.id}/edit`}
                    className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:border-slate-400 hover:bg-white"
                  >
                    Edit draft
                  </Link>
                  <Button onClick={() => setDialog('approve')}>Approve order</Button>
                </>
              )}
              {canReceive && (
                <Link
                  to={`/purchase-orders/${po.id}/receive`}
                  className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-amber-400 px-4 text-sm font-semibold text-ink shadow-[inset_0_-2px_0_rgb(0_0_0/0.16)] hover:bg-amber-300"
                >
                  <Icon name="box" size={17} />
                  Receive goods
                </Link>
              )}
              {canCancel && (
                <Button variant="secondary" onClick={() => setDialog('cancel')}>
                  Cancel order
                </Button>
              )}
            </div>
          </header>

          {po.status === 'CANCELLED' && (
            <Alert tone="info">
              Cancelled by {po.cancelledByName} on {po.cancelledAt ? formatDateTime(po.cancelledAt) : ''}
              {po.cancelReason ? `: ${po.cancelReason}` : '.'}
            </Alert>
          )}
          {po.status === 'APPROVED' && po.receiptCount === 0 && (
            <Alert tone="info">Approved orders are locked. To change quantities or costs, cancel this order and create a replacement.</Alert>
          )}
          {(po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && po.receiptCount > 0 && (
            <Alert tone="info">Goods have been received against this order, so it can no longer be cancelled.</Alert>
          )}

          <section aria-label="Order details" className="card grid gap-x-8 gap-y-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
            <Meta label="Order date">{dateFormat.format(new Date(po.orderDate))}</Meta>
            <Meta label="Expected delivery">{po.expectedDeliveryDate ? dateFormat.format(new Date(po.expectedDeliveryDate)) : '—'}</Meta>
            <Meta label="Created by">{po.createdByName}</Meta>
            <Meta label="Approved by">
              {po.approvedByName ? `${po.approvedByName}${po.approvedAt ? ` · ${formatDateTime(po.approvedAt)}` : ''}` : '—'}
            </Meta>
            {po.notes && (
              <div className="sm:col-span-2 lg:col-span-4">
                <Meta label="Notes">{po.notes}</Meta>
              </div>
            )}
          </section>

          {(po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED' || po.status === 'RECEIVED') && (
            <section aria-label="Receiving progress" className="card p-6">
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-ink">Receiving progress</h2>
                <span className="num text-sm text-slate-600">{Math.round(lineProgress * 100)}% received</span>
              </div>
              <ProgressBar value={lineProgress} label="Order received" tone={po.status === 'RECEIVED' ? 'green' : 'amber'} />
            </section>
          )}

          <section aria-label="Order lines" className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Product</th>
                  <th scope="col" className="px-4 py-3.5 text-right">Ordered</th>
                  <th scope="col" className="px-4 py-3.5 text-right">Received</th>
                  <th scope="col" className="px-4 py-3.5 text-right">Outstanding</th>
                  <th scope="col" className="px-4 py-3.5 text-right">Unit cost</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Line total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {po.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-ink">{item.productName}</div>
                      <div className="font-mono text-xs text-slate-500">{item.sku}</div>
                    </td>
                    <td className="num px-4 py-3.5 text-right">{formatQuantity(item.orderedQuantity)} {UNIT_SHORT[item.unit]}</td>
                    <td className="num px-4 py-3.5 text-right">{formatQuantity(item.receivedQuantity)}</td>
                    <td className={`num px-4 py-3.5 text-right font-medium ${item.outstandingQuantity > 0 && po.status !== 'DRAFT' && po.status !== 'CANCELLED' ? 'text-amber-700' : 'text-slate-500'}`}>
                      {formatQuantity(item.outstandingQuantity)}
                    </td>
                    <td className="num px-4 py-3.5 text-right">{formatMoney(item.unitCost)}</td>
                    <td className="num px-5 py-3.5 text-right font-display font-semibold">{formatMoney(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="ml-auto max-w-xs space-y-1.5 border-t border-slate-200 p-5">
              <div className="flex justify-between text-sm text-slate-600"><dt>Subtotal</dt><dd className="num">{formatMoney(po.subtotal)}</dd></div>
              <div className="flex justify-between text-sm text-slate-600"><dt>Discount</dt><dd className="num">−{formatMoney(po.discountTotal)}</dd></div>
              <div className="flex justify-between text-sm text-slate-600"><dt>Tax</dt><dd className="num">{formatMoney(po.taxTotal)}</dd></div>
              <div className="flex items-end justify-between border-t border-dashed border-slate-300 pt-2">
                <dt className="text-sm font-semibold tracking-wide text-slate-700 uppercase">Total</dt>
                <dd className="num font-display text-2xl font-bold text-ink">{formatMoney(po.grandTotal)}</dd>
              </div>
            </dl>
          </section>

          <section aria-label="Goods receipts">
            <h2 className="mb-3 font-display text-lg font-bold text-ink">Goods receipts</h2>
            {receipts.isPending && <Spinner label="Loading receipts…" />}
            {receipts.data && receipts.data.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                Nothing has been received against this order yet.
              </p>
            )}
            {receipts.data && receipts.data.length > 0 && (
              <ul className="card divide-y divide-slate-100">
                {receipts.data.map((receipt) => (
                  <li key={receipt.id}>
                    <Link to={`/goods-receipts/${receipt.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-100/50">
                      <span>
                        <span className="font-mono text-[13px] font-medium text-ink">{receipt.receiptNumber}</span>
                        <span className="ml-3 text-xs text-slate-500">
                          {formatDateTime(receipt.receivedAt)} · {receipt.receivedByName}
                          {receipt.deliveryNoteNumber ? ` · Delivery note ${receipt.deliveryNoteNumber}` : ''}
                        </span>
                      </span>
                      <span className="text-xs text-slate-500">
                        {receipt.lines.filter((l) => l.rejectedQuantity > 0).length > 0 ? 'Includes rejected goods · ' : ''}
                        {receipt.lines.length} {receipt.lines.length === 1 ? 'line' : 'lines'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {dialog === 'approve' && po && (
        <Modal title={`Approve ${po.poNumber}?`} onClose={closeDialog} locked={approve.isPending}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Approving records you as the approver and locks the supplier, quantities and unit costs. Approval does
              not add stock; stock increases only when goods are received.
            </p>
            <p className="num rounded-lg bg-slate-100 px-4 py-3 text-sm">
              {po.supplier.name} · {po.items.length} {po.items.length === 1 ? 'line' : 'lines'} ·{' '}
              <strong>{formatMoney(po.grandTotal)}</strong>
            </p>
            {approve.isError && <Alert>{toApiError(approve.error).message}</Alert>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={closeDialog} disabled={approve.isPending}>
                Not yet
              </Button>
              <Button onClick={() => approve.mutate()} disabled={approve.isPending}>
                {approve.isPending ? 'Approving…' : 'Approve order'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {dialog === 'cancel' && po && (
        <Modal title={`Cancel ${po.poNumber}?`} onClose={closeDialog} locked={cancel.isPending}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              A cancelled order can never be received or reopened.
              {po.status === 'APPROVED' ? ' A reason is required for approved orders.' : ''}
            </p>
            <label className="block text-[13px] font-medium text-slate-700" htmlFor="cancel-reason">
              Reason{po.status === 'APPROVED' ? ' (required)' : ' (optional)'}
            </label>
            <textarea
              id="cancel-reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="block w-full rounded-[10px] border border-slate-300 bg-card px-3.5 py-2.5 text-[15px] focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none"
            />
            {cancel.isError && <Alert>{toApiError(cancel.error).message}</Alert>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={closeDialog} disabled={cancel.isPending}>
                Keep order
              </Button>
              <Button
                variant="danger"
                onClick={() => cancel.mutate()}
                disabled={cancel.isPending || (po.status === 'APPROVED' && reason.trim() === '')}
              >
                {cancel.isPending ? 'Cancelling…' : 'Cancel order'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
