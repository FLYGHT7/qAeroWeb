import type { ErrorRequestHandler } from 'express'

export class HttpError extends Error {
  readonly status: number
  readonly details: object

  /** `details` se añade a la respuesta, para que la web sepa cómo continuar. */
  constructor(status: number, message: string, details: object = {}) {
    super(message)
    this.status = status
    this.details = details
  }
}

export const sendError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, ...error.details })
    return
  }
  // Errores de Express y del lector de JSON: rutas o cuerpos mal formados.
  const status = error instanceof Error && 'status' in error ? Number(error.status) : 500
  if (status === 413) {
    res.status(413).json({ error: 'El contenido supera el tamaño permitido. Los archivos pueden ocupar hasta 25 MB.' })
    return
  }
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: 'La solicitud no es válida.' })
    return
  }
  console.error(error)
  res.status(500).json({ error: 'No se pudo completar la operación.' })
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'La solicitud no es válida.')
  }
  return value as Record<string, unknown>
}

export function asUuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new HttpError(400, 'El identificador no es válido.')
  }
  return value
}

export function asName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 120 || /\p{Cc}/u.test(name)) {
    throw new HttpError(422, 'Escribe un nombre de hasta 120 caracteres en una sola línea.')
  }
  return name
}

export function normalizeEmail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return undefined
  return email
}
