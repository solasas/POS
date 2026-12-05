import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toApiError } from '../services/errors'
import { salesService } from '../services/salesService'
import type { CartLine } from './useCart'
import type { PaymentMethod, Sale } from '../types/api'
import { newIdempotencyKey } from '../utils/idempotency'

export interface CheckoutError {
  message: string
  code?: string
}

/**
 * Submits a sale. One idempotency key per logical attempt: the same basket and payment keep their
 * key, so a retry after a dropped connection returns the original sale instead of charging twice.
 */
export function useCheckout(onCompleted: (sale: Sale) => void) {
  const [error, setError] = useState<CheckoutError | null>(null)
  const submitting = useRef(false)
  const attempt = useRef<{ signature: string; key: string } | null>(null)

  const mutation = useMutation({
    mutationFn: async (input: {
      lines: CartLine[]
      discountPercent: number
      method: PaymentMethod
      amountTendered?: number
    }) => {
      const payload = {
        items: input.lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        discountPercent: input.discountPercent,
        payment: {
          method: input.method,
          ...(input.method === 'CASH' ? { amountTendered: input.amountTendered as number } : {}),
        },
      }
      const signature = JSON.stringify(payload)
      if (attempt.current?.signature !== signature) {
        attempt.current = { signature, key: newIdempotencyKey() }
      }
      return salesService.checkout(payload, attempt.current.key)
    },
    onSuccess: (sale) => {
      attempt.current = null
      onCompleted(sale)
    },
    onError: (err) => {
      const apiError = toApiError(err)
      setError({ message: apiError.message, code: apiError.code })
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = (input: Parameters<typeof mutation.mutate>[0]) => {
    if (submitting.current || mutation.isPending) return
    submitting.current = true
    setError(null)
    mutation.mutate(input)
  }

  return { submit, pending: mutation.isPending, error, clearError: () => setError(null) }
}

export function toCents(value: number): number {
  return Math.round(value * 100)
}

/** Indian currency notes, used to offer "the customer gave a ₹500 note" shortcuts. */
const NOTES = [10, 20, 50, 100, 200, 500, 1000, 2000]

/** The smallest few notes that cover the total, e.g. ₹630 -> 1000, 2000. */
export function noteShortcuts(total: number, count = 3): number[] {
  const notes = NOTES.filter((note) => note >= total)
  // for large totals, offer round hundreds above it instead of nothing
  if (notes.length === 0) {
    const next = Math.ceil(total / 100) * 100
    return [next, next + 100, next + 500].slice(0, count)
  }
  return notes.slice(0, count)
}
