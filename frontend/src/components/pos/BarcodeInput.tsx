import { forwardRef } from 'react'
import type { KeyboardEvent } from 'react'

interface BarcodeInputProps {
  value: string
  onChange: (value: string) => void
  /** Called with the trimmed text when Enter is pressed (a scanner ends its burst with Enter). */
  onSubmit: (code: string) => void
  busy?: boolean
}

function BarcodeGlyph() {
  return (
    <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true" className="shrink-0 text-ink">
      {[0, 3, 5, 8, 11, 13, 16, 18].map((x, i) => (
        <rect key={x} x={x} y="0" width={i % 3 === 0 ? 2 : 1} height="14" fill="currentColor" />
      ))}
    </svg>
  )
}

/**
 * One field for both keyboard-emulating barcode scanners and manual search. A scanner types the
 * digits quickly and finishes with Enter, which triggers an immediate exact lookup with no
 * debounce; ordinary typing instead drives the (debounced) text search.
 */
export const BarcodeInput = forwardRef<HTMLInputElement, BarcodeInputProps>(function BarcodeInput(
  { value, onChange, onSubmit, busy = false },
  ref,
) {
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      const code = value.trim()
      if (code && !busy) onSubmit(code)
    }
  }

  return (
    <div className="flex h-14 items-center gap-4 rounded-[8px] border border-ink bg-card px-4 shadow-[0_0_0_4px_rgba(0,98,209,0.10)] focus-within:shadow-[0_0_0_4px_rgba(0,98,209,0.18)]">
      <BarcodeGlyph />
      <label htmlFor="barcode-input" className="sr-only">
        Scan barcode or search products
      </label>
      <input
        id="barcode-input"
        ref={ref}
        type="text"
        inputMode="search"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Scan a barcode, or type a product name"
        className="h-full min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-slate-500"
      />
      {busy ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-ink" />
      ) : (
        <kbd className="kbd" title="Press F1 to come back here">
          F1
        </kbd>
      )}
    </div>
  )
})
