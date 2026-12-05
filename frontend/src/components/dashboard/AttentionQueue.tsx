import { Link } from 'react-router-dom'
import { formatQuantity } from '../../utils/format'
import type { AdjustmentReason, InventorySummary, MovementType } from '../../types/api'

const MOVE_TAG: Record<MovementType, string> = { SALE: 'Sale', PURCHASE_RECEIPT: 'Receipt', ADJUSTMENT: 'Adjusted' }
const REASON_TAG: Record<AdjustmentReason, string> = {
  RECEIVED: 'Received',
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  LOST: 'Lost',
  FOUND: 'Found',
  COUNT_CORRECTION: 'Count',
  OTHER: 'Adjusted',
}

type Tone = 'danger' | 'warning'

export interface QueueItem {
  key: string
  tone: Tone
  title: string
  detail?: string
  action: string
  to: string
  primary?: boolean
}

const DOT: Record<Tone, string> = { danger: 'bg-[#e5484d]', warning: 'bg-[#f5a524]' }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Turns the inventory summary into the day's to-do list, most urgent first. */
export function buildQueue(summary: InventorySummary, outOfStockNames: string[] = []): QueueItem[] {
  const items: QueueItem[] = []

  if (summary.outOfStockProducts > 0) {
    items.push({
      key: 'out',
      tone: 'danger',
      title: `${plural(summary.outOfStockProducts, 'product')} ${summary.outOfStockProducts === 1 ? 'is' : 'are'} out of stock`,
      detail:
        outOfStockNames.length > 0
          ? `${outOfStockNames.slice(0, 2).join(', ')}${
              summary.outOfStockProducts > 2 ? ` and ${summary.outOfStockProducts - 2} more` : ''
            }`
          : 'Customers cannot buy these until they are restocked.',
      action: 'Restock',
      primary: true,
      to: '/inventory?status=OUT_OF_STOCK',
    })
  }
  if (summary.lowStockProducts > 0) {
    items.push({
      key: 'low',
      tone: 'warning',
      title: `${plural(summary.lowStockProducts, 'product')} ${summary.lowStockProducts === 1 ? 'is' : 'are'} running low`,
      action: 'Review',
      to: '/inventory?status=LOW_STOCK',
    })
  }
  return items
}

export function AttentionQueue({ items, loading }: { items: QueueItem[]; loading: boolean }) {
  return (
    <section aria-label="Needs attention" className="card min-w-0">
      <div className="flex justify-between px-5 py-3.5">
        <span className="eyebrow">Needs attention · most urgent first</span>
      </div>
      {loading && <p className="border-t border-slate-100 px-5 py-6 text-sm text-slate-500">Loading…</p>}
      {!loading && items.length === 0 && (
        <p className="border-t border-slate-100 px-5 py-6 text-sm text-slate-600">
          Nothing needs you right now: no empty or low shelves.
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-4 border-t border-slate-100 px-5 py-4">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOT[item.tone]}`} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-medium">{item.title}</span>
              {item.detail && <span className="text-[13px] text-slate-600">{item.detail}</span>}
            </span>
            <Link
              to={item.to}
              className={`inline-flex h-8 shrink-0 items-center rounded-[6px] px-3 text-[13px] font-medium ${
                item.primary ? 'bg-ink text-white hover:bg-slate-700' : 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50'
              }`}
            >
              {item.action}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Active products above their low-stock level. */
function healthyCount(summary: InventorySummary): number {
  return Math.max(summary.activeProducts - summary.lowStockProducts - summary.outOfStockProducts, 0)
}

function Cell({ label, value, to, danger }: { label: string; value: number | undefined; to: string; danger?: boolean }) {
  return (
    <Link to={to} className="flex flex-col gap-2 border-r border-b border-slate-200 px-5 py-[18px] hover:bg-slate-50">
      <span className="eyebrow !text-slate-600">{label}</span>
      <span className={`num text-[28px] font-semibold tracking-[-0.04em] ${danger && (value ?? 0) > 0 ? 'text-red-600' : ''}`}>
        {value === undefined ? '—' : value.toLocaleString('en-IN')}
      </span>
    </Link>
  )
}

export function StockGrid({ summary }: { summary: InventorySummary | undefined }) {
  return (
    <section aria-label="Stock summary" className="relative grid grid-cols-2 border-t border-l border-slate-200 bg-card">
      {['-left-1.5 -top-1.5', '-right-1.5 -top-1.5', '-left-1.5 -bottom-1.5', '-right-1.5 -bottom-1.5'].map((position) => (
        <span key={position} aria-hidden="true" className={`absolute ${position} h-[11px] w-[11px]`}>
          <span className="absolute top-0 left-[5px] h-[11px] w-px bg-slate-400" />
          <span className="absolute top-[5px] left-0 h-px w-[11px] bg-slate-400" />
        </span>
      ))}
      <Cell label="Active products" value={summary?.activeProducts} to="/inventory" />
      <Cell label="In stock" value={summary ? healthyCount(summary) : undefined} to="/inventory?status=IN_STOCK" />
      <Cell label="Low stock" value={summary?.lowStockProducts} to="/inventory?status=LOW_STOCK" />
      <Cell label="Out of stock" value={summary?.outOfStockProducts} to="/inventory?status=OUT_OF_STOCK" danger />
    </section>
  )
}

export function OnTrack({ summary }: { summary: InventorySummary }) {
  const healthy = healthyCount(summary)
  return (
    <section className="card flex flex-col gap-2.5 px-5 py-[18px]">
      <span className="eyebrow !text-slate-600">On track</span>
      <p className="text-sm leading-[1.55]">
        {healthy.toLocaleString('en-IN')} {healthy === 1 ? 'product is' : 'products are'} above their low-stock level.
      </p>
      <Link to="/inventory" className="text-[13px] text-link hover:underline">
        Open inventory
      </Link>
    </section>
  )
}

export function LatestMovements({ summary }: { summary: InventorySummary }) {
  return (
    <section className="card">
      <div className="flex justify-between px-5 py-3.5">
        <span className="eyebrow !text-slate-600">Latest movements</span>
        <Link to="/inventory" className="text-[13px] text-link hover:underline">
          Inventory
        </Link>
      </div>
      {summary.recentMovements.length === 0 && <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500">No movements yet.</p>}
      {summary.recentMovements.slice(0, 5).map((m) => (
        <Link
          key={m.id}
          to={`/inventory?q=${encodeURIComponent(m.product.name)}`}
          className="num grid grid-cols-[minmax(0,1fr)_56px_84px] gap-2.5 border-t border-slate-100 px-5 py-[11px] text-[13px] hover:bg-slate-50"
        >
          <span className="truncate">{m.product.name}</span>
          <span className={`text-right ${m.quantityChange > 0 ? 'text-success' : ''}`}>
            {m.quantityChange > 0 ? '+' : '−'}
            {formatQuantity(Math.abs(m.quantityChange))}
          </span>
          <span className="text-right font-mono text-[11px] text-slate-400 uppercase">
            {m.movementType === 'ADJUSTMENT' && m.reasonCode ? REASON_TAG[m.reasonCode] : MOVE_TAG[m.movementType]}
          </span>
        </Link>
      ))}
    </section>
  )
}
