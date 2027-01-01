#!/usr/bin/env node
// Stands in for the user's shell with Claude Code in it. What it does is told by the request.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const command = process.argv.at(-1);
if (process.env.FAKE_CLAUDE === 'missing') process.exit(127);
console.log('Welcome to this shell');
const out = (message) => console.log(JSON.stringify(message));
const say = (...content) => out({ type: 'assistant', message: { content } });
const done = (result, is_error = false) => out({ type: 'result', is_error, result, session_id: 'session-1' });
const input = createInterface({ input: process.stdin });

input.on('line', (line) => {
  const message = JSON.parse(line);
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ command, message })}\n`);
  if (message.type === 'control_response') {
    const { request_id, response } = message.response;
    if (request_id === 'q2') done(`Edit ${response.behavior}`);
    return;
  }
  const text = message.message.content;
  if (text.includes('break')) return done('Not logged in', true);
  if (text.includes('crash')) { console.error('out of luck'); process.exit(3); }
  if (text.includes('forever')) return say({ type: 'text', text: 'Thinking' });
  say({ type: 'text', text: 'Let me look.' }, { type: 'tool_use', name: 'Read', input: { file_path: '/p/src/A.tsx' } });
  out({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm -r out', description: 'Clean up' } } });
  out({ type: 'control_request', request_id: 'q2', request: { subtype: 'can_use_tool', tool_name: 'Edit', input: { file_path: '/p/src/A.tsx', old_string: 'a\nb', new_string: 'c' } } });
});
input.on('close', () => process.exit(0));
