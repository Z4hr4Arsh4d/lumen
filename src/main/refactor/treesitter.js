import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import Parser from 'web-tree-sitter'

/**
 * Tree-sitter setup for the main process.
 *
 * The parser core and the language grammars are WebAssembly files shipped in
 * node_modules (web-tree-sitter + tree-sitter-wasms). The classic M6 gotcha
 * is resolving their paths once the app is packaged: inside an asar archive
 * WASM can't be memory-mapped, so electron-builder is configured (package.json
 * -> build.asarUnpack) to keep these packages unpacked, and we rewrite the
 * path accordingly.
 */

const LANGUAGE_WASM = {
  javascript: 'tree-sitter-javascript.wasm',
  typescript: 'tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-tsx.wasm',
  python: 'tree-sitter-python.wasm'
}

let initPromise = null
const languages = new Map() // key -> Parser.Language

function unpacked(path) {
  return path.replace('app.asar', 'app.asar.unpacked')
}

function grammarPath(file) {
  const inApp = unpacked(join(app.getAppPath(), 'node_modules', 'tree-sitter-wasms', 'out', file))
  if (existsSync(inApp)) return inApp
  // Dev fallback: resolve relative to the working directory.
  return join(process.cwd(), 'node_modules', 'tree-sitter-wasms', 'out', file)
}

async function ensureInit() {
  if (!initPromise) {
    initPromise = Parser.init({
      locateFile: (file) => {
        const inApp = unpacked(join(app.getAppPath(), 'node_modules', 'web-tree-sitter', file))
        return existsSync(inApp) ? inApp : join(process.cwd(), 'node_modules', 'web-tree-sitter', file)
      }
    })
  }
  return initPromise
}

/**
 * Map an open file to a grammar. Monaco reports .tsx files as 'typescript',
 * so the extension wins over the language id where it matters.
 */
export function grammarKeyFor(languageId, path = '') {
  const lower = path.toLowerCase()
  if (lower.endsWith('.tsx')) return 'tsx'
  if (languageId === 'javascript' || languageId === 'typescript' || languageId === 'python') {
    return languageId
  }
  return null
}

export async function parserFor(grammarKey) {
  const wasm = LANGUAGE_WASM[grammarKey]
  if (!wasm) throw new Error(`Rename isn't supported for this language.`)

  await ensureInit()

  if (!languages.has(grammarKey)) {
    languages.set(grammarKey, await Parser.Language.load(grammarPath(wasm)))
  }

  const parser = new Parser()
  parser.setLanguage(languages.get(grammarKey))
  return parser
}
