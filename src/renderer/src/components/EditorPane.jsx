import { useEffect, useRef } from 'react'
import { EDITOR_OPTIONS, ensureTheme, monaco, setActiveEditor } from '@/lib/monaco'
import { registerGhostText } from '@/lib/ghostText'
import { InlineEditBar, InlineEditReview } from './InlineEdit'
import { useStore } from '@/store'

/**
 * A single Monaco editor for the whole app. Switching tabs swaps the model
 * (cheap) instead of remounting the editor (expensive), and view state is
 * kept per file so scroll position and cursor survive tab switches.
 */
export function EditorPane() {
  const mountRef = useRef(null)
  const editorRef = useRef(null)
  const viewStates = useRef(new Map())
  const currentPath = useRef(null)

  const activePath = useStore((state) => state.activePath)

  // Mount once.
  useEffect(() => {
    if (!mountRef.current) return

    ensureTheme()
    const editor = monaco.editor.create(mountRef.current, { ...EDITOR_OPTIONS, model: null })
    editorRef.current = editor
    setActiveEditor(editor)

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const path = currentPath.current
      if (path) void useStore.getState().saveFile(path)
    })

    // M7: Ctrl+K — inline AI edit on the selection (or current line).
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, () => {
      useStore.getState().startInlineEdit()
    })

    // M6: F2 / right-click — scope-aware rename.
    editor.addAction({
      id: 'lumen.renameSymbol',
      label: 'Rename Symbol (scope-aware)',
      keybindings: [monaco.KeyCode.F2],
      contextMenuGroupId: '1_modification',
      contextMenuOrder: 1,
      run(currentEditor) {
        const model = currentEditor.getModel()
        const position = currentEditor.getPosition()
        if (!model || !position) return
        void useStore.getState().startRename(model.getOffsetAt(position))
      },
    })

    // M7: ghost-text completions (provider is global; registered once).
    registerGhostText()

    const cursorListener = editor.onDidChangeCursorPosition((event) => {
      useStore
        .getState()
        .setCursor({ line: event.position.lineNumber, column: event.position.column })
    })

    const contentListener = editor.onDidChangeModelContent(() => {
      const path = currentPath.current
      if (path) useStore.getState().updateDirty(path)
    })

    return () => {
      setActiveEditor(null)
      cursorListener.dispose()
      contentListener.dispose()
      editor.dispose()
      editorRef.current = null
    }
  }, [])

  // Swap models when the active tab changes.
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return

    const previous = currentPath.current
    if (previous) {
      const state = editor.saveViewState()
      if (state) viewStates.current.set(previous, state)
    }

    currentPath.current = activePath ?? null

    if (!activePath) {
      editor.setModel(null)
      useStore.getState().setCursor(null)
      return
    }

    const model = monaco.editor.getModel(monaco.Uri.file(activePath))
    editor.setModel(model)

    const saved = viewStates.current.get(activePath)
    if (saved) editor.restoreViewState(saved)
    editor.focus()
  }, [activePath])

  return (
    <div className="editor-host">
      <div ref={mountRef} className="monaco-mount" />
      <InlineEditBar />
      <InlineEditReview />
    </div>
  )
}
