// SonarQube reads the coverage reports sonar-project.properties names, and no
// others: a test file of the application missing from the list would leave
// the code only it covers counted as never run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateWebReport, webReport } from '../scripts/coverage-web.ts';
import { reportPath, testFiles } from '../scripts/coverage-native.ts';

// A property's value as the scanner reads it: a line that ends in a backslash
// goes on in the next, without that line's leading blanks.
const property = (name: string): string => {
  const source = readFileSync('sonar-project.properties', 'utf8').replace(
    /\\\n[ \t]*/g,
    '',
  );
  const line = source.split('\n').find((each) => each.startsWith(`${name}=`));
  assert.ok(line, `${name} is not set`);
  return line.slice(name.length + 1);
};

test('SonarQube reads core and web coverage and one report per native test file', () => {
  assert.deepEqual(property('sonar.javascript.lcov.reportPaths').split(','), [
    'coverage/core.lcov',
    webReport,
    ...testFiles().map(reportPath),
  ]);
});

test('SonarQube scopes both browser targets and keeps browser suites in tests', () => {
  assert.deepEqual(property('sonar.sources').split(','), [
    'src',
    'native/src',
    'native/scripts',
    'web/src',
  ]);
  assert.deepEqual(property('sonar.tests').split(','), [
    'test',
    'native/test',
    'web/test',
  ]);
});

test('web LCOV requires unique repository paths, unloaded sources and measured hits', () => {
  const sources = ['web/src/marks.ts', 'web/src/Home.tsx'];
  const hit = 'SF:web/src/marks.ts\nDA:1,2\nend_of_record\n';
  const zero = 'SF:web/src/Home.tsx\nDA:1,0\nend_of_record\n';
  validateWebReport(hit + zero, sources);
  assert.throws(() => validateWebReport(hit, sources), /one LCOV/);
  assert.throws(() => validateWebReport(hit + hit + zero, sources), /one LCOV/);
  assert.throws(
    () => validateWebReport(hit.replace('web/', '') + zero, sources),
    /one LCOV/,
  );
  assert.throws(
    () => validateWebReport(hit.replace('1,2', '1,0') + zero, sources),
    /no line hits/,
  );
});
