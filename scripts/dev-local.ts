import { spawn, spawnSync } from 'node:child_process'

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (!process.env.DATABASE_URL) {
  if (!process.env.VIEWER_DB_PASSWORD) {
    throw new Error('Configura VIEWER_DB_PASSWORD en .env o indica una DATABASE_URL.')
  }
  run('docker', ['compose', 'up', '-d', '--wait', 'db'])
}

run('npm', ['run', 'db:migrate'])
run('npm', ['run', 'db:seed'])
const dev = spawn('npm', ['run', 'dev'], { stdio: 'inherit' })
dev.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
dev.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1)
})
