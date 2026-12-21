import type * as Core from '@dck/core'
import { describe, expectTypeOf, it } from 'vitest'
import type * as Api from './index.ts'

// The implementation as the daemon sees it once the host owns the signal and maps a failure to its code
type AsSource<T> = {
  [K in keyof T]: T[K] extends (...args: [...infer A, AbortSignal]) => Promise<infer R>
    ? (
        ...args: A
      ) => Promise<
        [R] extends [Api.Result<infer V, Api.Failure>] ? Core.Result<V, Core.ErrorBody> : never
      >
    : never
}

// These checks run when the package is type checked; the test runner only reports them
describe('the extension API', () => {
  it('should differ from the connector port only in the failure type and the signal when compared', () => {
    expectTypeOf<AsSource<Api.ConnectorImplementation>>().toEqualTypeOf<Core.ConnectorSource>()
  })

  it("should hand the extension the port's account and take back its user when compared", () => {
    expectTypeOf<Api.Account>().toEqualTypeOf<Core.ConnectorAccount>()
    expectTypeOf<Api.User>().toEqualTypeOf<Core.ConnectorUser>()
  })

  it("should give the product's own view items when compared with the core", () => {
    expectTypeOf<Api.ViewItem>().toEqualTypeOf<Core.ViewItem>()
  })

  it("should give the HTTP port's request and response when compared with the core", () => {
    expectTypeOf<Api.HttpRequest>().toEqualTypeOf<Core.HttpRequest>()
    expectTypeOf<Api.HttpResponse>().toEqualTypeOf<Core.HttpResponse>()
  })

  it("should name the protocol's failure kinds when compared with the core", () => {
    expectTypeOf<Api.FailureKind>().toEqualTypeOf<Core.FailureKind>()
  })

  it("should keep the product's result shape when compared with the core", () => {
    expectTypeOf<Api.Result<number, Api.Failure>>().toEqualTypeOf<
      Core.Result<number, Api.Failure>
    >()
  })
})
