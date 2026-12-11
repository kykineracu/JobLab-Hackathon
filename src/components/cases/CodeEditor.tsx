import { useEffect, useRef, useState } from 'react'
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { Annotation, Compartment, EditorState } from '@codemirror/state'
import { tags } from '@lezer/highlight'

const codeHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [tags.string, tags.regexp], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code-literal)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--muted-foreground)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--code-function)' },
  { tag: tags.invalid, color: 'var(--destructive)' },
])
const editorTheme = EditorView.theme({
  '&': { color: 'var(--foreground)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--code-line)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--code-selection)',
  },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '&.cm-focused .cm-matchingBracket': { color: 'var(--foreground)', backgroundColor: 'var(--code-selection)' },
})

const externalUpdate = Annotation.define<boolean>()

export default function CodeEditor({ value, readOnly, onChange }: {
  value: string
  readOnly: boolean
  onChange: (value: string) => void
}) {
  const target = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const [initial] = useState(value)
  const onChangeRef = useRef(onChange)
  const editable = useRef(new Compartment())

  useEffect(() => { onChangeRef.current = onChange }, [onChange])
  useEffect(() => {
    if (!target.current) return
    const instance = new EditorView({
      parent: target.current,
      doc: initial,
      extensions: [
        lineNumbers(), history(), drawSelection(), highlightActiveLine(), bracketMatching(),
        indentOnInput(), syntaxHighlighting(codeHighlight), editorTheme,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        javascript(),
        editable.current.of([]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          'aria-label': 'Код JavaScript', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(externalUpdate))) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
      ],
    })
    view.current = instance
    return () => { instance.destroy(); view.current = null }
  }, [initial])

  useEffect(() => {
    view.current?.dispatch({ effects: editable.current.reconfigure([
      EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
    ]) })
  }, [readOnly])

  useEffect(() => {
    const instance = view.current
    if (instance && instance.state.doc.toString() !== value) {
      instance.dispatch({
        changes: { from: 0, to: instance.state.doc.length, insert: value },
        annotations: externalUpdate.of(true),
      })
    }
  }, [value])

  return <div ref={target} className="javascript-editor" />
}
