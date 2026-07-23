import { BrowserWindow } from 'electron'
import { watch } from 'chokidar'
import { sep } from 'node:path'
import { EventEmitter } from 'node:events'

/**
 * Tracks the currently open folder and watches it for changes.
 *
 * Watching is scoped: heavy directories (node_modules, .git, build output)
 * are excluded so large projects stay cheap. Events are forwarded to every
 * window as `workspace:fs-event`, and mirrored on `workspaceEvents` for
 * main-process listeners (the RAG indexer keeps itself fresh this way).
 *
 * workspaceEvents emits:
 *   'root-changed' (root)              a new folder was opened
 *   'fs-event' ({ kind, path, isDirectory })
 */

export const workspaceEvents = new EventEmitter()

const IGNORED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '__pycache__',
])

function isIgnored(path) {
  return path.split(sep).some((segment) => IGNORED_SEGMENTS.has(segment))
}

class Workspace {
  root = null
  watcher = null

  setRoot(root) {
    this.dispose()
    this.root = root
    workspaceEvents.emit('root-changed', root)

    this.watcher = watch(root, {
      ignored: (path) => isIgnored(path),
      ignoreInitial: true,
      // Wait for writes to settle so we don't read half-written files.
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 },
    })

    const forward = (kind, isDirectory) => (path) => {
      const event = { kind, path, isDirectory }
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('workspace:fs-event', event)
      }
      workspaceEvents.emit('fs-event', event)
    }

    this.watcher
      .on('add', forward('created', false))
      .on('change', forward('changed', false))
      .on('unlink', forward('deleted', false))
      .on('addDir', forward('created', true))
      .on('unlinkDir', forward('deleted', true))
  }

  dispose() {
    this.watcher?.close()
    this.watcher = null
  }
}

export const workspace = new Workspace()
