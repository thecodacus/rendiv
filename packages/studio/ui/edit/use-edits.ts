import { useEffect, useSyncExternalStore } from 'react';
import type { EditInfo } from '@rendiv/core';
import { EditStore, type EditState } from './edit-store';

export const editStore = new EditStore();

interface Hot {
  on: (event: string, callback: (data: { file: string; text: string }) => void) => void;
  off: (event: string, callback: (data: { file: string; text: string }) => void) => void;
}

/** The state of the edit. */
export function useEdits(): EditState {
  return useSyncExternalStore(editStore.subscribe, editStore.getState);
}

/** Loads the edit files and listens for changes made outside the Studio. Once per page, in the Studio's shell. */
export function useEditFiles(): EditState {
  useEffect(() => {
    void editStore.load();
    const hot = (import.meta as unknown as { hot?: Hot }).hot;
    if (!hot) return;
    const onFile = ({ file, text }: { file: string; text: string }) => editStore.outsideChange(file, text);
    const onUpdate = () => document.dispatchEvent(new CustomEvent('rendiv:edit-retry'));
    hot.on('rendiv:edit-file', onFile);
    hot.on('vite:afterUpdate', onUpdate);
    return () => {
      hot.off('rendiv:edit-file', onFile);
      hot.off('vite:afterUpdate', onUpdate);
    };
  }, []);
  return useEdits();
}

export function getEditInfo(): EditInfo | undefined {
  return (window as unknown as Record<string, unknown>).__RENDIV_EDIT_INFO__ as EditInfo | undefined;
}

function subscribeToEditInfo(onChange: () => void): () => void {
  document.addEventListener('rendiv:edit-info', onChange);
  return () => document.removeEventListener('rendiv:edit-info', onChange);
}

/** The `<Edit>` on screen, or undefined when the composition has none. */
export function useEditInfo(): EditInfo | undefined {
  return useSyncExternalStore(subscribeToEditInfo, getEditInfo);
}
