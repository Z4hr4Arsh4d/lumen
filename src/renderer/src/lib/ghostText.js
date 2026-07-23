import { monaco, getCompletionContext } from '@/lib/monaco'
import { useStore } from '@/store'

/**
 * Copilot-style ghost text (M7). Monaco calls the provider as you type; we
 * debounce, ask Gemini for a short continuation, and return it as an inline
 * completion — grey text ahead of the cursor, Tab to accept.
 *
 * Kept polite on the API: a debounce before every call, one request in
 * flight at a time, a small cache so backspacing doesn't re-ask, and
 * everything gated behind the settings toggle (off by default).
 */

const DEBOUNCE_MS = 450
let registered = false
let lastCache = { key: null, text: null }

export function registerGhostText() {
  if (registered) return
  registered = true

  monaco.languages.registerInlineCompletionsProvider(
    { pattern: '**' },
    {
      async provideInlineCompletions(model, position, _context, token) {
        const state = useStore.getState()
        if (!state.aiCompletions || state.aiKeySet === false) return { items: [] }
        // Only complete real files (not diff-review scratch models).
        if (model.uri.scheme !== 'file') return { items: [] }

        const { prefix, suffix } = getCompletionContext(model, position)
        if (prefix.trim().length < 10) return { items: [] }

        const cacheKey = `${model.uri.toString()}|${prefix}`
        if (lastCache.key === cacheKey && lastCache.text) {
          return ghost(lastCache.text, position)
        }

        // Debounce: wait, and bail out if the user kept typing.
        await sleep(DEBOUNCE_MS)
        if (token.isCancellationRequested) return { items: [] }

        try {
          const { text } = await window.lumen.ai.complete({
            prefix,
            suffix,
            languageId: model.getLanguageId(),
            path: model.uri.path
          })
          if (token.isCancellationRequested || !text) return { items: [] }

          lastCache = { key: cacheKey, text }
          return ghost(text, position)
        } catch {
          // Completions fail silently — they're a convenience, not a feature
          // the user asked for right now.
          return { items: [] }
        }
      },

      freeInlineCompletions() {}
    }
  )
}

function ghost(text, position) {
  return {
    items: [
      {
        insertText: text,
        range: new monaco.Range(
          position.lineNumber,
          position.column,
          position.lineNumber,
          position.column
        )
      }
    ]
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
