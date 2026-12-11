import { GithubLogoIcon } from '@phosphor-icons/react'

import { LastUsedBadge } from '~/components/auth/last-used-badge'
import { Button } from '~/components/ui/button'
import { ChainosLogo } from '~/components/ui/chainos-logo'
import { FieldSeparator } from '~/components/ui/field'
import { authClient } from '~/lib/auth/client'

function AuthShell({
  title,
  description,
  children,
  footer,
  github,
  lastMethod,
}: {
  title: string
  description: string
  children: React.ReactNode
  footer: React.ReactNode
  github: boolean
  lastMethod?: string | null
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-surface-main p-8">
      <div className="flex w-full max-w-[320px] flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <ChainosLogo
            className="size-8 text-brand-mark"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1">
            <h1 className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
              {title}
            </h1>
            <p className="text-[13px]/5 font-medium tracking-[-0.005em] text-fg-muted">
              {description}
            </p>
          </div>
        </div>
        {children}
        {github && (
          <>
            <FieldSeparator>or</FieldSeparator>
            <div className="relative">
              {lastMethod === 'github' && <LastUsedBadge />}
              <Button
                variant="secondary"
                className="w-full"
                onClick={() =>
                  authClient.signIn.social({
                    provider: 'github',
                    callbackURL: '/',
                  })
                }
              >
                <GithubLogoIcon data-icon="inline-start" weight="fill" />
                Continue with GitHub
              </Button>
            </div>
          </>
        )}
        <p className="text-center text-[13px]/5 font-medium tracking-[-0.005em] text-fg-muted">
          {footer}
        </p>
      </div>
    </div>
  )
}

export { AuthShell }
