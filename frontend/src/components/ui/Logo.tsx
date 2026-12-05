export const STORE_NAME: string = import.meta.env.VITE_STORE_NAME ?? 'Stockora Supermarket'

/** Square store mark: the first letter of the store name on ink. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.54) }}
      className="flex shrink-0 items-center justify-center rounded-[6px] bg-ink font-semibold text-white"
    >
      {STORE_NAME.trim().charAt(0).toUpperCase()}
    </span>
  )
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-3">
      <LogoMark />
      <span className="text-sm font-medium text-ink">{STORE_NAME}</span>
    </span>
  )
}
