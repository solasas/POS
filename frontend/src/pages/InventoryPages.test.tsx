import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { categoryService } from '../services/categoryService'
import { inventoryService } from '../services/inventoryService'
import { renderWithProviders } from '../test/render'
import type { InventoryItem, InventoryMovement, InventorySummary, Page } from '../types/api'
import InventoryPage from './InventoryPage'
import MovementsPage from './MovementsPage'

vi.mock('../services/inventoryService', () => ({
  inventoryService: { items: vi.fn(), summary: vi.fn(), movements: vi.fn(), movement: vi.fn(), adjust: vi.fn() },
}))
vi.mock('../services/categoryService', () => ({ categoryService: { list: vi.fn() } }))

const pageOf = <T,>(content: T[]): Page<T> => ({ content, page: 0, size: 12, totalElements: content.length, totalPages: 1 })

const item = (over: Partial<InventoryItem> = {}): InventoryItem => ({
  productId: 'p1', name: 'Whole Milk 1L', sku: 'MILK-1', barcode: null, categoryName: 'Dairy', unit: 'PIECE', active: true,
  stockQuantity: 3, lowStockThreshold: 5, stockStatus: 'LOW_STOCK', onOrderQuantity: 12, latestMovement: null, ...over,
})
const movement: InventoryMovement = {
  id: 'm1', movementNo: 7, reference: 'MV-000007', createdAt: '2026-03-01T10:00:00Z',
  product: { id: 'p1', name: 'Whole Milk 1L', sku: 'MILK-1', unit: 'PIECE' }, movementType: 'PURCHASE_RECEIPT',
  quantityChange: 10, stockBefore: 3, stockAfter: 13, reasonCode: null, reason: null,
  related: { type: 'GOODS_RECEIPT', id: 'g1', number: 'GR-000001' }, purchaseOrderNumber: 'PO-000001', actor: { id: 'u', name: 'Mia' },
}
const summary: InventorySummary = {
  activeProducts: 40, outOfStockProducts: 2, oversoldProducts: 0, lowStockProducts: 5, unitsOnHand: [],
  outstandingOrderCount: 3, outstandingOrders: [], recentlyReceivedOrders: [], recentMovements: [],
}

beforeEach(() => {
  vi.mocked(categoryService.list).mockResolvedValue(pageOf([]) as never)
  vi.mocked(inventoryService.summary).mockResolvedValue(summary)
})

describe('InventoryPage', () => {
  it('shows stock, status and on-order quantity, and the summary tiles', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    expect(await screen.findByRole('button', { name: 'Whole Milk 1L' })).toBeInTheDocument()
    expect(screen.getByText('Low stock', { selector: 'span,div' })).toBeInTheDocument()
    expect(await screen.findByText('40')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
  })

  it('filters by stock level from the tiles', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    await screen.findByRole('button', { name: 'Whole Milk 1L' })
    await userEvent.click(screen.getByRole('button', { name: /Out of stock/ }))
    await waitFor(() => expect(inventoryService.items).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'OUT_OF_STOCK' })))
  })

  it('opens the adjust panel for the selected product and requires a note for a count correction', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    const panel = await screen.findByRole('form', { name: 'Adjust stock: Whole Milk 1L' })
    expect(panel).toHaveTextContent('Add a note — it is required for count correction.')
    expect(screen.getByRole('button', { name: 'Post adjustment' })).toBeDisabled()
  })

  it('offers to clear filters when nothing matches', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([]))
    renderWithProviders(<InventoryPage />, '/inventory?status=OUT_OF_STOCK')
    expect(await screen.findByText('No products match your filters')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(inventoryService.items).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined })))
  })

  it('passes URL filters to the API', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />, '/inventory?status=LOW_STOCK')
    await screen.findByRole('button', { name: 'Whole Milk 1L' })
    expect(inventoryService.items).toHaveBeenCalledWith(expect.objectContaining({ status: 'LOW_STOCK' }))
  })
})

describe('MovementsPage', () => {
  it('lists movements with signed change and related document', async () => {
    vi.mocked(inventoryService.movements).mockResolvedValue(pageOf([movement]))
    renderWithProviders(<MovementsPage />)
    expect(await screen.findByText('MV-000007')).toBeInTheDocument()
    expect(screen.getByText('+10')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'GR-000001' })).toHaveAttribute('href', '/goods-receipts/g1')
  })

  it('opens the detail view for a deep-linked movement', async () => {
    vi.mocked(inventoryService.movements).mockResolvedValue(pageOf([movement]))
    vi.mocked(inventoryService.movement).mockResolvedValue(movement)
    renderWithProviders(<MovementsPage />, '/inventory/movements?movement=m1')
    expect(await screen.findByText('Movement details')).toBeInTheDocument()
    expect(await screen.findByText('PO-000001')).toBeInTheDocument()
  })

  it('sends the type filter to the API', async () => {
    vi.mocked(inventoryService.movements).mockResolvedValue(pageOf([movement]))
    renderWithProviders(<MovementsPage />, '/inventory/movements?type=SALE')
    await screen.findByText('MV-000007')
    expect(inventoryService.movements).toHaveBeenCalledWith(expect.objectContaining({ type: 'SALE' }))
  })
})
