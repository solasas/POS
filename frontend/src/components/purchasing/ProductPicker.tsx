import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '../ui/Icon'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { productService } from '../../services/productService'
import type { Product } from '../../types/api'
import { UNIT_SHORT } from '../../utils/format'

interface ProductPickerProps {
  onSelect: (product: Product) => void
  /** Products already on the order are shown as added rather than selectable twice. */
  selectedIds: string[]
}

/** Searches ACTIVE products by name, SKU or barcode. Cost is entered per line, never taken from retail price. */
export function ProductPicker({ onSelect, selectedIds }: ProductPickerProps) {
  const [text, setText] = useState('')
  const term = useDebouncedValue(text.trim(), 250)
  const enabled = term.length >= 2

  const results = useQuery({
    queryKey: ['po-product-search', term],
    queryFn: () => productService.list({ search: term, active: true, size: 8, sortBy: 'name' }),
    enabled,
    staleTime: 10_000,
  })

  const choose = (product: Product) => {
    onSelect(product)
    setText('')
  }

  return (
    <div>
      <label htmlFor="po-product-search" className="mb-1.5 block text-[13px] font-medium text-slate-700">
        Add a product
      </label>
      <div className="relative">
        <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
        <input
          id="po-product-search"
          type="search"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              const first = results.data?.content.find((p) => !selectedIds.includes(p.id))
              if (first) choose(first)
            }
          }}
          placeholder="Search by name, SKU or barcode…"
          className="h-11 w-full rounded-[10px] border border-slate-300 bg-card pr-3 pl-10 text-[15px] text-ink focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none"
        />
      </div>

      {enabled && results.isPending && <p className="mt-2 text-sm text-slate-500">Searching…</p>}
      {enabled && results.isError && <p role="alert" className="mt-2 text-sm text-red-600">Search failed. Try again.</p>}
      {enabled && results.data && results.data.content.length === 0 && (
        <p className="mt-2 text-sm text-slate-500">No active products match "{term}".</p>
      )}
      {results.data && results.data.content.length > 0 && enabled && (
        <ul aria-label="Matching products" className="card mt-2 divide-y divide-slate-100 overflow-hidden">
          {results.data.content.map((product) => {
            const added = selectedIds.includes(product.id)
            return (
              <li key={product.id}>
                <button
                  type="button"
                  disabled={added}
                  onClick={() => choose(product)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-emerald-50/70 focus-visible:bg-emerald-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{product.name}</span>
                    <span className="block truncate font-mono text-xs text-slate-500">
                      {product.sku} · {UNIT_SHORT[product.unit]}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-medium text-slate-500">{added ? 'Already on order' : 'Add'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
