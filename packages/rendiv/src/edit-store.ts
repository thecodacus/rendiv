import type { EditData } from './types/edit';

// The Studio keeps edits that are newer than the imported JSON in a shared global Map, by section
// (same pattern as timeline overrides: globals + DOM events avoid module identity issues in Vite).
// The Map is replaced, never mutated, so its identity works as a snapshot.
type LiveEdits = ReadonlyMap<string, EditData>;

export function getLiveEdits(): LiveEdits | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as Record<string, unknown>).__RENDIV_EDITS__ as LiveEdits | undefined;
}

export function subscribeToLiveEdits(onChange: () => void): () => void {
  document.addEventListener('rendiv:edit-change', onChange);
  return () => document.removeEventListener('rendiv:edit-change', onChange);
}

export function resolveSections(data: EditData | EditData[], live: LiveEdits | undefined): EditData[] {
  return [data].flat().map((edit) => live?.get(edit.section) ?? edit);
}

/** Length of one section: the end of its last clip. */
export function sectionDuration(edit: EditData): number {
  return Math.max(1, ...Object.values(edit.tracks).flat().map((clip) => clip.at + clip.len));
}

/** Length of an edit in frames. Several sections play one after the other. */
export function editDuration(data: EditData | EditData[]): number {
  return resolveSections(data, getLiveEdits()).reduce((sum, edit) => sum + sectionDuration(edit), 0);
}
