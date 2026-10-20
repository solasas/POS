import type {
  GoodsReceipt,
  GoodsReceiptInput,
  Page,
  PurchaseOrder,
  PurchaseOrderInput,
  PurchaseOrderQuery,
  PurchaseOrderSummary,
} from '../types/api'
import { apiClient } from './apiClient'

export const purchaseOrderService = {
  async list(query: PurchaseOrderQuery = {}): Promise<Page<PurchaseOrderSummary>> {
    const { data } = await apiClient.get<Page<PurchaseOrderSummary>>('/purchase-orders', { params: query })
    return data
  },

  async get(id: string): Promise<PurchaseOrder> {
    const { data } = await apiClient.get<PurchaseOrder>(`/purchase-orders/${id}`)
    return data
  },

  async create(input: PurchaseOrderInput): Promise<PurchaseOrder> {
    const { data } = await apiClient.post<PurchaseOrder>('/purchase-orders', input)
    return data
  },

  async update(id: string, input: PurchaseOrderInput): Promise<PurchaseOrder> {
    const { data } = await apiClient.put<PurchaseOrder>(`/purchase-orders/${id}`, input)
    return data
  },

  async approve(id: string): Promise<PurchaseOrder> {
    const { data } = await apiClient.post<PurchaseOrder>(`/purchase-orders/${id}/approve`)
    return data
  },

  async cancel(id: string, reason: string | null): Promise<PurchaseOrder> {
    const { data } = await apiClient.post<PurchaseOrder>(`/purchase-orders/${id}/cancel`, { reason })
    return data
  },

  /**
   * @param idempotencyKey one key per receiving attempt: resending the same key and body returns the
   *                       original receipt instead of adding stock a second time.
   */
  async receive(id: string, input: GoodsReceiptInput, idempotencyKey: string): Promise<GoodsReceipt> {
    const { data } = await apiClient.post<GoodsReceipt>(`/purchase-orders/${id}/receipts`, input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
    return data
  },

  async receipts(id: string): Promise<GoodsReceipt[]> {
    const { data } = await apiClient.get<GoodsReceipt[]>(`/purchase-orders/${id}/receipts`)
    return data
  },

  async receipt(receiptId: string): Promise<GoodsReceipt> {
    const { data } = await apiClient.get<GoodsReceipt>(`/goods-receipts/${receiptId}`)
    return data
  },
}
