import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

import { env } from '~/env'

const key = createHash('sha256')
  .update(`chainos-secrets:${env.ENCRYPTION_KEY ?? env.BETTER_AUTH_SECRET}`)
  .digest()

export function encryptSecret(value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted]
    .map((part) => part.toString('base64url'))
    .join('.')
}

export function decryptSecret(payload: string) {
  const [iv, tag, encrypted] = payload
    .split('.')
    .map((part) => Buffer.from(part, 'base64url'))
  if (!iv || !tag || !encrypted) throw new Error('Secret is not readable')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

export function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex')
}
