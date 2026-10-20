import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AdjustStockDialog } from '../components/inventory/AdjustStockDialog'
import { MOVEMENT_LABEL, StockStatusBadge } from '../components/purchasing/StatusBadges'
import { Alert, EmptyState, TableSkeleton } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useToast } from '../hooks/useToast'
import { categoryService } from '../services/categoryService'
import { errorMessage } from '../services/errors'
import { inventoryService } from '../services/inventoryService'
import type { InventoryItem, StockStatus } from '../types/api'
import { formatDateTime, formatQuantity, UNIT_SHORT } from '../utils/format'

const PAGE_SIZE = 12
const field =
  'h-10 rounded-[10px] border border-slate-300 bg-card px-3 text-sm text-ink transition hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none'

function Tile({ label, value, tone = 'default' }: { label: string; value: number | undefined; tone?: 'default' | 'warn' | 'bad' }) {
  const color = tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink'
  return (
    <div className="card px-5 py-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`num mt-1 font-display text-3xl font-bold ${color}`}>{value ?? '—'}</p>
    </div>
  )
}

export default function InventoryPage() {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const toast = useToast()

  const search = params.get('q') ?? ''
  const categoryId = params.get('category') ?? ''
  const status = (params.get('status') as StockStatus | null) ?? ''
  const active = params.get('active') ?? 'true'
  const sortBy = (params.get('sort') as 'name' | 'sku' | 'stock' | 'threshold' | null) ?? 'name'
  const direction = params.get('dir') === 'desc' ? 'desc' : 'asc'
  const page = Math.max(Number(params.get('page') ?? '1') - 1, 0) || 0

  const [text, setText] = useState(search)
  const debounced = useDebouncedValue(text, 300)
  const [adjusting, setAdjusting] = useState<InventoryItem | null>(null)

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
    search: search || undefined,
    categoryId: categoryId || undefined,
    status: status || undefined,
    active: active === 'all' ? undefined : active === 'true',
    sortBy,
    direction,
    page,
    size: PAGE_SIZE,
  } as const

  const items = useQuery({
    queryKey: ['inventory', 'items', query],
    queryFn: () => inventoryService.items(query),
    placeholderData: keepPreviousData,
  })
  const summary = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryService.summary })
  const categories = useQuery({ queryKey: ['categories', 'all'], queryFn: () => categoryService.list({ size: 100 }) })

  const filtered = Boolean(search || categoryId || status || active !== 'true')

  return (
    <div>
      <PageHeader
        eyebrow="Stock"
        title="Inventory"
        description="What is on the shelf right now. Stock on order is shown separately and is not available to sell."
        actions={
          <Link
            to="/inventory/movements"
            className="inline-flex h-10 items-center rounded-[10px] border border-slate-300 bg-card px-4 text-sm font-medium text-slate-800 hover:border-slate-400 hover:bg-white"
          >
            Movement history
          </Link>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Active products" value={summary.data?.activeProducts} />
        <Tile label="Out of stock" value={summary.data?.outOfStockProducts} tone="bad" />
        <Tile label="Low stock" value={summary.data?.lowStockProducts} tone="warn" />
        <Tile label="Awaiting delivery (orders)" value={summary.data?.outstandingOrderCount} />
      </div>

      <div className="card mb-5 flex flex-wrap items-center gap-3 p-3.5">
        <div className="relative min-w-56 flex-1">
          <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search inventory"
            placeholder="Search name, SKU or barcode…"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className={`${field} w-full pl-10`}
          />
        </div>
        <select aria-label="Filter by category" value={categoryId} onChange={(event) => update({ category: event.target.value })} className={field}>
          <option value="">All categories</option>
          {categories.data?.content.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select aria-label="Filter by stock status" value={status} onChange={(event) => update({ status: event.target.value })} className={field}>
          <option value="">Any stock level</option>
          <option value="IN_STOCK">In stock</option>
          <option value="LOW_STOCK">Low stock</option>
          <option value="OUT_OF_STOCK">Out of stock</option>
          <option value="OVERSOLD">Oversold</option>
        </select>
        <select aria-label="Filter by product status" value={active} onChange={(event) => update({ active: event.target.value === 'true' ? null : event.target.value })} className={field}>
          <option value="true">Active products</option>
          <option value="false">Inactive products</option>
          <option value="all">All products</option>
        </select>
        <select aria-label="Sort by" value={sortBy} onChange={(event) => update({ sort: event.target.value })} className={field}>
          <option value="name">Sort: Name</option>
          <option value="sku">Sort: SKU</option>
          <option value="stock">Sort: Stock</option>
          <option value="threshold">Sort: Threshold</option>
        </select>
        <select aria-label="Sort direction" value={direction} onChange={(event) => update({ dir: event.target.value })} className={field}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </div>

      {items.isError && <Alert>Could not load inventory: {errorMessage(items.error)}</Alert>}
      {items.isPending && <TableSkeleton rows={8} label="Loading inventory…" />}

      {items.data && items.data.content.length === 0 && (
        <EmptyState title={filtered ? 'No products match your filters' : 'No products yet'} illustration={filtered ? 'search' : 'basket'}>
          {filtered && (
            <Button variant="secondary" onClick={() => { setText(''); setParams({}, { replace: true }) }}>
              Clear filters
            </Button>
          )}
        </EmptyState>
      )}

      {items.data && items.data.content.length > 0 && (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Product</th>
                  <th scope="col" className="hidden px-4 py-3.5 lg:table-cell">Category</th>
                  <th scope="col" className="px-4 py-3.5 text-right">On hand</th>
                  <th scope="col" className="px-4 py-3.5">Status</th>
                  <th scope="col" className="hidden px-4 py-3.5 text-right md:table-cell">Low-stock at</th>
                  <th scope="col" className="hidden px-4 py-3.5 text-right md:table-cell">On order</th>
                  <th scope="col" className="hidden px-4 py-3.5 xl:table-cell">Latest movement</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.data.content.map((item) => (
                  <tr key={item.productId} className={`transition hover:bg-slate-100/50 ${item.active ? '' : 'bg-slate-100/40 text-slate-500'}`}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-ink">{item.name}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {item.sku}
                        {item.barcode ? ` · ${item.barcode}` : ''}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3.5 text-slate-600 lg:table-cell">{item.categoryName}</td>
                    <td className="num px-4 py-3.5 text-right font-display text-[15px] font-semibold text-ink">
                      {formatQuantity(item.stockQuantity)} {UNIT_SHORT[item.unit]}
                    </td>
                    <td className="px-4 py-3.5"><StockStatusBadge status={item.stockStatus} /></td>
                    <td className="num hidden px-4 py-3.5 text-right text-slate-600 md:table-cell">{formatQuantity(item.lowStockThreshold)}</td>
                    <td className="num hidden px-4 py-3.5 text-right md:table-cell">
                      {item.onOrderQuantity > 0 ? (
                        <span title="Ordered from suppliers but not yet received: not available to sell" className="text-slate-600">
                          {formatQuantity(item.onOrderQuantity)} {UNIT_SHORT[item.unit]}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="hidden px-4 py-3.5 text-xs text-slate-500 xl:table-cell">
                      {item.latestMovement ? (
                        <>
                          {MOVEMENT_LABEL[item.latestMovement.type]}{' '}
                          <span className={`num font-semibold ${item.latestMovement.quantityChange < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {item.latestMovement.quantityChange > 0 ? '+' : ''}
                            {formatQuantity(item.latestMovement.quantityChange)}
                          </span>
                          <div>{formatDateTime(item.latestMovement.at)}</div>
                        </>
                      ) : (
                        'No movements yet'
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setAdjusting(item)}
                        className="rounded-md px-2 py-1 text-[13px] font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        Adjust
                      </button>
                      <Link
                        to={`/inventory/movements?product=${item.productId}&name=${encodeURIComponent(item.name)}`}
                        className="rounded-md px-2 py-1 text-[13px] font-medium text-slate-600 hover:bg-slate-200/60"
                      >
                        History
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={items.data.page}
            totalPages={items.data.totalPages}
            totalElements={items.data.totalElements}
            onPageChange={(next) => update({ page: String(next + 1) }, false)}
          />
        </>
      )}

      {adjusting && (
        <AdjustStockDialog
          product={{ id: adjusting.productId, name: adjusting.name, sku: adjusting.sku, unit: adjusting.unit, stockQuantity: adjusting.stockQuantity }}
          onClose={() => setAdjusting(null)}
          onAdjusted={(movement) => {
            toast.success(`${adjusting.name}: stock is now ${formatQuantity(movement.stockAfter)} (${movement.reference}).`)
            setAdjusting(null)
            queryClient.invalidateQueries({ queryKey: ['inventory'] })
            queryClient.invalidateQueries({ queryKey: ['products'] })
            queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            queryClient.invalidateQueries({ queryKey: ['pos'] })
          }}
        />
      )}
    </div>
  )
}
