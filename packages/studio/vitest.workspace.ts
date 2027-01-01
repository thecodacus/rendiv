import { defineWorkspace } from 'vitest/config';
import { OLD_VERSION } from './__tests__/old-version';

export default defineWorkspace([
  './vitest.config.ts',
  {
    // A project from before the Edit room keeps its own core and player, and the Studio runs on those.
    resolve: { alias: OLD_VERSION },
    test: {
      name: 'core 0.2.6',
      include: ['__tests__/old-project.test.tsx'],
      environment: 'jsdom',
      setupFiles: ['__tests__/setup.ts'],
      restoreMocks: true,
      server: { deps: { inline: [/@rendiv/] } },
    },
  },
]);
