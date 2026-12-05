import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AdjustStockPanel } from '../components/inventory/AdjustStockPanel'
import { Alert, EmptyState, TableSkeleton } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useToast } from '../hooks/useToast'
import { categoryService } from '../services/categoryService'
import { errorMessage } from '../services/errors'
import { inventoryService } from '../services/inventoryService'
import type { InventoryItem, MovementType, StockStatus } from '../types/api'
import { formatQuantity, UNIT_SHORT } from '../utils/format'

const PAGE_SIZE = 10

const field =
  'h-10 rounded-[6px] border border-slate-200 bg-card px-3 text-sm text-ink transition hover:border-slate-300 focus:border-ink focus:ring-4 focus:ring-[#0062d1]/15 focus:outline-none'

const STATUS: Record<StockStatus, { label: string; dot: string; text: string; bar: string }> = {
  OVERSOLD: { label: 'Oversold', dot: 'bg-oversold', text: 'text-oversold', bar: 'bg-oversold' },
  OUT_OF_STOCK: { label: 'Out', dot: 'bg-red-500', text: 'text-red-600', bar: 'bg-red-500' },
  LOW_STOCK: { label: 'Low', dot: 'bg-amber-400', text: 'text-ink', bar: 'bg-amber-400' },
  IN_STOCK: { label: 'In stock', dot: 'bg-slate-300', text: 'text-ink', bar: 'bg-ink' },
}

const FILTER_LABEL: Record<StockStatus | '', string> = {
  '': 'All',
  OVERSOLD: 'Oversold',
  OUT_OF_STOCK: 'Out of stock',
  LOW_STOCK: 'Low stock',
  IN_STOCK: 'In stock',
}

const MOVE_WORD: Record<MovementType, string> = { SALE: 'sale', PURCHASE_RECEIPT: 'receipt', ADJUSTMENT: 'adjusted' }

const SORTS = [
  { value: 'stock:asc', label: 'Stock, low first' },
  { value: 'stock:desc', label: 'Stock, high first' },
  { value: 'name:asc', label: 'Name, A to Z' },
  { value: 'name:desc', label: 'Name, Z to A' },
  { value: 'sku:asc', label: 'SKU' },
] as const

