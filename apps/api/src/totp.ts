import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import type pg from 'pg'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const stepSeconds = 30

export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('')
  return (bits.match(/.{1,5}/g) ?? []).map((group) => alphabet[Number.parseInt(group.padEnd(5, '0'), 2)]).join('')
}

export const newSecret = () => randomBytes(20)

/** Código de seis dígitos de RFC 6238, con los valores que usan todas las apps: SHA-1 y 30 segundos. */
export function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', secret).update(counter).digest()
  const number = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff
  return String(number % 1_000_000).padStart(6, '0')
}

export const currentStep = () => Math.floor(Date.now() / 1000 / stepSeconds)

/** Intervalo al que corresponde el código. Acepta el anterior y el siguiente, por si el reloj del teléfono va algo desviado. */
export function matchingStep(secret: Buffer, code: string): number | undefined {
  const now = currentStep()
  return [now, now - 1, now + 1].find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)))
}

export interface Vault {
  seal(userId: string, secret: Buffer): string
  open(userId: string, sealed: string): Buffer
  hashCode(userId: string, code: string): string
}

/** Cifra los secretos con una clave que no está en la base: una copia de la base no basta para generar códigos. */
export function createVault(key: Buffer): Vault {
  const derive = (use: string) => Buffer.from(hkdfSync('sha256', key, '', use, 32))
  const sealing = derive('totp-secret')
  const hashing = derive('recovery-code')
  return {
    seal(userId, secret) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', sealing, iv).setAAD(Buffer.from(userId))
      return Buffer.concat([iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString('base64')
    },
    open(userId, sealed) {
      const bytes = Buffer.from(sealed, 'base64')
      const decipher = createDecipheriv('aes-256-gcm', sealing, bytes.subarray(0, 12), { authTagLength: 16 })
        .setAAD(Buffer.from(userId)).setAuthTag(bytes.subarray(-16))
      return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()])
    },
    hashCode: (userId, code) => createHmac('sha256', hashing).update(`${userId}:${code}`).digest('hex'),
  }
}

/** Diez códigos de un solo uso para entrar sin el teléfono. */
export const newRecoveryCodes = () => Array.from({ length: 10 }, () => {
  const code = base32(randomBytes(10)).slice(0, 10).toLowerCase()
  return `${code.slice(0, 5)}-${code.slice(5)}`
})

export const plainCode = (input: unknown) => typeof input === 'string' ? input.slice(0, 40).toLowerCase().replace(/[\s-]/g, '') : ''

/** Comprueba un código de la app o de recuperación y lo gasta. */
export async function spendCode(db: pg.Pool | pg.PoolClient, vault: Vault, userId: string, input: unknown): Promise<boolean> {
  const code = plainCode(input)
  if (/^\d{6}$/.test(code)) {
    const { rows: [user] } = await db.query<{ totp_secret: string | null }>('SELECT totp_secret FROM users WHERE id = $1', [userId])
    const step = user?.totp_secret ? matchingStep(vault.open(userId, user.totp_secret), code) : undefined
    if (step === undefined) return false
    const { rowCount } = await db.query(
      `UPDATE users SET totp_last_step = $2
       WHERE id = $1 AND totp_secret = $3 AND (totp_last_step IS NULL OR totp_last_step < $2)`,
      [userId, step, user.totp_secret],
    )
    return rowCount === 1
  }
  if (!/^[a-z2-7]{10}$/.test(code)) return false
  const { rowCount } = await db.query('DELETE FROM recovery_codes WHERE user_id = $1 AND code_hash = $2', [userId, vault.hashCode(userId, code)])
  return rowCount === 1
}

/** Deja la cuenta sin verificación en dos pasos. Si su rol la exige, tendrá que configurarla al entrar. */
export async function clearTwoFactor(db: pg.PoolClient, userId: string) {
  await db.query('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = NULL WHERE id = $1', [userId])
  await db.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId])
}
