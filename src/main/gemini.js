import { getApiKey } from './secrets'

/**
 * A small client for the Gemini REST API — no SDK, just fetch.
 *
 * Two capabilities:
 *   streamChat()  — chat completion streamed as server-sent events (M4)
 *   embedBatch()  — batch embeddings for the RAG index (M5)
 *
 * Model names live here so upgrading is a one-line change.
 */

export const CHAT_MODEL = 'gemini-2.5-flash'
export const EMBEDDING_MODEL = 'gemini-embedding-001'
export const EMBEDDING_DIMENSIONS = 768 // keeps the on-disk index compact

const BASE = 'https://generativelanguage.googleapis.com/v1beta'

function requireKey() {
  const key = getApiKey()
  if (!key) {
    throw new Error('No Gemini API key is set. Add one in the chat panel settings.')
  }
  return key
}

/**
 * Stream a chat completion.
 *
 * @param contents  Gemini `contents` array: [{ role: 'user'|'model', parts: [{ text }] }]
 * @param system    system instruction text
 * @param onText    called with each new text fragment as it arrives
 * @param signal    AbortSignal for cancellation
 */
export async function streamChat({ contents, system, onText, signal }) {
  const key = requireKey()
  const url = `${BASE}/models/${CHAT_MODEL}:streamGenerateContent?alt=sse&key=${key}`

  const response = await fetch(url, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      generationConfig: { temperature: 0.4 }
    })
  })

  if (!response.ok) {
    throw new Error(await describeApiError(response))
  }

  // Parse the SSE stream: lines of `data: {json}` separated by blank lines.
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let newline
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line.startsWith('data:')) continue

      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue

      try {
        const chunk = JSON.parse(payload)
        const text = chunk.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('')
        if (text) onText(text)
      } catch {
        // A partial JSON line split across network chunks — ignore; the SSE
        // format guarantees complete events end with a newline.
      }
    }
  }
}

/**
 * Embed a batch of texts. Returns an array of Float32Array vectors in the
 * same order. The API accepts up to 100 requests per call; callers batch.
 *
 * @param texts     strings to embed
 * @param taskType  'RETRIEVAL_DOCUMENT' for indexed chunks,
 *                  'RETRIEVAL_QUERY' for the user's question
 */
export async function embedBatch(texts, taskType) {
  const key = requireKey()
  const url = `${BASE}/models/${EMBEDDING_MODEL}:batchEmbedContents?key=${key}`

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: texts.map((text) => ({
        model: `models/${EMBEDDING_MODEL}`,
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: EMBEDDING_DIMENSIONS
      }))
    })
  })

  if (!response.ok) {
    throw new Error(await describeApiError(response))
  }

  const data = await response.json()
  return data.embeddings.map((embedding) => Float32Array.from(embedding.values))
}

/**
 * One-shot (non-streamed) generation — used by inline edits and ghost-text
 * completions (M7), where the answer is applied, not read.
 */
export async function generateText({ contents, system, maxOutputTokens = 2048, temperature = 0.3 }) {
  const key = requireKey()
  const url = `${BASE}/models/${CHAT_MODEL}:generateContent?key=${key}`

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      generationConfig: { temperature, maxOutputTokens },
    }),
  })

  if (!response.ok) {
    throw new Error(await describeApiError(response))
  }

  const data = await response.json()
  return (
    data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
  )
}

async function describeApiError(response) {
  let detail = ''
  try {
    const body = await response.json()
    detail = body?.error?.message ?? ''
  } catch {
    /* non-JSON error body */
  }

  if (response.status === 400 && /api key/i.test(detail)) {
    return 'The Gemini API rejected the key. Check it in the chat panel settings.'
  }
  if (response.status === 429) {
    return 'Gemini rate limit reached — wait a moment and try again.'
  }
  return `Gemini API error (${response.status})${detail ? `: ${detail}` : ''}`
}
