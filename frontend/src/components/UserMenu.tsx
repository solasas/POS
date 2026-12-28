import { useEffect, useRef, useState } from 'react'
import { useAuthStore } from '../store/authStore'
import type { Role } from '../types/api'
import { useTheme } from '../utils/theme'
import type { ThemePreference } from '../utils/theme'
import { Icon } from './ui/Icon'
import { STORE_NAME } from './ui/Logo'

const ROLE_LABEL: Record<Role, string> = { ADMIN: 'Admin', MANAGER: 'Manager', CASHIER: 'Cashier' }
const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

function initials(name: string | undefined): string {
  return (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

/**
 * The signed-in user's menu: appearance and sign out. Sign out sits inside this menu and asks
 * once more before acting, so a stray click in the header can't end a shift by accident.
 */
export function UserMenu() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [theme, setTheme] = useTheme()
  const root = useRef<HTMLDivElement>(null)

  const close = () => {
    setOpen(false)
    setConfirming(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title={user?.name}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-200"
      >
        {initials(user?.name)}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account"
          className="animate-fade absolute top-[calc(100%+8px)] right-0 z-40 w-64 rounded-[8px] bg-card p-1.5 text-sm shadow-pop"
        >
          <div className="px-2.5 pt-2 pb-2.5">
            <p className="truncate font-medium text-ink">{user?.name}</p>
            <p className="truncate text-[13px] text-slate-500">
              {user?.email}
              {user ? ` · ${ROLE_LABEL[user.role]}` : ''}
            </p>
          </div>

          <div className="border-t border-slate-200 px-2.5 pt-2.5 pb-2">
            <p className="mb-1.5 text-[12px] text-slate-500">Appearance</p>
            <div role="radiogroup" aria-label="Theme" className="flex gap-1 rounded-[6px] bg-slate-100 p-0.5">
              {THEMES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={theme === option.value}
                  onClick={() => setTheme(option.value)}
                  className={`h-7 flex-1 rounded-[5px] text-[13px] transition ${
                    theme === option.value ? 'bg-card text-ink shadow-[0_0_0_1px_var(--color-slate-200)]' : 'text-slate-600 hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-1.5">
            {confirming ? (
              <div className="px-2.5 py-2">
                <p className="text-[13px] text-ink">Sign out of {STORE_NAME}?</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="h-8 flex-1 rounded-[6px] bg-card text-[13px] text-ink shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => {
                      close()
                      logout()
                    }}
                    className="h-8 flex-1 rounded-[6px] bg-red-600 text-[13px] font-medium text-white hover:bg-red-700"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirming(true)}
                className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-red-600 hover:bg-red-50"
              >
                <Icon name="logout" size={15} />
                Sign out…
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
