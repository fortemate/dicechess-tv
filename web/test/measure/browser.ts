import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from 'playwright';
import coverage from 'istanbul-lib-coverage';

const dir = process.env.WEB_COVERAGE_DIR;
const map = coverage.createCoverageMap({});
export const output = (target: string) =>
  dir ? { outDir: resolve(dir, target) } : {};

export async function collect(page: Page) {
  if (!dir || page.url() === 'about:blank') return;
  const data = await page.evaluate(() =>
    Reflect.get(globalThis, '__coverage__'),
  );
  if (!data) throw new Error('Missing coverage on ' + page.url());
  map.merge(data);
}
export async function reload(page: Page) {
  await collect(page);
  await page.reload();
}
export function saveCoverage() {
  if (dir)
    writeFileSync(
      resolve(dir, process.env.BROWSER + '.json'),
      JSON.stringify(map),
    );
}
