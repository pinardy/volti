import { textWidth } from '../../geometry';
import type { Editor, PageSize } from './context';
import { stopPress } from './stopPress';

/** The box grows with what is typed: as many rows as lines, as wide as the longest. */
const fitEditor = (el: HTMLTextAreaElement) => {
  const lines = el.value.split('\n');
  el.rows = lines.length;
  const size = parseFloat(el.style.fontSize) || 16;
  el.style.width = `${Math.ceil(Math.max(...lines.map((line) => textWidth(line, size)))) + 16}px`;
};

export function TextEditor({ editor, pt, cssScale, onCommit, onCancel }: { editor: Editor; pt: PageSize; cssScale: number; onCommit: (value: string) => void; onCancel: () => void }) {
  return (
    <textarea
      className="text-editor"
      autoFocus
      defaultValue={editor.text}
      aria-label="Text annotation"
      placeholder="Type. Return starts a new line"
      rows={editor.text.split('\n').length}
      ref={(el) => {
        if (el) fitEditor(el);
      }}
      onInput={(e) => fitEditor(e.currentTarget)}
      style={{
        left: `${(editor.x / pt.w) * 100}%`,
        top: `${(editor.y / pt.h) * 100}%`,
        fontSize: editor.size * cssScale,
        color: editor.color,
      }}
      onPointerDown={stopPress}
      onPointerUp={stopPress}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => onCommit(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        // Return is a new line; with Ctrl or Cmd it finishes, as does tapping anywhere else.
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur();
        if (e.key === 'Escape') onCancel();
      }}
    />
  );
}
