// The request and response these handlers get: Node's own, plus the three helpers they use. Written out here so the repo does not
// need the whole @vercel/node package (and the build tools it installs) for two types. A file that starts with _ is not a route.
import type { IncomingMessage, ServerResponse } from 'node:http'

export type ApiRequest = IncomingMessage & { body?: unknown }

export type ApiResponse = ServerResponse & {
  status(code: number): ApiResponse
  json(body: unknown): ApiResponse
}
