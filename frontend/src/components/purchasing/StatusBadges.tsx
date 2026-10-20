import { Badge } from '../ui/feedback'
import type { MovementType, PurchaseOrderStatus, StockStatus } from '../../types/api'

const PO: Record<PurchaseOrderStatus, { label: string; tone: 'green' | 'gray' | 'amber' | 'red' }> = {
  DRAFT: { label: 'Draft', tone: 'gray' },
  APPROVED: { label: 'Approved', tone: 'amber' },
  PARTIALLY_RECEIVED: { label: 'Partially received', tone: 'amber' },
  RECEIVED: { label: 'Received', tone: 'green' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
}

export function PurchaseOrderStatusBadge({ status }: { status: PurchaseOrderStatus }) {
  const { label, tone } = PO[status]
  return <Badge tone={tone}>{label}</Badge>
}

const STOCK: Record<StockStatus, { label: string; tone: 'green' | 'gray' | 'amber' | 'red' }> = {
  OVERSOLD: { label: 'Oversold', tone: 'red' },
  OUT_OF_STOCK: { label: 'Out of stock', tone: 'red' },
  LOW_STOCK: { label: 'Low stock', tone: 'amber' },
  IN_STOCK: { label: 'In stock', tone: 'green' },
}

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const { label, tone } = STOCK[status]
  return <Badge tone={tone}>{label}</Badge>
}

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  SALE: 'Sale',
  PURCHASE_RECEIPT: 'Goods receipt',
  ADJUSTMENT: 'Adjustment',
}

export function MovementTypeBadge({ type }: { type: MovementType }) {
  const tone = type === 'SALE' ? 'gray' : type === 'PURCHASE_RECEIPT' ? 'green' : 'amber'
  return <Badge tone={tone}>{MOVEMENT_LABEL[type]}</Badge>
}
