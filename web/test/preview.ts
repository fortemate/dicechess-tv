import { preview } from 'vite';
import { current } from './receipt.ts';
import { basename, dirname } from 'node:path';
import { readFileSync } from 'node:fs';

const root = current();
const host = process.env.PREVIEW_HOST ?? '127.0.0.1';
const { PREVIEW_CERT: cert, PREVIEW_KEY: key } = process.env;
if (host !== '127.0.0.1' && !(cert && key))
  throw new Error(
    'Provide a trusted TLS certificate and key for a device preview.',
  );
const server = await preview({
  root: dirname(root),
  publicDir: false,
  configFile: false,
  appType: 'mpa',
  build: { outDir: root },
  preview: {
    host,
    port: 4174,
    strictPort: true,
    cors: false,
    https:
      cert && key
        ? { cert: readFileSync(cert), key: readFileSync(key) }
        : undefined,
  },
});
console.log('Candidate', basename(root));
for (const url of [
  ...(server.resolvedUrls?.local ?? []),
  ...(server.resolvedUrls?.network ?? []),
])
  console.log(url + 'web/', url + 'bench/');
