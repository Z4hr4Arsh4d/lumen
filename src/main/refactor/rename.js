import { grammarKeyFor, parserFor } from './treesitter'

/**
 * Scope-aware rename (M6).
 *
 * "Rename every `x`" via text search is wrong — it hits unrelated variables,
 * strings, and properties. This walks the real syntax tree instead:
 *
 *   1. Find the identifier under the cursor.
 *   2. Walk outward to the innermost scope that *declares* that name — the
 *      binding scope.
 *   3. Collect every reference to the name inside that scope, skipping any
 *      nested scope that re-declares (shadows) it, and skipping look-alikes
 *      that aren't the variable at all: `obj.x`, object keys, `f(x=1)`
 *      keyword names in Python.
 *
 * Deliberately scoped (the roadmap's advice): a limited rename done
 * correctly, within one file, for JS/TS/JSX and Python. JS shorthand
 * properties are handled by expansion — renaming `x` in `{ x }` produces
 * `{ x: newName }`, which preserves the object's shape.
 *
 * Known simplifications, documented rather than hidden: `var` hoisting is
 * approximated by block scope, and Python `global`/`nonlocal` make the
 * declaring scope defer outward. The preview dialog is the safety net —
 * every edit is shown before anything is applied.
 */

// ---------------------------------------------------------------------------
// Per-language grammar knowledge
// ---------------------------------------------------------------------------

const JS_CONFIG = {
  identifierTypes: new Set([
    'identifier',
    'type_identifier',
    'shorthand_property_identifier',
    'shorthand_property_identifier_pattern'
  ]),
  scopeTypes: new Set([
    'program',
    'function_declaration',
    'generator_function_declaration',
    'function_expression',
    'generator_function',
    'arrow_function',
    'method_definition',
    'class_body',
    'statement_block',
    'for_statement',
    'for_in_statement',
    'catch_clause'
  ]),

  /** Does `scope` itself declare `name`? (No descending into nested scopes.) */
  declares(scope, name) {
    let found = false

    visitWithinScope(scope, this.scopeTypes, (node) => {
      if (found) return false

      // const/let/var and destructuring patterns
      if (node.type === 'variable_declarator') {
        const target = node.childForFieldName('name')
        if (target && patternDeclares(target, name, this.scopeTypes)) found = true
      }

      // function foo / class Foo (declared into the *enclosing* scope)
      if (
        (node.type === 'function_declaration' ||
          node.type === 'generator_function_declaration' ||
          node.type === 'class_declaration') &&
        node.childForFieldName('name')?.text === name
      ) {
        found = true
      }

      // import { a, b as c }, import d, import * as e
      if (node.type === 'import_specifier') {
        const alias = node.childForFieldName('alias') ?? node.childForFieldName('name')
        if (alias?.text === name) found = true
      }
      if (node.type === 'namespace_import' || node.type === 'import_clause') {
        for (const child of node.namedChildren) {
          if (child.type === 'identifier' && child.text === name) found = true
        }
      }

      return true
    })

    if (found) return true

    // Parameters and catch bindings declare into the function/catch scope.
    const params =
      scope.childForFieldName?.('parameters') ?? scope.childForFieldName?.('parameter')
    if (params && patternDeclares(params, name, this.scopeTypes)) return true

    // Arrow functions can have a bare single parameter: x => ...
    if (scope.type === 'arrow_function') {
      const parameter = scope.childForFieldName('parameter')
      if (parameter?.type === 'identifier' && parameter.text === name) return true
    }

    return false
  },

  /** Is this identifier node an actual reference to the variable `name`? */
  isReference(node, name) {
    if (node.text !== name) return false
    if (!this.identifierTypes.has(node.type)) return false
    // `obj.x` / `{ x: 1 }` keys are property_identifier — a different node
    // type entirely, so the grammar excludes them for us.
    return true
  },

  /** Shorthand `{ x }` must become `{ x: newName }` to keep the key. */
  replacementFor(node, name, newName) {
    if (
      node.type === 'shorthand_property_identifier' ||
      node.type === 'shorthand_property_identifier_pattern'
    ) {
      return `${name}: ${newName}`
    }
    return newName
  }
}

