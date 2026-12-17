// The record is independent of the resume snapshot. Only the nested game
// uses the Analytics wire format. No player accounts or browser IDs.
import { engineBot } from '../../src/core/bot.ts';
import {
  agreeDraw,
  INITIAL_POSITION,
  moveGame,
  newGame,
  nextTurn,
  resignGame,
  rollGame,
  sideToMove,
  viewGame,
  type Game,
  type Result,
  type Side,
} from '../../src/core/game.ts';
import { hasExactKeys } from '../../src/core/keys.ts';
import client from '../package.json' with { type: 'json' };
import engine from '../../node_modules/@fortemate/dicechess-engine/package.json' with { type: 'json' };

const versions = {
  format: 'fortemate-web-replay-v1',
  client_version: client.version,
  engine_version: engine.version,
};
export const JOURNAL = 'replay.v1';
type Turn = {
  turn_number: number;
  active_color: Side;
  dice: number[];
  moves: string[];
};
type Journal = typeof versions & {
  id: string;
  local: string;
  revision: number;
  mode: Game['mode'];
  human: Game['human'];
  policy: Game['rollPolicy'];
  turns: Turn[];
};

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error('Invalid or incomplete game record');
}

// The writer receives validated, committed snapshots. A combined handoff
// and roll advances two revisions, but still introduces just one turn.
export function recordGame(
  previous: Game | undefined,
  game: Game,
  raw?: string,
): string | undefined {
  if (previous?.id !== game.id) {
    if (
      game.revision !== 0 ||
      game.start !== INITIAL_POSITION ||
      game.turn !== 1 ||
      game.roll.length
    )
      return;
    const record: Journal = {
      ...versions,
      id: crypto.randomUUID(),
      local: game.id,
      revision: 0,
      mode: game.mode,
      human: game.human,
      policy: game.rollPolicy,
      turns: [],
    };
    return JSON.stringify(record);
  }
  if (!raw || game.revision === previous.revision) return raw;
  const record = readJournal(raw, previous);
  const delta = game.revision - previous.revision;
  requireValid(
    delta === 1 ||
      (delta === 2 &&
        previous.phase === 'handoff' &&
        game.turn === previous.turn + 1 &&
        game.roll.length === 3),
  );
  if (game.roll.length) {
    requireValid(
      record.turns.length >= game.turn - 1 && record.turns.length <= game.turn,
    );
    record.turns[game.turn - 1] = {
      turn_number: game.turn,
      active_color: sideToMove(game),
      dice: game.roll,
      moves: game.moves,
    };
  }
  record.revision = game.revision;
  return JSON.stringify(record);
}

function readJournal(raw: string, game: Game): Journal {
  const record: Journal = JSON.parse(raw);
  requireValid(
    record.format === versions.format &&
      record.client_version === versions.client_version &&
      record.engine_version === versions.engine_version,
  );
  requireValid(
    record.local === game.id &&
      record.revision === game.revision &&
      record.mode === game.mode &&
      record.human === game.human &&
      record.policy === game.rollPolicy,
  );
  requireValid(
    Array.isArray(record.turns) &&
      record.turns.length === game.turn - (game.roll.length ? 0 : 1),
  );
  if (game.roll.length) {
    const last = record.turns.at(-1);
    requireValid(
      last && same(last.dice, game.roll) && same(last.moves, game.moves),
    );
  }
  return record;
}

const termination: Record<Result['reason'], string> = {
  'king-captured': 'king_captured',
  resigned: 'resign',
  'agreed-draw': 'draw_agreement',
  '100-halfmoves': 'unknown',
  'turn-limit': 'unknown',
};

function score(winner: Result['winner']) {
  if (winner === null) return 0;
  return winner === 'w' ? 1 : -1;
}

