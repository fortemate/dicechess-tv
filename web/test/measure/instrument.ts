import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import instrumentation from 'istanbul-lib-instrument';

export const sourceRoot = resolve('web/src') + sep;

// Instrument the original TS before either Node or Vite strips types.
// The same counter IDs then refer to the same branches in every runtime.
export function instrument(file: string) {
  const tool = instrumentation.createInstrumenter({
    esModules: true,
    coverageGlobalScope: 'globalThis',
    coverageGlobalScopeFunc: false,
    parserPlugins: file.endsWith('.tsx')
      ? ['typescript', 'jsx']
      : ['typescript'],
  });
  const code = tool.instrumentSync(readFileSync(file, 'utf8'), file);
  return { code, empty: tool.lastFileCoverage() };
}
