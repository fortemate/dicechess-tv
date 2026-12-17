import { readFileSync } from 'node:fs';
import { verifyReplay } from '../src/replay.ts';

try {
  const file = verifyReplay(readFileSync(process.argv[2], 'utf8'));
  if (process.argv[3] === '--analytics') {
    if (file.status !== 'complete') throw new Error('Unfinished game');
    console.log(JSON.stringify(file.game));
  } else console.log('Verified', file.game.id, file.status, file.final);
} catch {
  console.error(
    'Cannot verify this file. Analytics export requires a completed Web Edition replay.',
  );
  process.exitCode = 1;
}
