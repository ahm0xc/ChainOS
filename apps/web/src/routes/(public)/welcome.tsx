import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/(public)/welcome')({
  component: Home,
})

function Home() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-1 bg-surface-main p-8 text-center">
      <h1 className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
        Welcome to Chainos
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
      <Link
        to="/"
        className="mt-2 text-[13px]/5 font-medium text-brand-strong underline-offset-4 hover:underline"
      >
        Open the app
      </Link>
    </div>
  )
}
