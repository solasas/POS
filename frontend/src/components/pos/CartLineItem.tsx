import { useState } from 'react'
import type { CartLine } from '../../hooks/useCart'
import type { PricePreviewLine } from '../../types/api'
import { formatMoney, formatQuantity } from '../../utils/format'

interface CartLineItemProps {
  line: CartLine
  priced?: PricePreviewLine
  onQuantityChange: (quantity: number) => void
  onRemove: () => void
  /** Reason the last quantity edit was refused; shown under the line. */
  error?: string
  /** Briefly highlights a line that was just added or incremented. */
  flash?: boolean
  /** Whether the store bills beyond stock; when false the + button stops at the stock on hand. */
  allowBeyondStock?: boolean
}

export function CartLineItem({ line, priced, onQuantityChange, onRemove, error, flash, allowBeyondStock = false }: CartLineItemProps) {
  const { product, quantity } = line
  // text being typed; null means "show the committed quantity"
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? String(quantity)

  const commit = () => {
    const parsed = Number(text)
    setDraft(null)
    if (text.trim() === '' || Number.isNaN(parsed)) return
    if (parsed === 0) onRemove()
    else if (parsed !== quantity) onQuantityChange(parsed)
  }

  const atStock = !allowBeyondStock && quantity >= product.stockQuantity
  const stepper =
    'flex h-8 w-8 items-center justify-center text-base text-ink transition hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent'

  return (
    <li className={`border-b border-slate-200 px-5 py-4 ${flash ? 'row-flash' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 truncate text-[15px] leading-snug text-ink">{product.name}</span>
        <span className="num shrink-0 text-[15px] text-ink" aria-label={`Line total for ${product.name}`}>
          {priced ? formatMoney(priced.lineTotal) : '…'}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="num font-mono text-xs text-slate-400">
          {formatMoney(product.price)}
          {priced && <> · GST {formatQuantity(priced.taxRatePercent)}%</>}
          {priced && priced.discountAmount > 0 && <span className="text-success"> · −{formatMoney(priced.discountAmount)}</span>}
        </span>
        <div className="inline-flex shrink-0 items-center rounded-[6px] border border-slate-200 bg-card">
          <button
            type="button"
            aria-label={quantity <= 1 ? `Remove ${product.name}` : `Decrease quantity of ${product.name}`}
            onClick={() => (quantity - 1 <= 0 ? onRemove() : onQuantityChange(quantity - 1))}
            className={stepper}
          >
            −
          </button>
          <input
            aria-label={`Quantity of ${product.name}`}
            inputMode="decimal"
            value={text}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commit()
              }
            }}
            className="num h-8 w-11 bg-transparent text-center text-[15px] text-ink focus:outline-none"
          />
          <button
            type="button"
            aria-label={`Increase quantity of ${product.name}`}
            onClick={() => onQuantityChange(quantity + 1)}
            disabled={atStock}
            className={stepper}
          >
            +
          </button>
        </div>
      </div>
      {atStock && !error && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-600">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          All <span className="num">{formatQuantity(product.stockQuantity)}</span> in stock are in this sale
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </li>
  )
}
