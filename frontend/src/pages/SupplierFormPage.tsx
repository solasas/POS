import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SupplierForm } from '../components/suppliers/SupplierForm'
import { Alert, Spinner } from '../components/ui/feedback'
import { Icon } from '../components/ui/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { useToast } from '../hooks/useToast'
import { errorMessage } from '../services/errors'
import { supplierService } from '../services/supplierService'
import type { SupplierInput } from '../types/api'

/** Serves /suppliers/new and /suppliers/:id/edit. */
export default function SupplierFormPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()

  const supplier = useQuery({
    queryKey: ['supplier', id],
    queryFn: () => supplierService.get(id as string),
    enabled: isEdit,
  })

  const save = useMutation({
    mutationFn: (input: SupplierInput) => (isEdit ? supplierService.update(id as string, input) : supplierService.create(input)),
    onSuccess: (saved) => {
      toast.success(isEdit ? `${saved.name} updated.` : `${saved.name} created.`)
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      queryClient.invalidateQueries({ queryKey: ['supplier', saved.id] })
      navigate(`/suppliers/${saved.id}`)
    },
  })

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/suppliers" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink">
        <Icon name="arrowLeft" size={16} />
        Back to suppliers
      </Link>
      <PageHeader
        eyebrow="Purchasing"
        title={isEdit ? 'Edit supplier' : 'Add supplier'}
        description={isEdit ? 'Changes apply to future orders; past orders keep their own details.' : 'Active suppliers can be chosen on new purchase orders.'}
      />

      {supplier.isPending && isEdit && <Spinner label="Loading supplier…" />}
      {supplier.isError && <Alert>Could not load this supplier: {errorMessage(supplier.error)}</Alert>}

      {(!isEdit || supplier.data) && (
        <div className="card p-6 sm:p-8">
          <SupplierForm
            supplier={supplier.data}
            onSubmit={(input) => save.mutateAsync(input)}
            onCancel={() => navigate(isEdit ? `/suppliers/${id}` : '/suppliers')}
          />
        </div>
      )}
    </div>
  )
}
