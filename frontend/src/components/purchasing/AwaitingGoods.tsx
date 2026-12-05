import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { purchaseOrderService } from '../../services/purchaseOrderService'
import type { PurchaseOrderSummary } from '../../types/api'

const dayMonth = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' })
const MS_PER_DAY = 86_400_000

function dayStart(value: string | Date): number {
  const d = typeof value === 'string' ? new Date(`${value.slice(0, 10)}T00:00:00`) : new Date(value)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Orders that can have goods received (approved or partly received), most urgent first. */
export function useAwaitingGoods() {
  return useQuery({
    queryKey: ['purchase-orders', 'awaiting-goods'],
    queryFn: async () => {
      const [approved, partial] = await Promise.all([
        purchaseOrderService.list({ status: 'APPROVED', size: 100 }),
        purchaseOrderService.list({ status: 'PARTIALLY_RECEIVED', size: 100 }),
      ])
      const all: PurchaseOrderSummary[] = [...partial.content, ...approved.content]
      // soonest (or most overdue) expected delivery first; undated orders last
      return all.sort((a, b) => {
        if (a.expectedDeliveryDate && b.expectedDeliveryDate) return a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate)
        if (a.expectedDeliveryDate) return -1
        if (b.expectedDeliveryDate) return 1
        return a.createdAt.localeCompare(b.createdAt)
      })
    },
  })
}

function Due({ date }: { date: string | null }) {
  if (!date) return <span className="text-xs text-slate-400">No date</span>
  const days = Math.round((dayStart(date) - dayStart(new Date())) / MS_PER_DAY)
  if (days < 0) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-red-600">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-red-500" />
        {-days}d late
      </span>
    )
  }
  if (days === 0) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-amber-600">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Today
      </span>
    )
  }
  return <span className="text-xs text-slate-500">{dayMonth.format(new Date(date))}</span>
}

export function AwaitingGoods({ selectedId }: { selectedId?: string }) {
  const orders = useAwaitingGoods()
  const list = orders.data ?? []
  return (
    <nav aria-label="Awaiting goods" className="card overflow-hidden">
      <div className="px-4 py-3.5">
        <p className="font-mono text-xs text-slate-600 uppercase">Awaiting goods · {orders.data ? list.length : '…'}</p>
        <p className="mt-0.5 text-[13px] text-slate-500">Most urgent first</p>
      </div>
      {orders.isError && <p className="border-t border-slate-100 px-4 py-3 text-sm text-red-600">Could not load orders.</p>}
      {orders.data && list.length === 0 && <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">Nothing is waiting for a delivery.</p>}
      <ul>
        {list.map((order) => {
          const selected = order.id === selectedId
          return (
            <li key={order.id}>
              <Link
                to={`/purchase-orders/${order.id}/receive`}
                aria-current={selected ? 'page' : undefined}
                className={`flex flex-col gap-0.5 border-t border-slate-100 px-4 py-3 ${
                  selected ? 'bg-slate-50 shadow-[inset_2px_0_0_#171717]' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] text-ink">{order.poNumber}</span>
                  <Due date={order.expectedDeliveryDate} />
                </span>
                <span className="truncate text-sm text-ink">{order.supplierName}</span>
                <span className="num text-[13px] text-slate-500">
                  {order.outstandingLines} of {order.lineCount} lines owed
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
