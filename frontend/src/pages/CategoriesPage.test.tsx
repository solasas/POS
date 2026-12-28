import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { categoryService } from '../services/categoryService'
import { ApiError } from '../services/errors'
import { useAuthStore } from '../store/authStore'
import { makeCategory, renderWithProviders } from '../test/render'
import CategoriesPage from './CategoriesPage'

vi.mock('../services/categoryService', () => ({
  categoryService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), setActive: vi.fn(), remove: vi.fn() },
}))

describe('CategoriesPage', () => {
  it('explains why a category with products cannot be deleted, and keeps the dialog open', async () => {
    useAuthStore.setState({ token: 't', user: { id: 'u1', name: 'Mia', role: 'MANAGER' } as never })
    vi.mocked(categoryService.list).mockResolvedValue({
      content: [makeCategory()], page: 0, size: 10, totalElements: 1, totalPages: 1,
    })
    vi.mocked(categoryService.remove).mockRejectedValue(new ApiError('"Dairy" still has 2 products. Move or delete them first.', 409))
    const user = userEvent.setup()
    renderWithProviders(<CategoriesPage />)

    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete Dairy?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(within(dialog).getByText(/still has 2 products/)).toBeInTheDocument())
  })
})
