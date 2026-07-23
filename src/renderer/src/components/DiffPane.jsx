import { useEffect, useRef } from 'react'
import { EDITOR_OPTIONS, ensureTheme, monaco } from '@/lib/monaco'
import { useStore } from '@/store'
import { Icon } from './Icon'

/**
 * Read-only side-by-side diff for a file from the source-control panel.
 * Left: the previous version (index or HEAD). Right: the newer one.
 */
export function DiffPane({ target }) {
  const mountRef = useRef(null)
  const closeDiff = useStore((state) => state.closeDiff)
  const showError = useStore((state) => state.showError)

  useEffect(() => {
    const host = mountRef.current
    if (!host) return

    ensureTheme()
    const diffEditor = monaco.editor.createDiffEditor(host, {
      ...EDITOR_OPTIONS,
      readOnly: true,
      renderOverviewRuler: false,
      enableSplitViewResizing: true,
    })

    let original = null
    let modified = null
    let cancelled = false

    void (async () => {
      try {
        const diff = await window.lumen.git.diff(target.path, target.staged)
        if (cancelled) return

        // Infer the language from the file extension via a throwaway URI.
        const language =
          monaco.languages
            .getLanguages()
            .find((lang) => lang.extensions?.some((ext) => target.path.endsWith(ext)))?.id ??
          'plaintext'

        original = monaco.editor.createModel(diff.original, language)
        modified = monaco.editor.createModel(diff.modified, language)
        diffEditor.setModel({ original, modified })
      } catch (error) {
        showError(`Couldn't load diff: ${String(error)}`)
      }
    })()

    return () => {
      cancelled = true
      diffEditor.dispose()
      original?.dispose()
      modified?.dispose()
    }
  }, [target.path, target.staged, showError])

  return (
    <>
      <div className="diff-header">
        <span>{target.staged ? 'staged' : 'changes'}</span>
        <span className="path">{target.path}</span>
        <button className="icon-btn close" aria-label="Close diff" onClick={closeDiff}>
          <Icon name="close" size={13} />
        </button>
      </div>
      <div className="editor-host">
        <div ref={mountRef} className="monaco-mount" />
      </div>
    </>
  )
}
