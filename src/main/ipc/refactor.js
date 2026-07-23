import { ipcMain } from 'electron'
import { analyzeRename } from '../refactor/rename'

/**
 * M6: scope-aware rename. The renderer sends the file content and cursor
 * offset; main parses with Tree-sitter and returns every real reference.
 * The renderer shows the preview and applies the edits to the Monaco model
 * (keeping undo intact) — main never rewrites the file behind its back.
 */
export function registerRefactorHandlers() {
  ipcMain.handle('refactor:analyze', (_event, request) => analyzeRename(request))
}
