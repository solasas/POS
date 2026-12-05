import { useId } from 'react'
import type { ComponentProps, ReactNode } from 'react'

export const controlClass =
  'block w-full h-10 rounded-[6px] border bg-card px-3 text-sm text-ink ' +
  'placeholder:text-slate-400 transition hover:border-slate-300 focus:border-ink focus:outline-none ' +
  'focus:ring-4 focus:ring-[#0062d1]/15 disabled:bg-slate-100 disabled:text-slate-500'

interface FieldShellProps {
  label: string
  error?: string
  hint?: string
  htmlFor: string
  children: ReactNode
  /** Small text on the right of the label row, e.g. "Forgot it? Ask an admin." */
  aside?: ReactNode
}

function FieldShell({ label, error, hint, htmlFor, children, aside }: FieldShellProps) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink">
          {label}
        </label>
        {aside && <span className="text-xs text-slate-500">{aside}</span>}
      </div>
      {children}
      {hint && !error && <p className="mt-1.5 text-xs leading-snug text-slate-500">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}

interface CommonProps {
  label: string
  error?: string
  hint?: string
  aside?: ReactNode
}

const border = (error?: string) => (error ? 'border-red-400' : 'border-slate-200')

export function TextField({ label, error, hint, aside, className = '', ...props }: CommonProps & ComponentProps<'input'>) {
  const id = useId()
  return (
    <FieldShell label={label} error={error} hint={hint} aside={aside} htmlFor={id}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        className={`${controlClass} ${border(error)} ${className}`}
        {...props}
      />
    </FieldShell>
  )
}

export function TextAreaField({ label, error, hint, ...props }: CommonProps & ComponentProps<'textarea'>) {
  const id = useId()
  return (
    <FieldShell label={label} error={error} hint={hint} htmlFor={id}>
      <textarea
        id={id}
        rows={3}
        aria-invalid={error ? true : undefined}
        className={`${controlClass} h-auto py-2.5 ${border(error)}`}
        {...props}
      />
    </FieldShell>
  )
}

export function SelectField({ label, error, hint, children, ...props }: CommonProps & ComponentProps<'select'>) {
  const id = useId()
  return (
    <FieldShell label={label} error={error} hint={hint} htmlFor={id}>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        className={`${controlClass} ${border(error)}`}
        {...props}
      >
        {children}
      </select>
    </FieldShell>
  )
}
