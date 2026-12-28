import type { ReactNode } from 'react'
import { Button } from './Button'
import { Alert } from './feedback'
import { Modal } from './Modal'

interface ConfirmDeleteDialogProps {
  name: string
  pending: boolean
  /** Why the last attempt was refused; shown in the dialog. */
  error?: string | null
  onConfirm: () => void
  onClose: () => void
  children: ReactNode
}

/** Asks before deleting. Cancel comes first so it takes the initial focus, not Delete. */
export function ConfirmDeleteDialog({ name, pending, error, onConfirm, onClose, children }: ConfirmDeleteDialogProps) {
  return (
    <Modal title={`Delete ${name}?`} onClose={onClose} locked={pending}>
      <div className="space-y-2 text-sm text-slate-600">{children}</div>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={pending}>
          {pending ? 'Deleting…' : 'Delete'}
        </Button>
      </div>
    </Modal>
  )
}
