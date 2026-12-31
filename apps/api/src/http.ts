import type { ErrorRequestHandler } from 'express'
import { basemaps } from '../../../shared/viewer.ts'
import type { BasemapName } from '../../../shared/viewer.ts'
import { languageOf, translate } from './messages.ts'
import type { Message, MessageKey } from './messages.ts'

export class HttpError extends Error {
  readonly status: number
  readonly text: Message
  readonly details: object

  /** `details` is added to the response, so that the web app knows how to continue. */
  constructor(status: number, text: MessageKey | Message, details: object = {}) {
    const message = typeof text === 'string' ? { key: text } : text
    super(translate(message, 'en'))
    this.text = message
    this.status = status
    this.details = details
  }
}

export const sendError: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }
  const send = (status: number, text: Message, details = {}) => {
    res.status(status).json({ error: translate(text, languageOf(req)), ...details })
  }
  if (error instanceof HttpError) {
    send(error.status, error.text, error.details)
    return
  }
  // Errors from Express and the JSON parser: malformed paths or bodies.
  const status = error instanceof Error && 'status' in error ? Number(error.status) : 500
  if (status === 413) {
    send(413, { key: 'The content is too large. Files can be up to 25 MB.' })
    return
  }
  if (status >= 400 && status < 500) {
    send(status, { key: 'The request is not valid.' })
    return
  }
  console.error(error)
  send(500, { key: 'The operation could not be completed.' })
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'The request is not valid.')
  }
  return value as Record<string, unknown>
}

export function asUuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new HttpError(400, 'The identifier is not valid.')
  }
  return value
}

export function asColor(value: unknown): string {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new HttpError(422, 'The color is not valid.')
  return value.toLowerCase()
}

export function asBasemap(value: unknown): BasemapName {
  const basemap = basemaps.find((name) => name === value)
  if (!basemap) throw new HttpError(422, 'Choose a valid basemap.')
  return basemap
}

export function asName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 120 || /\p{Cc}/u.test(name)) {
    throw new HttpError(422, 'Enter a name of up to 120 characters on a single line.')
  }
  return name
}

export function normalizeEmail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return undefined
  return email
}
