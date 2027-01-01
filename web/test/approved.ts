import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
// Review changes to this allowlist against AUDIO.md. Compare the actual
// emitted bytes, including any extra file, against the vendored lockfiles.
export function approvedAudio() {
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
