import { cn } from 'cn'
import type { ComponentProps, ReactNode } from 'react'

import { SidebarTrigger } from '~/components/ui/sidebar'

export function PageHeader({
  title,
  parent,
  children,
  className,
}: {
  title: string
  parent?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        'mx-auto flex w-full max-w-[1120px] shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 px-5 pt-5',
        className,
      )}
    >
      <SidebarTrigger className="-ml-1.5 md:hidden" />
      {parent && (
        <>
          <span className="truncate text-[13px]/5 text-fg-tertiary [&>a]:transition-colors [&>a]:duration-150 [&>a]:hover:text-fg-primary">
            {parent}
          </span>
          <span className="text-[13px]/5 text-fg-faint">/</span>
        </>
      )}
      <h1
        className={cn(
          'min-w-0 grow truncate font-medium text-fg-primary',
          parent
            ? 'text-[13px]/5 tracking-[-0.01em]'
            : 'text-[20px]/6 tracking-[-0.015em]',
        )}
      >
        {title}
      </h1>
      {children}
    </header>
  )
}

export function PageBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-[1120px] min-w-0 flex-col gap-4 p-5',
        className,
      )}
      {...props}
    />
  )
}
