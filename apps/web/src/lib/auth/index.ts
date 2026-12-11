import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { betterAuth } from 'better-auth/minimal'
import { lastLoginMethod } from 'better-auth/plugins'
import { tanstackStartCookies } from 'better-auth/tanstack-start'

import { env } from '~/env'
import { db } from '~/lib/db'
import * as schema from '~/lib/db/auth-schema'
import { ensureDefaultProject } from '~/lib/projects/default-project'

const github =
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
      }
    : undefined

export const socialProviders = { github: Boolean(github) }

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  emailAndPassword: { enabled: true },
  socialProviders: github ? { github } : {},
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await ensureDefaultProject(user.id)
        },
      },
    },
  },
  plugins: [lastLoginMethod({ storeInDatabase: true }), tanstackStartCookies()],
})
