/** `p`, or a rejection once `ms` have passed: a file or an answer that never arrives must not read as "loading" for ever. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((done, fail) => {
    const t = setTimeout(() => fail(new Error('timed out')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        done(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        fail(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}
