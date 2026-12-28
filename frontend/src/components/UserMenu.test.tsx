import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { useAuthStore } from '../store/authStore'
import { UserMenu } from './UserMenu'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  useAuthStore.setState({
    token: 't',
    user: { id: 'u1', name: 'Mia Shah', email: 'mia@example.test', role: 'MANAGER' } as never,
  })
})

describe('UserMenu', () => {
  it('asks before signing out, so one stray click does nothing', async () => {
    const logout = vi.fn()
    useAuthStore.setState({ logout })
    render(<UserMenu />)

    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.getByText('Mia Shah')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: /Sign out/ }))
    expect(logout).not.toHaveBeenCalled()
    expect(screen.getByText('Sign out of VISHNUPRIYA?')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(logout).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('menuitem', { name: /Sign out/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('switches to dark mode and remembers it', async () => {
    render(<UserMenu />)
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('stockora.theme')).toBe('dark')

    await userEvent.click(screen.getByRole('radio', { name: 'System' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('stockora.theme')).toBeNull()
  })
})
