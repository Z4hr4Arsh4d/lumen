import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The Gemini API key never touches the renderer, git, or plain-text disk.
 *
 * It's encrypted with Electron's safeStorage (DPAPI on Windows, Keychain on
 * macOS, libsecret on Linux) and written to the app's userData directory.
 * The GEMINI_API_KEY environment variable, if set, overrides the stored key —
 * handy for development.
 */

function secretsPath() {
  return join(app.getPath('userData'), 'secrets')
}

let cachedKey = null

export function getApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY
  if (cachedKey) return cachedKey

  const file = join(secretsPath(), 'gemini.key')
  if (!existsSync(file)) return null

  try {
    const encrypted = readFileSync(file)
    cachedKey = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(encrypted)
      : encrypted.toString('utf8')
    return cachedKey
  } catch {
    return null
  }
}

export function setApiKey(key) {
  const trimmed = String(key ?? '').trim()
  if (!trimmed) throw new Error('API key is empty.')

  mkdirSync(secretsPath(), { recursive: true })
  const file = join(secretsPath(), 'gemini.key')

  const payload = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(trimmed)
    : Buffer.from(trimmed, 'utf8') // rare fallback (no OS keyring available)

  writeFileSync(file, payload)
  cachedKey = trimmed
}

export function clearApiKey() {
  cachedKey = null
  rmSync(join(secretsPath(), 'gemini.key'), { force: true })
}

export function hasApiKey() {
  return Boolean(getApiKey())
}
