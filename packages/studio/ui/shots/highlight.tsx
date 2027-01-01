import React from 'react';

const PARTS = /(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(import|from|export|default|const|let|return|if|else|for|of|new|type|interface|as|function|typeof)\b/g;

/** Code in three shades: comments, words of the language, everything else. */
export function highlight(code: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  for (const match of code.matchAll(PARTS)) {
    const [text, comment, string] = match;
    nodes.push(code.slice(last, match.index));
    nodes.push(string !== undefined ? <s key={match.index}>{text}</s> : comment !== undefined ? <q key={match.index}>{text}</q> : <b key={match.index}>{text}</b>);
    last = match.index + text.length;
  }
  nodes.push(code.slice(last));
  return nodes;
}
