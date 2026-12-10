import { createFileRoute, useRouter } from '@tanstack/react-router'

import { Button } from '~/components/ui/button'
import { authClient } from '~/lib/auth/client'

export const Route = createFileRoute('/(app)/app')({
  component: App,
})

function App() {
  const { user } = Route.useRouteContext()
  const router = useRouter()

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-1 bg-surface-main p-8 text-center">
      <h1 className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
        Welcome to Chainos, {user.name}
      </h1>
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
