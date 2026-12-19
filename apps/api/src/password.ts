import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
const dummySalt = Buffer.from('43608c9fd6b9df54ee4a8616d93e7d28', 'hex')
const keyBytes = 32
// OWASP's 32 MiB scrypt profile keeps memory bounded on the VPS.
const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const hashPattern = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/

export function acceptablePassword(input: unknown): input is string {
  return typeof input === 'string' && input.length >= 12 && Buffer.byteLength(input, 'utf8') <= 512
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
