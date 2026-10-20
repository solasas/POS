import { z } from 'zod'
import type { SupplierInput } from '../types/api'

export const supplierFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Supplier code is required')
    .regex(/^[A-Za-z0-9_-]{2,20}$/, '2–20 letters, digits, "-" or "_"'),
  name: z.string().trim().min(1, 'Name is required').max(200, 'At most 200 characters'),
  contactPerson: z.string().trim().min(1, 'Contact person is required').max(120, 'At most 120 characters'),
  phone: z
    .string()
    .trim()
    .min(1, 'Phone is required')
    .regex(/^\+?[0-9][0-9 ()-]{5,23}$/, 'Enter a valid phone number'),
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address'),
  address: z.string().trim().min(1, 'Address is required').max(500, 'At most 500 characters'),
  taxNumber: z
    .string()
    .trim()
    .max(40, 'At most 40 characters')
    .regex(/^[A-Za-z0-9 -]*$/, 'Letters, digits, spaces and "-" only'),
  notes: z.string().trim().max(1000, 'At most 1000 characters'),
})

export type SupplierFormValues = z.infer<typeof supplierFormSchema>

export function toSupplierInput(values: SupplierFormValues): SupplierInput {
  return {
    code: values.code.toUpperCase(),
    name: values.name,
    contactPerson: values.contactPerson,
    phone: values.phone,
    email: values.email.toLowerCase(),
    address: values.address,
    taxNumber: values.taxNumber || null,
    notes: values.notes || null,
  }
}
