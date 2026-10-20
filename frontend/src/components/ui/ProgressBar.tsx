interface ProgressBarProps {
  /** 0..1 */
  value: number
  label: string
  tone?: 'green' | 'amber'
}

export function ProgressBar({ value, label, tone = 'green' }: ProgressBarProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="h-2 overflow-hidden rounded-full bg-slate-200"
    >
      <div
        className={`h-full rounded-full transition-[width] ${tone === 'green' ? 'bg-emerald-600' : 'bg-amber-400'}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}
