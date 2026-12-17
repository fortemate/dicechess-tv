import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import coverage from 'istanbul-lib-coverage';
import report from 'istanbul-lib-report';
import reports from 'istanbul-reports';
import { build } from 'vite';
import { validateWebReport, webReport } from '../../../scripts/coverage-web.ts';
import bench from '../../vite.config.ts';
import player from '../../vite.player.config.ts';
import { instrument, sourceRoot } from './instrument.ts';

const dir = resolve('coverage/browser');
rmSync(webReport, { force: true });
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const map = coverage.createCoverageMap({});
const sources = globSync('web/src/**/*.{ts,tsx}', {
  exclude: ['**/*.d.ts'],
}).sort();
for (const file of sources) {
  map.addFileCoverage(instrument(resolve(file)).empty);
}

const tests = globSync('web/test/*.test.ts').sort();
assert.ok(tests.length);
execFileSync(
  process.execPath,
  ['--import', './web/test/measure/node.ts', '--test', ...tests],
  { stdio: 'inherit' },
);
const nodes = globSync('coverage/browser/node-*.json');
assert.ok(nodes.length, 'Missing Node coverage');
for (const file of nodes) map.merge(JSON.parse(readFileSync(file, 'utf8')));
assert.ok(map.getCoverageSummary().lines.covered, 'No Node hits');
console.log('Node', map.getCoverageSummary().lines);

for (const [name, config] of Object.entries({ bench, player })) {
  await build({
    ...config,
    configFile: false,
    logLevel: 'error',
    build: { ...config.build, outDir: resolve(dir, name) },
    plugins: [
      {
        name: 'web-coverage',
        enforce: 'pre',
        transform(_code, id) {
          if (id.startsWith(sourceRoot) && /\.tsx?$/.test(id))
            return instrument(id).code;
        },
      },
      config.plugins,
    ],
  });
}
for (const engine of ['chromium', 'webkit']) {
  execFileSync(process.execPath, ['--test', 'web/test/recovery.browser.ts'], {
    env: { ...process.env, BROWSER: engine, WEB_COVERAGE_DIR: dir },
    stdio: 'inherit',
  });
  const data = coverage.createCoverageMap(
    JSON.parse(readFileSync(resolve(dir, engine + '.json'), 'utf8')),
  );
  for (const entry of ['player.tsx', 'main.tsx']) {
    assert.ok(
      data.fileCoverageFor(resolve(sourceRoot, entry)).toSummary().lines
        .covered,
      engine + ' missed ' + entry,
    );
  }
  console.log(engine, data.getCoverageSummary().lines);
  map.merge(data);
}
console.log('Combined', map.getCoverageSummary().lines);
console.log('Branches', map.getCoverageSummary().branches);
reports
  .create('lcovonly', { file: 'web.lcov' })
  .execute(
    report.createContext({ dir: resolve('coverage'), coverageMap: map }),
  );
validateWebReport(readFileSync(webReport, 'utf8'), sources);
