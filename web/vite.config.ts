// Shared browser adapters. Only the diagnostic bench replaces the board's
// production square renderer with switchable marks.
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const here = dirname(fileURLToPath(import.meta.url));
const shim = (file: string) => resolve(here, 'src/shims', file);
const board = resolve(here, '../native/src/Board.tsx');
const app = resolve(here, '../native/src/App.tsx');

const benchSquare = (): Plugin => ({
  name: 'bench-square',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === './Square' && importer && resolve(importer) === board)
      return resolve(here, 'src/Square.tsx');
    return null;
  },
});

// Keep caption timing from sound.ts, but give App silent factories until
// the browser audio and distribution checks in #600.
const playerAudio = (): Plugin => ({
  name: 'player-audio',
  enforce: 'pre',
  resolveId(source, importer) {
    if (
      (source === './music' || source === './sound') &&
      importer &&
      resolve(importer) === app
    )
      return shim('playerAudio.ts');
    return null;
  },
});

export function browserConfig(target: 'player' | 'bench') {
  const player = target === 'player';
  return defineConfig({
    root: player ? resolve(here, 'player') : here,
    // Served from wherever it is published, e.g. under the project site.
    base: './',
    // React Native has a `global` object and browsers do not. react-native-web's
    // Animated still calls global.cancelAnimationFrame when an animation is
    // stopped before it ends, as native/src/Board.tsx does with a slide the next
    // move interrupts, and without this the bench went black on the bot's turn.
    define: {
      global: 'globalThis',
      'import.meta.env.DICECHESS_TARGET': JSON.stringify(target),
    },
    plugins: [player ? playerAudio() : benchSquare(), react()],
    resolve: {
      alias: [
        {
          find: /^react-native$/,
          replacement: shim(player ? 'playerNative.tsx' : 'react-native.ts'),
        },
        {
          find: '@amazon-devices/react-native-kepler',
          replacement: shim('kepler.ts'),
        },
        {
          find: '@amazon-devices/react-native-mmkv',
          replacement: shim('mmkv.ts'),
        },
        {
          find: '@amazon-devices/react-native-svg',
          replacement: shim('svg.tsx'),
        },
        {
          find: '@amazon-devices/react-native-w3cmedia',
          replacement: shim('w3cmedia.ts'),
        },
        {
          find: '@amazon-devices/kepler-performance-api',
          replacement: shim('performance.ts'),
        },
      ],
      // native/src/ lives outside this package and has React of its own only on a
      // machine that installed native/, so React always resolves from here. The
      // engine is not in this list: src/core/ imports it from the root install,
      // the one the game itself is checked against, so the bench cannot drift to
      // another version.
      dedupe: ['react', 'react-dom'],
    },
    build: {
      // The engine is one module of about 1 MB, and the bench loads nothing else
      // worth splitting from it.
      chunkSizeWarningLimit: 1500,
    },
    server: {
      fs: { allow: [resolve(here, '..')] },
    },
  });
}

export default browserConfig('bench');
