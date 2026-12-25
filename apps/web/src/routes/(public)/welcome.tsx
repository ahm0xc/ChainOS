import { createFileRoute } from "@tanstack/react-router";

import { Link } from "~/components/app/link";

export const Route = createFileRoute("/(public)/welcome")({
  component: Home,
});

function Home() {
  return (
    <div className="bg-surface-main flex min-h-svh flex-col items-center justify-center gap-1 p-8 text-center">
      <h1 className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
        Welcome to Chainos
      </h1>
      <p className="text-fg-muted text-[13px]/5 font-medium tracking-[-0.005em]">
        The tokens and components live in the design system.
      </p>
      <Link
        to="/design-system"
        className="text-brand-strong mt-3 text-[13px]/5 font-medium underline-offset-4 hover:underline"
      >
        Open the design system
      </Link>
      <Link
        to="/"
        className="text-brand-strong mt-2 text-[13px]/5 font-medium underline-offset-4 hover:underline"
      >
        Open the app
      </Link>
    </div>
  );
}
