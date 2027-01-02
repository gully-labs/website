import type { ApiRequest, ApiResponse } from './_types.ts'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface Enquiry {
  name?: string
  email?: string
  message?: string
  types?: string[]
  budget?: string
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = (req.body ?? {}) as Enquiry
  if (!body.email || !EMAIL_RE.test(body.email) || !Array.isArray(body.types) || body.types.length === 0) {
    return res.status(400).json({ ok: false, error: 'Invalid enquiry' })
  }

  // Nothing here stores a message: the site's own server does (server/server.mjs handleContact). Never answer "received" for one that is dropped.
  return res.status(503).json({ ok: false, error: 'This address does not take messages. Please write to team@gullylabs.xyz.' })
}
