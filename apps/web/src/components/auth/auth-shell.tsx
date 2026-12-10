import { GithubLogoIcon } from '@phosphor-icons/react'

import { Button } from '~/components/ui/button'
import { FieldSeparator } from '~/components/ui/field'
import { authClient } from '~/lib/auth/client'

function AuthShell({
  title,
  description,
  children,
  footer,
  github,
}: {
  title: string
  description: string
  children: React.ReactNode
  footer: React.ReactNode
  github: boolean
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-surface-main p-8">
      <div className="flex w-full max-w-[320px] flex-col gap-5">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
            {title}
          </h1>
          <p className="text-[13px]/5 font-medium tracking-[-0.005em] text-fg-muted">
            {description}
          </p>
        </div>
        {github && (
          <>
            <Button
              variant="secondary"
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
            <FieldSeparator>or</FieldSeparator>
          </>
        )}
        {children}
        <p className="text-center text-[13px]/5 font-medium tracking-[-0.005em] text-fg-muted">
          {footer}
        </p>
      </div>
    </div>
  )
}

export { AuthShell }
