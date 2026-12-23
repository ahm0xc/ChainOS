import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";

import { PlanCards } from "~/components/billing/plan-cards";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { continueWithFree } from "~/lib/billing/functions";

export const Route = createFileRoute("/(app)/paywall/")({
  beforeLoad: ({ context }) => {
    if (!context.billing.enabled || context.billing.chosen) throw redirect({ to: "/" });
  },
  head: () => ({ meta: [{ title: "Choose a plan · Chainos" }] }),
  component: Paywall,
});

function Paywall() {
  const router = useRouter();
  const { appSession } = Route.useRouteContext();

  async function chooseFree() {
    await continueWithFree();
    await appSession.refresh();
    await router.navigate({ to: "/" });
  }

  return (
    <div className="bg-surface-main flex min-h-svh flex-col items-center justify-center p-8">
      <div className="flex w-full max-w-[1040px] flex-col gap-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <ChainosLogo className="text-brand-mark size-8" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <h1 className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
              Choose a plan
            </h1>
            <p className="text-fg-muted text-[13px]/5 font-medium tracking-[-0.005em]">
              Start on Free or pick a paid plan. You can change it later in Settings.
            </p>
          </div>
        </div>
        <PlanCards onChooseFree={chooseFree} scaleRecommended />
      </div>
    </div>
  );
}
