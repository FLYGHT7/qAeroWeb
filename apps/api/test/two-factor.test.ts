import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { passwordHash } from '../src/password.ts'
import { base32, clearTwoFactor, codeAt, createVault, currentStep } from '../src/totp.ts'
import { freshDatabase, password, secretKey, startApi } from './support.ts'
import type { Client } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>

before(async () => {
  pool = await freshDatabase()
  api = await startApi(pool)
})
beforeEach(async () => {
  await pool.query('TRUNCATE users, projects, login_limits CASCADE')
})
after(async () => {
  await api?.close()
  await pool?.end()
})

const fromBase32 = (text: string) => {
  const bits = [...text].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('')
  return Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2)))
}
const forget = () => pool.query('UPDATE users SET totp_last_step = NULL')
const login = (send: Client, email: string) => send('POST', '/api/auth/login', { email, password })
const sendCode = (send: Client, code: unknown) => send('POST', '/api/auth/code', { code })

/** A new account, without two-step verification, that has just typed its password. */
async function newcomer(role: string, email = 'new@visor.test') {
  const { rows: [{ id }] } = await pool.query('INSERT INTO users (email, name, password_hash, role) VALUES ($1, $1, $2, $3) RETURNING id',
    [email, await passwordHash(password), role])
  const send = api.client()
  return { id, email, send, user: (await login(send, email)).body.user }
}

async function enroll(send: Client, body: object = {}) {
  const { body: setup } = await send('POST', '/api/auth/two-factor/setup', body)
  const secret = fromBase32(setup.secret)
  const reply = await send('POST', '/api/auth/two-factor/enable', { code: codeAt(secret, currentStep()) })
  assert.equal(reply.status, 200)
  return { secret, setup, codes: reply.body.recoveryCodes as string[] }
}

test('codes match the RFC 6238 vectors', () => {
  const secret = Buffer.from('12345678901234567890')
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) {
    assert.equal(codeAt(secret, Math.floor(seconds / 30)), code)
  }
  assert.equal(base32(Buffer.from('foobar')), 'MZXW6YTBOI')
})

test('Admin and WebEditor must set it up before seeing anything', async () => {
  for (const role of ['admin', 'web_editor']) {
    const { send, user } = await newcomer(role, `${role}@visor.test`)
    assert.equal(user.pending, 'setup')
    for (const path of ['/api/projects', '/api/users']) assert.equal((await send('GET', path)).status, 403)
    assert.equal((await send('POST', '/api/auth/two-factor/enable', { code: '123456' })).status, 409)
    const { setup, codes } = await enroll(send)
    assert.match(setup.uri, /^otpauth:\/\/totp\/FLYGHT7%20Viewer:[a-z_]+%40visor\.test\?secret=[A-Z2-7]{32}&issuer=FLYGHT7%20Viewer$/)
    assert.equal(new Set(codes).size, 10)
    assert.equal((await send('GET', '/api/projects')).status, 200)
    assert.deepEqual((await send('GET', '/api/auth/two-factor')).body, { enabled: true, required: true, recoveryCodes: 10 })
    assert.equal((await send('POST', '/api/auth/two-factor/disable', { password })).status, 403)
  }
})

test('the password alone opens nothing', async () => {
  const { send: first, email } = await newcomer('admin')
  const { secret } = await enroll(first)
  const send = api.client()
  const reply = await login(send, email)
  assert.equal(reply.body.user.pending, 'code')
  assert.match(reply.headers.get('set-cookie')!, /Max-Age=600;/)
  const attempts: [string, string, object?][] = [
    ['GET', '/api/projects'], ['GET', '/api/users'], ['GET', '/api/auth/two-factor'],
    ['POST', '/api/auth/two-factor/setup', { password }], ['POST', '/api/auth/two-factor/enable', { code: '123456' }],
    ['POST', '/api/auth/two-factor/disable', { password }],
    ['POST', '/api/auth/password', { current: password, password: 'another very long passphrase' }],
  ]
  for (const [method, path, body] of attempts) assert.equal((await send(method, path, body)).status, 403, path)
  for (const bad of [undefined, null, 5, {}, [], '', '12345', '000000 OR 1=1', "' OR '1'='1", 'x'.repeat(5000)]) {
    await pool.query('TRUNCATE login_limits')
    assert.equal((await sendCode(send, bad)).status, 422, JSON.stringify(bad))
  }
  // The code changes the session: the provisional cookie stops working.
  await forget()
  const old = (await pool.query('SELECT token_hash FROM sessions WHERE NOT two_factor')).rows
  assert.equal((await sendCode(send, codeAt(secret, currentStep()))).body.user.pending, null)
  assert.equal((await send('GET', '/api/users')).status, 200)
  assert.equal((await pool.query('SELECT 1 FROM sessions WHERE token_hash = $1', [old[0].token_hash])).rowCount, 0)
  assert.equal((await sendCode(send, '123456')).status, 409)
  assert.equal((await sendCode(api.client(), '123456')).status, 401)
})

