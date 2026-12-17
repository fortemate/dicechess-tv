// Run from the repository root so every SF path matches the scanner checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export const webReport = 'coverage/web.lcov';

// Node reports only loaded modules. Mirror its line-based LCOV format for
// files the tests never loaded, without inventing function or branch counts.
export function completeReport(measured: string, sources: string[]): string {
  const missing = new Set(sources);
  for (const line of measured.split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      assert.ok(
        missing.delete(line.slice(3)),
        `Unexpected or duplicate ${line}`,
      );
    }
  }
  assert.ok(missing.size < sources.length, 'No web sources measured');
  assert.match(measured, /^DA:\d+,[1-9]/m, 'Web tests recorded no line hits');
  const records = [measured.trimEnd()];
  for (const file of missing) {
    const lines = readFileSync(file, 'utf8').split('\n');
    if (lines.at(-1) === '') lines.pop();
    records.push('TN:', 'SF:' + file);
    for (let i = 1; i <= lines.length; i++) records.push(`DA:${i},0`);
    records.push('LH:0', 'LF:' + lines.length, 'end_of_record');
  }
  return records.join('\n') + '\n';
}

if (import.meta.main) {
  const tests = globSync('web/test/*.test.ts').sort();
  assert.ok(tests.length, 'No web tests found');
  const measured = execFileSync(
    process.execPath,
    [
      '--test',
      '--experimental-test-coverage',
      '--test-coverage-include=web/src/**',
      '--test-reporter=dot',
      '--test-reporter-destination=stderr',
      '--test-reporter=lcov',
      '--test-reporter-destination=stdout',
      ...tests,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const sources = globSync('web/src/**/*.{ts,tsx}', {
    exclude: ['**/*.d.ts'],
  }).sort();
  mkdirSync('coverage', { recursive: true });
  const report = completeReport(measured, sources);
  writeFileSync(webReport, report);
  const hits = report.match(/^DA:\d+,[1-9]/gm)?.length ?? 0;
  const total = report.match(/^DA:/gm)?.length ?? 0;
  console.log(
    `Web LCOV includes ${sources.length} files and ${hits}/${total} lines hit.`,
  );
}
