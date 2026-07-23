import { useEffect, useState } from 'react'
import { marked } from 'marked'
import { monaco } from '@/lib/monaco'

/**
 * Renders the assistant's markdown safely: marked only *tokenizes*, and we
 * build React elements from the tokens — model output never reaches
 * innerHTML. The one exception is code blocks, whose HTML comes from
 * Monaco's own colorizer (which escapes its input).
 */

export function Markdown({ text }) {
  const tokens = marked.lexer(text)
  return <div className="markdown">{renderTokens(tokens)}</div>
}

function renderTokens(tokens) {
  return tokens.map((token, index) => <Block key={index} token={token} />)
}

function Block({ token }) {
  switch (token.type) {
    case 'heading': {
      const Tag = `h${Math.min(6, token.depth + 2)}` // h1 -> h3 etc: chat-sized headings
      return <Tag>{renderInline(token.tokens)}</Tag>
    }
    case 'paragraph':
      return <p>{renderInline(token.tokens)}</p>
    case 'code':
      return <CodeBlock code={token.text} lang={token.lang} />
    case 'blockquote':
      return <blockquote>{renderTokens(token.tokens)}</blockquote>
    case 'list': {
      const Tag = token.ordered ? 'ol' : 'ul'
      return (
        <Tag>
          {token.items.map((item, index) => (
            <li key={index}>{renderTokens(item.tokens)}</li>
          ))}
        </Tag>
      )
    }
    case 'hr':
      return <hr />
    case 'table':
      // Keep tables simple: render as preformatted text.
      return <pre className="md-pre">{token.raw}</pre>
    case 'space':
      return null
    case 'text':
      return <p>{token.tokens ? renderInline(token.tokens) : token.text}</p>
    default:
      return <p>{token.raw ?? ''}</p>
  }
}

function renderInline(tokens = []) {
  return tokens.map((token, index) => {
    switch (token.type) {
      case 'strong':
        return <strong key={index}>{renderInline(token.tokens)}</strong>
      case 'em':
        return <em key={index}>{renderInline(token.tokens)}</em>
      case 'del':
        return <del key={index}>{renderInline(token.tokens)}</del>
      case 'codespan':
        return <code key={index}>{token.text}</code>
      case 'link':
        return (
          // window.open is routed through main's window-open handler, which
          // denies in-app navigation and opens the system browser instead.
          <a
            key={index}
            href={token.href}
            onClick={(event) => {
              event.preventDefault()
              window.open(token.href)
            }}
          >
            {renderInline(token.tokens)}
          </a>
        )
      case 'br':
        return <br key={index} />
      default:
        return <span key={index}>{token.text ?? token.raw ?? ''}</span>
    }
  })
}

const LANGUAGE_ALIASES = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  yml: 'yaml',
  md: 'markdown'
}

function CodeBlock({ code, lang }) {
  const [html, setHtml] = useState(null)
  const [copied, setCopied] = useState(false)

  // Colorize with Monaco, debounced so a streaming block isn't re-tokenized
  // on every chunk — it renders plain until the text settles.
  useEffect(() => {
    let cancelled = false
    const language = LANGUAGE_ALIASES[lang] ?? lang ?? 'plaintext'

    const timer = setTimeout(() => {
      monaco.editor
        .colorize(code, language, { tabSize: 2 })
        .then((colorized) => {
          if (!cancelled) setHtml(colorized)
        })
        .catch(() => undefined)
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code, lang])

  const copy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="code-block">
      <div className="code-block-bar">
        <span>{lang || 'code'}</span>
        <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      {html ? (
        <pre className="md-pre" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="md-pre">{code}</pre>
      )}
    </div>
  )
}
