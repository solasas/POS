import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { salesService } from '../services/salesService'
import { makeSale, renderWithProviders } from '../test/render'
import SaleDetailPage from './SaleDetailPage'

vi.mock('../services/salesService', () => ({ salesService: { get: vi.fn() } }))
const get = vi.mocked(salesService.get)

describe('SaleDetailPage', () => {
  it('shows profit on request', async () => {
    get.mockResolvedValue(makeSale({ costTotal: 40, profit: 12.5 }))
    renderWithProviders(<SaleDetailPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Show cost and profit' }))
    expect(screen.getByText('₹12.50')).toBeInTheDocument()
  })

  it('never offers a negative profit', async () => {
    get.mockResolvedValue(makeSale({ costTotal: 40, profit: -12.5 }))
    renderWithProviders(<SaleDetailPage />)

    await screen.findByRole('region', { name: 'Totals' })
    expect(screen.queryByRole('button', { name: 'Show cost and profit' })).not.toBeInTheDocument()
    expect(screen.queryByText('Profit')).not.toBeInTheDocument()
  })
})
