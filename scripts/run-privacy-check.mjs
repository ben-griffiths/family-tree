// Runs scripts/privacy-check.py with whichever Python is available
// (python3 on CI, python or the py launcher on Windows). Fails if none is.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'privacy-check.py')
const candidates = [
  ['python3', []],
  ['python', []],
  ['py', ['-3']],
]

for (const [cmd, pre] of candidates) {
  const probe = spawnSync(cmd, [...pre, '--version'], { stdio: 'ignore' })
  if (probe.error || probe.status !== 0) continue
  const run = spawnSync(cmd, [...pre, script], { stdio: 'inherit' })
  process.exit(run.status ?? 1)
}

console.error('Privacy check could not run: no Python 3 interpreter found.')
process.exit(1)
