import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/feedback'
import { TextField } from '../components/ui/fields'
import { STORE_NAME, Wordmark } from '../components/ui/Logo'
import { authService } from '../services/authService'
import { toApiError } from '../services/errors'
import { useAuthStore } from '../store/authStore'
import { loginSchema } from '../validation/auth'
import type { LoginFormValues } from '../validation/auth'

export default function LoginPage() {
  const token = useAuthStore((state) => state.token)
  const sessionExpired = useAuthStore((state) => state.sessionExpired)
  const login = useAuthStore((state) => state.login)
  const navigate = useNavigate()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  if (token) {
    return <Navigate to="/" replace />
  }

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const response = await authService.login(values.email, values.password)
      login(response.token, { ...response.user, email: values.email })
      const from = (location.state as { from?: string } | null)?.from
      navigate(from && from !== '/login' ? from : '/', { replace: true })
    } catch (error) {
      const apiError = toApiError(error)
      setFormError(apiError.status === 401 ? 'Invalid email or password.' : apiError.message)
    }
  })

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <header className="flex items-center gap-3 px-8 py-5">
        <Wordmark />
        <span className="ml-auto font-mono text-xs text-slate-400">POWERED BY STOCKORA</span>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 pt-8 pb-16">
        <div className="relative w-full max-w-[440px] border border-slate-200 bg-card">
          {['-left-1.5 -top-1.5', '-right-1.5 -top-1.5', '-left-1.5 -bottom-1.5', '-right-1.5 -bottom-1.5'].map((position) => (
            <span key={position} aria-hidden="true" className={`absolute ${position} h-[11px] w-[11px]`}>
              <span className="absolute top-0 left-[5px] h-[11px] w-px bg-slate-400" />
              <span className="absolute top-[5px] left-0 h-px w-[11px] bg-slate-400" />
            </span>
          ))}
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6 px-9 pt-9 pb-7">
            <div className="flex flex-col gap-2">
              <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.05em]">Sign in</h1>
              <p className="text-sm leading-normal text-slate-600">Use the email and password your store admin gave you.</p>
            </div>
            <div className="flex flex-col gap-4">
              {sessionExpired && !formError && <Alert tone="info">Your session has expired. Please sign in again.</Alert>}
              {formError && <Alert>{formError}</Alert>}
              <TextField
                label="Email"
                type="email"
                autoComplete="username"
                placeholder="you@yourstore.in"
                error={errors.email?.message}
                {...register('email')}
              />
              <TextField
                label="Password"
                type="password"
                autoComplete="current-password"
                aside="Forgot it? Ask an admin."
                error={errors.password?.message}
                {...register('password')}
              />
              <Button type="submit" className="mt-1 w-full" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </div>
          </form>
          <div className="grid grid-cols-3 gap-3 border-t border-slate-200 bg-slate-50 px-9 py-4">
            {[
              ['CASHIER', 'Till and own sales'],
              ['MANAGER', '+ buying and stock'],
              ['ADMIN', '+ store settings'],
            ].map(([role, text]) => (
              <div key={role} className="flex flex-col gap-1">
                <span className="font-mono text-xs">{role}</span>
                <span className="text-xs leading-snug text-slate-600">{text}</span>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="flex flex-wrap justify-between gap-3 border-t border-slate-200 px-8 py-[18px]">
        <span className="font-mono text-xs text-slate-400">© {new Date().getFullYear()} {STORE_NAME}</span>
        <span className="text-[13px] text-slate-600">Need access? Contact your store admin.</span>
      </footer>
    </div>
  )
}
