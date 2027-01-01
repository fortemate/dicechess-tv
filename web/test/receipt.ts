import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import assert from 'node:assert/strict';

export const digest = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
export const candidates = resolve(
  import.meta.dirname,
  '../../dist/web-candidate',
);

export function verify(id: string) {
  assert.match(id, /^[a-f0-9]{64}$/);
  const root = resolve(candidates, id);
  const receipt = readFileSync(resolve(root, 'SHA256SUMS'), 'utf8');
  assert.equal(digest(receipt), id);
  const paths: string[] = [];
  for (const entry of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    assert.ok(entry.isFile(), entry.name);
    const name = relative(root, resolve(entry.parentPath, entry.name));
    if (name !== 'SHA256SUMS') paths.push(name);
  }
  const actual = paths
    .sort()
    .map(
      (name) => digest(readFileSync(resolve(root, name))) + '  ' + name + '\n',
    )
    .join('');
  assert.ok(actual === receipt, 'Candidate inventory or bytes changed');
  return root;
}
export function current() {
  return verify(
    readFileSync(resolve(candidates, 'current.txt'), 'utf8').trim(),
  );
}
