import { uid } from '../../types';
import type { AnnotationContext } from './context';
import { commit, tag } from './page';

/** Save what was typed in the text editor, and close it. */
export const commitEditor = (ctx: AnnotationContext, value: string) => {
  const { editor, setEditor, itemsRef } = ctx;
  if (!editor) return;
  // Spaces at line ends and empty lines at either end are dropped; empty lines between are kept.
  const lines = value.split('\n').map((line) => line.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const text = lines.join('\n').trimStart();
  const current = itemsRef.current;
  if (editor.id) {
    const existing = current.find((item) => item.id === editor.id);
    if (existing && existing.type === 'text' && existing.text !== text) {
      commit(ctx, text ? current.map((item) => (item.id === editor.id ? { ...existing, text } : item)) : current.filter((item) => item.id !== editor.id));
    }
  } else if (text) {
    commit(ctx, [...current, tag(ctx, { id: uid(), type: 'text' as const, x: editor.x, y: editor.y, text, size: editor.size, color: editor.color })]);
  }
  setEditor(null);
};
