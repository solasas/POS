import { describe, expect, it } from 'vitest'
import { supplierFormSchema } from './supplier'

const ok = { code: 'FRESH-1', name: 'Fresh Farms', contactPerson: 'Asha', phone: '+91 98765 43210', email: 'a@b.in', address: '1 Main St', taxNumber: '', notes: '' }
const errs = (over: object) => {
  const r = supplierFormSchema.safeParse({ ...ok, ...over })
  return r.success ? [] : r.error.issues.map((i) => i.path[0])
}

describe('supplierFormSchema', () => {
  it('accepts a complete supplier', () => expect(errs({})).toEqual([]))
  it('flags bad code, phone and email', () => {
    expect(errs({ code: 'a b' })).toContain('code')
    expect(errs({ phone: 'abc' })).toContain('phone')
    expect(errs({ email: 'nope' })).toContain('email')
  })
  it('requires contact details', () => {
    expect(errs({ contactPerson: ' ', address: '' })).toEqual(expect.arrayContaining(['contactPerson', 'address']))
  })
})
