import {
  Link,
  createFileRoute,
  redirect,
  useRouter,
} from '@tanstack/react-router'

import { Button } from '~/components/ui/button'
import { authClient } from '~/lib/auth/client'
import { getSession } from '~/lib/auth/functions'

export const Route = createFileRoute('/(app)/')({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: '/login' })
    return { user: session.user }
  },
  component: Home,
})

function Home() {
  const { user } = Route.useRouteContext()
  const router = useRouter()

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-1 bg-surface-main p-8 text-center">
      <h1 className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
        Welcome to Chainos, {user.name}
      </h1>
      <p className="text-[13px]/5 font-medium tracking-[-0.005em] text-fg-muted">
        The tokens and components live in the design system.
      </p>
      <Link
        to="/design-system"
        className="mt-3 text-[13px]/5 font-medium text-brand-strong underline-offset-4 hover:underline"
      >
        Open the design system
      </Link>
      <Button
        variant="ghost"
        size="sm"
        className="mt-2"
        onClick={async () => {
          await authClient.signOut()
          await router.navigate({ to: '/login' })
        }}
      >
        Sign out
      </Button>
    </div>
  )
}
