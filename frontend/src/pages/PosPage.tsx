import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BarcodeInput } from '../components/pos/BarcodeInput'
import { CartLineItem } from '../components/pos/CartLineItem'
import { CheckoutDialog } from '../components/pos/CheckoutDialog'
import { SaleSuccess } from '../components/pos/SaleSuccess'
import { StockPolicyToggle } from '../components/pos/StockPolicyToggle'
import { Button } from '../components/ui/Button'
import { Alert, EmptyState } from '../components/ui/feedback'
import { useCart } from '../hooks/useCart'
import { noteShortcuts, toCents, useCheckout } from '../hooks/useCheckout'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { usePricePreview } from '../hooks/usePricePreview'
import { useStoreSettings } from '../hooks/useStoreSettings'
import { categoryService } from '../services/categoryService'
import { toApiError } from '../services/errors'
import { posService } from '../services/posService'
import { useAuthStore } from '../store/authStore'
import type { PosProduct, Sale } from '../types/api'
import { formatMoney, formatQuantity, hasRole } from '../utils/format'

type Feedback = { tone: 'success' | 'error' | 'info'; message: string }

const DISCOUNTS = [0, 5, 10, 15]

function StockLabel({ product, allowBeyondStock }: { product: PosProduct; allowBeyondStock: boolean }) {
  if (product.stockQuantity <= 0) {
    return (
      <span className={`flex items-center gap-1.5 text-xs ${allowBeyondStock ? 'text-amber-600' : 'text-red-600'}`}>
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${allowBeyondStock ? 'bg-amber-400' : 'bg-red-500'}`} />
        Out of stock
      </span>
    )
  }
  if (product.lowStock) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-amber-600">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Low · <span className="num">{formatQuantity(product.stockQuantity)}</span>
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1.5 text-xs text-slate-500">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-300" />
      <span className="num">{formatQuantity(product.stockQuantity)}</span> in stock
    </span>
  )
}

function ProductGrid({
  products,
  label,
  onSelect,
  allowBeyondStock,
}: {
  products: PosProduct[]
  label: string
  onSelect: (product: PosProduct) => void
  allowBeyondStock: boolean
}) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-4">
      {products.map((product) => {
        const unavailable = !product.available
        return (
          <li key={product.id}>
            <button
              type="button"
              onClick={() => onSelect(product)}
              aria-disabled={unavailable || undefined}
              className={`flex h-full min-h-[110px] w-full flex-col rounded-[8px] bg-card p-3.5 text-left shadow-[0_0_0_1px_var(--color-slate-200)] transition hover:shadow-[0_0_0_1px_var(--color-slate-400)] active:translate-y-px ${
                unavailable ? 'opacity-75' : ''
              }`}
            >
              <span className="text-[15px] leading-snug text-ink">{product.name}</span>
              {product.barcode && <span className="mt-1.5 font-mono text-xs text-slate-400">{product.barcode}</span>}
              <span className="mt-auto flex items-end justify-between gap-2 pt-3">
                <span className="num text-[15px] font-semibold text-ink">{formatMoney(product.price)}</span>
                <StockLabel product={product} allowBeyondStock={allowBeyondStock} />
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export default function PosPage() {
  const queryClient = useQueryClient()
  const settings = useStoreSettings()
  const allowBeyondStock = settings.data?.allowNegativeStock ?? false
  const canChangeSettings = hasRole(useAuthStore((state) => state.user?.role), 'MANAGER')
  const cart = useCart({ allowBeyondStock })
  const inputRef = useRef<HTMLInputElement>(null)

  const [text, setText] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})
  const [discountPercent, setDiscountPercent] = useState(0)
  const [tendered, setTendered] = useState<number | null>(null)
  const [otherPayment, setOtherPayment] = useState(false)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [completedSale, setCompletedSale] = useState<Sale | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  // the most recently added/changed line, flashed briefly so the cashier sees where it landed
  const [lastTouched, setLastTouched] = useState<{ id: string | null; n: number }>({ id: null, n: 0 })

  const focusInput = useCallback(() => {
    // wait a tick so the element is enabled/visible after a state change
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [])

  // ---- catalogue -------------------------------------------------------------------------
  const categories = useQuery({
    queryKey: ['pos', 'categories'],
    queryFn: () => categoryService.list({ active: true, size: 8 }),
    staleTime: 5 * 60_000,
  })
  const browse = useQuery({
    queryKey: ['pos', 'browse', categoryId],
    queryFn: () => posService.browse(categoryId ?? undefined),
    staleTime: 30_000,
  })

  // ---- search (debounced); exact barcode lookups bypass this entirely --------------------
  const term = useDebouncedValue(text.trim(), 300)
  const search = useQuery({
    queryKey: ['pos', 'search', term],
    queryFn: () => posService.search(term),
    enabled: term.length >= 2,
    staleTime: 10_000,
  })
  const searching = text.trim().length >= 2
  const showResults = searching && term === text.trim()

  const addProduct = (product: PosProduct) => {
    const result = cart.add(product)
    if (result.ok) {
      setLastTouched((current) => ({ id: product.id, n: current.n + 1 }))
      setFeedback({ tone: 'success', message: `Added ${product.name} (qty ${result.quantity}).` })
      setTendered(null)
    } else {
      setFeedback({ tone: 'error', message: result.reason })
    }
    setText('')
    focusInput()
  }

  const handleScan = async (code: string) => {
    setLookingUp(true)
    try {
      const product = await posService.byBarcode(code)
      addProduct(product)
    } catch (error) {
      const apiError = toApiError(error)
      if (apiError.status === 404) {
        // not an exact barcode: if text search narrowed to exactly one product, use that
        const only = search.data && search.data.length === 1 && term === code ? search.data[0] : null
        if (only) {
          addProduct(only)
        } else {
          setFeedback({ tone: 'error', message: `No product matches "${code}". Check the barcode or search by name.` })
          inputRef.current?.select()
        }
      } else {
        setFeedback({ tone: 'error', message: apiError.message })
      }
    } finally {
      setLookingUp(false)
    }
  }

  // ---- pricing ---------------------------------------------------------------------------
  const preview = usePricePreview(cart.lines, discountPercent)
  const previewError = preview.error ? toApiError(preview.error) : null
  const previewReady = Boolean(preview.data) && !preview.isFetching && !previewError
  const total = preview.data?.grandTotal ?? 0
  const changeDue = tendered !== null && previewReady && toCents(tendered) >= toCents(total) ? (toCents(tendered) - toCents(total)) / 100 : null
  const itemCount = cart.lines.reduce((sum, line) => sum + line.quantity, 0)

  const handleCompleted = (sale: Sale) => {
    // the cart is only cleared now that the server has confirmed the sale
    cart.clear()
    setOtherPayment(false)
    setCompletedSale(sale)
    setDiscountPercent(0)
    setTendered(null)
    setText('')
    setFeedback(null)
    queryClient.invalidateQueries({ queryKey: ['products'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    queryClient.invalidateQueries({ queryKey: ['sales'] })
    queryClient.invalidateQueries({ queryKey: ['pos'] })
    queryClient.invalidateQueries({ queryKey: ['inventory'] })
  }
  const checkout = useCheckout(handleCompleted)

  const canComplete = previewReady && changeDue !== null && cart.lines.length > 0 && !checkout.pending
  const completeCashSale = () => {
    if (!canComplete || tendered === null) return
    checkout.submit({ lines: cart.lines, discountPercent, method: 'CASH', amountTendered: tendered })
  }

  const startNewSale = () => {
    setCompletedSale(null)
    focusInput()
  }

  const handleQuantity = (product: PosProduct, quantity: number) => {
    const result = cart.setQuantity(product, quantity)
    setTendered(null)
    setLineErrors((current) => {
      const next = { ...current }
      if (result.ok) delete next[product.id]
      else next[product.id] = result.reason
      return next
    })
  }

  const clearCart = () => {
    cart.clear()
    setLineErrors({})
    setConfirmingClear(false)
    setTendered(null)
    setDiscountPercent(0)
    setFeedback({ tone: 'info', message: 'Cart cleared.' })
    focusInput()
  }

  // keyboard: F1/F2 focus the scan field, F9 completes a cash sale, Esc clears
  const keys = useRef({ completeCashSale, text, empty: cart.lines.length === 0 })
  useEffect(() => {
    keys.current = { completeCashSale, text, empty: cart.lines.length === 0 }
  })
  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F1' || event.key === 'F2') {
        event.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      } else if (event.key === 'F9') {
        event.preventDefault()
        keys.current.completeCashSale()
      } else if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        if (keys.current.text) setText('')
        else if (!keys.current.empty) setConfirmingClear(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const empty = cart.lines.length === 0
  const chip = (active: boolean) =>
    `h-9 rounded-full px-3.5 text-sm transition ${active ? 'bg-ink text-white' : 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50'}`
  const box = (active: boolean) =>
    `num h-11 rounded-[6px] text-[15px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
      active ? 'bg-ink text-white' : 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50'
    }`

  return (
    <div className="grid min-h-[calc(100vh-49px)] md:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_25.5rem]">
      {/* ---- left: scan / browse ---- */}
      <section aria-label="Find products" className="flex min-w-0 flex-col gap-4 px-4 py-5 md:px-6">
        <BarcodeInput ref={inputRef} value={text} onChange={setText} onSubmit={handleScan} busy={lookingUp} />

        <div aria-live="polite" className="-mt-1 -mb-1 h-5">
        {feedback && (
          <p
            key={feedback.message}
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={`animate-fade flex items-center gap-2 truncate text-[13px] ${
              feedback.tone === 'error' ? 'text-red-600' : 'text-slate-600'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                feedback.tone === 'error' ? 'bg-red-500' : feedback.tone === 'success' ? 'bg-success' : 'bg-slate-400'
              }`}
            />
            {feedback.message}
          </p>
        )}
        </div>

        {!searching && (
          <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={categoryId === null} className={chip(categoryId === null)} onClick={() => setCategoryId(null)}>
              All
            </button>
            {categories.data?.content.map((category) => (
              <button
                key={category.id}
                type="button"
                aria-pressed={categoryId === category.id}
                className={chip(categoryId === category.id)}
                onClick={() => setCategoryId(category.id)}
              >
                {category.name}
              </button>
            ))}
          </div>
        )}

        {searching && !showResults && <p className="text-sm text-slate-500">Searching…</p>}
        {showResults && search.isPending && <p className="text-sm text-slate-500">Searching…</p>}
        {showResults && search.isError && <Alert>Search failed: {toApiError(search.error).message}</Alert>}
        {showResults && search.data && search.data.length === 0 && (
          <EmptyState title={`No products match "${text.trim()}"`} illustration="search">
            Check the spelling, or try the barcode.
          </EmptyState>
        )}
        {showResults && search.data && search.data.length > 0 && (
          <ProductGrid products={search.data} label="Matching products" onSelect={addProduct} allowBeyondStock={allowBeyondStock} />
        )}

        {!searching && browse.isError && <Alert>Could not load products: {toApiError(browse.error).message}</Alert>}
        {!searching && browse.data && browse.data.length === 0 && (
          <p className="py-6 text-sm text-slate-500">No products in this category yet. Scan a barcode to add one to the sale.</p>
        )}
        {!searching && browse.data && browse.data.length > 0 && (
          <ProductGrid products={browse.data} label="Products" onSelect={addProduct} allowBeyondStock={allowBeyondStock} />
        )}

        {(canChangeSettings || allowBeyondStock) && (
          <div className="mt-auto pt-6">
            <StockPolicyToggle enabled={allowBeyondStock} canChange={canChangeSettings} />
          </div>
        )}
      </section>

      {/* ---- right: current sale ---- */}
      <section aria-label="Cart" className="flex min-w-0 flex-col border-l border-slate-200 bg-card md:sticky md:top-[49px] md:h-[calc(100vh-49px)]">
        {completedSale ? (
          <div className="p-5">
            <SaleSuccess sale={completedSale} onNewSale={startNewSale} />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-[17px] font-semibold tracking-[-0.02em]">Current sale</h2>
              {!empty && (
                <button
                  type="button"
                  aria-label="Clear cart"
                  onClick={() => setConfirmingClear(true)}
                  className="flex items-center gap-2 text-[13px] text-slate-600 hover:text-red-600"
                >
                  Clear <kbd className="kbd">Esc</kbd>
                </button>
              )}
            </div>

            {confirmingClear && (
              <div role="alertdialog" aria-label="Clear cart?" className="animate-fade border-b border-red-200 bg-red-50 px-5 py-3.5 text-sm">
                <p className="font-medium text-red-800">Remove all {cart.itemCount} items from the cart?</p>
                <div className="mt-3 flex gap-2">
                  <Button variant="danger" size="sm" onClick={clearCart}>
                    Yes, clear
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirmingClear(false)}>
                    Keep items
                  </Button>
                </div>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {empty ? (
                <div className="flex flex-col items-center px-6 py-16 text-center">
                  <p className="text-sm text-slate-500">The cart is empty.</p>
                  <p className="mt-1 text-xs text-slate-400">Scan a barcode or pick a product on the left.</p>
                </div>
              ) : (
                <ul aria-label="Cart items">
                  {cart.lines.map((line) => (
                    <CartLineItem
                      key={lastTouched.id === line.product.id ? `${line.product.id}-${lastTouched.n}` : line.product.id}
                      line={line}
                      flash={lastTouched.id === line.product.id}
                      priced={preview.data?.lines.find((p) => p.productId === line.product.id)}
                      error={lineErrors[line.product.id]}
                      allowBeyondStock={allowBeyondStock}
                      onQuantityChange={(q) => handleQuantity(line.product, q)}
                      onRemove={() => {
                        cart.remove(line.product.id)
                        setTendered(null)
                        focusInput()
                      }}
                    />
                  ))}
                </ul>
              )}
            </div>

            {!empty && (
              <div className="flex flex-col gap-4 border-t border-slate-200 bg-slate-50 px-5 pt-4 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="eyebrow !text-slate-600">Order discount</span>
                  <div role="group" aria-label="Order discount" className="flex gap-1.5">
                    {DISCOUNTS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={discountPercent === value}
                        disabled={preview.data ? value > preview.data.maxDiscountPercent : false}
                        onClick={() => {
                          setDiscountPercent(value)
                          setTendered(null)
                        }}
                        className={`h-8 min-w-12 rounded-[6px] px-2.5 text-[13px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          discountPercent === value ? 'bg-ink text-white' : 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-100'
                        }`}
                      >
                        {value === 0 ? 'None' : `${value}%`}
                      </button>
                    ))}
                  </div>
                </div>

                {previewError && <Alert>{previewError.message}</Alert>}

                <dl aria-label="Order totals" aria-busy={preview.isFetching} className="num flex flex-col gap-1.5 text-[15px]">
                  <div className="flex justify-between text-slate-600">
                    <dt>
                      Subtotal · {formatQuantity(itemCount)} {itemCount === 1 ? 'item' : 'items'}
                    </dt>
                    <dd className="text-ink">{preview.data ? formatMoney(preview.data.subtotal) : '—'}</dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>Discount</dt>
                    <dd className="text-ink">{preview.data ? formatMoney(preview.data.discountTotal) : '—'}</dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>{preview.data?.pricesIncludeTax ? 'GST (included)' : 'GST'}</dt>
                    <dd className="text-ink">{preview.data ? formatMoney(preview.data.taxTotal) : '—'}</dd>
                  </div>
                  <div className="mt-2 flex items-end justify-between border-t border-slate-200 pt-3">
                    <dt className="pb-1 text-[17px] font-medium text-ink">Total</dt>
                    <dd
                      aria-label="Total payable"
                      className={`text-[34px] leading-none font-semibold tracking-[-0.04em] text-ink transition ${preview.isFetching ? 'opacity-50' : ''}`}
                    >
                      {preview.data ? formatMoney(preview.data.grandTotal) : '—'}
                    </dd>
                  </div>
                </dl>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="eyebrow !text-slate-600">Cash received</span>
                    <button
                      type="button"
                      disabled={!previewReady}
                      onClick={() => setOtherPayment(true)}
                      className="text-[13px] text-link hover:underline disabled:opacity-40"
                    >
                      Other amount, UPI or card
                    </button>
                  </div>
                  <div role="group" aria-label="Cash received" className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={!previewReady}
                      aria-pressed={tendered !== null && toCents(tendered) === toCents(total)}
                      onClick={() => setTendered(total)}
                      className={box(tendered !== null && toCents(tendered) === toCents(total))}
                    >
                      Exact
                    </button>
                    {noteShortcuts(total).map((note) => (
                      <button
                        key={note}
                        type="button"
                        disabled={!previewReady}
                        aria-pressed={tendered === note && toCents(note) !== toCents(total)}
                        onClick={() => setTendered(note)}
                        className={box(tendered === note && toCents(note) !== toCents(total))}
                      >
                        {formatMoney(note).replace(/\.00$/, '')}
                      </button>
                    ))}
                  </div>
                  {changeDue !== null && (
                    <p className="num mt-3 flex justify-between text-[15px] text-success">
                      <span>Change to return</span>
                      <span>{formatMoney(changeDue)}</span>
                    </p>
                  )}
                </div>

                {checkout.error && (
                  <Alert>
                    <p className="font-medium">The sale was not completed. Your cart is unchanged.</p>
                    <p>{checkout.error.message}</p>
                  </Alert>
                )}

                <button
                  type="button"
                  disabled={!canComplete}
                  onClick={completeCashSale}
                  className="flex h-14 w-full items-center justify-center gap-3 rounded-[8px] bg-ink text-[17px] font-semibold text-white transition hover:bg-slate-800 active:translate-y-px disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {checkout.pending ? 'Processing…' : 'Complete sale'}
                  {!checkout.pending && <span className="font-mono text-xs font-normal text-white/60">F9</span>}
                </button>
                <p className="-mt-1 text-center text-xs text-slate-500">
                  {previewReady && tendered === null
                    ? 'Pick the cash received to finish, or use another payment.'
                    : 'Totals are recalculated by the server at checkout.'}
                </p>
              </div>
            )}
          </>
        )}
      </section>

      {otherPayment && preview.data && (
        <CheckoutDialog
          lines={cart.lines}
          preview={preview.data}
          discountPercent={discountPercent}
          onClose={() => {
            setOtherPayment(false)
            focusInput()
          }}
          onCompleted={handleCompleted}
        />
      )}
    </div>
  )
}
