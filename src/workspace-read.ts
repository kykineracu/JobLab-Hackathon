const freshFor = 5_000
const visibleFor = 45_000

export function createWorkspaceRead<T>(fetch: () => Promise<T>) {
  let value: { data: T; receivedAt: number } | undefined
  let pending: Promise<T> | undefined

  return {
    peek() {
      return value && Date.now() - value.receivedAt < visibleFor ? value.data : undefined
    },
    read(): Promise<T> {
      if (pending) return pending
      if (value && Date.now() - value.receivedAt < freshFor) return Promise.resolve(value.data)
      const request = fetch().then((data) => {
        if (pending === request) value = { data, receivedAt: Date.now() }
        return data
      }).finally(() => {
        if (pending === request) pending = undefined
      })
      pending = request
      return request
    },
    invalidate() {
      value = undefined
      pending = undefined
    },
  }
}
