import type { JsonValue } from './graph.ts'
import { assertPublicUrl } from './network-guard.ts'

export type HttpRequestInput = {
  method: string
  url: string
  headers: Record<string, string>
  body: string | null
  timeoutMs: number
  retries: number
  failOnErrorStatus: boolean
  maxResponseBytes: number
  allowPrivateNetwork: boolean
  signal?: AbortSignal
}

export type HttpResponseOutput = {
  status: number
  headers: Record<string, string>
  body: JsonValue
}

const maxRedirects = 5

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function readBody(response: Response, maxBytes: number) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error(
        `The response is larger than ${Math.round(maxBytes / 1024 / 1024)} MB and was not read.`,
      )
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

function parseBody(text: string, contentType: string): JsonValue {
  if (!contentType.includes('json')) return text
  try {
    return JSON.parse(text) as JsonValue
  } catch {
    return text
  }
}

async function sendOnce(input: HttpRequestInput, signal: AbortSignal): Promise<HttpResponseOutput> {
  let url = new URL(input.url)
  let method = input.method
  let body = input.body
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicUrl(url, input.allowPrivateNetwork)
    const response = await fetch(url, {
      method,
      headers: input.headers,
      body: method === 'GET' ? undefined : (body ?? undefined),
      redirect: 'manual',
      signal,
    })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      url = new URL(location, url)
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET'
        body = null
      }
      continue
    }
    const text = await readBody(response, input.maxResponseBytes)
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: parseBody(text, response.headers.get('content-type') ?? ''),
    }
  }
  throw new Error(`The request was redirected more than ${maxRedirects} times.`)
}

function describe(error: unknown, timeoutMs: number) {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') {
      return `The request took longer than ${Math.round(timeoutMs / 1000)} seconds.`
    }
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : ''
    return `${error.message}${cause}`
  }
  return String(error)
}

export async function sendHttpRequest(input: HttpRequestInput): Promise<HttpResponseOutput> {
  let attempt = 0
  for (;;) {
    const timeout = AbortSignal.timeout(input.timeoutMs)
    const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
    let failure: string
    let retryable = true
    try {
      const response = await sendOnce(input, signal)
      if (!input.failOnErrorStatus || response.status < 400) return response
      failure = `The request failed with status ${response.status}.`
      retryable = response.status >= 500 || response.status === 429
    } catch (error) {
      if (input.signal?.aborted) throw input.signal.reason
      failure = describe(error, input.timeoutMs)
      retryable = !failure.includes('blocked because') && !failure.startsWith('Only http')
    }
    if (!retryable || attempt >= input.retries) throw new Error(failure)
    await sleep(500 * 2 ** attempt, input.signal)
    attempt++
  }
}

export { sleep }