function envelope(game: Game, turns: Turn[], passes: number[]) {
  const family = game.rollPolicy === 'opening-pawn';
  const result = game.result;
  // Analytics accepts a nonempty terminal prefix or a genuine forced
  // pass. Keep a playable but abandoned roll only in the local envelope.
  const unplayed =
    result &&
    game.roll.length &&
    !game.moves.length &&
    !passes.includes(game.turn)
      ? turns.at(-1)
      : undefined;
  return {
    ...versions,
    status: result ? 'complete' : 'in_progress',
    seats:
      game.mode === 'hotseat'
        ? { kind: 'hotseat' }
        : {
            kind: 'bot',
            human_color: game.human,
            algorithm: engineBot(game.mode),
          },
    game: {
      id: game.id,
      source: 'fortemate-web',
      mode: 'classic',
      initial_fen: INITIAL_POSITION,
      game_rules: {
        preset_id: family ? 'opening-pawn' : 'dice-chess',
        profile: 'dicechesscom',
        layout: 'classical',
        roll_policy: game.rollPolicy,
        revision: 1,
        initial_dfen: INITIAL_POSITION,
      },
      turns: unplayed ? turns.slice(0, -1) : turns,
      events: [],
      result: result ? score(result.winner) : null,
      termination: result ? termination[result.reason] : null,
    },
    unplayed_roll: unplayed ?? null,
    forced_passes: passes,
    final: {
      turn_number: game.turn,
      phase: game.phase,
      revision: game.revision,
      dfen: viewGame(game).dfen,
      reason: result?.reason ?? null,
    },
  };
}
export type Replay = ReturnType<typeof envelope>;

export const recordedTurns = (file: Replay) =>
  file.unplayed_roll
    ? [...file.game.turns, file.unplayed_roll]
    : file.game.turns;

function same(value: unknown, expected: unknown): boolean {
  if (value === expected) return true;
  if (
    !value ||
    !expected ||
    typeof value !== 'object' ||
    typeof expected !== 'object'
  )
    return false;
  return (
    Array.isArray(value) === Array.isArray(expected) &&
    hasExactKeys(value, Object.keys(expected)) &&
    Object.entries(expected).every(([key, child]) =>
      same(Reflect.get(value, key), child),
    )
  );
}

// Replay recorded bot actions just like human actions. The engine's legal
// prefix tree determines whether a turn may end, including a forced pass.
export function replayTurns(start: Game, turns: Turn[]) {
  requireValid(Array.isArray(turns) && turns.length <= 5000);
  let game = start;
  const passes: number[] = [];
  for (const turn of turns) {
    if (game.phase === 'handoff') game = nextTurn(game);
    requireValid(
      hasExactKeys(turn, ['turn_number', 'active_color', 'dice', 'moves']) &&
        turn.turn_number === game.turn &&
        turn.active_color === sideToMove(game),
    );
    requireValid(
      Array.isArray(turn.dice) &&
        Array.isArray(turn.moves) &&
        turn.moves.length <= 3,
    );
    game = rollGame(game, turn.dice);
    requireValid(same(turn.dice, game.roll));
    if (viewGame(game).legal.length === 0) passes.push(game.turn);
    for (const move of turn.moves) game = moveGame(game, move);
  }
  return { game, passes };
}

function reconstruct(
  id: string,
  mode: Game['mode'],
  human: Game['human'],
  policy: Game['rollPolicy'],
  turns: Turn[],
  finalTurn: number,
  reason?: Result['reason'] | null,
) {
  requireValid(
    typeof id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        id,
      ),
  );
  const start = newGame(mode, id, INITIAL_POSITION, human, human, policy);
  const played = replayTurns(start, turns);
  let game = played.game;
  if (finalTurn === game.turn + 1) game = nextTurn(game);
  if (reason === 'resigned') game = resignGame(game);
  if (reason === 'agreed-draw') game = agreeDraw(game);
  return { game, file: envelope(game, turns, played.passes) };
}

export function reviewGame(snapshot: Game, raw: string): Replay {
  const record = readJournal(raw, snapshot);
  const { game, file } = reconstruct(
    record.id,
    record.mode,
    record.human,
    record.policy,
    record.turns,
    snapshot.turn,
    snapshot.result?.reason,
  );
  requireValid(
    same(game, { ...snapshot, id: record.id, colour: snapshot.human }),
  );
  return file;
}

export function verifyReplay(raw: string): Replay {
  requireValid(raw.length <= 2_000_000);
  const input: Replay = JSON.parse(raw);
  const { seats, game, final } = input;
  const algorithm = seats.algorithm;
  const mode =
    seats.kind === 'hotseat'
      ? 'hotseat'
      : algorithm === 'random-king-capture'
        ? 'random'
        : algorithm;
  requireValid(
    mode === 'hotseat' ||
      mode === 'random' ||
      mode === 'greedy' ||
      mode === 'aggressive',
  );
  const { file } = reconstruct(
    game.id,
    mode,
    seats.human_color ?? null,
    game.game_rules.roll_policy,
    recordedTurns(input),
    final.turn_number,
    final.reason,
  );
  requireValid(same(input, file));
  return file;
}
