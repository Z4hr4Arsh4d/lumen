import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import ignoreFactory from 'ignore'
import { embedBatch, EMBEDDING_MODEL } from '../gemini'
import { workspace, workspaceEvents } from '../workspace'

/**
 * "Chat with your entire codebase" — the M5 index.
 *
 * How it works:
 *   1. Walk the workspace (respecting .gitignore, skipping binaries and
 *      heavy directories), read each text file.
 *   2. Split files into overlapping line-based chunks that remember their
 *      file path and line range.
 *   3. Embed chunks with Gemini embeddings, batched.
 *   4. Keep everything in memory for fast cosine-similarity search, and
 *      persist it to userData so restarting the app doesn't re-embed.
 *
 * Staying fresh without hammering the API: every file stores a content
 * hash. On rebuild only changed files are re-embedded, and the workspace
 * watcher triggers small, debounced per-file updates as you edit.
 */

const CHUNK_LINES = 60
const CHUNK_OVERLAP = 10
const MAX_FILE_BYTES = 200_000
const EMBED_BATCH_SIZE = 40
const TOP_K = 8
const BATCH_PAUSE_MS = 300 // breathing room between embedding requests
const RATE_LIMIT_WAITS_MS = [5000, 15000, 35000] // patient retries on 429

const INDEXABLE_EXTENSIONS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.py',
  '.json', '.md', '.html', '.css', '.scss', '.less',
  '.yml', '.yaml', '.toml', '.txt', '.sh', '.bat', '.sql',
  '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.rb', '.php', '.vue', '.svelte'
])

const SKIPPED_DIRECTORIES = new Set([
  'node_modules', '.git', 'dist', 'out', 'build', '.next', '__pycache__', 'venv', '.venv', 'coverage'
])

