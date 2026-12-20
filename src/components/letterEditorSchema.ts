import { getSchema, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, FontSize, Color } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';

/** In-memory illustration only; not a security validator or production import format. */
export const demoLetterExtensions = [
  StarterKit.configure({ link: false }), TextStyle, FontSize, Color,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false, renderWrapper: true } }),
];
export const demoLetterSchema = () => getSchema(demoLetterExtensions);
export const demoLetterDocumentFromText = (text: string): JSONContent => ({ type: 'doc', content: text.split('\n').map(line => ({ type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}) })) });
