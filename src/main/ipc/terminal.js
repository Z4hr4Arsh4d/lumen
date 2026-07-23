import { ipcMain } from 'electron'
import * as pty from 'node-pty'

/**
 * Real shells, spawned in the main process with node-pty and streamed to the
 * renderer over IPC. One entry per open terminal tab.
 */

const sessions = new Map()
let nextId = 1

function defaultShell() {
  if (process.platform === 'win32') return 'powershell.exe'
  return process.env.SHELL || '/bin/bash'
}

export function registerPtyHandlers() {
  ipcMain.handle('pty:create', (event, options) => {
    const id = nextId++

    const shell = pty.spawn(defaultShell(), [], {
      name: 'xterm-256color',
      cwd: options.cwd,
      cols: options.cols,
      rows: options.rows,
      env: process.env,
    })

    const sender = event.sender
    sessions.set(id, { process: shell, sender })

    shell.onData((data) => {
      if (!sender.isDestroyed()) sender.send('pty:data', id, data)
    })

    shell.onExit(() => {
      sessions.delete(id)
      if (!sender.isDestroyed()) sender.send('pty:exit', id)
    })

    return id
  })

  ipcMain.on('pty:write', (_event, id, data) => {
    sessions.get(id)?.process.write(data)
  })

  ipcMain.on('pty:resize', (_event, id, cols, rows) => {
    if (cols > 0 && rows > 0) sessions.get(id)?.process.resize(cols, rows)
  })

  ipcMain.on('pty:kill', (_event, id) => {
    sessions.get(id)?.process.kill()
    sessions.delete(id)
  })
}

/** Called on app quit so no orphaned shells are left behind. */
export function killAllPtys() {
  for (const session of sessions.values()) session.process.kill()
  sessions.clear()
}