/** "9m", "2h", "1d": how long ago, compact enough for a table cell. */
function ago(value: string, now = Date.now()): string {
  const minutes = Math.max(Math.round((now - new Date(value).getTime()) / 60_000), 0)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

function Tile({
  label,
  value,
  action,
  dot,
  danger,
  selected,
  onClick,
}: {
  label: string
  value: number | undefined
  action: string
  dot: string
  danger?: boolean
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex flex-col gap-2 rounded-[8px] bg-card px-4 py-4 text-left transition ${
        selected ? 'shadow-[0_0_0_2px_#171717]' : 'shadow-[0_0_0_1px_#ebebeb] hover:shadow-[0_0_0_1px_#a1a1a1]'
      }`}
    >
      <span className="eyebrow flex items-center gap-2 !text-slate-600">
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        {label}
      </span>
      <span className="flex items-end justify-between gap-2">
        <span className={`num text-[28px] leading-none font-semibold tracking-[-0.04em] ${danger && (value ?? 0) > 0 ? 'text-red-600' : ''}`}>
          {value === undefined ? '—' : value.toLocaleString('en-IN')}
        </span>
        <span className="text-[13px] text-link">{action}</span>
      </span>
    </button>
  )
}

function OnHand({ item }: { item: InventoryItem }) {
  const style = STATUS[item.stockStatus]
  const ratio = item.lowStockThreshold > 0 ? Math.min(Math.max(item.stockQuantity / (item.lowStockThreshold * 2), 0), 1) : item.stockQuantity > 0 ? 1 : 0
  return (
    <div className="w-[100px]">
      <span className="num text-[15px]">
        <span className={`font-semibold ${style.text}`}>{formatQuantity(item.stockQuantity)}</span>
        <span className="text-slate-400">
          {' '}
          / {formatQuantity(item.lowStockThreshold)} {UNIT_SHORT[item.unit]}
        </span>
      </span>
      <div className="mt-1.5 h-[3px] w-full rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${style.bar}`} style={{ width: `${ratio * 100}%` }} />
      </div>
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
  const sort = params.get('sort') && params.get('dir') ? `${params.get('sort')}:${params.get('dir')}` : 'stock:asc'
  const [sortBy, direction] = sort.split(':') as ['name' | 'sku' | 'stock' | 'threshold', 'asc' | 'desc']
  const page = Math.max(Number(params.get('page') ?? '1') - 1, 0) || 0

  const [text, setText] = useState(search)
  const debounced = useDebouncedValue(text, 300)
  const [selectedId, setSelectedId] = useState<string | null>(null)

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

  const rows = items.data?.content ?? []
  const selected = rows.find((item) => item.productId === selectedId) ?? rows[0] ?? null
  const filtered = Boolean(search || categoryId || status || active !== 'true')
  const setStatus = (value: StockStatus | '') => update({ status: value })

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <span className="font-mono text-xs text-slate-600 uppercase">
          {summary.data ? `${summary.data.activeProducts.toLocaleString('en-IN')} active products · ` : ''}On order is not sellable
        </span>
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.05em]">Inventory</h1>
      </header>

      <div role="group" aria-label="Stock level" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Oversold" dot="bg-oversold" value={summary.data?.oversoldProducts} action="Count shelf" selected={status === 'OVERSOLD'} onClick={() => setStatus('OVERSOLD')} />
        <Tile label="Out of stock" dot="bg-red-500" value={summary.data?.outOfStockProducts} action="Reorder" selected={status === 'OUT_OF_STOCK'} onClick={() => setStatus('OUT_OF_STOCK')} />
        <Tile label="Low stock" dot="bg-amber-400" value={summary.data?.lowStockProducts} action="Review" selected={status === 'LOW_STOCK'} onClick={() => setStatus('LOW_STOCK')} />
        <Tile label="All products" dot="bg-slate-300" value={summary.data?.activeProducts} action="Show all" selected={status === ''} onClick={() => setStatus('')} />
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[2_1_620px] flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-56 flex-1">
              <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Search inventory"
                placeholder="Name, SKU or barcode"
                value={text}
                onChange={(event) => setText(event.target.value)}
                className={`${field} w-full pl-10`}
              />
            </div>
            <select aria-label="Filter by category" value={categoryId} onChange={(event) => update({ category: event.target.value })} className={field}>
              <option value="">All categories</option>
              {categories.data?.content.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort by"
              value={sort}
              onChange={(event) => {
                const [by, dir] = event.target.value.split(':')
                update({ sort: by, dir })
              }}
              className={field}
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {items.isError && <Alert>Could not load inventory: {errorMessage(items.error)}</Alert>}
          {items.isPending && <TableSkeleton rows={8} label="Loading inventory…" />}

          {items.data && rows.length === 0 && (
            <EmptyState title={filtered ? 'No products match your filters' : 'No products yet'} illustration={filtered ? 'search' : 'basket'}>
              {filtered && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setText('')
                    setParams({}, { replace: true })
                  }}
                >
                  Clear filters
                </Button>
              )}
            </EmptyState>
          )}

          {items.data && rows.length > 0 && (
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 font-mono text-xs text-slate-500 uppercase">
                    <th scope="col" className="px-5 py-3 font-normal">
                      Product · {FILTER_LABEL[status]}
                    </th>
                    <th scope="col" className="px-3 py-3 font-normal">Status</th>
                    <th scope="col" className="px-3 py-3 font-normal">On hand / min</th>
                    <th scope="col" className="hidden px-3 py-3 text-right font-normal md:table-cell">On order</th>
                    <th scope="col" className="hidden px-3 py-3 pr-5 font-normal lg:table-cell">Last move</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => {
                    const isSelected = selected?.productId === item.productId
                    const style = STATUS[item.stockStatus]
                    const move = item.latestMovement
                    return (
                      <tr
                        key={item.productId}
                        aria-selected={isSelected}
                        onClick={() => setSelectedId(item.productId)}
                        className={`cursor-pointer border-b border-slate-100 last:border-b-0 ${
                          isSelected ? 'bg-slate-50 shadow-[inset_2px_0_0_#171717]' : 'hover:bg-slate-50'
                        } ${item.active ? '' : 'text-slate-500'}`}
                      >
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedId(item.productId)}
                            className="text-left text-[15px] text-ink focus-visible:underline"
                          >
                            {item.name}
                          </button>
                          <div className="font-mono text-xs text-slate-500">
                            {item.sku} · {item.categoryName}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="flex items-center gap-2 text-sm whitespace-nowrap">
                            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                            {style.label}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <OnHand item={item} />
                        </td>
                        <td className="num hidden px-3 py-3 text-right text-[15px] md:table-cell">
                          {item.onOrderQuantity > 0 ? (
                            <span title="Ordered from suppliers but not yet received: not available to sell">{formatQuantity(item.onOrderQuantity)}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="num hidden px-3 py-3 pr-5 text-sm whitespace-nowrap text-slate-600 lg:table-cell">
                          {move ? (
                            <>
                              {move.quantityChange > 0 ? '+' : '−'}
                              {formatQuantity(Math.abs(move.quantityChange))} {MOVE_WORD[move.type]} · {ago(move.at)}
                            </>
                          ) : (
                            <span className="text-slate-400">No movements yet</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-[13px] text-slate-600">
                <span className="num">
                  Showing {rows.length} of {items.data.totalElements.toLocaleString('en-IN')}
                </span>
                <span className="flex gap-1.5">
                  <Button variant="secondary" size="sm" disabled={items.data.page === 0} onClick={() => update({ page: String(items.data.page) }, false)}>
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={items.data.page + 1 >= items.data.totalPages}
                    onClick={() => update({ page: String(items.data.page + 2) }, false)}
                  >
                    Next
                  </Button>
                </span>
              </div>
            </div>
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-2 lg:sticky lg:top-28 lg:max-w-[340px]">
          {selected ? (
            <>
              <AdjustStockPanel
                key={`${selected.productId}:${selected.stockQuantity}`}
                product={{ id: selected.productId, name: selected.name, sku: selected.sku, unit: selected.unit, stockQuantity: selected.stockQuantity }}
                onAdjusted={(movement) => {
                  toast.success(`${selected.name}: stock is now ${formatQuantity(movement.stockAfter)} (${movement.reference}).`)
                  queryClient.invalidateQueries({ queryKey: ['inventory'] })
                  queryClient.invalidateQueries({ queryKey: ['products'] })
                  queryClient.invalidateQueries({ queryKey: ['dashboard'] })
                  queryClient.invalidateQueries({ queryKey: ['pos'] })
                }}
              />
              <Link
                to={`/inventory/movements?product=${selected.productId}&name=${encodeURIComponent(selected.name)}`}
                className="px-1 text-[13px] text-link hover:underline"
              >
                Movement history for this product
              </Link>
            </>
          ) : (
            <div className="card p-5 text-sm text-slate-500">Pick a product to adjust its stock.</div>
          )}
        </aside>
      </div>
    </div>
  )
}
