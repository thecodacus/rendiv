// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, describe as describeTool, type AgentState } from '../src/agent';

let home: string;
let agent: Agent;
let state: AgentState;
const ask = (text: string, shot = 'A') => agent.ask({ shot, text, context: 'Shot: A' });
const received = async () => (await readFile(join(home, 'log'), 'utf-8')).trim().split('\n').map((line) => JSON.parse(line));

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'rendiv-agent-')));
  vi.stubEnv('HOME', home);
  vi.stubEnv('SHELL', fileURLToPath(new URL('./fixtures/shell.mjs', import.meta.url)));
  vi.stubEnv('FAKE_LOG', join(home, 'log'));
  await writeFile(join(home, '.claude.json'), JSON.stringify({ projects: { [process.cwd()]: { hasTrustDialogAccepted: true } } }));
  agent = new Agent((next) => { state = next; });
  state = agent.getState();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true });
});

describe('the agent', () => {
  it('passes on every question, tells what was done, and goes on with the same conversation', async () => {
    const first = ask("Make it Anna's");
    await vi.waitFor(() => expect(state.questions).toHaveLength(2));
    expect(state.busy).toBe('A');
    expect(state.questions).toEqual([
      { id: 'q1', title: 'May Claude run this command?', detail: 'rm -r out' },
      { id: 'q2', title: 'May Claude change A.tsx?', detail: '/p/src/A.tsx\n\n- a\n- b\n+ c' },
    ]);
    agent.answer('q1', false);
    agent.answer('q2', true);
    await first;
    expect(state).toEqual({
      busy: null,
      questions: [],
      chats: { A: [{ who: 'user', text: "Make it Anna's" }, { who: 'agent', steps: ['Read A.tsx'], text: 'Edit allow' }] },
    });

    const second = ask('break');
    await second;
    expect(state.chats.A.at(-1)).toEqual({ who: 'agent', steps: [], failed: true, text: 'Not logged in' });
    const [start, no, yes, again] = await received();
    expect(start.message.message.content).toBe("Shot: A\n\nRequest: Make it Anna's");
    expect(no.message.response.response).toEqual({ behavior: 'deny', message: 'The user did not allow this.' });
    expect(yes.message.response.response).toEqual({ behavior: 'allow', updatedInput: { file_path: '/p/src/A.tsx', old_string: 'a\nb', new_string: 'c' } });
    expect(start.command).toMatch(/^exec claude /);
    // The user's own settings decide what is allowed.
    expect(start.command).not.toMatch(/permission-mode|dangerously|--allowed|--settings/);
    expect(start.command).not.toContain('--resume');
    expect(again.command).toContain("'--resume' 'session-1'");
  });

  it('does not start in a folder that is not trusted, until the user says so', async () => {
    await rm(join(home, '.claude.json'));
    const refused = ask('break');
    await vi.waitFor(() => expect(state.questions[0]?.id).toBe('trust'));
    expect(state.questions[0].detail).toContain(process.cwd());
    agent.answer('trust', false);
    await refused;
    expect(state.chats.A.at(-1)!.text).toContain('not trusted');
    await expect(received()).rejects.toThrow();

    const allowed = ask('break');
    await vi.waitFor(() => expect(state.questions[0]?.id).toBe('trust'));
    agent.answer('trust', true);
    await allowed;
    expect(await received()).toHaveLength(1);
  });

  it('says so when Claude Code is missing or ends without an answer', async () => {
    await ask('crash');
    expect(state.chats.A.at(-1)).toMatchObject({ failed: true, text: 'Claude Code ended without an answer.\nout of luck' });
    vi.stubEnv('FAKE_CLAUDE', 'missing');
    await ask('hello');
    expect(state.chats.A.at(-1)).toMatchObject({ failed: true, text: expect.stringContaining('not installed') });
    expect(state.busy).toBeNull();
  });

  it('can be stopped, and does one thing at a time', async () => {
    const work = ask('forever');
    await vi.waitFor(() => expect(state.chats.A.at(-1)!.text).toBe('Thinking'));
    await ask('break', 'B');
    expect(state.chats.B).toBeUndefined();
    agent.stop();
    await work;
    expect(state.chats.A.at(-1)!.text).toContain('Stopped');
    expect(state.busy).toBeNull();
  });
});

it('shows all of what a tool it does not know would do', () => {
  expect(describeTool('Odd', { a: 1 })).toEqual({ step: 'Used Odd', ask: 'May Claude use Odd?', detail: '{\n  "a": 1\n}' });
});

it('names files in the project by their short path, and others in full', () => {
  expect(describeTool('Read', { file_path: join(process.cwd(), 'src/A.tsx') }).detail).toBe('src/A.tsx');
  expect(describeTool('Read', { file_path: '/etc/hosts' }).detail).toBe('/etc/hosts');
});
