import React, { useEffect, useMemo, useRef } from 'react';
import { highlight } from './highlight';
import { isDirty, sourceStore, type Source } from './source-store';

export interface CodePanelProps {
  file?: string;
  source?: Source;
}

/** Height of a line, as in shots-room.css. */
const LINE = 20;

/** The file of the shot, to read and to change. */
export const CodePanel: React.FC<CodePanelProps> = ({ file, source }) => {
  const field = useRef<HTMLTextAreaElement>(null);
  const code = useMemo(() => highlight(source?.text ?? ''), [source?.text]);
  const dirty = source !== undefined && isDirty(source);

  useEffect(() => {
    // Also when the field has not got the keyboard, instead of the browser's own "Save page".
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (file !== undefined && dirty) void sourceStore.save(file);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, dirty]);

  if (file === undefined) return <p className="note">The Studio could not find the file of this shot. The agent can still change it.</p>;
  if (!source) return null;

  const goTo = (line: number) => {
    const at = source.text.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    field.current!.focus();
    field.current!.setSelectionRange(at, at);
    field.current!.parentElement!.scrollTop = Math.max(0, (line - 6) * LINE);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const command = e.metaKey || e.ctrlKey;
    if (command && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) sourceStore.redo(file);
      else sourceStore.undo(file);
    } else if (e.key === 'Tab' && !e.shiftKey && !command && !e.altKey) {
      e.preventDefault();
      const { selectionStart: from, selectionEnd: to } = e.currentTarget;
      sourceStore.edit(file, `${source.text.slice(0, from)}  ${source.text.slice(to)}`);
      requestAnimationFrame(() => field.current?.setSelectionRange(from + 2, from + 2));
    } else if (e.key === 'Escape') e.currentTarget.blur();
  };

  const { mistake, conflict, problem, changed } = source;
  return (
    <div className="code">
      <div className="bar">
        <span className="file" title={file}>{file}</span>
        {dirty && conflict === undefined && <button type="button" className="text" title="Save (⌘S)" onClick={() => void sourceStore.save(file)}>Save</button>}
      </div>
      {conflict !== undefined ? (
        <div className="notice" role="alert">
          <p>Someone else changed the same lines. Which version stays? The other one is one undo away.</p>
          <button type="button" className="text" onClick={() => void sourceStore.pick(file, 'mine')}>Mine</button>
          <button type="button" className="text" onClick={() => void sourceStore.pick(file, 'theirs')}>Theirs</button>
        </div>
      ) : problem ? <div className="notice" role="alert"><p>{problem}</p></div>
        : mistake ? (
          <div className="notice" role="alert">
            <p>
              {dirty ? 'Not saved. ' : 'This file has a mistake. '}
              {mistake.line !== undefined && <><button type="button" onClick={() => goTo(mistake.line!)}>Line {mistake.line}</button>: </>}
              {mistake.message}
            </p>
          </div>
        ) : dirty && changed ? <div className="notice"><p>The file has changed meanwhile. Saving keeps both changes.</p></div> : null}
      <div className="text-area">
        <div className="sheet">
          {mistake?.line !== undefined && <i style={{ top: (mistake.line - 1) * LINE }} />}
          <pre aria-hidden="true">{code}{'\n'}</pre>
          <textarea
            ref={field}
            aria-label={`Code of ${file}`}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={source.text}
            onChange={(e) => sourceStore.edit(file, e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
    </div>
  );
};
