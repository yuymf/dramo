import { useEffect, useRef, type RefObject } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  lineNumbers,
  placeholder,
  highlightActiveLine,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";

const lines = EditorView.decorations.compute(["doc"], (state) => {
  const ranges = new RangeSetBuilder<Decoration>();
  for (let i = 1; i <= state.doc.lines; i++) {
    const { text, from } = state.doc.line(i);
    const kind = /^\s*==/.test(text)
      ? "knot"
      : /^\s*[+*]/.test(text)
        ? "choice"
        : /^\s*(VAR |LIST |~|->|\/\/)/.test(text)
          ? "logic"
          : null;
    if (kind) ranges.add(from, from, Decoration.line({ class: "ink-" + kind }));
  }
  return ranges.finish();
});

export function InkEditor({
  initial,
  editor,
  onEdit,
  onCursor,
}: {
  initial: string;
  editor: RefObject<EditorView | null>;
  onEdit: (text: string) => void;
  onCursor: (line: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const change = useRef(onEdit);
  const start = useRef(initial);
  useEffect(() => {
    change.current = onEdit;
  });
  useEffect(() => {
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: start.current,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          lines,
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "Ink 剧本正文", spellcheck: "false" }),
          placeholder("写下第一句对白，或从上方插入一个分支。"),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) change.current(update.state.doc.toString());
            if (update.docChanged || update.selectionSet) {
              onCursor(update.state.doc.lineAt(update.state.selection.main.head).number);
            }
          }),
        ],
      }),
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [editor, onCursor]);
  return <div ref={container} className="game-code" />;
}
