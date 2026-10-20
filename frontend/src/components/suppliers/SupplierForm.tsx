import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '../ui/Button'
import { Alert } from '../ui/feedback'
import { TextAreaField, TextField } from '../ui/fields'
import { toApiError } from '../../services/errors'
import { supplierFormSchema, toSupplierInput } from '../../validation/supplier'
import type { SupplierFormValues } from '../../validation/supplier'
import type { Supplier, SupplierInput } from '../../types/api'

interface SupplierFormProps {
  supplier?: Supplier
  /** Should reject with the original error so server field errors can be shown inline. */
  onSubmit: (input: SupplierInput) => Promise<unknown>
  onCancel: () => void
}

const FIELDS = ['code', 'name', 'contactPerson', 'phone', 'email', 'address', 'taxNumber', 'notes'] as const

export function SupplierForm({ supplier, onSubmit, onCancel }: SupplierFormProps) {
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: {
      code: supplier?.code ?? '',
      name: supplier?.name ?? '',
      contactPerson: supplier?.contactPerson ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      address: supplier?.address ?? '',
      taxNumber: supplier?.taxNumber ?? '',
      notes: supplier?.notes ?? '',
    },
  })

  const submit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await onSubmit(toSupplierInput(values))
    } catch (error) {
      const apiError = toApiError(error)
      let mapped = false
      for (const [field, message] of Object.entries(apiError.fieldErrors)) {
        if ((FIELDS as readonly string[]).includes(field)) {
          setError(field as (typeof FIELDS)[number], { type: 'server', message })
          mapped = true
        }
      }
      if (!mapped) setFormError(apiError.message)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-8">
      {formError && <Alert>{formError}</Alert>}

      <section>
        <h2 className="font-display text-lg font-bold text-ink">Business</h2>
        <p className="mt-0.5 mb-4 text-sm text-slate-500">How the supplier appears on purchase orders.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label="Supplier code"
            hint="Short unique identifier, e.g. FRESH01. Stored in capitals."
            error={errors.code?.message}
            className="font-mono uppercase"
            {...register('code')}
          />
          <TextField label="Supplier name" error={errors.name?.message} {...register('name')} />
          <TextField
            label="Tax registration number"
            hint="Optional (for example a GSTIN)."
            error={errors.taxNumber?.message}
            className="font-mono"
            {...register('taxNumber')}
          />
        </div>
      </section>

      <section>
        <h2 className="font-display text-lg font-bold text-ink">Contact</h2>
        <p className="mt-0.5 mb-4 text-sm text-slate-500">Who to call when a delivery is late.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Contact person" error={errors.contactPerson?.message} {...register('contactPerson')} />
          <TextField label="Phone" type="tel" inputMode="tel" error={errors.phone?.message} {...register('phone')} />
          <TextField label="Email" type="email" error={errors.email?.message} className="md:col-span-2" {...register('email')} />
        </div>
        <div className="mt-4">
          <TextAreaField label="Business address" error={errors.address?.message} {...register('address')} />
        </div>
      </section>

      <TextAreaField
        label="Notes"
        hint="Optional: delivery days, minimum order, payment terms."
        error={errors.notes?.message}
        {...register('notes')}
      />

      <div className="flex gap-3 border-t border-slate-200 pt-6">
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : supplier ? 'Save changes' : 'Create supplier'}
        </Button>
        <Button variant="secondary" size="lg" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
