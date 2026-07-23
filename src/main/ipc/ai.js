import { ipcMain } from 'electron'
import { streamChat, generateText } from '../gemini'
import { getApiKey, setApiKey, clearApiKey } from '../secrets'
import { ragIndex } from '../rag/indexer'

/**
 * The AI channels. The renderer sends a question plus optional context
 * flags; everything sensitive — the key, the API call, the retrieval —
 * happens here in main.
 *
 * Streaming protocol: `ai:chat` starts a request and immediately returns an
 * id. Main then emits, targeted at the requesting window:
 *   'ai:context' (id, files)   which codebase chunks were retrieved (if any)
 *   'ai:chunk'   (id, text)    each streamed fragment
 *   'ai:done'    (id)
 *   'ai:error'   (id, message)
 */

const SYSTEM_PROMPT = [
  "You are Lumen's coding assistant, built into a local code editor.",
  'Be direct and concise. Use markdown, with fenced code blocks for code.',
  'When workspace context is provided, ground your answer in it and cite the',
  'relevant file paths (with line ranges when useful). If the provided context',
  "doesn't contain the answer, say so instead of guessing."
].join(' ')

const MAX_FILE_CONTEXT_CHARS = 16_000

const activeRequests = new Map() // id -> AbortController
let nextRequestId = 1

export function registerAiHandlers() {
  // --- Key management ------------------------------------------------------

  ipcMain.handle('ai:key-status', () => ({ hasKey: Boolean(getApiKey()) }))

  ipcMain.handle('ai:set-key', (_event, key) => {
    setApiKey(key)
    return { hasKey: true }
  })

  ipcMain.handle('ai:clear-key', () => {
    clearApiKey()
    return { hasKey: Boolean(getApiKey()) } // env var may still provide one
  })

  // --- Chat ----------------------------------------------------------------

  ipcMain.handle('ai:chat', (event, request) => {
    const id = nextRequestId++
    const controller = new AbortController()
    activeRequests.set(id, controller)

    const sender = event.sender
    const send = (channel, ...args) => {
      if (!sender.isDestroyed()) sender.send(channel, id, ...args)
    }

    // Fire and forget — the invoke resolves with the id right away and the
    // answer arrives as events.
    void (async () => {
      try {
        const { contents, contextFiles } = await buildPrompt(request)
        send('ai:context', contextFiles)

        await streamChat({
          contents,
          system: SYSTEM_PROMPT,
          signal: controller.signal,
          onText: (text) => send('ai:chunk', text)
        })

        send('ai:done')
      } catch (error) {
        if (controller.signal.aborted) {
          send('ai:done')
        } else {
          send('ai:error', String(error?.message ?? error))
        }
      } finally {
        activeRequests.delete(id)
      }
    })()

    return id
  })

  ipcMain.on('ai:cancel', (_event, id) => {
    activeRequests.get(id)?.abort()
  })

  // --- Inline edits (M7): selection + instruction -> replacement code -----

  ipcMain.handle('ai:edit', async (_event, { code, instruction, languageId, path }) => {
    const system = [
      'You are a precise code editing engine inside a code editor.',
      "Rewrite the user's code according to the instruction.",
      'Respond with ONLY the rewritten code — no explanations, no markdown fences,',
      'no surrounding prose. Preserve the original indentation style and only',
      'change what the instruction requires.',
    ].join(' ')

    const prompt = [
      `File: ${path ?? 'untitled'} (${languageId ?? 'plaintext'})`,
      '',
      'Code to edit:',
      code,
      '',
      `Instruction: ${instruction}`,
    ].join('\n')

    const raw = await generateText({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      system,
      temperature: 0.2,
    })

    return { code: stripFences(raw).replace(/\s+$/, '') }
  })

  // --- Ghost-text completions (M7) ----------------------------------------

  ipcMain.handle('ai:complete', async (_event, { prefix, suffix, languageId, path }) => {
    const system = [
      'You are a code completion engine. The user\'s cursor is at <CURSOR>.',
      'Respond with ONLY the code to insert at the cursor — no explanations,',
      'no markdown fences, no repetition of the code before the cursor.',
      'Keep it short: complete the current statement or block, at most a few lines.',
      'If nothing sensible can be inserted, respond with an empty string.',
    ].join(' ')

    const prompt = `File: ${path ?? 'untitled'} (${languageId ?? 'plaintext'})\n\n${prefix}<CURSOR>${suffix}`

    const raw = await generateText({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      system,
      temperature: 0.15,
      maxOutputTokens: 200,
    })

    return { text: stripFences(raw).replace(/\s+$/, '') }
  })

  // --- RAG index -----------------------------------------------------------

  ipcMain.handle('rag:status', () => ragIndex.status())

  ipcMain.handle('rag:build', async (event) => {
    const sender = event.sender
    return ragIndex.build((progress) => {
      if (!sender.isDestroyed()) sender.send('rag:progress', progress)
    })
  })
}

/**
 * Assemble the Gemini `contents` array for one turn:
 * prior conversation, then a final user message that stacks
 * [retrieved codebase chunks] + [active file / selection] + the question.
 */
async function buildPrompt({ history = [], message, file = null, useCodebase = false }) {
  const contents = history
    .filter((turn) => turn.text)
    .map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }]
    }))

  const sections = []
  let contextFiles = []

  if (useCodebase) {
    const chunks = await ragIndex.query(message)
    if (chunks.length > 0) {
      contextFiles = chunks.map(({ path, startLine, endLine }) => ({ path, startLine, endLine }))
      const rendered = chunks
        .map(
          (chunk) =>
            `--- ${chunk.path} (lines ${chunk.startLine}-${chunk.endLine}) ---\n${chunk.text}`
        )
        .join('\n\n')
      sections.push(`Relevant code from the workspace:\n\n${rendered}`)
    }
  }

  if (file?.content) {
    const label = file.selection ? `the user's current selection in ${file.path}` : `the user's active file ${file.path}`
    const body = (file.selection ?? file.content).slice(0, MAX_FILE_CONTEXT_CHARS)
    sections.push(`For reference, ${label}:\n\n\`\`\`\n${body}\n\`\`\``)
  }

  sections.push(message)
  contents.push({ role: 'user', parts: [{ text: sections.join('\n\n') }] })

  return { contents, contextFiles }
}

/** Models love to wrap code in ``` fences even when told not to. */
function stripFences(text) {
  const trimmed = text.trim()
  const match = trimmed.match(/^```[a-zA-Z0-9]*\n([\s\S]*?)\n?```$/)
  return match ? match[1] : trimmed
}
