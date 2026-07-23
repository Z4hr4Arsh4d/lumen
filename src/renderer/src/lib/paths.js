/**
 * Path helpers for the renderer. Paths arrive from main as native OS paths,
 * so these handle both separators without pulling Node's `path` into the UI.
 */

const SEP = /[\\/]/

export function basename(path) {
  const parts = path.split(SEP)
  return parts[parts.length - 1] || path
}

export function dirname(path) {
  const match = path.match(/^(.*)[\\/][^\\/]+$/)
  return match ? match[1] : path
}

/** `full` relative to `root`, in forward slashes (what git expects/returns). */
export function relative(root, full) {
  let rel = full.startsWith(root) ? full.slice(root.length) : full
  rel = rel.replace(/\\/g, '/')
  return rel.replace(/^\//, '')
}

export function joinPath(root, rel) {
  const sep = root.includes('\\') ? '\\' : '/'
  return root + sep + rel.split('/').join(sep)
}
