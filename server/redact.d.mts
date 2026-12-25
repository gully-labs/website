export function redact(input: unknown, opts?: { maxLen?: number; ips?: boolean }): { text: string; count: number }
export function scrubForModel(input: unknown): { text: string; count: number; blocked: boolean }
export function redactEntry<T extends object>(entry: T, fields?: string[]): T
