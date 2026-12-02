import { build } from 'esbuild';

await build({
  entryPoints: ['server/src/app.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: 'api/_app.cjs',
  logLevel: 'info',
});
