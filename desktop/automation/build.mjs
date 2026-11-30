import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [join(root, 'src', 'worker.ts')],
  outfile: join(root, 'dist', 'worker.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['playwright-core'],
  legalComments: 'none',
  logLevel: 'warning',
});
