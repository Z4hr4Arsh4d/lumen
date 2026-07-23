import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { registerFsHandlers } from './ipc/fs'
import { registerPtyHandlers, killAllPtys } from './ipc/terminal'
import { registerGitHandlers } from './ipc/git'
import { registerAiHandlers } from './ipc/ai'
import { registerRefactorHandlers } from './ipc/refactor'
import { workspace } from './workspace'

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    show: false,
    backgroundColor: '#15161a',
    title: 'Lumen',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The renderer is untrusted UI code: it gets no Node access and talks
      // to the OS only through the typed bridge exposed by the preload.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  window.on('ready-to-show', () => window.show())

  // Any external link opens in the user's browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerFsHandlers()
  registerPtyHandlers()
  registerGitHandlers()
  registerAiHandlers()
  registerRefactorHandlers()

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Make sure no shells or watchers outlive the app.
app.on('before-quit', () => {
  killAllPtys()
  workspace.dispose()
})
