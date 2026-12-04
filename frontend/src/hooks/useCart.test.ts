import { act, renderHook } from '@testing-library/react'
import { useAuthStore } from '../store/authStore'
import { makePosProduct } from '../test/render'
import { useCart } from './useCart'

describe('useCart', () => {
  it('adds a product with quantity 1', () => {
    const { result } = renderHook(() => useCart())

    act(() => {
      result.current.add(makePosProduct())
    })

    expect(result.current.lines).toHaveLength(1)
    expect(result.current.lines[0].quantity).toBe(1)
  })

  it('increases the quantity of an existing line on repeated scans', () => {
    const { result } = renderHook(() => useCart())
    const milk = makePosProduct()

    act(() => {
      result.current.add(milk)
    })
    act(() => {
      result.current.add(milk)
    })
    act(() => {
      result.current.add(milk)
    })

    expect(result.current.lines).toHaveLength(1)
    expect(result.current.lines[0].quantity).toBe(3)
  })

  it('refuses to exceed the stock on hand', () => {
    const { result } = renderHook(() => useCart())
    const scarce = makePosProduct({ stockQuantity: 2 })
    let outcome: ReturnType<typeof result.current.add> | undefined

    act(() => {
      result.current.add(scarce, 2)
    })
    act(() => {
      outcome = result.current.add(scarce)
    })

    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining('Only 2') })
    expect(result.current.lines[0].quantity).toBe(2)
  })

  it('rejects inactive and out-of-stock products', () => {
    const { result } = renderHook(() => useCart())
    let inactive: ReturnType<typeof result.current.add> | undefined
    let soldOut: ReturnType<typeof result.current.add> | undefined

    act(() => {
      inactive = result.current.add(makePosProduct({ active: false, available: false }))
      soldOut = result.current.add(makePosProduct({ id: 'x', stockQuantity: 0, available: false }))
    })

    expect(inactive).toEqual({ ok: false, reason: expect.stringContaining('inactive') })
    expect(soldOut).toEqual({ ok: false, reason: expect.stringContaining('out of stock') })
    expect(result.current.lines).toHaveLength(0)
  })

  it('only accepts whole numbers for countable units but decimals for weighed ones', () => {
    const { result } = renderHook(() => useCart())
    const piece = makePosProduct()
    const kg = makePosProduct({ id: 'kg-1', unit: 'KG', wholeQuantitiesOnly: false, stockQuantity: 20 })
    let fractionalPiece: ReturnType<typeof result.current.setQuantity> | undefined
    let fractionalKg: ReturnType<typeof result.current.setQuantity> | undefined

    act(() => {
      fractionalPiece = result.current.setQuantity(piece, 1.5)
      fractionalKg = result.current.setQuantity(kg, 1.255)
    })

    expect(fractionalPiece).toEqual({ ok: false, reason: expect.stringContaining('whole units') })
    expect(fractionalKg).toEqual({ ok: true, quantity: 1.255 })
    expect(result.current.lines).toHaveLength(1)
    expect(result.current.lines[0].product.id).toBe('kg-1')
  })

  it('rejects zero, negative and non-numeric quantities', () => {
    const { result } = renderHook(() => useCart())
    const milk = makePosProduct()
    const outcomes: unknown[] = []

    act(() => {
      outcomes.push(result.current.setQuantity(milk, 0))
      outcomes.push(result.current.setQuantity(milk, -2))
      outcomes.push(result.current.setQuantity(milk, Number.NaN))
    })

    expect(outcomes).toEqual([
      { ok: false, reason: expect.any(String) },
      { ok: false, reason: expect.any(String) },
      { ok: false, reason: expect.any(String) },
    ])
    expect(result.current.lines).toHaveLength(0)
  })

  it('removes lines and clears the cart', () => {
    const { result } = renderHook(() => useCart())

    act(() => {
      result.current.add(makePosProduct())
      result.current.add(makePosProduct({ id: 'b', sku: 'B' }))
    })
    act(() => result.current.remove('pos-1'))
    expect(result.current.lines.map((l) => l.product.id)).toEqual(['b'])

    act(() => result.current.clear())
    expect(result.current.lines).toHaveLength(0)
  })

  it('allows exceeding the stock on hand only when billing beyond stock is enabled', () => {
    const milk = makePosProduct({ stockQuantity: 2 })

    const strict = renderHook(() => useCart())
    let blocked: ReturnType<typeof strict.result.current.setQuantity> | undefined
    act(() => {
      blocked = strict.result.current.setQuantity(milk, 5)
    })
    expect(blocked).toEqual({ ok: false, reason: expect.stringContaining('Only 2') })

    const lenient = renderHook(() => useCart({ allowBeyondStock: true }))
    act(() => {
      lenient.result.current.setQuantity(milk, 5)
    })
    expect(lenient.result.current.lines[0].quantity).toBe(5)
  })

  it('still enforces whole numbers and inactive products when beyond-stock billing is on', () => {
    const { result } = renderHook(() => useCart({ allowBeyondStock: true }))
    let fractional: ReturnType<typeof result.current.setQuantity> | undefined
    let inactive: ReturnType<typeof result.current.add> | undefined

    act(() => {
      fractional = result.current.setQuantity(makePosProduct(), 1.5)
      inactive = result.current.add(makePosProduct({ id: 'x', active: false, available: false }))
    })

    expect(fractional).toEqual({ ok: false, reason: expect.stringContaining('whole units') })
    expect(inactive).toEqual({ ok: false, reason: expect.stringContaining('inactive') })
  })
})

describe('useCart persistence', () => {
  const signIn = (id: string) => useAuthStore.setState({ token: 't', user: { id, name: 'T', role: 'CASHIER' } })
  beforeEach(() => localStorage.clear())

  it('restores the basket after a remount (page refresh)', () => {
    signIn('u1')
    const first = renderHook(() => useCart())
    act(() => {
      first.result.current.add(makePosProduct(), 2)
    })
    first.unmount()

    const second = renderHook(() => useCart())
    expect(second.result.current.lines).toHaveLength(1)
    expect(second.result.current.lines[0].quantity).toBe(2)
  })

  it('keeps baskets separate per user and forgets cleared ones', () => {
    signIn('u1')
    const a = renderHook(() => useCart())
    act(() => {
      a.result.current.add(makePosProduct())
    })
    a.unmount()

    signIn('u2')
    const b = renderHook(() => useCart())
    expect(b.result.current.lines).toHaveLength(0)
    b.unmount()

    signIn('u1')
    const c = renderHook(() => useCart())
    act(() => {
      c.result.current.clear()
    })
    expect(localStorage.getItem('stockora_cart:u1')).toBeNull()
  })

  it('ignores corrupt saved data', () => {
    signIn('u1')
    localStorage.setItem('stockora_cart:u1', '{not json')
    expect(renderHook(() => useCart()).result.current.lines).toEqual([])
    localStorage.setItem('stockora_cart:u1', JSON.stringify([{ product: {}, quantity: 'x' }]))
    expect(renderHook(() => useCart()).result.current.lines).toEqual([])
  })

  it('is discarded on explicit sign-out', () => {
    signIn('u1')
    localStorage.setItem('stockora_cart:u1', JSON.stringify([{ product: makePosProduct(), quantity: 1 }]))
    useAuthStore.getState().logout()
    expect(localStorage.getItem('stockora_cart:u1')).toBeNull()
  })
})
