// Lists portraits/<id>.webp files. The client only shows a portrait after
// decrypting the tree, and only for deceased people. This script no longer
// reads the plaintext tree (which must not ship with the site).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'public', 'portraits')

fs.mkdirSync(dir, { recursive: true })
const ids = fs
  .readdirSync(dir)
  .filter((f) => f.toLowerCase().endsWith('.webp'))
  .map((f) => f.slice(0, -5))
  .sort()

fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ids }, null, 2) + '\n')
console.log(`Portrait manifest: ${ids.length} portrait file(s) on disk.`)
