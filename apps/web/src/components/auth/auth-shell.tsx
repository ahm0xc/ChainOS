import { useState, useTransition } from "react";

import { AuthActionContext } from "~/components/auth/auth-form";
import { LastUsedBadge } from "~/components/auth/last-used-badge";
import { GithubIcon, GoogleIcon } from "~/components/ui/brand-icons";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { FieldSeparator } from "~/components/ui/field";
import { Spinner } from "~/components/ui/spinner";
import { authClient } from "~/lib/auth/client";

const socialButtons = [
  { provider: "github", label: "GitHub", Icon: GithubIcon },
  { provider: "google", label: "Google", Icon: GoogleIcon },
] as const;

type SocialProvider = (typeof socialButtons)[number]["provider"];

function AuthShell({
  title,
  description,
  children,
  footer,
  providers,
  lastMethod,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  providers: Record<SocialProvider, boolean>;
  lastMethod?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [pendingProvider, setPendingProvider] = useState<SocialProvider | null>(null);
  const busy = pending || pendingProvider !== null;
  const enabled = socialButtons.filter(({ provider }) => providers[provider]);

  async function continueWith(provider: SocialProvider) {
    setPendingProvider(provider);
    const { error } = await authClient.signIn.social({ provider, callbackURL: "/" });
    if (error) setPendingProvider(null);
  }

  return (
    <div className="bg-surface-main flex min-h-svh flex-col items-center justify-center p-8">
      <div className="flex w-full max-w-[320px] flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <ChainosLogo className="text-brand-mark size-8" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <h1 className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
              {title}
            </h1>
            <p className="text-fg-muted text-[13px]/5 font-medium tracking-[-0.005em]">
              {description}
            </p>
          </div>
        </div>
        <AuthActionContext value={{ pending, busy, startTransition }}>{children}</AuthActionContext>
        {enabled.length > 0 && (
          <>
            <FieldSeparator>or</FieldSeparator>
            <div className="flex flex-col gap-2">
              {enabled.map(({ provider, label, Icon }) => (
                <div key={provider} className="relative">
                  {lastMethod === provider && <LastUsedBadge />}
                  <Button
                    variant="secondary"
                    className="w-full"
                    disabled={busy}
                    onClick={() => continueWith(provider)}
                  >
                    {pendingProvider === provider ? (
                      <Spinner data-icon="inline-start" className="text-current" />
                    ) : (
                      <Icon data-icon="inline-start" />
                    )}
                    Continue with {label}
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="text-fg-muted text-center text-[13px]/5 font-medium tracking-[-0.005em]">
          {footer}
        </p>
      </div>
    </div>
  );
}

export { AuthShell };
