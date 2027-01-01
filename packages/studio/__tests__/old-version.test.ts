// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { OLD_VERSION } from './old-version';

// The browser refuses the whole page when one named import is missing. The other tests cannot see that: there it is just undefined.
it('asks the core and player of an old project only for what they have', async () => {
  const page = build({
    configFile: false,
    logLevel: 'silent',
    root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: OLD_VERSION },
    build: {
      write: false,
      minify: false,
      lib: { entry: 'ui/StudioApp.tsx', formats: ['es'] },
      rollupOptions: { external: [/^react/, /^@xterm/] },
    },
  });
  await expect(page).resolves.toBeDefined();
}, 30_000);