const PYTHON_CONFIG = {
  identifierTypes: new Set(['identifier']),
  scopeTypes: new Set([
    'module',
    'function_definition',
    'lambda',
    'class_definition',
    'list_comprehension',
    'set_comprehension',
    'dictionary_comprehension',
    'generator_expression'
  ]),

  declares(scope, name) {
    // `global x` / `nonlocal x` mean this scope does NOT own the binding.
    let deferred = false
    let found = false

    visitWithinScope(scope, this.scopeTypes, (node) => {
      if (
        (node.type === 'global_statement' || node.type === 'nonlocal_statement') &&
        node.namedChildren.some((child) => child.text === name)
      ) {
        deferred = true
      }

      if (node.type === 'assignment' || node.type === 'augmented_assignment') {
        const left = node.childForFieldName('left')
        if (left && targetDeclares(left, name)) found = true
      }
      if (node.type === 'named_expression') {
        // walrus: (x := ...)
        if (node.childForFieldName('name')?.text === name) found = true
      }
      if (
        (node.type === 'function_definition' || node.type === 'class_definition') &&
        node.childForFieldName('name')?.text === name
      ) {
        found = true
      }
      if (node.type === 'for_statement' || node.type === 'for_in_clause') {
        const left = node.childForFieldName('left')
        if (left && targetDeclares(left, name)) found = true
      }
      if (node.type === 'as_pattern') {
        const alias = node.childForFieldName('alias')
        if (alias?.text === name || alias?.namedChildren?.some((child) => child.text === name)) {
          found = true
        }
      }
      if (node.type === 'aliased_import') {
        if (node.childForFieldName('alias')?.text === name) found = true
      }
      if (node.type === 'import_statement' || node.type === 'import_from_statement') {
        // `import x` / `from m import x` bind a plain name (aliases handled above).
        for (const child of node.namedChildren) {
          if (child.type === 'dotted_name' && child.namedChildren.length === 1) {
            if (child.namedChildren[0].text === name) found = true
          }
        }
      }
      return true
    })

    if (deferred) return false
    if (found) return true

    const params = scope.childForFieldName?.('parameters')
    if (params && targetDeclares(params, name)) return true

    return false
  },

  isReference(node, name) {
    if (node.type !== 'identifier' || node.text !== name) return false

    const parent = node.parent
    if (!parent) return true

    // obj.x — the attribute, not the variable
    if (parent.type === 'attribute' && parent.childForFieldName('attribute')?.id === node.id) {
      return false
    }
    // f(x=1) — the keyword name belongs to the callee's signature
    if (parent.type === 'keyword_argument' && parent.childForFieldName('name')?.id === node.id) {
      return false
    }
    // module paths in imports (`import a.b.c`) aren't local variables,
    // except a single-segment `import x`, which does bind `x`.
    if (parent.type === 'dotted_name' && isInsideImport(parent)) {
      if (parent.namedChildren.length > 1) return false
    }

    return true
  },

  replacementFor(_node, _name, newName) {
    return newName
  }
}

function isInsideImport(node) {
  for (let current = node; current; current = current.parent) {
    if (current.type === 'import_statement' || current.type === 'import_from_statement') return true
  }
  return false
}

/** Walk `scope` without descending into nested scopes (other than the root). */
function visitWithinScope(scope, scopeTypes, visit) {
  const stack = [...scope.namedChildren]
  while (stack.length > 0) {
    const node = stack.pop()
    if (visit(node) === false) return
    if (scopeTypes.has(node.type)) continue // a nested scope: don't enter
    stack.push(...node.namedChildren)
  }
}

