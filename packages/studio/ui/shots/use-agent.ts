import { useSyncExternalStore } from 'react';
import type { AgentRequest, AgentState } from '../../src/agent';

// The agent runs on the Studio's server. The page only shows it, so a reload does not interrupt anything.

interface Hot {
  on: (event: string, callback: (data: AgentState) => void) => void;
  send: (event: string, data?: unknown) => void;
}
const hot = (import.meta as unknown as { hot?: Hot }).hot;

let state: AgentState = { chats: {}, busy: null, questions: [] };
const listeners = new Set<() => void>();
hot?.on('rendiv:agent', (next) => {
  state = next;
  listeners.forEach((listener) => listener());
});

const subscribe = (listener: () => void): (() => void) => {
  if (!listeners.size) hot?.send('rendiv:agent-state');
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useAgent = (): AgentState => useSyncExternalStore(subscribe, () => state);

export const agent = {
  ask: (request: AgentRequest) => hot?.send('rendiv:agent-ask', request),
  answer: (id: string, allow: boolean) => hot?.send('rendiv:agent-answer', { id, allow }),
  stop: () => hot?.send('rendiv:agent-stop'),
};
