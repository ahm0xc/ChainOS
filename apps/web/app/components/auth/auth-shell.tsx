import { GithubLogoIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { LastUsedBadge } from "#app/components/auth/last-used-badge";
import { Button } from "#app/components/ui/button";
import { ChainosLogo } from "#app/components/ui/chainos-logo";
import { FieldSeparator } from "#app/components/ui/field";
import { Spinner } from "#app/components/ui/spinner";
import { authClient } from "#app/lib/auth/client";

function AuthShell({
  title,
  description,
  children,
  footer,
  github,
  lastMethod,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  github: boolean;
  lastMethod?: string | null;
}) {
  const [githubPending, setGithubPending] = useState(false);

  async function continueWithGithub() {
    setGithubPending(true);
    const { error } = await authClient.signIn.social({
      provider: "github",
      callbackURL: "/",
    });
    if (error) setGithubPending(false);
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
        {children}
        {github && (
          <>
            <FieldSeparator>or</FieldSeparator>
            <div className="relative">
              {lastMethod === "github" && <LastUsedBadge />}
              <Button
                variant="secondary"
                className="w-full"
                disabled={githubPending}
                onClick={continueWithGithub}
              >
                {githubPending ? (
                  <Spinner data-icon="inline-start" className="text-current" />
                ) : (
                  <GithubLogoIcon data-icon="inline-start" weight="fill" />
                )}
                Continue with GitHub
              </Button>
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
