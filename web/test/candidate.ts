// Stage only files produced by the two production builds. Keep the receipt
// outside the two public paths and refuse unexpected files in the player.
import assert from 'node:assert/strict';
import { candidates, digest, verify } from './receipt.ts';
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { resolve, relative } from 'node:path';
import { approvedAudio } from './approved.ts';

const contents = new Map<string, Buffer>();
for (const [target, root] of [
  ['web', 'player/dist'],
  ['bench', 'dist'],
]) {
  for (const entry of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const name = relative(root, resolve(entry.parentPath, entry.name));
    if (name === 'assets' && entry.isDirectory()) continue;
    assert.ok(entry.isFile(), name);
    assert.match(name, /^(?:assets\/)?[\w.-]+$/);
    const path = resolve(root, name);
    contents.set(target + '/' + name, readFileSync(path));
  }
}
const player = [...contents.keys()].filter((name) => name.startsWith('web/'));
const hashes = (suffix: string) =>
  player
    .filter((name) => name.endsWith(suffix))
    .map((name) => digest(contents.get(name)!))
    .sort();
assert.deepEqual(hashes('.mp3'), approvedAudio());
const graphics = JSON.parse(
  readFileSync('../native/portraits/portraits.lock.json', 'utf8'),
);
assert.equal(graphics.license, 'Fortemate apps only');
const images = [digest(readFileSync('../native/icon/icon-512.png'))];
for (const character of ['cat', 'rolly', 'thinkle', 'grabby', 'rampage']) {
  for (const size of ['badge-128', 'card-336'])
    images.push(graphics.files[character + '-' + size + '.png'].sha256);
}
assert.deepEqual(hashes('.png'), images.sort());
const files = player.filter(
  (name) => !name.endsWith('.png') && !name.endsWith('.mp3'),
);
for (const pattern of [
  /^web\/index\.html$/,
  /^web\/privacy\.html$/,
  /^web\/licenses\.txt$/,
  /^web\/assets\/index-[\w-]+\.css$/,
  /^web\/assets\/index-[\w-]+\.js$/,
  /^web\/assets\/botTaskWorker-[\w-]+\.js$/,
]) {
  const index = files.findIndex((name) => pattern.test(name));
  assert.notEqual(index, -1, String(pattern));
  files.splice(index, 1);
}
assert.deepEqual(files, []);
assert.match(contents.get('web/licenses.txt')!.toString(), /AGPL-3.0-only/);
const receipt = [...contents]
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([name, data]) => digest(data) + '  ' + name + '\n')
  .join('');
const id = digest(receipt);
const directory = resolve(candidates, id);
for (const [name, data] of [
  ...contents,
  ['SHA256SUMS', Buffer.from(receipt)] as const,
]) {
  const path = resolve(directory, name);
  mkdirSync(resolve(path, '..'), { recursive: true });
  if (existsSync(path))
    assert.ok(
      data.equals(readFileSync(path)),
      'Modified candidate file ' + name,
    );
  else writeFileSync(path, data, { flag: 'wx' });
}
verify(id);
writeFileSync(resolve(candidates, 'current.txt'), id + '\n');
console.log('Candidate', id, player.length, 'player files');
