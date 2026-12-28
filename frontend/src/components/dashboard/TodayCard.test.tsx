import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SalesSummary } from '../../types/api'
import { TodayCard } from './TodayCard'

const base: SalesSummary = {
  saleCount: 4,
  grandTotal: 1250,
  byPaymentMethod: [{ method: 'CASH', saleCount: 4, grandTotal: 1250 }],
  costTotal: null,
  profit: null,
}

describe('TodayCard', () => {
  it('keeps profit masked until a manager asks to see it', async () => {
    render(<TodayCard summary={{ ...base, costTotal: 800, profit: 380.5 }} loading={false} />)

    expect(screen.getByText('Profit')).toBeInTheDocument()
    expect(screen.queryByText('₹380.50')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText('₹380.50')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByText('₹380.50')).not.toBeInTheDocument()
  })

  it('hides profit entirely for cashiers (no cost data is returned)', () => {
    render(<TodayCard summary={base} loading={false} />)

    expect(screen.queryByText('Profit')).not.toBeInTheDocument()
    expect(screen.getByText('Average bill')).toBeInTheDocument()
  })

  it('never shows a negative profit', () => {
    render(<TodayCard summary={{ ...base, costTotal: 1500, profit: -250 }} loading={false} />)

    expect(screen.queryByText('Profit')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show' })).not.toBeInTheDocument()
    expect(screen.getByText('Average bill')).toBeInTheDocument()
  })
})
