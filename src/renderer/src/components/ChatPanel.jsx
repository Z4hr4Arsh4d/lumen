import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { basename } from '@/lib/paths'
import { Icon } from './Icon'
import { Markdown } from './Markdown'

/**
 * The M4/M5 panel: chat with Gemini about the open file, a selection, or —
 * once the index is built — the entire codebase.
 */
export function ChatPanel() {
  const aiKeySet = useStore((state) => state.aiKeySet)
  const [showSettings, setShowSettings] = useState(false)
  const refreshAiKeyStatus = useStore((state) => state.refreshAiKeyStatus)

  useEffect(() => {
    if (aiKeySet === null) void refreshAiKeyStatus()
  }, [aiKeySet, refreshAiKeyStatus])

  const needsSetup = aiKeySet === false

  return (
    <div className="chat-panel">
      <div className="chat-header">
        <span className="title">Assistant</span>
        <IndexChip />
        <div className="spacer" />
        <button
          className={`icon-btn ${showSettings ? 'active' : ''}`}
          title="Assistant settings"
          onClick={() => setShowSettings((value) => !value)}
        >
          <Icon name="gear" size={14} />
        </button>
        <button
          className="icon-btn"
          title="Close panel"
          onClick={() => useStore.getState().toggleChat()}
        >
          <Icon name="close" size={13} />
        </button>
      </div>

      {needsSetup || showSettings ? (
        <SettingsView onDone={() => setShowSettings(false)} />
      ) : (
        <ConversationView />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Index status chip in the header
// ---------------------------------------------------------------------------

function IndexChip() {
  const ragStatus = useStore((state) => state.ragStatus)
  const ragProgress = useStore((state) => state.ragProgress)

  if (ragProgress) {
    const { done, total } = ragProgress
    return <span className="chip building">indexing {total ? `${done}/${total}` : '…'}</span>
  }
  if (ragStatus?.state === 'ready') {
    return <span className="chip ready" title={`${ragStatus.chunkCount} chunks indexed`}>codebase ready</span>
  }
  return null
}

// ---------------------------------------------------------------------------
// Settings: API key + codebase index
// ---------------------------------------------------------------------------

function SettingsView({ onDone }) {
  const aiKeySet = useStore((state) => state.aiKeySet)
  const ragStatus = useStore((state) => state.ragStatus)
  const ragProgress = useStore((state) => state.ragProgress)
  const root = useStore((state) => state.root)
  const aiCompletions = useStore((state) => state.aiCompletions)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const showError = useStore((state) => state.showError)

  const save = async () => {
    if (!key.trim()) return
    setSaving(true)
    try {
      await useStore.getState().saveApiKey(key.trim())
      setKey('')
      onDone()
    } catch (error) {
      showError(String(error?.message ?? error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="chat-settings">
      <section>
        <h3>Gemini API key</h3>
        <p className="hint">
          {aiKeySet
            ? 'A key is saved. Paste a new one to replace it.'
            : 'Paste a key from Google AI Studio to enable the assistant.'}
        </p>
        <div className="key-row">
          <input
            type="password"
            placeholder="AIza…"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save()
            }}
          />
          <button className="btn primary" disabled={saving || !key.trim()} onClick={() => void save()}>
            Save
          </button>
        </div>
        <p className="hint">
          Stored encrypted on this machine, in the main process only — it never enters the UI,
          your project folder, or git.
        </p>
      </section>

      <section>
        <h3>AI completions</h3>
        <p className="hint">
          Ghost-text suggestions while you type (Tab to accept). Off by default — every pause
          in typing costs one API call, which adds up on free-tier rate limits.
        </p>
        <button className="btn" onClick={() => useStore.getState().toggleCompletions()}>
          {aiCompletions ? 'Disable completions' : 'Enable completions'}
        </button>
      </section>

      <section>
        <h3>Codebase index</h3>
        <p className="hint">
          Indexing embeds your project so the assistant can answer questions about the whole
          repository, not just the open file. Only changed files are re-embedded on later runs.
        </p>
        {ragStatus?.state === 'ready' && (
          <p className="hint">
            Indexed: {ragStatus.fileCount} files, {ragStatus.chunkCount} chunks.
          </p>
        )}
        <button
          className="btn"
          disabled={!root || !aiKeySet || Boolean(ragProgress)}
          onClick={() => void useStore.getState().buildIndex()}
        >
          {ragProgress
            ? `Indexing ${ragProgress.total ? `${ragProgress.done}/${ragProgress.total}` : '…'}`
            : ragStatus?.state === 'ready'
              ? 'Re-index codebase'
              : 'Build index'}
        </button>
        {!root && <p className="hint">Open a folder first.</p>}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Conversation
// ---------------------------------------------------------------------------

function ConversationView() {
  const messages = useStore((state) => state.chatMessages)
  const streaming = useStore((state) => state.chatStreamingId !== null || state.chatAwaiting)
  const listRef = useRef(null)
  const pinnedToBottom = useRef(true)

  // Follow the stream, but only if the user hasn't scrolled up to read.
  useEffect(() => {
    const list = listRef.current
    if (list && pinnedToBottom.current) list.scrollTop = list.scrollHeight
  }, [messages])

  const onScroll = () => {
    const list = listRef.current
    if (!list) return
    pinnedToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40
  }

  return (
    <>
      <div className="chat-messages" ref={listRef} onScroll={onScroll}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <p>Ask about the open file, a selection, or the whole codebase.</p>
            <p className="hint">
              Attach context with the toggles below the message box. Build the codebase index in
              settings <Icon name="gear" size={11} /> to unlock repository-wide questions.
            </p>
          </div>
        )}

        {messages.map((message, index) => (
          <Message key={index} message={message} />
        ))}

        {streaming && <div className="chat-thinking">…</div>}
      </div>

      <Composer streaming={streaming} />
    </>
  )
}

function Message({ message }) {
  if (message.role === 'user') {
    return <div className="msg user">{message.text}</div>
  }

  return (
    <div className="msg assistant">
      {message.contextFiles?.length > 0 && (
        <div className="context-files" title="Code retrieved from the index for this answer">
          {message.contextFiles.map((file, index) => (
            <span key={index} className="context-chip">
              {file.path}:{file.startLine}
            </span>
          ))}
        </div>
      )}
      {message.text && <Markdown text={message.text} />}
      {message.error && <div className="msg-error">{message.error}</div>}
    </div>
  )
}

function Composer({ streaming }) {
  const [text, setText] = useState('')
  const [includeFile, setIncludeFile] = useState(true)
  const [useCodebase, setUseCodebase] = useState(false)
  const activePath = useStore((state) => state.activePath)
  const ragReady = useStore((state) => state.ragStatus?.state === 'ready')
  const textareaRef = useRef(null)

  const send = () => {
    if (streaming) return
    const value = text
    setText('')
    void useStore.getState().sendChat(value, {
      includeFile: includeFile && Boolean(activePath),
      useCodebase: useCodebase && ragReady
    })
  }

  return (
    <div className="chat-composer">
      <div className="composer-toggles">
        <button
          className={`toggle ${includeFile && activePath ? 'on' : ''}`}
          disabled={!activePath}
          title={activePath ? 'Attach the active file (or your selection) to the question' : 'Open a file to attach it'}
          onClick={() => setIncludeFile((value) => !value)}
        >
          {activePath ? basename(activePath) : 'no file'}
        </button>
        <button
          className={`toggle ${useCodebase && ragReady ? 'on' : ''}`}
          disabled={!ragReady}
          title={ragReady ? 'Search the codebase index for relevant code' : 'Build the index in settings first'}
          onClick={() => setUseCodebase((value) => !value)}
        >
          codebase
        </button>
        <div className="spacer" />
        <button className="toggle" title="Clear conversation" onClick={() => useStore.getState().clearChat()}>
          clear
        </button>
      </div>

      <div className="composer-row">
        <textarea
          ref={textareaRef}
          rows={3}
          placeholder="Ask the assistant… (Enter to send, Shift+Enter for a new line)"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }}
        />
        {streaming ? (
          <button
            className="send-btn stop"
            title="Stop generating"
            onClick={() => useStore.getState().cancelChat()}
          >
            <Icon name="stop" size={14} />
          </button>
        ) : (
          <button className="send-btn" title="Send" disabled={!text.trim()} onClick={send}>
            <Icon name="send" size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
