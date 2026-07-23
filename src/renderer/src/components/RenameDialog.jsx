import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'

/**
 * The rename preview (M6). Every reference the scope analysis found is
 * listed with its line; nothing is touched until Apply. Enter applies,
 * Escape cancels.
 */
export function RenameDialog() {
  const rename = useStore((state) => state.rename)
  const applyRename = useStore((state) => state.applyRename)
  const cancelRename = useStore((state) => state.cancelRename)
  const [newName, setNewName] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    if (rename) {
      setNewName(rename.name)
      // Focus and select so typing replaces immediately.
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [rename])

  if (!rename) return null

  const valid = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(newName) && newName !== rename.name

  const apply = () => {
    if (valid) applyRename(newName)
  }

  return (
    <div className="modal-backdrop" onMouseDown={cancelRename}>
      <div className="modal rename-dialog" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          Rename <code>{rename.name}</code>
          <span className="modal-subtitle">
            {rename.references.length} reference{rename.references.length === 1 ? '' : 's'} ·{' '}
            {rename.scopeType.replace(/_/g, ' ')}
          </span>
        </div>

        <input
          ref={inputRef}
          className="rename-input"
          value={newName}
          spellCheck={false}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') apply()
            if (event.key === 'Escape') cancelRename()
          }}
        />

        <div className="rename-refs">
          {rename.references.map((reference, index) => (
            <div key={index} className="rename-ref">
              <span className="line-no">{reference.startLine}</span>
              <span className="line-text">{reference.lineText}</span>
              {reference.shorthand && (
                <span className="shorthand-note" title={`{ ${rename.name} } becomes { ${rename.name}: ${newName} }`}>
                  expands
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="modal-actions">
          <button className="btn" onClick={cancelRename}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid} onClick={apply}>
            Rename
          </button>
        </div>
      </div>
    </div>
  )
}
