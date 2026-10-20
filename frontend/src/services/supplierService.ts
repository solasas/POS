import type { Page, PurchaseOrderSummary, Supplier, SupplierInput, SupplierQuery } from '../types/api'
import { apiClient } from './apiClient'

export const supplierService = {
  async list(query: SupplierQuery = {}): Promise<Page<Supplier>> {
    const { data } = await apiClient.get<Page<Supplier>>('/suppliers', { params: query })
    return data
  },

  async get(id: string): Promise<Supplier> {
    const { data } = await apiClient.get<Supplier>(`/suppliers/${id}`)
    return data
  },

  async create(input: SupplierInput): Promise<Supplier> {
    const { data } = await apiClient.post<Supplier>('/suppliers', input)
    return data
  },

  async update(id: string, input: SupplierInput): Promise<Supplier> {
    const { data } = await apiClient.put<Supplier>(`/suppliers/${id}`, input)
    return data
  },

  async setActive(id: string, active: boolean): Promise<Supplier> {
    const { data } = await apiClient.patch<Supplier>(`/suppliers/${id}/status`, { active })
    return data
  },

  async purchaseOrders(id: string, page = 0, size = 10): Promise<Page<PurchaseOrderSummary>> {
    const { data } = await apiClient.get<Page<PurchaseOrderSummary>>(`/suppliers/${id}/purchase-orders`, {
      params: { page, size },
    })
    return data
  },
}
