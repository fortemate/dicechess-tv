import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, type UserConfig } from 'vite';
import bench from '../vite.config.ts';
import player from '../vite.player.config.ts';

// Inspect the real build graph. A hidden panel or a disabled audio player
// alone would still allow Vite to publish bench modules and raw media.
async function bundle(config: UserConfig) {
  const result = await build({
    ...config,
    configFile: false,
    logLevel: 'error',
    build: { ...config.build, write: false },
  });
  assert.ok('output' in result);
  const files = result.output.map((file) => file.fileName);
  const entry = result.output.find(
    (file) => file.type === 'chunk' && file.isEntry,
  );
  const index = result.output.find((file) => file.fileName === 'index.html');
  assert.ok(entry?.type === 'chunk');
  assert.ok(index?.type === 'asset');
  assert.ok(String(index.source).includes(`src="./${entry.fileName}"`));
  assert.doesNotMatch(String(index.source), /(?:src|href)="\//);
  const worker = files.find((name) => name.startsWith('assets/botTaskWorker-'));
  assert.ok(worker && entry.code.includes(worker.slice('assets/'.length)));
  const modules = result.output.flatMap((file) =>
    file.type === 'chunk' ? Object.keys(file.modules) : [],
  );
  const has = (suffix: string) => modules.some((id) => id.endsWith(suffix));
  assert.ok(has('/native/src/App.tsx'));
  assert.ok(has('/web/src/keyboard.ts'));
  return { files, has, code: entry.code };
}

test('the player builds with production squares, its own saves and no bench controls or audio', async () => {
  const { files, has, code } = await bundle(player);
  assert.ok(has('/web/src/player.tsx'));
  assert.ok(has('/native/src/Square.tsx'));
  for (const file of [
    'main.tsx',
    'marks.ts',
    'Square.tsx',
    'Cvd.tsx',
    'bench.css',
  ]) {
    assert.equal(has('/web/src/' + file), false, file);
  }
  assert.ok(has('/web/src/shims/playerAudio.ts'));
  assert.equal(
    files.some((name) => /\.(mp3|wav|ogg|m4a)$/i.test(name)),
    false,
  );
  for (const character of ['thinkle', 'rolly']) {
    const card = files.find((name) =>
      name.startsWith(`assets/${character}-card-`),
    );
    assert.ok(card && code.includes(card.slice('assets/'.length)), character);
  }
  assert.match(code, /dicechess-player:/);
  assert.doesNotMatch(code, /dicechess-tv-web:|globalThis\.fetch\s*=/);
});

test('the bench keeps comparison marks, sound effects and the original storage namespace', async () => {
  const { files, has, code } = await bundle(bench);
  assert.ok(has('/web/src/main.tsx'));
  assert.ok(has('/web/src/Square.tsx'));
  assert.ok(has('/web/src/marks.ts'));
  assert.equal(has('/web/src/player.tsx'), false);
  assert.ok(files.some((name) => name.endsWith('.mp3')));
  assert.match(code, /dicechess-tv-web:/);
  assert.doesNotMatch(code, /dicechess-player:/);
});