class RagIndex {
  constructor() {
    this.root = null
    this.state = 'none' // 'none' | 'building' | 'ready' | 'error'
    this.error = null
    this.files = new Map() // relPath -> { hash, chunkIds: [] }
    this.chunks = new Map() // id -> { id, path, startLine, endLine, text, vector }
    this.nextChunkId = 1
    this.pendingUpdates = new Map() // relPath -> debounce timer
    this.saveTimer = null
    this.progressListener = null

    workspaceEvents.on('root-changed', (root) => this.onRootChanged(root))
    workspaceEvents.on('fs-event', (event) => this.onFsEvent(event))
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  onRootChanged(root) {
    this.root = root
    this.files.clear()
    this.chunks.clear()
    this.state = 'none'
    this.error = null
    this.loadFromDisk()
  }

  status() {
    return {
      state: this.state,
      error: this.error,
      fileCount: this.files.size,
      chunkCount: this.chunks.size
    }
  }

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  async build(onProgress) {
    if (!this.root) throw new Error('No folder is open.')
    if (this.state === 'building') throw new Error('Indexing is already running.')

    this.state = 'building'
    this.error = null
    this.progressListener = onProgress

    try {
      const matcher = await this.loadIgnoreRules()
      const paths = []
      await this.walk(this.root, matcher, paths)

      // Work out what actually needs embedding: new or changed files.
      const seen = new Set()
      const dirty = []
      for (const relPath of paths) {
        seen.add(relPath)
        const content = await this.readIndexable(relPath)
        if (content === null) continue
        const hash = sha1(content)
        if (this.files.get(relPath)?.hash !== hash) {
          dirty.push({ relPath, content, hash })
        }
      }

      // Files that vanished since the last build.
      for (const relPath of [...this.files.keys()]) {
        if (!seen.has(relPath)) this.removeFile(relPath)
      }

      let done = 0
      onProgress?.({ done, total: dirty.length })

      for (const file of dirty) {
        await this.indexFile(file.relPath, file.content, file.hash)
        done += 1
        onProgress?.({ done, total: dirty.length })
      }

      this.state = 'ready'
      this.saveSoon()
      return this.status()
    } catch (error) {
      this.state = this.chunks.size > 0 ? 'ready' : 'error'
      this.error = String(error?.message ?? error)
      throw error
    } finally {
      this.progressListener = null
    }
  }

  async indexFile(relPath, content, hash) {
    this.removeFile(relPath)

    const pieces = chunkByLines(content)
    if (pieces.length === 0) {
      this.files.set(relPath, { hash, chunkIds: [] })
      return
    }

    const chunkIds = []
    for (let start = 0; start < pieces.length; start += EMBED_BATCH_SIZE) {
      const batch = pieces.slice(start, start + EMBED_BATCH_SIZE)
      const vectors = await embedWithRetry(
        // Prefix each chunk with its path — location is meaning in a codebase.
        batch.map((piece) => `File: ${relPath}\n\n${piece.text}`),
        'RETRIEVAL_DOCUMENT'
      )
      await sleep(BATCH_PAUSE_MS)

      batch.forEach((piece, index) => {
        const id = this.nextChunkId++
        chunkIds.push(id)
        this.chunks.set(id, {
          id,
          path: relPath,
          startLine: piece.startLine,
          endLine: piece.endLine,
          text: piece.text,
          vector: vectors[index]
        })
      })
    }

    this.files.set(relPath, { hash, chunkIds })
  }

  removeFile(relPath) {
    const entry = this.files.get(relPath)
    if (!entry) return
    for (const id of entry.chunkIds) this.chunks.delete(id)
    this.files.delete(relPath)
  }

  // -------------------------------------------------------------------------
  // Retrieval
  // -------------------------------------------------------------------------

  async query(question) {
    if (this.state !== 'ready' || this.chunks.size === 0) return []

    const [queryVector] = await embedBatch([question], 'RETRIEVAL_QUERY')

    const scored = []
    for (const chunk of this.chunks.values()) {
      scored.push({ chunk, score: cosine(queryVector, chunk.vector) })
    }
    scored.sort((a, b) => b.score - a.score)

    return scored.slice(0, TOP_K).map(({ chunk, score }) => ({
      path: chunk.path,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      text: chunk.text,
      score
    }))
  }

  // -------------------------------------------------------------------------
  // Incremental updates from the workspace watcher
  // -------------------------------------------------------------------------

  onFsEvent(event) {
    if (this.state !== 'ready' || !this.root || event.isDirectory) return

    const relPath = toRelPosix(this.root, event.path)
    if (!isIndexableName(relPath)) return

    if (event.kind === 'deleted') {
      this.removeFile(relPath)
      this.saveSoon()
      return
    }

    // Debounce per file: don't re-embed on every keystroke's save.
    clearTimeout(this.pendingUpdates.get(relPath))
    this.pendingUpdates.set(
      relPath,
      setTimeout(() => {
        this.pendingUpdates.delete(relPath)
        void this.refreshFile(relPath)
      }, 2000)
    )
  }

  async refreshFile(relPath) {
    try {
      const content = await this.readIndexable(relPath)
      if (content === null) return
      const hash = sha1(content)
      if (this.files.get(relPath)?.hash === hash) return
      await this.indexFile(relPath, content, hash)
      this.saveSoon()
    } catch {
      // Background refresh is best-effort; the next full build catches up.
    }
  }

  // -------------------------------------------------------------------------
  // Walking & reading
  // -------------------------------------------------------------------------

  async loadIgnoreRules() {
    const matcher = ignoreFactory()
    try {
      matcher.add(readFileSync(join(this.root, '.gitignore'), 'utf8'))
    } catch {
      /* no .gitignore — defaults still apply */
    }
    return matcher
  }

  async walk(dir, matcher, output) {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = join(dir, entry.name)
      const relPath = toRelPosix(this.root, full)

      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue
        if (matcher.ignores(relPath + '/')) continue
        await this.walk(full, matcher, output)
        continue
      }

      if (!isIndexableName(entry.name)) continue
      if (matcher.ignores(relPath)) continue
      output.push(relPath)
    }
  }

  /** Read a file for indexing, or null if it's too big / binary / gone. */
  async readIndexable(relPath) {
    try {
      const full = join(this.root, ...relPath.split('/'))
      const info = await stat(full)
      if (info.size > MAX_FILE_BYTES) return null
      const content = await readFile(full, 'utf8')
      if (content.includes('\u0000')) return null // binary sneaking past the extension check
      return content
    } catch {
      return null
    }
  }

  // -------------------------------------------------------------------------
  // Persistence (userData, one file per workspace)
  // -------------------------------------------------------------------------

  storePath() {
    const dir = join(app.getPath('userData'), 'rag')
    mkdirSync(dir, { recursive: true })
    return join(dir, `${sha1(this.root)}.json`)
  }

  saveSoon() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), 1500)
  }

  save() {
    if (!this.root) return
    const payload = {
      version: 1,
      model: EMBEDDING_MODEL,
      root: this.root,
      nextChunkId: this.nextChunkId,
      files: [...this.files.entries()],
      chunks: [...this.chunks.values()].map((chunk) => ({
        ...chunk,
        vector: [...chunk.vector]
      }))
    }
    try {
      writeFileSync(this.storePath(), JSON.stringify(payload))
    } catch {
      /* a failed save just means re-embedding after restart */
    }
  }

  loadFromDisk() {
    const file = this.storePath()
    if (!existsSync(file)) return
    try {
      const payload = JSON.parse(readFileSync(file, 'utf8'))
      if (payload.version !== 1 || payload.model !== EMBEDDING_MODEL) return

      this.files = new Map(payload.files)
      this.chunks = new Map(
        payload.chunks.map((chunk) => [chunk.id, { ...chunk, vector: Float32Array.from(chunk.vector) }])
      )
      this.nextChunkId = payload.nextChunkId
      this.state = this.chunks.size > 0 ? 'ready' : 'none'
    } catch {
      /* corrupt cache — a rebuild recreates it */
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function chunkByLines(content) {
  const lines = content.split('\n')
  const pieces = []

  for (let start = 0; start < lines.length; start += CHUNK_LINES - CHUNK_OVERLAP) {
    const end = Math.min(start + CHUNK_LINES, lines.length)
    const text = lines.slice(start, end).join('\n').trim()
    if (text.length > 0) {
      pieces.push({ text, startLine: start + 1, endLine: end })
    }
    if (end === lines.length) break
  }

  return pieces
}

function cosine(a, b) {
  let dot = 0
  let normA = 0
  let normB = 0
  for (let index = 0; index < a.length; index++) {
    dot += a[index] * b[index]
    normA += a[index] * a[index]
    normB += b[index] * b[index]
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1)
}

/**
 * Free-tier rate limits are a fact of life while indexing. Instead of
 * failing the whole build on a 429, wait and retry a few times; the delays
 * are long on purpose — quotas reset per minute.
 */
async function embedWithRetry(texts, taskType) {
  let lastError
  for (let attempt = 0; attempt <= RATE_LIMIT_WAITS_MS.length; attempt++) {
    try {
      return await embedBatch(texts, taskType)
    } catch (error) {
      lastError = error
      const message = String(error?.message ?? error)
      if (!/rate limit|429|quota/i.test(message) || attempt === RATE_LIMIT_WAITS_MS.length) {
        throw error
      }
      await sleep(RATE_LIMIT_WAITS_MS[attempt])
    }
  }
  throw lastError
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sha1(text) {
  return createHash('sha1').update(text).digest('hex')
}

function isIndexableName(name) {
  const dot = name.lastIndexOf('.')
  if (dot === -1) return false
  return INDEXABLE_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

function toRelPosix(root, full) {
  return relative(root, full).split(sep).join('/')
}

export const ragIndex = new RagIndex()
