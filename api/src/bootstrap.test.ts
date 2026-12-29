import { describe, expect, it, vi } from 'vitest'

const { initObservabilityIfConfiguredMock } = vi.hoisted(() => ({
  initObservabilityIfConfiguredMock:
    vi.fn<
      typeof import('@fohte/service-kit/observability').initObservabilityIfConfigured
    >(),
}))

vi.mock('@fohte/service-kit/observability', () => ({
  initObservabilityIfConfigured: initObservabilityIfConfiguredMock,
}))

describe('bootstrap', () => {
  it('disables Sentry breadcrumbs during initialization', async () => {
    await import('#bootstrap')

    const actual = initObservabilityIfConfiguredMock.mock.calls.map(
      ([env, options]) => ({ isProcessEnv: env === process.env, options }),
    )
    const expected = [
      {
        isProcessEnv: true,
        options: { sentryOptions: { maxBreadcrumbs: 0 } },
      },
    ]

    expect(actual).toEqual(expected)
  })
})
