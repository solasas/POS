import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { categoryService } from '../services/categoryService'
import { inventoryService } from '../services/inventoryService'
import { renderWithProviders } from '../test/render'
import type { InventoryItem, InventorySummary, Page } from '../types/api'
import InventoryPage from './InventoryPage'

vi.mock('../services/inventoryService', () => ({
  inventoryService: { items: vi.fn(), summary: vi.fn(), movements: vi.fn(), movement: vi.fn(), adjust: vi.fn() },
}))
vi.mock('../services/categoryService', () => ({ categoryService: { list: vi.fn() } }))

const pageOf = <T,>(content: T[]): Page<T> => ({ content, page: 0, size: 12, totalElements: content.length, totalPages: 1 })

const item = (over: Partial<InventoryItem> = {}): InventoryItem => ({
  productId: 'p1', name: 'Whole Milk 1L', barcode: null, categoryName: 'Dairy', unit: 'PIECE', active: true,
  stockQuantity: 3, lowStockThreshold: 5, stockStatus: 'LOW_STOCK', latestMovement: null, ...over,
})
const summary: InventorySummary = {
  activeProducts: 40, outOfStockProducts: 2, lowStockProducts: 5, unitsOnHand: [], recentMovements: [],
}

beforeEach(() => {
  vi.mocked(categoryService.list).mockResolvedValue(pageOf([]) as never)
  vi.mocked(inventoryService.summary).mockResolvedValue(summary)
})

describe('InventoryPage', () => {
  it('shows stock, status and the summary tiles', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    expect(await screen.findByRole('button', { name: 'Whole Milk 1L' })).toBeInTheDocument()
    expect(screen.getByText('Low stock', { selector: 'span,div' })).toBeInTheDocument()
    expect(await screen.findByText('40')).toBeInTheDocument()
  })

  it('filters by stock level from the tiles', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    await screen.findByRole('button', { name: 'Whole Milk 1L' })
    await userEvent.click(screen.getByRole('button', { name: /Out of stock/ }))
    await waitFor(() => expect(inventoryService.items).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'OUT_OF_STOCK' })))
  })

  it('opens the adjust panel ready to receive stock, with no confirmation tick needed', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    vi.mocked(inventoryService.adjust).mockResolvedValue({ stockAfter: 15, reference: 'MV-000009' } as never)
    renderWithProviders(<InventoryPage />)
    await screen.findByRole('form', { name: 'Adjust stock: Whole Milk 1L' })
    const add = screen.getByRole('button', { name: 'Add to stock' })
    expect(add).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: '+12' }))
    expect(screen.getByLabelText('Quantity received')).toHaveValue('12')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await userEvent.click(add)
    await waitFor(() =>
      expect(inventoryService.adjust).toHaveBeenCalledWith(
        expect.objectContaining({ productId: 'p1', reasonCode: 'RECEIVED', quantityChange: 12, confirmed: true }),
      ),
    )
  })

  it('lets a count correction be posted without a note', async () => {
    vi.mocked(inventoryService.items).mockResolvedValue(pageOf([item()]))
    renderWithProviders(<InventoryPage />)
    await screen.findByRole('form', { name: 'Adjust stock: Whole Milk 1L' })
    await userEvent.click(screen.getByRole('button', { name: 'Count correction' }))
    expect(screen.getByLabelText('Counted quantity')).toHaveValue('3')
    await userEvent.clear(screen.getByLabelText('Counted quantity'))
    await userEvent.type(screen.getByLabelText('Counted quantity'), '5')
    await userEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Post adjustment' })).toBeEnabled()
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
