import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { HttpError } from './http.ts'

const dummySalt = Buffer.from('43608c9fd6b9df54ee4a8616d93e7d28', 'hex')
const keyBytes = 32
// OWASP's 32 MiB scrypt profile keeps memory bounded on the VPS.
const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const hashPattern = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/

export function acceptablePassword(input: unknown): input is string {
  return typeof input === 'string' && input.length >= 12 && Buffer.byteLength(input, 'utf8') <= 512
}

const predictable = new Set([
  'password', 'passw', 'contrasena', 'clave', 'qwertyuiop', 'qwerty', 'asdfghjkl', 'abcdefghijkl', 'admin', 'administrador',
  'administrator', 'bienvenido', 'welcome', 'iloveyou', 'letmein', 'honduras', 'tegucigalpa', 'flight', 'fligh', 'flyght', 'visor', 'visorweb',
])
const letters = (text: string) => text.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '')

/** Comprueba una contraseña nueva. Los inicios de sesión no pasan por aquí. */
export function asNewPassword(input: unknown, owner: { email: string; name: string }): string {
  if (!acceptablePassword(input)) throw new HttpError(422, 'Usa una contraseña de al menos 12 caracteres.')
  const words = letters(input)
  const own = [owner.email, owner.email.split('@')[0], owner.name].map(letters)
  if (new Set(input).size < 5 || /^[\d\s\W]*$/.test(input) || predictable.has(words) || (words && own.includes(words))) {
    throw new HttpError(422, 'Esa contraseña es fácil de adivinar. Usa varias palabras, que no sean solo el nombre o el correo.')
  }
  return input
}

function keyFor(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyBytes, parameters, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function passwordHash(password: string): Promise<string> {
  const salt = randomBytes(16)
  const digest = await keyFor(password, salt)
  return `scrypt-v1$${salt.toString('hex')}$${digest.toString('hex')}`
}

export async function matchesPassword(password: string, saved?: string): Promise<boolean> {
  const match = saved?.match(hashPattern)
  const salt = match ? Buffer.from(match[1], 'hex') : dummySalt
  const expected = match ? Buffer.from(match[2], 'hex') : Buffer.alloc(keyBytes)
  const digest = await keyFor(password, salt)
  return timingSafeEqual(digest, expected) && Boolean(match)
}
