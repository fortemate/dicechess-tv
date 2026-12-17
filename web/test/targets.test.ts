import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
  for (const file of result.output) {
    if (file.type === 'chunk') assert.doesNotMatch(file.code, /__coverage__/);
  }
  const modules = result.output.flatMap((file) =>
    file.type === 'chunk' ? Object.keys(file.modules) : [],
  );
  const has = (suffix: string) => modules.some((id) => id.endsWith(suffix));
  assert.ok(has('/native/src/App.tsx'));
  assert.ok(has('/web/src/keyboard.ts'));
  const audio = result.output.flatMap((file) => {
    if (file.type !== 'asset' || !file.fileName.endsWith('.mp3')) return [];
    return [createHash('sha256').update(file.source).digest('hex')];
  });
  return { files, has, code: entry.code, audio };
}

// Review changes to this allowlist against AUDIO.md. Compare the actual
// emitted bytes, including any extra file, against the vendored lockfiles.
function approvedAudio() {
  const read = (name: string) =>
    JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../native/' + name, import.meta.url)),
        'utf8',
      ),
    );
  const sounds = read('sounds/sounds.lock.json').packs;
  const voices = read('voices/voices.json').packs;
  const music = read('music/music.json').tracks;
  const hashes: string[] = [];
  for (const name of ['casino-audio', 'interface-sounds', 'music-jingles']) {
    const pack = sounds['kenney-' + name];
    assert.equal(pack.license, 'CC0-1.0');
    for (const file of Object.keys(pack.files))
      if (file.endsWith('.mp3')) hashes.push(pack.files[file].sha256);
  }
  for (const name of [
    'bots',
    'bots-expansion',
    'host',
    'host-expansion',
    'host-prowla',
    'host-prowla-expansion',
    'host-thinkle',
    'host-thinkle-expansion',
    'tutorial-thinkle',
  ]) {
    const pack = voices['elevenlabs-dicechess-' + name];
    assert.equal(pack.license, 'Fortemate apps only');
    for (const file of Object.keys(pack.files))
      if (file.endsWith('.mp3')) hashes.push(pack.files[file]);
  }
  for (const role of ['menu', 'calm', 'tense', 'critical'])
    hashes.push(music[role].sha256);
  assert.equal(hashes.length, 459);
  return hashes.sort();
}

test('the player builds with production squares, its own saves and only approved audio', async () => {
  const { files, has, code, audio } = await bundle(player);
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
    files.some((name) => /\.(wav|ogg|m4a|aac|flac|webm)$/i.test(name)),
    false,
  );
  assert.deepEqual(audio.sort(), approvedAudio());
  assert.doesNotMatch(code, /data:audio\//i);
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
