import { once } from 'node:events'
import { createServer, request as httpRequest } from 'node:http'

import {
  captureWithFingerprint,
  initObservabilityIfConfigured,
  type ObservabilityHandle,
} from '@fohte/service-kit/observability'
import { afterEach, describe, expect, it } from 'vitest'

const servers: ReturnType<typeof createServer>[] = []
let observabilityHandle: ObservabilityHandle | undefined

afterEach(async () => {
  if (observabilityHandle !== undefined) {
    await observabilityHandle.shutdown()
    observabilityHandle = undefined
  }

  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error)
              return
            }

            resolve()
          })
        }),
    ),
  )
})

describe('Sentry breadcrumbs', () => {
  it('omits outbound request URLs from captured events', async () => {
    let capturedEvent: { breadcrumbs?: unknown[] } | undefined
    const handle = initObservabilityIfConfigured(
      {
        SENTRY_DSN: 'https://test@example.invalid/1',
        SENTRY_ENVIRONMENT: 'test',
      },
      {
        registerSignalHandlers: false,
        sentryOptions: {
          maxBreadcrumbs: 0,
          beforeSend: (event) => {
            capturedEvent = event
            return null
          },
        },
      },
    )
    if (handle === undefined)
      throw new Error('Sentry test client was not initialized')
    observabilityHandle = handle

    const destinationRequests: string[] = []
    const destinationServer = createServer((request, response) => {
      destinationRequests.push(request.url ?? '')
      response.writeHead(200)
      response.end('ok')
    })
    servers.push(destinationServer)
    destinationServer.listen(0, '127.0.0.1')
    await once(destinationServer, 'listening')

    const address = destinationServer.address()
    if (address === null || typeof address === 'string') {
      throw new Error('Test destination did not bind to a TCP port')
    }

    const requestPath = '/articles/example?source=synthetic'
    await new Promise<void>((resolve, reject) => {
      const request = httpRequest(
        {
          hostname: '127.0.0.1',
          port: address.port,
          path: requestPath,
          method: 'GET',
        },
        (response) => {
          response.resume()
          response.once('end', resolve)
        },
      )
      request.once('error', reject)
      request.end()
    })

    captureWithFingerprint(new Error('Synthetic article failure.'), 'test')
    await handle.shutdown()
    observabilityHandle = undefined

    const actual = () => ({
      captured: capturedEvent !== undefined,
      breadcrumbs: capturedEvent?.breadcrumbs ?? [],
      requestUrlIncluded: JSON.stringify(capturedEvent ?? {}).includes(
        requestPath,
      ),
      destinationRequests,
    })
    const expected = {
      captured: true,
      breadcrumbs: [],
      requestUrlIncluded: false,
      destinationRequests: [requestPath],
    }

    expect(actual()).toEqual(expected)
  })
})
