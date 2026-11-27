// Synced from Upskale Studio (upskaleapp/src/console/constants/studio/cdsl-editor/index.ts). Edit it there, then npm run sync.
import { StateEffect, StateField } from "@codemirror/state";
import { type DecorationSet, Decoration, EditorView } from "@codemirror/view";

export const highlightSource = StateEffect.define<
  { from: number; to: number } | undefined
>();
export const sourceHighlight = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (value, transaction) => {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects)
      if (effect.is(highlightSource)) {
        const range = effect.value;
        next =
          range &&
          range.to > range.from &&
          range.from >= 0 &&
          range.to <= transaction.newDoc.length
            ? Decoration.set([
                Decoration.mark({ class: "cm-source-selected" }).range(
                  range.from,
                  range.to,
                ),
              ])
            : Decoration.none;
      }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});
