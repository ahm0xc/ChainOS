import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { auth, socialProviders } from '~/lib/auth'

export const getSession = createServerFn({ method: 'GET' }).handler(() =>
  auth.api.getSession({ headers: getRequestHeaders() }),
)

export const getSocialProviders = createServerFn({ method: 'GET' }).handler(
  () => socialProviders,
)
