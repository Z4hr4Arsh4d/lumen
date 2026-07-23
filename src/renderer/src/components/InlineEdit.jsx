import { useEffect, useRef, useState } from 'react'
import { EDITOR_OPTIONS, ensureTheme, monaco } from '@/lib/monaco'
import { useStore } from '@/store'

/**
 * The M7 flow, Cursor-style:
 *
 *   Ctrl+K  ->  a floating instruction bar over the editor
 *   Enter   ->  Gemini rewrites the selection
 *   review  ->  side-by-side diff of just that region
 *   Ctrl+Enter accepts (applied as one undoable edit) · Esc rejects
 */

export function InlineEditBar() {
  const inlineEdit = useStore((state) => state.inlineEdit)
  const submitInlineEdit = useStore((state) => state.submitInlineEdit)
  const cancelInlineEdit = useStore((state) => state.cancelInlineEdit)
  const [instruction, setInstruction] = useState('')
  const inputRef = useRef(null)

  const visible = inlineEdit && (inlineEdit.phase === 'input' || inlineEdit.phase === 'loading')

  useEffect(() => {
    if (visible && inlineEdit.phase === 'input') {
      setInstruction(inlineEdit.instruction ?? '')
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [visible, inlineEdit?.phase]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible) return null

  const loading = inlineEdit.phase === 'loading'
  const lineFrom = inlineEdit.range.startLineNumber
  const lineTo = inlineEdit.range.endLineNumber

  const quick = (text) => {
    setInstruction(text)
    void submitInlineEdit(text)
  }

  return (
    <div className="inline-edit-bar">
      <div className="inline-edit-row">
        <span className="target">
          {lineFrom === lineTo ? `line ${lineFrom}` : `lines ${lineFrom}–${lineTo}`}
        </span>
        <input
          ref={inputRef}
          placeholder="Describe the edit… e.g. add error handling"
          value={instruction}
          disabled={loading}
          spellCheck={false}
          onChange={(event) => setInstruction(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && instruction.trim()) void submitInlineEdit(instruction)
            if (event.key === 'Escape') cancelInlineEdit()
          }}
        />
        {loading ? (
          <span className="working">rewriting…</span>
        ) : (
          <button className="btn primary" disabled={!instruction.trim()} onClick={() => void submitInlineEdit(instruction)}>
            Edit
          </button>
        )}
        <button className="btn" onClick={cancelInlineEdit}>
          Esc
        </button>
      </div>

      {!loading && (
        <div className="inline-edit-quick">
          <button onClick={() => quick('Fix any bugs or mistakes in this code')}>Fix</button>
          <button onClick={() => quick('Add clear, concise comments to this code')}>Add comments</button>
          <button onClick={() => quick('Write a unit test for this code, placed after it')}>Write a test</button>
          <button
            onClick={() => {
              // Explain belongs in the chat, with the selection attached.
              cancelInlineEdit()
              const state = useStore.getState()
              if (!state.chatOpen) state.toggleChat()
              void state.sendChat('Explain this code.', { includeFile: true, useCodebase: false })
            }}
          >
            Explain
          </button>
        </div>
      )}
    </div>
  )
}

export function InlineEditReview() {
  const inlineEdit = useStore((state) => state.inlineEdit)
  const acceptInlineEdit = useStore((state) => state.acceptInlineEdit)
  const cancelInlineEdit = useStore((state) => state.cancelInlineEdit)
  const mountRef = useRef(null)

  const visible = inlineEdit?.phase === 'review'

  // Ctrl+Enter accepts, Esc rejects — captured so the diff editor can't eat them.
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        acceptInlineEdit()
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancelInlineEdit()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [visible, acceptInlineEdit, cancelInlineEdit])

  useEffect(() => {
    if (!visible || !mountRef.current) return

    ensureTheme()
    const model = monaco.editor.getModel(monaco.Uri.file(inlineEdit.path))
    const language = model?.getLanguageId() ?? 'plaintext'

    const original = monaco.editor.createModel(inlineEdit.text, language)
    const modified = monaco.editor.createModel(inlineEdit.result, language)

    const diffEditor = monaco.editor.createDiffEditor(mountRef.current, {
      ...EDITOR_OPTIONS,
      readOnly: true,
      renderOverviewRuler: false,
      lineNumbers: 'off'
    })
    diffEditor.setModel({ original, modified })

    return () => {
      diffEditor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible) return null

  return (
    <div className="inline-review">
      <div className="inline-review-header">
        <span className="instruction" title={inlineEdit.instruction}>
          “{inlineEdit.instruction}”
        </span>
        <div className="spacer" />
        <button className="btn" onClick={cancelInlineEdit}>
          Reject (Esc)
        </button>
        <button className="btn primary" onClick={acceptInlineEdit}>
          Accept (Ctrl+Enter)
        </button>
      </div>
      <div className="inline-review-diff" ref={mountRef} />
    </div>
  )
}