test('a code works once, even if sent twice at the same time', async () => {
  const { send: first, email } = await newcomer('web_editor')
  const { secret } = await enroll(first)
  const [a, b] = [api.client(), api.client()]
  for (const send of [a, b]) await login(send, email)
  // The one used during setup no longer works.
  assert.equal((await sendCode(a, codeAt(secret, currentStep() - 1))).status, 422)
  await forget()
  const code = codeAt(secret, currentStep())
  const replies = await Promise.all([a, b].map((send) => sendCode(send, code)))
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 422])
  // Nor outside the margin of one interval.
  await forget()
  const late = api.client()
  await login(late, email)
  assert.equal((await sendCode(late, codeAt(secret, currentStep() - 3))).status, 422)
})

test('recovery codes work once and only for their owner', async () => {
  const one = await newcomer('web_editor', 'uno@visor.test')
  const two = await newcomer('web_editor', 'second@visor.test')
  const { codes } = await enroll(one.send)
  await enroll(two.send)
  const thief = api.client()
  await login(thief, two.email)
  assert.equal((await sendCode(thief, codes[0])).status, 422)
  const send = api.client()
  await login(send, one.email)
  assert.equal((await sendCode(send, ` ${codes[0].toUpperCase().replace('-', ' ')} `)).status, 200)
  assert.equal((await send('GET', '/api/auth/two-factor')).body.recoveryCodes, 9)
  const again = api.client()
  await login(again, one.email)
  assert.equal((await sendCode(again, codes[0])).status, 422)
})

test('guessing codes is limited across sessions and days', async () => {
  const { send: first, email } = await newcomer('admin')
  const { secret } = await enroll(first)
  const guess = async () => {
    const send = api.client()
    await login(send, email)
    return sendCode(send, '000000')
  }
  const statuses = []
  for (let i = 0; i < 9; i++) statuses.push((await guess()).status)
  assert.deepEqual(statuses, [...Array(8).fill(422), 429])
  // After ten minutes, the daily limit still counts.
  await pool.query("DELETE FROM login_limits WHERE expires_at < now() + interval '1 hour'")
  await pool.query('UPDATE login_limits SET attempts = 50')
  const blocked = await guess()
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 80_000)
  await pool.query('TRUNCATE login_limits')
  await forget()
  const owner = api.client()
  await login(owner, email)
  assert.equal((await sendCode(owner, codeAt(secret, currentStep()))).status, 200)
  // Only the password counters remain, by address and by account.
  assert.equal((await pool.query('SELECT 1 FROM login_limits')).rowCount, 2)
})

test('a copy of the database does not reveal secrets or codes', async () => {
  const { send, id } = await newcomer('admin')
  const { secret, codes } = await enroll(send)
  const { rows: [user] } = await pool.query('SELECT totp_secret FROM users WHERE id = $1', [id])
  const raw = Buffer.from(user.totp_secret, 'base64')
  assert.ok(!raw.includes(secret) && !user.totp_secret.includes(base32(secret)))
  const { rows } = await pool.query('SELECT code_hash FROM recovery_codes')
  assert.ok(rows.every(({ code_hash }) => /^[a-f0-9]{64}$/.test(code_hash) && !codes.includes(code_hash)))
  const vault = createVault(secretKey)
  assert.deepEqual(vault.open(id, user.totp_secret), secret)
  // Not with another key, nor by moving the secret to another account, nor by altering it.
  assert.throws(() => createVault(Buffer.alloc(32, 8)).open(id, user.totp_secret))
  assert.throws(() => vault.open('00000000-0000-4000-8000-000000000000', user.totp_secret))
  raw[15] ^= 1
  assert.throws(() => vault.open(id, raw.toString('base64')))
})

