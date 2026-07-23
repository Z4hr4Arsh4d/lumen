import { dialog, ipcMain } from 'electron'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { workspace } from '../workspace'

/**
 * Every path coming from the renderer is validated against the open
 * workspace before it touches the disk. The UI process should never be able
 * to read or write outside the folder the user opened.
 */
function assertInsideWorkspace(path) {
  const root = workspace.root
  if (!root) throw new Error('No folder is open.')
  const resolved = resolve(path)
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    throw new Error('Path is outside the open folder.')
  }
  return resolved
}

export function registerFsHandlers() {
  ipcMain.handle('workspace:open-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Open folder',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null

    const root = result.filePaths[0]
    workspace.setRoot(root)
    return root
  })

  ipcMain.handle('fs:read-dir', async (_event, path) => {
    const dir = assertInsideWorkspace(path)
    const entries = await readdir(dir, { withFileTypes: true })

    return entries
      .map((entry) => ({
        name: entry.name,
        path: join(dir, entry.name),
        isDirectory: entry.isDirectory(),
      }))
      .sort((a, b) => {
        // Folders first, then case-insensitive by name — like every editor.
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })
  })

  ipcMain.handle('fs:read-file', async (_event, path) => {
    return readFile(assertInsideWorkspace(path), 'utf8')
  })

  ipcMain.handle('fs:write-file', async (_event, path, content) => {
    await writeFile(assertInsideWorkspace(path), content, 'utf8')
  })
}
