import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../edit/icons';
import { agent, useAgent } from './use-agent';

export interface AskPanelProps {
  /** Name of the shot without its take: all takes share one conversation. */
  shot: string;
  brief: string;
  /** Whether there can be another take of it. */
  takes: boolean;
  /** What the agent is told about the shot, asked for when a request is sent. */
  context: () => string;
}

const HOLD = 'Hold the last picture half a second';
const ANOTHER = 'Try it another way, as a new take';
/** What was typed and not sent yet, by shot. */
const drafts = new Map<string, string>();

/** File names and code come between backticks. */
const withCode = (text: string): React.ReactNode => text.split(/`([^`\n]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

/** The agent, in a conversation about one shot. */
export const AskPanel: React.FC<AskPanelProps> = ({ shot, brief, takes, context }) => {
  const { chats, busy, questions } = useAgent();
  const chat = chats[shot] ?? [];
  const [text, setText] = useState(() => drafts.get(shot) ?? '');
  const [more, setMore] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const question = questions[0];
  const first = /^.*?[.!?](?=\s|$)/.exec(brief)?.[0] ?? brief;

  useEffect(() => { drafts.set(shot, text); }, [shot, text]);
  useLayoutEffect(() => {
    if (chat.length) log.current!.scrollTop = log.current!.scrollHeight;
  }, [chat, question]);
  // The field grows with what is written in it.
  useLayoutEffect(() => {
    field.current!.style.height = 'auto';
    field.current!.style.height = `${Math.min(field.current!.scrollHeight, 220)}px`;
  }, [text]);

  const send = () => {
    if (!text.trim() || busy !== null) return;
    agent.ask({ shot, text: text.trim(), context: context() });
    setText('');
  };

  return (
    <div className="ask">
      <div ref={log} className="log">
        {brief && (
          <p className="brief">
            {more ? brief : first}
            {first.length < brief.length && <> <button type="button" onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button></>}
          </p>
        )}
        {chat.map((message, i) => (message.who === 'user'
          ? <p key={i} className="me">{message.text}</p>
          : (
            <div key={i} className="it">
              {message.steps?.map((step, n) => <span key={n}>{step}</span>)}
              {message.text && <p role={message.failed ? 'alert' : undefined}>{withCode(message.text)}</p>}
              {busy === shot && i === chat.length - 1 && !question && <span className="working">Working</span>}
            </div>
          )))}
      </div>
      {question && (
        <div className="question" role="alertdialog" aria-label={question.title}>
          <b>{question.title}</b>
          {busy !== shot && <span>For {busy}</span>}
          <pre>{question.detail}</pre>
          <div>
            <button type="button" className="main" onClick={() => agent.answer(question.id, true)}>Allow</button>
            <button type="button" className="text" onClick={() => agent.answer(question.id, false)}>Don’t allow</button>
          </div>
        </div>
      )}
      {!chat.length && !text && busy === null && (
        <div className="ideas">
          {(takes ? [HOLD, ANOTHER] : [HOLD]).map((idea) => <button key={idea} type="button" onClick={() => { setText(idea); field.current!.focus(); }}>{idea}</button>)}
        </div>
      )}
      <form
        title="The shot, its words and the current frame go along"
        onSubmit={(e) => { e.preventDefault(); send(); }}
      >
        <textarea
          ref={field}
          rows={2}
          aria-label="Ask the agent"
          placeholder={busy !== null && busy !== shot ? `The agent is working on ${busy}` : 'What should change?'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
        />
        {busy !== null
          ? <button type="button" className="icon" aria-label="Stop the agent" title="Stop the agent" onClick={() => agent.stop()}><Icon name="stop" /></button>
          : <button type="submit" className="icon" aria-label="Send" title="Send (Enter)" disabled={!text.trim()}><Icon name="send" /></button>}
      </form>
    </div>
  );
};
