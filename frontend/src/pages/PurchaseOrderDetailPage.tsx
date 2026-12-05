import { useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Alert, Spinner } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../hooks/useToast'
import { errorMessage, toApiError } from '../services/errors'
import { purchaseOrderService } from '../services/purchaseOrderService'
import { supplierService } from '../services/supplierService'
import type { GoodsReceipt, PurchaseOrder, PurchaseOrderStatus } from '../types/api'
import { formatMoney, formatQuantity } from '../utils/format'

const dayMonth = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })
const MS_PER_DAY = 86_400_000

const STATUS_PILL: Record<PurchaseOrderStatus, { label: string; dot: string }> = {
  DRAFT: { label: 'Draft', dot: 'bg-slate-400' },
  APPROVED: { label: 'Approved', dot: 'bg-amber-400' },
  PARTIALLY_RECEIVED: { label: 'Partially received', dot: 'bg-link' },
  RECEIVED: { label: 'Received', dot: 'bg-success' },
  CANCELLED: { label: 'Cancelled', dot: 'bg-red-500' },
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "1 Dec 09:14", or "Today 10:02" for today. */
function when(value: string): string {
  const d = new Date(value)
  const today = new Date().toDateString() === d.toDateString()
  return `${today ? 'Today' : dayMonth.format(d)} ${time.format(d)}`
}

function dayStart(value: string | Date): number {
  const d = typeof value === 'string' ? new Date(`${value.slice(0, 10)}T00:00:00`) : new Date(value)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

function CornerMarks() {
  return (
    <>
      {['-left-1.5 -top-1.5', '-right-1.5 -top-1.5', '-left-1.5 -bottom-1.5', '-right-1.5 -bottom-1.5'].map((position) => (
        <span key={position} aria-hidden="true" className={`absolute ${position} h-[11px] w-[11px]`}>
          <span className="absolute top-0 left-[5px] h-[11px] w-px bg-slate-400" />
          <span className="absolute top-[5px] left-0 h-px w-[11px] bg-slate-400" />
        </span>
      ))}
    </>
  )
}

function Stage({ n, label, detail, state }: { n: string; label: string; detail: ReactNode; state: 'done' | 'current' | 'todo' }) {
  return (
    <li
      aria-current={state === 'current' ? 'step' : undefined}
      className={`flex min-w-0 flex-col gap-1 border-slate-200 px-[18px] py-3.5 not-last:border-r ${
        state === 'current' ? 'shadow-[inset_0_-2px_0_var(--color-link)]' : ''
      }`}
    >
      <span className={`font-mono text-xs uppercase ${state === 'current' ? 'text-link' : state === 'done' ? 'text-ink' : 'text-slate-400'}`}>
        {n} {label}
        {state === 'done' && ' ✓'}
      </span>
      <span className={`truncate text-[13px] ${state === 'current' ? 'text-link' : 'text-slate-600'}`}>{detail}</span>
    </li>
  )
}

function Stages({ po, receipts }: { po: PurchaseOrder; receipts: GoodsReceipt[] }) {
  const linesDone = po.items.filter((i) => i.outstandingQuantity <= 0).length
  const approved = po.approvedAt !== null
  const lastReceipt = receipts.reduce<string | null>((latest, r) => (!latest || r.receivedAt > latest ? r.receivedAt : latest), null)

  if (po.status === 'CANCELLED') {
    return (
      <ol aria-label="Order stages" className="relative grid grid-cols-2 border-y border-slate-200 bg-card sm:grid-cols-4">
        <CornerMarks />
        <Stage n="01" label="Draft" state="done" detail={`${po.createdByName} · ${when(po.createdAt)}`} />
        <Stage n="02" label="Approved" state={approved ? 'done' : 'todo'} detail={approved ? `${po.approvedByName} · ${when(po.approvedAt!)}` : 'Not approved'} />
        <Stage n="03" label="Cancelled" state="current" detail={`${po.cancelledByName ?? ''}${po.cancelledAt ? ` · ${when(po.cancelledAt)}` : ''}`} />
        <Stage n="04" label="Received" state="todo" detail="Will not be received" />
      </ol>
    )
  }

  const step = { DRAFT: 1, APPROVED: 2, PARTIALLY_RECEIVED: 3, RECEIVED: 4 }[po.status]
  const state = (n: number): 'done' | 'current' | 'todo' => (n < step || (n === 4 && step === 4) ? 'done' : n === step ? 'current' : 'todo')
  return (
    <ol aria-label="Order stages" className="relative grid grid-cols-2 border-y border-slate-200 bg-card sm:grid-cols-4">
      <CornerMarks />
      <Stage n="01" label="Draft" state={step === 1 ? 'current' : 'done'} detail={`${po.createdByName} · ${when(po.createdAt)}`} />
      <Stage n="02" label="Approved" state={state(2)} detail={approved ? `${po.approvedByName} · ${when(po.approvedAt!)}` : 'Locks lines and costs'} />
      <Stage
        n="03"
        label="Partially received"
        state={state(3)}
        detail={receipts.length > 0 ? `${plural(receipts.length, 'receipt')} · ${linesDone} of ${po.items.length} lines done` : 'Nothing received yet'}
      />
      <Stage n="04" label="Received" state={state(4)} detail={step === 4 && lastReceipt ? when(lastReceipt) : 'Set automatically'} />
    </ol>
  )
}

function NextStep({ po, onApprove }: { po: PurchaseOrder; onApprove: () => void }) {
  if (po.status === 'CANCELLED') {
    return (
      <Alert tone="info">
        Cancelled{po.cancelReason ? `: ${po.cancelReason}` : '.'} A cancelled order can never be received or reopened.
      </Alert>
    )
  }
  if (po.status === 'RECEIVED') {
    return (
      <section className="card flex flex-col gap-1 px-5 py-4 shadow-[inset_3px_0_0_var(--color-success),0_0_0_1px_#ebebeb]">
        <span className="font-mono text-xs text-success uppercase">Complete</span>
        <span className="text-[17px] font-medium">Every line has arrived. Stock has been added.</span>
      </section>
    )
  }
  if (po.status === 'DRAFT') {
    return (
      <section className="card flex flex-wrap items-center justify-between gap-4 px-5 py-4 shadow-[inset_3px_0_0_#171717,0_0_0_1px_#ebebeb]">
        <span className="flex flex-col gap-1">
          <span className="font-mono text-xs text-slate-600 uppercase">Next step</span>
          <span className="text-[17px] font-medium">Approve to lock the lines and costs, then send it to {po.supplier.name}</span>
        </span>
        <span className="flex gap-2">
          <Link
            to={`/purchase-orders/${po.id}/edit`}
            className="inline-flex h-9 items-center rounded-[6px] bg-card px-3.5 text-sm font-medium shadow-[0_0_0_1px_#ebebeb] hover:bg-slate-50"
          >
            Edit draft
          </Link>
          <Button size="sm" className="!h-9" onClick={onApprove}>
            Approve order
          </Button>
        </span>
      </section>
    )
  }

  const owed = po.items.filter((i) => i.outstandingQuantity > 0)
  const units = owed.reduce((sum, i) => sum + i.outstandingQuantity, 0)
  const daysLate = po.expectedDeliveryDate ? Math.round((dayStart(new Date()) - dayStart(po.expectedDeliveryDate)) / MS_PER_DAY) : 0
  const late = daysLate > 0
  return (
    <section
      className={`card flex flex-wrap items-center justify-between gap-4 px-5 py-4 ${
        late ? 'shadow-[inset_3px_0_0_var(--color-red-500),0_0_0_1px_#ebebeb]' : 'shadow-[inset_3px_0_0_#171717,0_0_0_1px_#ebebeb]'
      }`}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className={`font-mono text-xs uppercase ${late ? 'text-red-600' : 'text-slate-600'}`}>
          Next step{late ? ` · ${plural(daysLate, 'day')} late` : daysLate === 0 && po.expectedDeliveryDate ? ' · due today' : ''}
        </span>
        <span className="text-[17px] font-medium">
          {plural(owed.length, 'line')} {owed.length === 1 ? 'is' : 'are'} still owed — <span className="num">{formatQuantity(units)}</span> units of{' '}
          {listNames(owed.map((i) => i.productName))}
        </span>
      </span>
      <Link
        to={`/purchase-orders/${po.id}/receive`}
        className="inline-flex h-9 shrink-0 items-center rounded-[6px] bg-ink px-3.5 text-sm font-medium text-white hover:bg-slate-700"
      >
        Receive delivery
      </Link>
    </section>
  )
}

function ReceivedBar({ received, ordered }: { received: number; ordered: number }) {
  const ratio = ordered > 0 ? Math.min(received / ordered, 1) : 0
  return (
    <div className="flex items-center gap-3">
      <div className="h-1 w-[104px] shrink-0 rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={ordered} aria-valuenow={received}>
        <div className={`h-full rounded-full ${ratio >= 1 ? 'bg-ink' : 'bg-link'}`} style={{ width: `${ratio * 100}%` }} />
      </div>
      <span className="num w-8 text-right font-mono text-xs">{formatQuantity(received)}</span>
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
  const canCancel = po && (po.status === 'DRAFT' || (po.status === 'APPROVED' && po.receiptCount === 0))
  const closeDialog = () => {
    setDialog(null)
    approve.reset()
    cancel.reset()
  }

  const supplier = useQuery({
    queryKey: ['supplier', po?.supplier.id],
    queryFn: () => supplierService.get(po!.supplier.id),
    enabled: Boolean(po),
  })
  const muted = 'text-slate-300'

  return (
    <div className="flex flex-col gap-6">
      {order.isPending && <Spinner label="Loading purchase order…" />}
      {order.isError && <Alert>Could not load this purchase order: {errorMessage(order.error)}</Alert>}

      {po && (
        <>
          <nav aria-label="Breadcrumb" className="font-mono text-xs text-slate-500 uppercase">
            <Link to="/purchase-orders" className="hover:text-ink">
              Purchase orders
            </Link>
            <span className="mx-2">/</span>
            <span className="text-ink">{po.poNumber}</span>
          </nav>

          <header className="-mt-2 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-[40px] leading-none font-semibold tracking-[-0.05em]">{po.poNumber}</h1>
                <span className="inline-flex items-center gap-2 rounded-full bg-card px-2.5 py-1 text-[13px] shadow-[0_0_0_1px_#ebebeb]">
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS_PILL[po.status].dot}`} />
                  {STATUS_PILL[po.status].label}
                </span>
              </div>
              <p className="text-[15px] text-slate-600">
                <Link to={`/suppliers/${po.supplier.id}`} className="hover:text-ink hover:underline">
                  {po.supplier.name}
                </Link>{' '}
                · ordered {dayMonth.format(new Date(po.orderDate))}
                {po.expectedDeliveryDate && <> · expected {dayMonth.format(new Date(po.expectedDeliveryDate))}</>}
              </p>
            </div>
            {canCancel ? (
              <button type="button" onClick={() => setDialog('cancel')} className="font-mono text-xs text-slate-500 uppercase hover:text-red-600">
                Cancel order
              </button>
            ) : po.receiptCount > 0 && po.status !== 'RECEIVED' ? (
              <span className="font-mono text-xs text-slate-400 uppercase">Can't cancel — goods received</span>
            ) : null}
          </header>

          <NextStep po={po} onApprove={() => setDialog('approve')} />

          <Stages po={po} receipts={receipts.data ?? []} />

          <section aria-label="Order lines" className="card overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
              <h2 className="text-[17px] font-semibold tracking-[-0.02em]">Lines</h2>
              <span className="font-mono text-xs text-slate-500 uppercase">
                {po.status !== 'DRAFT' && 'Locked since approval · '}Owed = ordered − accepted
              </span>
            </div>
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead>
                <tr className="border-y border-slate-200 font-mono text-xs text-slate-500 uppercase">
                  <th scope="col" className="w-12 py-3 pl-5 font-normal">#</th>
                  <th scope="col" className="py-3 pr-3 font-normal">Product</th>
                  <th scope="col" className="px-3 py-3 font-normal">Received</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Order</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Owed</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Cost</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Disc</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">GST</th>
                  <th scope="col" className="py-3 pr-5 pl-3 text-right font-normal">Total</th>
                </tr>
              </thead>
              <tbody className="num">
                {po.items.map((item) => (
                  <tr key={item.id} className="border-b border-slate-100">
                    <td className="py-3.5 pl-5 font-mono text-xs text-slate-500">{String(item.lineNumber).padStart(2, '0')}</td>
                    <td className="py-3.5 pr-3">
                      <div className="text-[15px] text-ink">{item.productName}</div>
                      <div className="font-mono text-xs text-slate-500">{item.sku}</div>
                    </td>
                    <td className="px-3 py-3.5">
                      <ReceivedBar received={item.receivedQuantity} ordered={item.orderedQuantity} />
                    </td>
                    <td className="px-3 py-3.5 text-right text-[15px]">{formatQuantity(item.orderedQuantity)}</td>
                    <td className={`px-3 py-3.5 text-right text-[15px] ${item.outstandingQuantity > 0 ? 'font-semibold' : muted}`}>
                      {formatQuantity(item.outstandingQuantity)}
                    </td>
                    <td className="px-3 py-3.5 text-right text-[15px]">{formatMoney(item.unitCost)}</td>
                    <td className={`px-3 py-3.5 text-right text-[15px] ${item.discountAmount > 0 ? 'text-slate-400' : muted}`}>
                      {item.discountAmount > 0 ? formatMoney(item.discountAmount) : '—'}
                    </td>
                    <td className="px-3 py-3.5 text-right text-[15px] text-slate-400">{formatQuantity(item.taxRatePercent)}%</td>
                    <td className="py-3.5 pr-5 pl-3 text-right text-[15px]">{formatMoney(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end bg-slate-50 px-5 py-4">
              <dl className="num grid w-full max-w-[320px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
                <dt className="text-slate-600">Subtotal</dt>
                <dd className="text-right">{formatMoney(po.subtotal)}</dd>
                <dt className="text-slate-600">Discounts</dt>
                <dd className="text-right">−{formatMoney(po.discountTotal)}</dd>
                <dt className="text-slate-600">GST</dt>
                <dd className="text-right">{formatMoney(po.taxTotal)}</dd>
                <dt className="mt-2 border-t border-slate-200 pt-3 font-semibold">Grand total</dt>
                <dd className="mt-2 border-t border-slate-200 pt-2.5 text-right text-xl font-semibold tracking-[-0.02em]">{formatMoney(po.grandTotal)}</dd>
              </dl>
            </div>
          </section>

          <div className="flex flex-wrap items-start gap-6">
            <section aria-label="Goods receipts" className="card min-w-0 flex-[2_1_480px]">
              <h2 className="px-5 py-4 text-[17px] font-semibold tracking-[-0.02em]">Receipts</h2>
              {receipts.isPending && <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">Loading receipts…</p>}
              {receipts.data && receipts.data.length === 0 && (
                <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">Nothing has been received against this order yet.</p>
              )}
              {receipts.data?.map((receipt) => {
                const accepted = receipt.lines.reduce((sum, l) => sum + l.acceptedQuantity, 0)
                const rejected = receipt.lines.reduce((sum, l) => sum + l.rejectedQuantity, 0)
                const reasons = [...new Set(receipt.lines.map((l) => l.discrepancyReason).filter(Boolean))]
                return (
                  <Link
                    key={receipt.id}
                    to={`/goods-receipts/${receipt.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 hover:bg-slate-50"
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-mono text-[13px]">
                        {receipt.receiptNumber}
                        {receipt.deliveryNoteNumber && <span className="text-slate-400"> · {receipt.deliveryNoteNumber}</span>}
                      </span>
                      <span className="text-[13px] text-slate-600">
                        {when(receipt.receivedAt)} · {receipt.receivedByName} ·{' '}
                        {rejected > 0
                          ? `${formatQuantity(rejected)} rejected${reasons.length ? ` (${reasons.join(', ').toLowerCase()})` : ''}`
                          : plural(receipt.lines.length, 'line')}
                      </span>
                    </span>
                    <span className="num text-[13px] text-success">+{formatQuantity(accepted)} accepted</span>
                  </Link>
                )
              })}
            </section>

            <section aria-label="Supplier" className="card flex min-w-0 flex-[1_1_280px] flex-col gap-1 px-5 py-4">
              <span className="font-mono text-xs text-slate-500 uppercase">Supplier · {po.supplier.code}</span>
              <span className="mt-1 text-[17px] font-semibold tracking-[-0.02em]">{po.supplier.name}</span>
              {supplier.data && (
                <span className="mt-2 flex flex-col gap-1 text-sm text-slate-600">
                  <span>{supplier.data.contactPerson}</span>
                  <a href={`tel:${supplier.data.phone}`} className="num hover:text-ink">
                    {supplier.data.phone}
                  </a>
                  <a href={`mailto:${supplier.data.email}`} className="hover:text-ink">
                    {supplier.data.email}
                  </a>
                </span>
              )}
              <Link to={`/purchase-orders?supplier=${po.supplier.id}`} className="mt-2 text-sm text-link hover:underline">
                All orders from this supplier
              </Link>
            </section>
          </div>
        </>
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
              className="block w-full rounded-[6px] border border-slate-300 bg-card px-3.5 py-2.5 text-[15px] focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none"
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
