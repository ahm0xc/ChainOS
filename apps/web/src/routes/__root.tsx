import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'

import globalsCss from '../globals.css?url'
import { TooltipProvider } from '~/components/ui/tooltip'
import { Toaster } from '~/components/ui/toast'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Chainos',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: globalsCss,
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        <Toaster>
          <TooltipProvider>{children}</TooltipProvider>
        </Toaster>
        <Scripts />
      </body>
    </html>
  )
}
