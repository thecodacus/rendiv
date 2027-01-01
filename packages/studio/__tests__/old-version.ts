import { fileURLToPath } from 'node:url';

const installed = (name: string) => fileURLToPath(new URL(`../node_modules/${name}/dist/index.js`, import.meta.url));

/** The last core and player without an Edit room, in the place of today's. */
export const OLD_VERSION = {
  '@rendiv/core': installed('rendiv-core-0.2.6'),
  '@rendiv/player': installed('rendiv-player-0.2.6'),
};