test('a Viewer turns it on and off with the password', async () => {
  const { send, email, user } = await newcomer('viewer')
  assert.equal(user.pending, null)
  const other = api.client()
  await login(other, email)
  assert.equal((await send('POST', '/api/auth/two-factor/setup', {})).status, 422)
  await enroll(send, { password })
  assert.equal((await send('GET', '/api/projects')).status, 200)
  assert.equal((await other('GET', '/api/auth/two-factor')).status, 401)
  assert.equal((await login(other, email)).body.user.pending, 'code')
  assert.equal((await send('POST', '/api/auth/two-factor/disable', { password: 'completely wrong one' })).status, 422)
  assert.equal((await send('POST', '/api/auth/two-factor/disable', { password })).status, 204)
  assert.equal((await login(other, email)).body.user.pending, null)
})

test('an Admin can require verification for a Viewer without changing their role', async () => {
  const admin = await api.account('admin', 'admin@visor.test')
  const viewer = await api.account('viewer', 'viewer@visor.test')
  const path = `/api/users/${viewer.id}`
  const required = await admin.send('PATCH', path, { requireTwoFactor: true })
  assert.equal(required.status, 200)
  assert.equal(required.body.role, 'viewer')
  assert.equal(required.body.requireTwoFactor, true)
  assert.equal((await viewer.send('GET', '/api/auth/session')).body.user, null)
  assert.equal((await login(viewer.send, viewer.email)).body.user.pending, 'setup')
  assert.equal((await viewer.send('GET', '/api/users/overview')).status, 403)
  await enroll(viewer.send)
  assert.deepEqual((await viewer.send('GET', '/api/auth/two-factor')).body, { enabled: true, required: true, recoveryCodes: 10 })
  assert.equal((await viewer.send('POST', '/api/auth/two-factor/disable', { password })).status, 403)
  assert.equal((await admin.send('PATCH', path, { requireTwoFactor: false })).status, 200)
  assert.equal((await viewer.send('POST', '/api/auth/two-factor/disable', { password })).status, 204)
})

test('a new phone replaces the old one, and its codes', async () => {
  const { send, email } = await newcomer('admin')
  const before = await enroll(send)
  // Until the new one is confirmed, the old one still works.
  await send('POST', '/api/auth/two-factor/setup', { password })
  await forget()
  const check = api.client()
  await login(check, email)
  assert.equal((await sendCode(check, codeAt(before.secret, currentStep()))).status, 200)
  const now = await enroll(send, { password })
  await forget()
  await login(check, email)
  assert.equal((await sendCode(check, codeAt(before.secret, currentStep()))).status, 422)
  assert.equal((await sendCode(check, before.codes[0])).status, 422)
  assert.equal((await sendCode(check, now.codes[0])).status, 200)
})

test('another Admin can reset it, and a promotion requires it', async () => {
  const admin = await api.account('admin', 'admin@visor.test')
  const { send, id, email } = await newcomer('web_editor')
  await enroll(send)
  assert.equal((await admin.send('PATCH', `/api/users/${admin.id}`, { resetTwoFactor: true })).status, 409)
  const reset = await admin.send('PATCH', `/api/users/${id}`, { resetTwoFactor: true })
  assert.equal(reset.body.twoFactor, false)
  assert.equal((await send('GET', '/api/auth/two-factor')).status, 401)
  assert.equal((await login(send, email)).body.user.pending, 'setup')

  const viewer = await newcomer('viewer', 'sube@visor.test')
  await admin.send('PATCH', `/api/users/${viewer.id}`, { role: 'admin' })
  assert.equal((await viewer.send('GET', '/api/users')).status, 401)
  assert.equal((await login(viewer.send, viewer.email)).body.user.pending, 'setup')
})

test('the temporary password comes after the code and before the setup', async () => {
  const { send, id, email, user } = await newcomer('admin')
  assert.equal(user.pending, 'setup')
  const { secret } = await enroll(send)
  await pool.query('UPDATE users SET must_change_password = true, totp_last_step = NULL WHERE id = $1', [id])
  const next = api.client()
  assert.equal((await login(next, email)).body.user.pending, 'code')
  assert.equal((await sendCode(next, codeAt(secret, currentStep()))).body.user.pending, 'password')
  const db = await pool.connect()
  await clearTwoFactor(db, id)
  db.release()
  assert.equal((await next('POST', '/api/auth/two-factor/setup')).status, 403)
  assert.equal((await next('POST', '/api/auth/password', { current: password, password: 'my own long passphrase' })).status, 204)
  assert.equal((await next('GET', '/api/auth/session')).body.user.pending, 'setup')
})
