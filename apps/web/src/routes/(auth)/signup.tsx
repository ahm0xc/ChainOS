import {
  Link,
  createFileRoute,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { useTransition } from 'react'

import { AuthShell } from '~/components/auth/auth-shell'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { toast } from '~/components/ui/toast'
import { authClient } from '~/lib/auth/client'
import { getSession, getSocialProviders } from '~/lib/auth/functions'

export const Route = createFileRoute('/(auth)/signup')({
  beforeLoad: async () => {
    const session = await getSession()
    if (session) throw redirect({ to: '/' })
  },
  loader: () => getSocialProviders(),
  component: Signup,
})

function Signup() {
  const { github } = Route.useLoaderData()
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  function signUp(formData: FormData) {
    startTransition(async () => {
      const { error } = await authClient.signUp.email({
        name: String(formData.get('name')),
        email: String(formData.get('email')),
        password: String(formData.get('password')),
      })
      if (error) {
        toast.add({
          type: 'error',
          title: 'Couldn’t create your account',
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
      title="Create your Chainos account"
      description="It only takes a moment."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to="/login"
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form action={signUp}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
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
              autoComplete="new-password"
              minLength={8}
              required
            />
            <FieldDescription>At least 8 characters.</FieldDescription>
          </Field>
          <Button type="submit" disabled={pending}>
            Create account
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
