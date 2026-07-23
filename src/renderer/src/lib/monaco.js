import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'

export { monaco }

/**
 * Monaco lives entirely in the bundle (no CDN — this is an offline desktop
 * app). Vite's `?worker` imports give us the language workers.
 */
self.MonacoEnvironment = {
  getWorker(_workerId, label) {
    switch (label) {
      case 'json':
        return new jsonWorker()
      case 'css':
      case 'scss':
      case 'less':
        return new cssWorker()
      case 'html':
      case 'handlebars':
      case 'razor':
        return new htmlWorker()
      case 'typescript':
      case 'javascript':
        return new tsWorker()
      default:
        return new editorWorker()
    }
  },
}

let themeDefined = false

export function ensureTheme() {
  if (themeDefined) return
  themeDefined = true

  monaco.editor.defineTheme('lumen-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '9a958a', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'a626a4' },
      { token: 'string', foreground: '50a14f' },
      { token: 'number', foreground: 'c18401' },
      { token: 'type', foreground: '0184bc' },
      { token: 'function', foreground: '4078f2' },
    ],
    colors: {
      'editor.background': '#faf9f5',
      'editor.foreground': '#2b2c30',
      'editor.lineHighlightBackground': '#f1efe8',
      'editorLineNumber.foreground': '#b5b1a6',
      'editorLineNumber.activeForeground': '#b07f2e',
      'editorCursor.foreground': '#b07f2e',
      'editor.selectionBackground': '#e8e2d2',
      'editorWidget.background': '#f1efe8',
      'editorWidget.border': '#d8d5cb',
    },
  })

  monaco.editor.defineTheme('lumen-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '5c616b', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c678dd' },
      { token: 'string', foreground: '98c379' },
      { token: 'number', foreground: 'd19a66' },
      { token: 'type', foreground: '56b6c2' },
      { token: 'function', foreground: '61afef' },
    ],

    colors: {
      'editor.background': '#15161a',
      'editor.foreground': '#d6d9df',
      'editor.lineHighlightBackground': '#1c1e24',
      'editorLineNumber.foreground': '#4a4e57',
      'editorLineNumber.activeForeground': '#e3a94c',
      'editorCursor.foreground': '#e3a94c',
      'editor.selectionBackground': '#2e3441',
      'editorIndentGuide.background1': '#24262d',
      'editorIndentGuide.activeBackground1': '#3a3e48',
      'editorWidget.background': '#1a1c21',
      'editorWidget.border': '#2a2d35',
      'diffEditor.insertedTextBackground': '#6fbf7a22',
      'diffEditor.removedTextBackground': '#e06c7522',
      'scrollbarSlider.background': '#363a4480',
      'scrollbarSlider.hoverBackground': '#4a4e57a0',
    },
  })
}

export const EDITOR_OPTIONS = {
  theme: 'lumen-dark',
  fontFamily:
    "ui-monospace, 'JetBrains Mono', 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
  fontSize: 13.5,
  lineHeight: 21,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  cursorBlinking: 'smooth',
  renderLineHighlight: 'all',
  padding: { top: 10 },
  automaticLayout: true,
  tabSize: 2,
}

// ---------------------------------------------------------------------------
// Model registry
//
// One Monaco model per open file. Dirty state is derived, not stored twice:
// a file is dirty when the model's version differs from the version we last
// saved (or loaded). Undo back to the saved version makes it clean again.
// ---------------------------------------------------------------------------

const savedVersions = new Map()

export async function getOrCreateModel(path) {
  const uri = monaco.Uri.file(path)
  const existing = monaco.editor.getModel(uri)
  if (existing) return existing

  const content = await window.lumen.fs.readFile(path)
  // Language is inferred from the file extension via the URI.
  const model = monaco.editor.createModel(content, undefined, uri)
  savedVersions.set(path, model.getAlternativeVersionId())
  return model
}

export function isModelDirty(path) {
  const model = monaco.editor.getModel(monaco.Uri.file(path))
  if (!model) return false
  return model.getAlternativeVersionId() !== savedVersions.get(path)
}

export function markSaved(path) {
  const model = monaco.editor.getModel(monaco.Uri.file(path))
  if (model) savedVersions.set(path, model.getAlternativeVersionId())
}

/**
 * The file changed on disk (a terminal command, another program) and the
 * editor has no unsaved edits: refresh the model. Done as an edit rather
 * than setValue so undo history survives.
 */
export function applyExternalUpdate(path, content) {
  const model = monaco.editor.getModel(monaco.Uri.file(path))
  if (!model || model.getValue() === content) return

  model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null)
  savedVersions.set(path, model.getAlternativeVersionId())
}

export function disposeModel(path) {
  monaco.editor.getModel(monaco.Uri.file(path))?.dispose()
  savedVersions.delete(path)
}

// ---------------------------------------------------------------------------
// Active editor tracking (used by the AI chat to attach file/selection context)
// ---------------------------------------------------------------------------

let activeEditor = null

export function setActiveEditor(editor) {
  activeEditor = editor
}

/**
 * Context for the chat: the active file's content, plus the current
 * selection text if something is selected.
 */
export function getActiveFileContext(path) {
  if (!path) return null
  const model = monaco.editor.getModel(monaco.Uri.file(path))
  if (!model) return null

  let selection = null
  if (activeEditor && activeEditor.getModel() === model) {
    const range = activeEditor.getSelection()
    if (range && !range.isEmpty()) selection = model.getValueInRange(range)
  }

  return { path, content: model.getValue(), selection }
}

/**
 * The target of an inline AI edit (M7): the current selection, or — with
 * nothing selected — the whole line the cursor is on.
 */
export function getSelectionForEdit(path) {
  if (!activeEditor || !path) return null
  const model = monaco.editor.getModel(monaco.Uri.file(path))
  if (!model || activeEditor.getModel() !== model) return null

  let selection = activeEditor.getSelection()
  if (!selection) return null

  if (selection.isEmpty()) {
    const line = selection.startLineNumber
    selection = new monaco.Selection(line, 1, line, model.getLineMaxColumn(line))
  }

  return {
    range: {
      startLineNumber: selection.startLineNumber,
      startColumn: selection.startColumn,
      endLineNumber: selection.endLineNumber,
      endColumn: selection.endColumn,
    },
    text: model.getValueInRange(selection),
  }
}

/** Prefix/suffix around the cursor for ghost-text completions. */
export function getCompletionContext(model, position, maxPrefix = 2000, maxSuffix = 600) {
  const offset = model.getOffsetAt(position)
  const value = model.getValue()
  return {
    prefix: value.slice(Math.max(0, offset - maxPrefix), offset),
    suffix: value.slice(offset, offset + maxSuffix),
  }
}
