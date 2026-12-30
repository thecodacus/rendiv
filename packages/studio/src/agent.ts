import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';

export interface AgentMessage {
  who: 'user' | 'agent';
  /** What the agent did on the way, in a few words each. */
  steps?: string[];
  text?: string;
  /** The agent could not do its work, and `text` says why. */
  failed?: boolean;
}

export interface AgentQuestion {
  id: string;
  title: string;
  /** Exactly what would be run or written. */
  detail: string;
}

export interface AgentState {
  /** Conversations, by shot. */
  chats: Record<string, AgentMessage[]>;
  /** The shot the agent is working on. */
  busy: string | null;
  /** What waits for the user's yes or no, oldest first. */
  questions: AgentQuestion[];
}

export interface AgentRequest {
  shot: string;
  text: string;
  /** What the Studio knows about the shot, for the agent only. */
  context: string;
}

const RULES = [
  'You are working inside Rendiv Studio, a video editor whose shots are React components. The user is looking at one shot and asks for a change to it.',
  'Each request starts with what is on their screen: the shot and its file, its clip in the edit, the spoken words over it and the current frame.',
  'Change the file of that shot unless the request needs something else. The Studio shows a saved file at once, so do not start a server and do not render.',
  'A shot file exports durationInFrames (a number, or a function of the props), one component, and defaultProps if it has any. Every value in defaultProps gets a control in the Studio.',
  'A second version of a shot is a file beside it: X.take2.tsx, with the same exports. When the user asks for a new take, leave the existing file as it is. The Studio then puts the new take in the clip by itself, so do not edit the clip and do not tell the user to pick it.',
  'Clips are lines in the .edit.json files. "shot" names the shot or take. The Studio asks the user what to do when a shot becomes longer than its clip, so leave the length of the clip to them.',
  'Answer in one to three short sentences.',
].join(' ');

/** Claude Code, run in the project for one request at a time. Same settings and permissions as in a terminal. */
export class Agent {
  private state: AgentState = { chats: {}, busy: null, questions: [] };
  private sessions = new Map<string, string>();
  private child: ChildProcess | null = null;
  private stopped = false;
  private trusted = false;
  private answers = new Map<string, (allow: boolean) => void>();

  constructor(private onChange: (state: AgentState) => void) {}

  getState(): AgentState {
    return this.state;
  }

  private set(update: Partial<AgentState>): void {
    this.state = { ...this.state, ...update };
    this.onChange(this.state);
  }

  private say(shot: string, message: AgentMessage): void {
    this.set({ chats: { ...this.state.chats, [shot]: [...this.state.chats[shot] ?? [], message] } });
  }

  /** Changes the message the agent is writing. */
  private write(shot: string, change: (message: AgentMessage) => AgentMessage): void {
    const chat = this.state.chats[shot];
    this.set({ chats: { ...this.state.chats, [shot]: [...chat.slice(0, -1), change(chat[chat.length - 1])] } });
  }

  async ask({ shot, text, context }: AgentRequest): Promise<void> {
    if (this.state.busy !== null) return;
    this.stopped = false;
    this.say(shot, { who: 'user', text });
    this.say(shot, { who: 'agent', steps: [] });
    this.set({ busy: shot });
    try {
      if (!await this.isTrusted()) this.write(shot, (m) => ({ ...m, text: 'Not started, because this folder is not trusted.' }));
      else if (!this.stopped) await this.run(shot, `${context}\n\nRequest: ${text}`);
    } catch (error) {
      this.write(shot, (m) => ({ ...m, failed: true, text: (error as Error).message }));
    }
    this.answers.clear();
    this.set({ busy: null, questions: [] });
  }

  answer(id: string, allow: boolean): void {
    this.answers.get(id)?.(allow);
  }

  stop(): void {
    this.stopped = true;
    this.answers.forEach((answer) => answer(false));
    // The whole group: the shell, Claude Code, and what it started.
    if (this.child?.pid) process.kill(-this.child.pid, 'SIGTERM');
  }

  private question(question: AgentQuestion): Promise<boolean> {
    return new Promise((resolve) => {
      this.answers.set(question.id, (allow) => {
        this.withdraw(question.id);
        resolve(allow);
      });
      this.set({ questions: [...this.state.questions, question] });
    });
  }

  private withdraw(id: string): void {
    this.answers.delete(id);
    this.set({ questions: this.state.questions.filter((q) => q.id !== id) });
  }

  /** In a terminal, Claude Code asks once per folder whether it is trusted. Run by a program it does not, so this does. */
  private async isTrusted(): Promise<boolean> {
    const cwd = process.cwd();
    this.trusted ||= await trustedByClaude(cwd) || await this.question({
      id: 'trust',
      title: 'Do you trust the files in this folder?',
      detail: `${cwd}\n\nClaude Code will read, edit and run files here, with the permissions from your settings.`,
    });
    return this.trusted;
  }

