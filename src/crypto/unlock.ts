export type EncryptedBundle = {
  v: number
  kdf: string
  hash: string
  iterations: number
  algo: string
  keyLength: number
  salt: string
  iv: string
  ciphertext: string
}

export type PortraitKind = 'photograph' | 'illustration'

export type PortraitItem = {
  mime?: string
  data?: string
  kind?: PortraitKind | string
  credit?: string
  alt?: string
}

export type UnlockedPortraits = {
  ids?: string[]
  items?: Record<string, PortraitItem>
}

export type UnlockedData = {
  tree: unknown
  portraits?: UnlockedPortraits
}

const STORAGE = 'family-tree.unlock.v1'

function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

function bytesToB64(bytes: Uint8Array): string {
  let text = ''
  bytes.forEach((b) => {
    text += String.fromCharCode(b)
  })
  return btoa(text)
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  keyLength: number,
  extractable: boolean,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: keyLength || 256 },
    extractable,
    ['decrypt'],
  )
}

export async function decryptWithKey(bundle: EncryptedBundle, key: CryptoKey): Promise<UnlockedData> {
  const iv = b64ToBytes(bundle.iv)
  const ciphertext = b64ToBytes(bundle.ciphertext)
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ciphertext as BufferSource)
  const parsed = JSON.parse(new TextDecoder().decode(raw)) as UnlockedData
  if (!parsed || typeof parsed !== 'object' || !parsed.tree || typeof parsed.tree !== 'object') {
    throw new Error('The unlocked file was not a family tree.')
  }
  return parsed
}

export async function unlockWithPassword(
  bundle: EncryptedBundle,
  password: string,
  remember: boolean,
): Promise<UnlockedData> {
  const salt = b64ToBytes(bundle.salt)
  const key = await deriveKey(password, salt, bundle.iterations, bundle.keyLength, remember)
  const data = await decryptWithKey(bundle, key)
  if (remember) {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key))
    localStorage.setItem(STORAGE, JSON.stringify({ v: 1, salt: bundle.salt, key: bytesToB64(raw) }))
  } else {
    forgetRemembered()
  }
  return data
}

export async function tryRemembered(bundle: EncryptedBundle): Promise<UnlockedData | null> {
  try {
    const stored = localStorage.getItem(STORAGE)
    if (!stored) return null
    const parsed = JSON.parse(stored) as { v?: number; salt?: string; key?: string }
    if (!parsed?.key || parsed.salt !== bundle.salt) {
      forgetRemembered()
      return null
    }
    const raw = b64ToBytes(parsed.key)
    const key = await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['decrypt'])
    return await decryptWithKey(bundle, key)
  } catch {
    forgetRemembered()
    return null
  }
}

export function forgetRemembered(): void {
  localStorage.removeItem(STORAGE)
}
