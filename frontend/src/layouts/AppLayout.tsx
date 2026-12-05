import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LogoMark, STORE_NAME } from '../components/ui/Logo'
import { inventoryService } from '../services/inventoryService'
import { salesService } from '../services/salesService'
import { useAuthStore } from '../store/authStore'
import { hasRole } from '../utils/format'
import type { Role } from '../types/api'

interface NavItem {
  to: string
  label: string
  end?: boolean
  minRole: Role
  badge?: 'receiving'
}

const NAV: NavItem[] = [
  { to: '/', label: 'Today', end: true, minRole: 'CASHIER' },
  { to: '/pos', label: 'Point of sale', minRole: 'CASHIER' },
  { to: '/purchase-orders', label: 'Purchase orders', minRole: 'MANAGER' },
  { to: '/receiving', label: 'Receiving', minRole: 'MANAGER', badge: 'receiving' },
  { to: '/inventory', label: 'Inventory', end: true, minRole: 'MANAGER' },
  { to: '/inventory/movements', label: 'Movements', minRole: 'MANAGER' },
  { to: '/suppliers', label: 'Suppliers', minRole: 'MANAGER' },
  { to: '/products', label: 'Products', minRole: 'CASHIER' },
  { to: '/categories', label: 'Categories', minRole: 'CASHIER' },
  { to: '/sales', label: 'Sales', minRole: 'CASHIER' },
]

/** Receiving a delivery lives under /purchase-orders/:id/receive but belongs to the Receiving tab. */
function navActive(item: NavItem, isActive: boolean, path: string): boolean {
  const receiving = path.startsWith('/purchase-orders/') && path.endsWith('/receive')
  if (item.to === '/receiving') return isActive || receiving
  if (item.to === '/purchase-orders') return isActive && !receiving
  return isActive
}

const ROLE_LABEL: Record<Role, string> = { ADMIN: 'ADMIN', MANAGER: 'MANAGER', CASHIER: 'CASHIER' }

function initials(name: string | undefined): string {
  return (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

const startOfToday = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function SearchBox() {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <form
      role="search"
      className="ml-auto hidden h-8 w-64 items-center gap-2 rounded-[6px] px-2.5 text-[13px] text-slate-400 shadow-[0_0_0_1px_#ebebeb] focus-within:shadow-[0_0_0_1px_#171717,0_0_0_4px_rgba(0,98,209,0.18)] md:flex"
      onSubmit={(event) => {
        event.preventDefault()
        const term = input.current?.value.trim()
        if (term) navigate(`/inventory?q=${encodeURIComponent(term)}`)
      }}
    >
      <Icon name="search" size={14} />
      <input
        ref={input}
        aria-label="Search the inventory"
        placeholder="Search…"
        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-slate-400"
      />
      <span className="font-mono text-[11px]">⌘K</span>
    </form>
  )
}

export function AppLayout() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const location = useLocation()
  const onPos = location.pathname.startsWith('/pos')
  const isManager = hasRole(user?.role, 'MANAGER')
  const [navOpen, setNavOpen] = useState(false)

  const summary = useQuery({
    queryKey: ['inventory', 'summary'],
    queryFn: inventoryService.summary,
    enabled: isManager,
    refetchInterval: 60_000,
  })
  const todays = useQuery({
    queryKey: ['sales', 'summary', 'header'],
    queryFn: () => salesService.summary({ from: startOfToday().toISOString() }),
    enabled: onPos,
    refetchInterval: 60_000,
  })
  const receivingCount = summary.data?.outstandingOrderCount ?? 0

  const items = NAV.filter((item) => hasRole(user?.role, item.minRole))

  return (
    <div className="min-h-screen bg-paper">
      <header className="no-print sticky top-0 z-30 bg-card shadow-[0_1px_0_#ebebeb]">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-8">
          <Link to="/" aria-label="Today">
            <LogoMark />
          </Link>
          <span className="text-slate-300">/</span>
          {onPos ? (
            <>
              <span className="text-sm font-medium">Point of sale</span>
              <span className="text-sm text-slate-600">
                {user?.name} · {ROLE_LABEL[user?.role ?? 'CASHIER'].toLowerCase()}
              </span>
              <span className="ml-auto text-[13px] text-slate-600">
                {todays.data && (
                  <>
                    Sales today <strong className="num font-semibold text-ink">{todays.data.saleCount}</strong>
                  </>
                )}
              </span>
              <Link to="/sales" className="text-[13px] text-link hover:underline">
                My sales
              </Link>
              <Link to="/" className="text-[13px] text-slate-600 hover:text-ink">
                Close till
              </Link>
            </>
          ) : (
            <>
              <span className="text-sm font-medium">{STORE_NAME}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                {user ? ROLE_LABEL[user.role] : ''}
              </span>
              {isManager && <SearchBox />}
              <span
                title={user?.name}
                className={`${isManager ? '' : 'ml-auto'} flex h-[30px] w-[30px] items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold shadow-[0_0_0_1px_#ebebeb]`}
              >
                {initials(user?.name)}
              </span>
              <button type="button" onClick={logout} className="text-[13px] text-slate-600 hover:text-ink">
                Sign out
              </button>
              <button
                type="button"
                className="rounded-[6px] p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
                aria-label="Toggle navigation"
                aria-expanded={navOpen}
                onClick={() => setNavOpen((open) => !open)}
              >
                <Icon name={navOpen ? 'close' : 'menu'} size={20} />
              </button>
            </>
          )}
        </div>
        {!onPos && (
          <nav
            aria-label="Main"
            className={`${navOpen ? 'flex' : 'hidden'} flex-col gap-1 px-4 pb-2 md:flex md:flex-row md:gap-[22px] md:overflow-x-auto md:px-8 md:pb-0`}
          >
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setNavOpen(false)}
                className={({ isActive }) =>
                  `flex shrink-0 items-center gap-1.5 px-0.5 py-[11px] text-sm whitespace-nowrap ${
                    navActive(item, isActive, location.pathname) ? 'text-ink shadow-[inset_0_-2px_0_#171717]' : 'text-slate-600 hover:text-ink'
                  }`
                }
              >
                {item.label}
                {item.badge === 'receiving' && receivingCount > 0 && (
                  <span className="num rounded-lg bg-ink px-1.5 font-mono text-[11px] text-white">{receivingCount}</span>
                )}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main className={`${onPos ? '' : 'mx-auto max-w-[1320px] px-4 py-8 md:px-8'} w-full min-w-0`}>
        <Outlet />
      </main>
    </div>
  )
}
