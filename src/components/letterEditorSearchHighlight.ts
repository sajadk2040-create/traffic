import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findDemoLetterMatches, type DemoTextMatch } from './letterEditorSearch';

type SearchHighlightState = { query: string; matches: DemoTextMatch[]; decorations: DecorationSet };
export const demoSearchHighlightKey = new PluginKey<SearchHighlightState>('demoLetterSearchHighlight');
function decorationsFor(state: EditorState, matches: DemoTextMatch[]): DecorationSet {
  const selection = state.selection;
  return DecorationSet.create(state.doc, matches.map(match => Decoration.inline(match.from, match.to, {
    class: match.from === selection.from && match.to === selection.to ? 'letter-search-match letter-search-match-active' : 'letter-search-match',
  })));
}
/** Display-only decorations: no persistent marks, editor content or undo entries. */
export function demoSearchHighlightPlugin(): Plugin<SearchHighlightState> {
  return new Plugin<SearchHighlightState>({
    key: demoSearchHighlightKey,
    state: {
      init: () => ({ query: '', matches: [], decorations: DecorationSet.empty }),
      apply(transaction, previous, _oldState, nextState) {
        const requested = transaction.getMeta(demoSearchHighlightKey) as string | undefined;
        const query = typeof requested === 'string' ? requested : previous.query;
        if (query !== previous.query || transaction.docChanged) {
          const matches = findDemoLetterMatches(nextState.doc, query).matches;
          return { query, matches, decorations: decorationsFor(nextState, matches) };
        }
        if (transaction.selectionSet && previous.matches.length) return { ...previous, decorations: decorationsFor(nextState, previous.matches) };
        return previous;
      },
    },
    props: { decorations: state => demoSearchHighlightKey.getState(state)?.decorations ?? DecorationSet.empty },
  });
}
