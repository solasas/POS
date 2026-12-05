import { Link, Navigate } from 'react-router-dom'
import { useAwaitingGoods } from '../components/purchasing/AwaitingGoods'
import { Alert, EmptyState, Spinner } from '../components/ui/feedback'
import { errorMessage } from '../services/errors'

/** The receiving desk opens straight onto the most urgent order awaiting goods. */
export default function ReceivingQueuePage() {
  const orders = useAwaitingGoods()

  if (orders.data && orders.data.length > 0) {
    return <Navigate to={`/purchase-orders/${orders.data[0].id}/receive`} replace />
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <span className="font-mono text-xs text-slate-600 uppercase">Awaiting goods · 0</span>
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.05em]">Receiving</h1>
      </header>
      {orders.isError && <Alert>Could not load orders: {errorMessage(orders.error)}</Alert>}
      {orders.isPending && <Spinner label="Loading orders awaiting goods…" />}
      {orders.data && (
        <EmptyState title="Nothing is waiting for delivery" illustration="receipt">
          Approved purchase orders appear here until everything has been received.
          <div className="mt-3">
            <Link to="/purchase-orders/new" className="font-medium text-link hover:underline">
              Create a purchase order
            </Link>
          </div>
        </EmptyState>
      )}
    </div>
  )
}