/** Does a JS binding pattern (identifier / destructuring / params) bind `name`? */
function patternDeclares(pattern, name, scopeTypes) {
  if (pattern.type === 'identifier' && pattern.text === name) return true

  const stack = [...pattern.namedChildren]
  while (stack.length > 0) {
    const node = stack.pop()
    if (scopeTypes.has(node.type)) continue // e.g. a default value that's an arrow fn
    if (
      (node.type === 'identifier' || node.type === 'shorthand_property_identifier_pattern') &&
      node.text === name
    ) {
      // In `{ key: value }` patterns only the value side binds a variable.
      const parent = node.parent
      if (parent?.type === 'pair_pattern' && parent.childForFieldName('key')?.id === node.id) {
        continue
      }
      return true
    }
    stack.push(...node.namedChildren)
  }
  return false
}

/** Does a Python assignment/for/params target bind `name`? */
function targetDeclares(target, name) {
  if (target.type === 'identifier' && target.text === name) return true
  const stack = [...target.namedChildren]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node.type === 'identifier' && node.text === name) {
      // In parameters, `def f(x=y)` — y is a reference, x a binding.
      const parent = node.parent
      if (
        parent?.type === 'default_parameter' &&
        parent.childForFieldName('value')?.id === node.id
      ) {
        continue
      }
      return true
    }
    stack.push(...node.namedChildren)
  }
  return false
}

// ---------------------------------------------------------------------------
// The public analysis
// ---------------------------------------------------------------------------

export async function analyzeRename({ content, languageId, path, offset }) {
  const grammarKey = grammarKeyFor(languageId, path)
  if (!grammarKey) {
    return { ok: false, reason: 'Rename works in JavaScript, TypeScript, and Python files.' }
  }

  const config = grammarKey === 'python' ? PYTHON_CONFIG : JS_CONFIG
  const parser = await parserFor(grammarKey)

  try {
    const tree = parser.parse(content)
    let node = tree.rootNode.descendantForIndex(offset)

    // A cursor just after the identifier still counts.
    if (node && !config.identifierTypes.has(node.type) && offset > 0) {
      node = tree.rootNode.descendantForIndex(offset - 1)
    }
    if (!node || !config.identifierTypes.has(node.type)) {
      return { ok: false, reason: 'Place the cursor on a variable, function, or class name.' }
    }

    const name = node.text

    // Innermost enclosing scope that declares the name = the binding scope.
    let bindingScope = null
    for (let current = node.parent; current; current = current.parent) {
      if (config.scopeTypes.has(current.type) && config.declares(current, name)) {
        bindingScope = current
        break
      }
    }
    // Nothing declares it (a global, an undeclared name): rename across the file.
    if (!bindingScope) bindingScope = tree.rootNode

    // Collect references, skipping shadowing scopes.
    const references = []
    const stack = [bindingScope]
    while (stack.length > 0) {
      const current = stack.pop()

      if (
        current.id !== bindingScope.id &&
        config.scopeTypes.has(current.type) &&
        config.declares(current, name)
      ) {
        continue // shadowed: a different variable with the same name
      }

      if (config.isReference(current, name)) {
        references.push(current)
      }

      stack.push(...current.namedChildren)
    }

    references.sort((a, b) => a.startIndex - b.startIndex)

    const lines = content.split('\n')
    return {
      ok: true,
      name,
      scopeType: bindingScope.type,
      references: references.map((reference) => ({
        startLine: reference.startPosition.row + 1,
        startColumn: reference.startPosition.column + 1,
        endLine: reference.endPosition.row + 1,
        endColumn: reference.endPosition.column + 1,
        shorthand:
          config.replacementFor(reference, name, '\u0000') !== '\u0000'
            ? true
            : false,
        lineText: (lines[reference.startPosition.row] ?? '').trim().slice(0, 120)
      }))
    }
  } finally {
    parser.delete()
  }
}

/** Compute the replacement text for one reference. */
export function replacementText(reference, name, newName) {
  return reference.shorthand ? `${name}: ${newName}` : newName
}
