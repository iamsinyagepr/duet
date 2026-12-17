// A custom widget's own code in the code panel: custom/<Name>.tsx (React,
// for the website) or custom/<Name>.dart (Flutter, for the apps). Plain
// CodeMirror with TypeScript or Dart colouring: the site's and the app's own
// builds check it, not Duet's language service.
import { indentWithTab } from "@codemirror/commands";
import { StreamLanguage } from "@codemirror/language";
import { dart } from "@codemirror/legacy-modes/mode/clike";
import { typescript } from "@codemirror/legacy-modes/mode/javascript";
import { EditorView, keymap } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo } from "react";

const languages = {
  tsx: StreamLanguage.define(typescript),
  dart: StreamLanguage.define(dart),
};

export function CustomCode({
  value,
  language,
  theme,
  wrap,
  onChange,
  onCursor,
}: {
  value: string;
  language: "tsx" | "dart";
  theme: "light" | "dark";
  wrap: boolean;
  onChange(source: string): void;
  onCursor(position: { line: number; column: number }): void;
}) {
  const extensions = useMemo(
    () => [
      languages[language],
      keymap.of([indentWithTab]),
      ...(wrap ? [EditorView.lineWrapping] : []),
      EditorView.updateListener.of((update) => {
        if (!update.selectionSet && !update.docChanged) return;
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        onCursor({ line: line.number, column: head - line.from + 1 });
      }),
    ],
    // onCursor is App's, steady enough: a new one each render would rebuild the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [language, wrap],
  );
  return (
    <CodeMirror
      className="duet-custom-code"
      value={value}
      height="100%"
      theme={theme}
      extensions={extensions}
      basicSetup={{ foldGutter: true, highlightActiveLine: true, autocompletion: false }}
      onChange={onChange}
    />
  );
}

/** A new custom widget's code: what Custom(name:) draws, ready to fill in. */
export function customStarter(name: string, language: "tsx" | "dart"): string {
  if (language === "tsx")
    return `// ${name}: Custom(name: "${name}") on the website. A React component, given
// values (the record Custom was given) and onEvent (runs Custom's onEvent with
// what it's sent, as event). The theme's colours are CSS variables.
type Props = { values?: Record<string, any>; onEvent?: (event: Record<string, unknown>) => void };

export default function ${name}({ values = {}, onEvent }: Props) {
  return (
    <button
      type="button"
      style={{ padding: 12, borderRadius: 8, border: "1px solid var(--studio-border)", color: "var(--studio-text)", background: "var(--studio-surface)" }}
      onClick={() => onEvent?.({ value: values.label ?? "${name}" })}
    >
      {String(values.label ?? "${name}")}
    </button>
  );
}
`;
  return `// ${name}: Custom(name: "${name}") in the apps. A Flutter widget, given values
// (the record Custom was given) and onEvent (runs Custom's onEvent with what
// it's sent, as event). Colours from the theme.
import 'package:flutter/material.dart';

import '../studio_runtime.dart';

class ${name} extends StatelessWidget {
  const ${name}({super.key, this.values = const {}, this.onEvent});
  final Map<String, dynamic> values;
  final StudioAction? onEvent;

  @override
  Widget build(BuildContext context) {
    final label = (values['label'] ?? '${name}').toString();
    return OutlinedButton(
      onPressed: () => onEvent?.call({'value': label}),
      child: Text(label),
    );
  }
}
`;
}
