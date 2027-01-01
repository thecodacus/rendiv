import type { EditData, EditTrackName } from '@rendiv/core';

export const TRACKS: EditTrackName[] = ['V2', 'V1', 'VO', 'FX', 'MU'];

/** The text of an edit file: one line per clip, so a change is easy to read and to compare. */
export function formatEdit(edit: EditData): string {
  const tracks = TRACKS.map((name) => {
    const lines = edit.tracks[name].map((clip) => `      ${formatClip(clip)}`);
    return `    "${name}": [${lines.length ? `\n${lines.join(',\n')}\n    ` : ''}]`;
  });
  const captions = edit.captions ? '  "captions": true,\n' : '';
  return `{\n  "section": ${JSON.stringify(edit.section)},\n${captions}  "tracks": {\n${tracks.join(',\n')}\n  }\n}\n`;
}

function formatClip(clip: object): string {
  const fields = Object.entries(clip)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `{${fields.join(', ')}}`;
}

export function parseEdit(text: string): EditData {
  const edit = JSON.parse(text) as EditData;
  if (typeof edit.section !== 'string') throw new Error('"section" is missing');
  for (const track of TRACKS) {
    if (!Array.isArray(edit.tracks?.[track])) throw new Error(`track "${track}" is missing`);
  }
  return edit;
}
