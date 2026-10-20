import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Badge, EmptyState, TableSkeleton } from '../components/ui/feedback'
import { Button } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useToast } from '../hooks/useToast'
import { errorMessage } from '../services/errors'
import { supplierService } from '../services/supplierService'
import type { Supplier } from '../types/api'

const PAGE_SIZE = 10
const field =
  'h-10 rounded-[10px] border border-slate-300 bg-card px-3 text-sm text-ink transition hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 focus:outline-none'

export default function SupplierListPage() {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const toast = useToast()

  const search = params.get('q') ?? ''
  const status = params.get('status') ?? 'all'
  const page = Math.max(Number(params.get('page') ?? '1') - 1, 0) || 0

  const [text, setText] = useState(search)
  const debounced = useDebouncedValue(text, 300)

  const update = (changes: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key)
      else next.set(key, value)
    }
    if (resetPage) next.delete('page')
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (debounced.trim() !== search) update({ q: debounced.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const query = {
    search: search || undefined,
    active: status === 'active' ? true : status === 'inactive' ? false : undefined,
    page,
    size: PAGE_SIZE,
  }
  const suppliers = useQuery({
    queryKey: ['suppliers', query],
    queryFn: () => supplierService.list(query),
    placeholderData: keepPreviousData,
  })

  const toggle = useMutation({
    mutationFn: (supplier: Supplier) => supplierService.setActive(supplier.id, !supplier.active),
    onSuccess: (updated) => {
      toast.success(`${updated.name} ${updated.active ? 'activated' : 'deactivated'}.`)
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const handleToggle = (supplier: Supplier) => {
    if (supplier.active && !window.confirm(`Deactivate ${supplier.name}? It can no longer receive new purchase orders.`)) return
    toggle.mutate(supplier)
  }

  const filtered = Boolean(search || status !== 'all')

  return (
    <div>
      <PageHeader
        eyebrow="Purchasing"
        title="Suppliers"
        description="The vendors you buy stock from. Suppliers with history are deactivated, never deleted."
        actions={
          <Link
            to="/suppliers/new"
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-emerald-700 px-4 text-sm font-medium text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-emerald-800"
          >
            <Icon name="plus" size={17} strokeWidth={2.25} />
            Add supplier
          </Link>
        }
      />

      <div className="card mb-5 flex flex-wrap gap-3 p-3.5">
        <div className="relative min-w-60 flex-1">
          <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search suppliers"
            placeholder="Search name, code, contact, email or phone…"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className={`${field} w-full pl-10`}
          />
        </div>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(event) => update({ status: event.target.value === 'all' ? null : event.target.value })}
          className={field}
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {suppliers.isError && <Alert>Could not load suppliers: {errorMessage(suppliers.error)}</Alert>}
      {suppliers.isPending && <TableSkeleton rows={6} label="Loading suppliers…" />}

      {suppliers.data && suppliers.data.content.length === 0 && (
        <EmptyState
          title={filtered ? 'No suppliers match your filters' : 'No suppliers yet'}
          illustration={filtered ? 'search' : 'basket'}
        >
          {filtered ? (
            <Button
              variant="secondary"
              onClick={() => {
                setText('')
                setParams({}, { replace: true })
              }}
            >
              Clear filters
            </Button>
          ) : (
            <Link to="/suppliers/new" className="font-medium text-emerald-700 hover:underline">
              Add your first supplier
            </Link>
          )}
        </EmptyState>
      )}

      {suppliers.data && suppliers.data.content.length > 0 && (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3.5">Supplier</th>
                  <th scope="col" className="hidden px-4 py-3.5 md:table-cell">Contact</th>
                  <th scope="col" className="hidden px-4 py-3.5 lg:table-cell">Phone / email</th>
                  <th scope="col" className="px-4 py-3.5">Status</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.data.content.map((supplier) => (
                  <tr key={supplier.id} className={`transition hover:bg-slate-100/50 ${supplier.active ? '' : 'bg-slate-100/40 text-slate-500'}`}>
                    <td className="px-5 py-3.5">
                      <Link to={`/suppliers/${supplier.id}`} className="font-medium text-ink hover:underline">
                        {supplier.name}
                      </Link>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">{supplier.code}</div>
                    </td>
                    <td className="hidden px-4 py-3.5 md:table-cell">{supplier.contactPerson}</td>
                    <td className="hidden px-4 py-3.5 text-xs text-slate-600 lg:table-cell">
                      <div>{supplier.phone}</div>
                      <div>{supplier.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={supplier.active ? 'green' : 'gray'}>{supplier.active ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <Link to={`/suppliers/${supplier.id}`} className="rounded-md px-2 py-1 text-[13px] font-medium text-emerald-700 hover:bg-emerald-50">
                        View
                      </Link>
                      <Link to={`/suppliers/${supplier.id}/edit`} className="rounded-md px-2 py-1 text-[13px] font-medium text-slate-600 hover:bg-slate-200/60">
                        Edit
                      </Link>
                      <button
                        type="button"
                        disabled={toggle.isPending}
                        onClick={() => handleToggle(supplier)}
                        className="rounded-md px-2 py-1 text-[13px] font-medium text-slate-500 hover:bg-slate-200/60 disabled:opacity-40"
                      >
                        {supplier.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={suppliers.data.page}
            totalPages={suppliers.data.totalPages}
            totalElements={suppliers.data.totalElements}
            onPageChange={(next) => update({ page: String(next + 1) }, false)}
          />
        </>
      )}
    </div>
  )
}
