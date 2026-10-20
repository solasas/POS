import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { MovementTypeBadge, PurchaseOrderStatusBadge } from '../purchasing/StatusBadges'
import { Alert } from '../ui/feedback'
import { inventoryService } from '../../services/inventoryService'
import { errorMessage } from '../../services/errors'
import { formatDateTime, formatQuantity, UNIT_SHORT } from '../../utils/format'

function Stat({ label, value, tone }: { label: string; value: number | undefined; tone?: 'warn' | 'bad' }) {
  const color = tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink'
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`num mt-0.5 font-display text-2xl font-bold ${color}`}>{value ?? '—'}</dd>
    </div>
  )
}

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

/** Manager-only inventory health, straight from GET /api/inventory/summary. */
export function InventoryOverview() {
  const summary = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryService.summary, refetchInterval: 60_000 })
  const s = summary.data

  return (
    <section aria-label="Inventory overview" className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-bold text-ink">Inventory</h2>
        <Link to="/inventory" className="text-sm font-medium text-emerald-700 hover:underline">
          Open inventory
        </Link>
      </div>

      {summary.isError && <Alert>Could not load the inventory overview: {errorMessage(summary.error)}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="card p-6 lg:col-span-5">
          <dl className="grid grid-cols-3 gap-4">
            <Stat label="Active products" value={s?.activeProducts} />
            <Stat label="Out of stock" value={s?.outOfStockProducts} tone="bad" />
            <Stat label="Low stock" value={s?.lowStockProducts} tone="warn" />
          </dl>
          <div className="mt-5 border-t border-slate-200 pt-4">
            <p className="eyebrow mb-2">Units on hand</p>
            {s && s.unitsOnHand.length === 0 && <p className="text-sm text-slate-500">No stock on hand.</p>}
            <ul className="space-y-1">
              {s?.unitsOnHand.map((u) => (
                <li key={u.unit} className="flex justify-between text-sm">
                  <span className="text-slate-600">{u.productCount} {u.productCount === 1 ? 'product' : 'products'}</span>
                  <span className="num font-semibold text-ink">{formatQuantity(u.quantity)} {UNIT_SHORT[u.unit]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-snug text-slate-400">
              Active products with positive stock, grouped by unit. Negative balances and goods still on order are not counted.
            </p>
          </div>
        </div>

        <div className="card p-6 lg:col-span-7">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-display text-lg font-bold text-ink">Awaiting delivery</h3>
            <Link to="/receiving" className="text-sm font-medium text-emerald-700 hover:underline">
              {s ? `${s.outstandingOrderCount} outstanding` : 'Receiving'}
            </Link>
          </div>
          {s && s.outstandingOrders.length === 0 && <p className="text-sm text-slate-500">No approved orders are waiting for goods.</p>}
          <ul className="divide-y divide-slate-100">
            {s?.outstandingOrders.map((o) => (
              <li key={o.id}>
                <Link to={`/purchase-orders/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-slate-100/50">
                  <span className="min-w-0">
                    <span className="font-mono text-[13px] font-medium text-ink">{o.poNumber}</span>
                    <span className="ml-2 text-sm text-slate-600">{o.supplierName}</span>
                    <span className="block text-xs text-slate-500">
                      {o.expectedDeliveryDate ? `Expected ${dateFormat.format(new Date(o.expectedDeliveryDate))}` : 'No expected date'} · {o.outstandingLines} {o.outstandingLines === 1 ? 'line' : 'lines'} owed
                    </span>
                  </span>
                  <PurchaseOrderStatusBadge status={o.status} />
                </Link>
              </li>
            ))}
          </ul>

          <h3 className="mt-5 mb-2 font-display text-lg font-bold text-ink">Recently received</h3>
          {s && s.recentlyReceivedOrders.length === 0 && <p className="text-sm text-slate-500">No deliveries received yet.</p>}
          <ul className="divide-y divide-slate-100">
            {s?.recentlyReceivedOrders.map((o) => (
              <li key={o.id}>
                <Link to={`/purchase-orders/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-slate-100/50">
                  <span>
                    <span className="font-mono text-[13px] font-medium text-ink">{o.poNumber}</span>
                    <span className="ml-2 text-sm text-slate-600">{o.supplierName}</span>
                  </span>
                  <span className="text-xs text-slate-500">{o.lastReceivedAt ? formatDateTime(o.lastReceivedAt) : ''}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-6 lg:col-span-12">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-display text-lg font-bold text-ink">Recent inventory movements</h3>
            <Link to="/inventory/movements" className="text-sm font-medium text-emerald-700 hover:underline">
              All movements
            </Link>
          </div>
          {s && s.recentMovements.length === 0 && <p className="text-sm text-slate-500">No movements yet.</p>}
          <ul className="divide-y divide-slate-100">
            {s?.recentMovements.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="flex items-center gap-3">
                  <MovementTypeBadge type={m.movementType} />
                  <span className="text-ink">{m.product.name}</span>
                </span>
                <span className="num flex items-center gap-4">
                  <span className={`font-semibold ${m.quantityChange < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {m.quantityChange > 0 ? '+' : ''}{formatQuantity(m.quantityChange)}
                  </span>
                  <span className="text-xs text-slate-500">{formatDateTime(m.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
