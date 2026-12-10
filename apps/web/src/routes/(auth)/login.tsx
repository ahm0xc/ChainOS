import {
  Link,
  createFileRoute,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { useTransition } from 'react'

import { AuthShell } from '~/components/auth/auth-shell'
import { Button } from '~/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { toast } from '~/components/ui/toast'
import { authClient } from '~/lib/auth/client'
import { getSession, getSocialProviders } from '~/lib/auth/functions'

export const Route = createFileRoute('/(auth)/login')({
  beforeLoad: async () => {
    const session = await getSession()
    if (session) throw redirect({ to: '/' })
  },
  loader: () => getSocialProviders(),
  component: Login,
})

function Login() {
  const { github } = Route.useLoaderData()
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  function signIn(formData: FormData) {
    startTransition(async () => {
      const { error } = await authClient.signIn.email({
        email: String(formData.get('email')),
        password: String(formData.get('password')),
      })
      if (error) {
        toast.add({
          type: 'error',
          title: 'Couldn’t sign you in',
          description: error.message,
        })
        return
      }
      await router.navigate({ to: '/' })
    })
  }

  return (
    <AuthShell
      github={github}
      title="Sign in to Chainos"
      description="Welcome back."
      footer={
        <>
          New here?{' '}
          <Link
            to="/signup"
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form action={signIn}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <Button type="submit" disabled={pending}>
            Sign in
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
