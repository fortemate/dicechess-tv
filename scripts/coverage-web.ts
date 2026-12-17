import assert from 'node:assert/strict';

export const webReport = 'coverage/web.lcov';

// LCOV paths must resolve from the checkout, including sources never loaded.
// Check the serialized report so a reporter path or scope change fails CI.
export function validateWebReport(report: string, sources: string[]) {
  const paths = report
    .split(/\r?\n/)
    .filter((line) => line.startsWith('SF:'))
    .map((line) => line.slice(3));
  assert.deepEqual(
    paths.sort(),
    [...sources].sort(),
    'Expected one LCOV record per web source',
  );
  assert.match(report, /^DA:\d+,[1-9]/m, 'Web tests recorded no line hits');
}