  private run(shot: string, prompt: string): Promise<void> {
    const session = this.sessions.get(shot);
    const args = [
      '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
      '--permission-prompt-tool', 'stdio', '--disallowedTools', 'AskUserQuestion', '--append-system-prompt', RULES,
      ...(session ? ['--resume', session] : []),
    ];
    // Through the user's shell, like the terminal, so `claude` is found where the user has it. In a process group of
    // its own, or an interactive shell would take the terminal away from the Studio.
    const command = ['exec', 'claude', ...args.map((arg) => `'${arg.replaceAll("'", `'\\''`)}'`)].join(' ');
    const child = spawn(process.env.SHELL || '/bin/bash', ['-l', '-i', '-c', command], { cwd: process.cwd(), detached: true });
    this.child = child;
    const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
    let finished = false;
    let errors = '';
    child.stderr.on('data', (data: Buffer) => { errors = (errors + data).slice(-2000); });
    // It can end before everything is written to it. How it ended is told below.
    child.stdin.on('error', () => {});

    createInterface({ input: child.stdout }).on('line', (line) => {
      // A shell may print a greeting of its own.
      if (!line.startsWith('{')) return;
      const message = JSON.parse(line) as ClaudeMessage;
      if (message.type === 'assistant') {
        for (const part of message.message.content) {
          if (part.type === 'text' && part.text.trim()) this.write(shot, (m) => ({ ...m, text: part.text.trim() }));
          if (part.type === 'tool_use') {
            const step = describe(part.name, part.input).step;
            this.write(shot, (m) => ({ ...m, steps: m.steps!.at(-1) === step ? m.steps : [...m.steps!, step] }));
          }
        }
      } else if (message.type === 'control_request' && message.request.subtype === 'can_use_tool') {
        const { tool_name: tool, input } = message.request;
        const id = message.request_id;
        const { ask, detail } = describe(tool, input);
        void this.question({ id, title: ask, detail }).then((allow) => send({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: id,
            response: allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The user did not allow this.' },
          },
        }));
      } else if (message.type === 'control_cancel_request') {
        this.withdraw(message.request_id);
      } else if (message.type === 'result') {
        finished = true;
        this.sessions.set(shot, message.session_id);
        if (message.is_error) this.write(shot, (m) => ({ ...m, failed: true, text: message.result || message.errors?.join('\n') || 'Claude Code stopped with an error.' }));
        else if (message.result) this.write(shot, (m) => ({ ...m, text: message.result }));
        child.stdin.end();
      }
    });
    send({ type: 'user', message: { role: 'user', content: prompt }, parent_tool_use_id: null, session_id: session ?? '' });

    return new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => {
        this.child = null;
        if (finished) resolve();
        else if (this.stopped) {
          this.write(shot, (m) => ({ ...m, text: 'Stopped. What was already changed stays.' }));
          resolve();
        } else if (code === 127) reject(new Error('Claude Code is not installed on this computer, or your shell does not find the command "claude".'));
        else reject(new Error(`Claude Code ended without an answer.${errors.trim() ? `\n${errors.trim()}` : ''}`));
      });
    });
  }
}

type ClaudeMessage =
  | { type: 'assistant'; message: { content: ({ type: 'text'; text: string } | { type: 'tool_use'; name: string; input: ToolInput })[] } }
  | { type: 'control_request'; request_id: string; request: { subtype: 'can_use_tool'; tool_name: string; input: ToolInput } }
  | { type: 'control_cancel_request'; request_id: string }
  | { type: 'result'; is_error: boolean; result?: string; errors?: string[]; session_id: string };

type ToolInput = Record<string, unknown>;

/** A tool call in the user's words: what is being done, what is asked, and all of what it does. */
export function describe(tool: string, input: ToolInput): { step: string; ask: string; detail: string } {
  const full = String(input.file_path ?? input.notebook_path ?? '');
  const file = basename(full);
  // Inside the project the short path says it all. Anything outside shows in full.
  const short = relative(process.cwd(), full);
  const path = short.startsWith('..') ? full : short;
  switch (tool) {
    case 'Read': return { step: `Read ${file}`, ask: `May Claude read ${file}?`, detail: path };
    case 'Write': return { step: `Wrote ${file}`, ask: `May Claude write ${file}?`, detail: `${path}\n\n${input.content}` };
    case 'Edit': return { step: `Changed ${file}`, ask: `May Claude change ${file}?`, detail: `${path}\n\n${lines('- ', input.old_string)}\n${lines('+ ', input.new_string)}` };
    case 'Bash': return { step: String(input.description ?? `Ran ${input.command}`), ask: 'May Claude run this command?', detail: String(input.command) };
    case 'Glob': case 'Grep': case 'LS': return { step: 'Looked through the project', ask: 'May Claude search here?', detail: JSON.stringify(input, null, 2) };
    default: return { step: `Used ${tool}`, ask: `May Claude use ${tool}?`, detail: JSON.stringify(input, null, 2) };
  }
}

const lines = (mark: string, text: unknown): string => String(text).split('\n').map((line) => mark + line).join('\n');

/** Whether the user has told Claude Code to trust this folder or one above it. */
async function trustedByClaude(folder: string): Promise<boolean> {
  let projects: Record<string, { hasTrustDialogAccepted?: boolean }>;
  try {
    projects = JSON.parse(await readFile(join(homedir(), '.claude.json'), 'utf-8')).projects ?? {};
  } catch {
    return false;
  }
  for (let at = folder; ; at = dirname(at)) {
    if (projects[at]?.hasTrustDialogAccepted) return true;
    if (at === dirname(at)) return false;
  }
}
