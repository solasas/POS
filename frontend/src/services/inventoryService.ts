import type {
  AdjustmentInput,
  InventoryItem,
  InventoryMovement,
  InventoryQuery,
  InventorySummary,
  MovementQuery,
  Page,
} from '../types/api'
import { apiClient } from './apiClient'

export const inventoryService = {
  async items(query: InventoryQuery = {}): Promise<Page<InventoryItem>> {
    const { data } = await apiClient.get<Page<InventoryItem>>('/inventory', { params: query })
    return data
  },

  async summary(): Promise<InventorySummary> {
    const { data } = await apiClient.get<InventorySummary>('/inventory/summary')
    return data
  },

  async movements(query: MovementQuery = {}): Promise<Page<InventoryMovement>> {
    const { data } = await apiClient.get<Page<InventoryMovement>>('/inventory/movements', { params: query })
    return data
  },

  async movement(id: string): Promise<InventoryMovement> {
    const { data } = await apiClient.get<InventoryMovement>(`/inventory/movements/${id}`)
    return data
  },

  async adjust(input: AdjustmentInput): Promise<InventoryMovement> {
    const { data } = await apiClient.post<InventoryMovement>('/inventory/adjustments', input)
    return data
  },
}
