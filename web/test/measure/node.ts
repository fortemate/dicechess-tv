// Preloaded only by the coverage command, once per Node test process.
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { instrument, sourceRoot } from './instrument.ts';

registerHooks({
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) {
      const file = fileURLToPath(url);
      if (file.startsWith(sourceRoot)) {
        return {
          shortCircuit: true,
          source: instrument(file).code,
          format: 'module-typescript',
        };
      }
    }
    return next(url, context);
  },
});
process.on('exit', () => {
  const data = Reflect.get(globalThis, '__coverage__');
  if (data)
    writeFileSync(
      `coverage/browser/node-${process.pid}.json`,
      JSON.stringify(data),
    );
});
