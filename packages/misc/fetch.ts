/** The callable fetch contract, independent of runtime-specific static helpers. */
export type Fetch = (
  ...args: Parameters<typeof globalThis.fetch>
) => ReturnType<typeof globalThis.fetch>;
