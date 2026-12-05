import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { RecentSales } from '../components/dashboard/RecentSales'
import { AttentionQueue, LatestMovements, OnTrack, StockGrid, buildQueue } from '../components/dashboard/AttentionQueue'
import { RestockList } from '../components/dashboard/RestockList'
import { TodayCard } from '../components/dashboard/TodayCard'
import { Alert } from '../components/ui/feedback'
import { Icon } from '../components/ui/Icon'
import { categoryService } from '../services/categoryService'
import { errorMessage } from '../services/errors'
import { inventoryService } from '../services/inventoryService'
import { productService } from '../services/productService'
import { salesService } from '../services/salesService'
import { useAuthStore } from '../store/authStore'
import { hasRole } from '../utils/format'

function greeting(hour: number): string {
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function localDayRange(): { from: string; to: string } {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

function Stat({ label, value, to, tone = 'default' }: { label: string; value: number | undefined; to: string; tone?: 'default' | 'warn' }) {
  return (
    <Link
      to={to}
      className="group flex items-center justify-between rounded-lg px-3 py-3 transition hover:bg-slate-100/70"
    >
      <span className="text-sm text-slate-600">{label}</span>
      <span className="flex items-center gap-2">
        <span
          className={`num font-display text-2xl font-bold ${tone === 'warn' && (value ?? 0) > 0 ? 'text-amber-600' : 'text-ink'}`}
        >
          {value ?? '—'}
        </span>
        <Icon name="arrowRight" size={16} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-700" />
      </span>
    </Link>
  )
}

const todayLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

function ManagerToday() {
  const summary = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryService.summary, refetchInterval: 60_000 })
  const outOfStock = useQuery({
    queryKey: ['inventory', 'items', 'out-of-stock-names'],
    queryFn: () => inventoryService.items({ status: 'OUT_OF_STOCK', active: true, sortBy: 'name', size: 2 }),
    enabled: (summary.data?.outOfStockProducts ?? 0) > 0,
  })
  const sales = useQuery({
    queryKey: ['dashboard', 'today', new Date().toDateString()],
    queryFn: () => salesService.summary(localDayRange()),
    refetchInterval: 60_000,
  })
  const items = summary.data ? buildQueue(summary.data, outOfStock.data?.content.map((item) => item.name)) : []
  const label = todayLabel.format(new Date()).replace(/,/g, '').toUpperCase().replace(/(\d{2}):(\d{2})$/, '· $1:$2')

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="font-mono text-xs text-slate-600">{label}</span>
          <h1 className="text-4xl leading-tight font-semibold tracking-[-0.05em]">
            {summary.data
              ? items.length === 0
                ? 'Nothing needs you today'
                : `${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} you today`
              : 'Today'}
          </h1>
        </div>
        <div className="flex gap-2">
          <Link to="/inventory" className="inline-flex h-9 items-center rounded-[6px] bg-card px-3.5 text-sm font-medium shadow-[0_0_0_1px_var(--color-slate-200)] hover:bg-slate-50">
            Adjust stock
          </Link>
          <Link to="/pos" className="inline-flex h-9 items-center rounded-[6px] bg-ink px-3.5 text-sm font-medium text-white hover:bg-slate-700">
            Open point of sale
          </Link>
        </div>
      </div>

      {summary.isError && <Alert>Could not load the day's tasks: {errorMessage(summary.error)}</Alert>}

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[2_1_540px] flex-col gap-6">
          {sales.isError && <Alert>Could not load today's sales: {errorMessage(sales.error)}</Alert>}
          <TodayCard summary={sales.data} loading={sales.isPending} />
          <AttentionQueue items={items} loading={summary.isPending} />
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-6">
          <StockGrid summary={summary.data} />
          {summary.data && <OnTrack summary={summary.data} />}
          {summary.data && <LatestMovements summary={summary.data} />}
        </aside>
      </div>
    </div>
  )
}

function SalesToday() {
  const user = useAuthStore((state) => state.user)
  const seesEveryone = hasRole(user?.role, 'MANAGER')
  const firstName = user?.name?.split(' ')[0] ?? ''

  const today = useQuery({
    queryKey: ['dashboard', 'today', new Date().toDateString()],
    queryFn: () => salesService.summary(localDayRange()),
    refetchInterval: 60_000,
  })
  const recent = useQuery({
    queryKey: ['dashboard', 'recent-sales', seesEveryone],
    queryFn: () => salesService.list({ size: 5 }, !seesEveryone),
    refetchInterval: 60_000,
  })
  const totalProducts = useQuery({
    queryKey: ['dashboard', 'products-total'],
    queryFn: () => productService.list({ size: 1 }),
  })
  const activeCategories = useQuery({
    queryKey: ['dashboard', 'categories-active'],
    queryFn: () => categoryService.list({ active: true, size: 1 }),
  })
  const lowStock = useQuery({
    queryKey: ['dashboard', 'low-stock'],
    queryFn: () => productService.list({ active: true, lowStock: true, sortBy: 'stock', size: 5 }),
  })

  const error = today.error ?? recent.error ?? totalProducts.error ?? activeCategories.error ?? lowStock.error

  return (
    <div className="space-y-6">
      {!seesEveryone && (
        <header>
          <p className="eyebrow mb-1.5">Today</p>
          <h1 className="text-4xl leading-tight font-semibold tracking-[-0.05em]">
            {greeting(new Date().getHours())}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-2 text-sm text-slate-600">Here's how your till is doing today.</p>
        </header>
      )}
      {seesEveryone && <p className="eyebrow">Sales today</p>}

      {error && <Alert>Could not load some dashboard data: {errorMessage(error)}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <TodayCard summary={today.data} loading={today.isPending} />
          <RecentSales sales={recent.data?.content ?? []} loading={recent.isPending} />
        </div>

        <div className={`space-y-6 lg:col-span-5 ${seesEveryone ? 'hidden' : ''}`}>
          <section aria-label="Store overview" className="card p-3">
            <p className="eyebrow px-3 pt-3 pb-1">Store overview</p>
            <Stat label="Total products" value={totalProducts.data?.totalElements} to="/products" />
            <Stat label="Active categories" value={activeCategories.data?.totalElements} to="/categories" />
            <Stat
              label="Low-stock products"
              value={lowStock.data?.totalElements}
              to="/products?low=1&status=active"
              tone="warn"
            />
          </section>

          <RestockList
            products={lowStock.data?.content ?? []}
            totalLow={lowStock.data?.totalElements ?? 0}
            loading={lowStock.isPending}
          />
        </div>
      </div>

    </div>
  )
}

export default function DashboardPage() {
  const user = useAuthStore((state) => state.user)
  if (!hasRole(user?.role, 'MANAGER')) return <SalesToday />
  return <ManagerToday />
}
