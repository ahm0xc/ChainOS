import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState, useTransition } from "react";

import { notifyError } from "~/components/app/notify";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { Spinner } from "~/components/ui/spinner";
import { confirmCheckout, continueWithFree } from "~/lib/billing/functions";

const maxAttempts = 5;
const retryDelayMs = 2000;

export const Route = createFileRoute("/(app)/paywall/success")({
  beforeLoad: ({ context }) => {
    if (!context.billing.enabled) throw redirect({ to: "/" });
  },
  head: () => ({ meta: [{ title: "Finishing your subscription · Chainos" }] }),
  component: CheckoutSuccess,
});

function CheckoutSuccess() {
  const router = useRouter();
  const { appSession } = Route.useRouteContext();
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check(attempt: number) {
      try {
        const state = await confirmCheckout();
        if (cancelled) return;
        if (!state.enabled || state.plan !== "free") {
          await appSession.refresh();
          await router.navigate({ to: "/", replace: true });
          return;
        }
      } catch {
        if (cancelled) return;
      }
      if (attempt + 1 >= maxAttempts) {
        setWaitedTooLong(true);
        return;
      }
      timer = setTimeout(() => void check(attempt + 1), retryDelayMs);
    }

    void check(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [appSession, router]);

  function continueToDashboard() {
    startTransition(async () => {
      try {
        await continueWithFree();
        await appSession.refresh();
        await router.navigate({ to: "/", replace: true });
      } catch (error) {
        notifyError("Couldn’t open the dashboard", error);
      }
    });
  }

  return (
    <div className="bg-surface-main flex min-h-svh flex-col items-center justify-center p-8">
      <div className="flex w-full max-w-[320px] flex-col items-center gap-5 text-center">
        <ChainosLogo className="text-brand-mark size-8" aria-hidden="true" />
        <div className="flex flex-col items-center gap-1">
          <h1 className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
            Finishing your subscription
          </h1>
          <p className="text-fg-muted text-[13px]/5 font-medium tracking-[-0.005em]">
            {waitedTooLong
              ? "Polar is still confirming your payment. Your plan will update shortly, and you can start working in the meantime."
              : "Confirming your payment with Polar. This takes a few seconds."}
          </p>
        </div>
        {waitedTooLong ? (
          <Button className="w-full" disabled={pending} onClick={continueToDashboard}>
            {pending && <Spinner data-icon="inline-start" className="text-current" />}
            Continue to the dashboard
          </Button>
        ) : (
          <Spinner />
        )}
      </div>
    </div>
  );
}
