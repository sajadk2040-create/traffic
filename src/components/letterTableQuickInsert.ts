import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { isInTable, selectionCell } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** Commands act on the current selection, not on a stale DOM coordinate. */
export const DemoTableQuickInsert = Extension.create({
  name: 'demoTableQuickInsert',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({ props: { decorations(state) {
      if (!editor.isEditable || !isInTable(state)) return null;
      const cell = selectionCell(state), node = cell.nodeAfter;
      if (!node || !['cell', 'header_cell'].includes(node.type.spec.tableRole || '')) return null;
      const widget = Decoration.widget(cell.pos + node.nodeSize - 1, () => {
        const group = document.createElement('span'); group.className = 'demo-table-quick-insert'; group.contentEditable = 'false';
        const add = (label: string, command: 'addRowAfter' | 'addColumnAfter', css: string) => {
          const button = document.createElement('button'); button.type = 'button'; button.className = css;
          button.textContent = '+'; button.setAttribute('aria-label', label); button.title = label;
          button.addEventListener('mousedown', event => event.preventDefault());
          button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); if (!editor.isEditable || editor.isDestroyed || !isInTable(editor.state)) return; editor.chain().focus()[command]().run(); });
          group.appendChild(button);
        };
        add('افزودن ردیف پس از انتخاب جدول', 'addRowAfter', 'demo-table-quick-row');
        add('افزودن ستون پس از انتخاب جدول', 'addColumnAfter', 'demo-table-quick-column');
        return group;
      }, { key: `demo-table-quick-insert-${cell.pos}`, side: -1, ignoreSelection: true, stopEvent: event => event.target instanceof Element && !!event.target.closest('.demo-table-quick-insert') });
      return DecorationSet.create(state.doc, [widget]);
    } } })];
  },
});
