import {
  botToMove,
  emptyRoll,
  INITIAL_POSITION,
  type Game,
} from '../../src/core/game.ts';
import { hasExactKeys } from '../../src/core/keys.ts';
import client from '../package.json' with { type: 'json' };
import type { PlayerStorage } from './shims/playerStorage.ts';

export const PILOT = 'playtest.v1';
export const sources = [
  'unknown',
  'invitation',
  'community',
  'fortemate',
] as const;
export const assistance = ['unknown', 'assisted', 'unassisted'] as const;
type Source = (typeof sources)[number];
type Help = (typeof assistance)[number];
const kinds = [
  'opened',
  'game_started',
  'first_move',
  'forced_pass',
  'game_finished',
  'resumed',
  'rematch_started',
] as const;
type Kind = (typeof kinds)[number];
const reasons = [
  'king-captured',
  'resigned',
  'agreed-draw',
  '100-halfmoves',
  'turn-limit',
  'unknown',
] as const;
type Entry = {
  id: string;
  type: Kind;
  utc: string;
  elapsed_ms: number | null;
  game_id: string | null;
  previous_game_id: string | null;
  opponent: Game['mode'] | 'unknown';
  rule: 'Classic' | 'Family' | 'unknown';
  reason: (typeof reasons)[number];
};
type Session = {
  id: string;
  version: string;
  source: Source;
  assistance: Help;
  events: Entry[];
};
// Private link to the current save only. Never include it in a download.
type Active = { local: string; id: string; revision: number };
type Log = { sessions: Session[]; active?: Active };
const uuid = (id: string) =>
  typeof id === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    id,
  );

function validEvent(e: Entry) {
  return (
    hasExactKeys(e, [
      'id',
      'type',
      'utc',
      'elapsed_ms',
      'game_id',
      'previous_game_id',
      'opponent',
      'rule',
      'reason',
    ]) &&
    uuid(e.id) &&
    kinds.includes(e.type) &&
    new Date(e.utc).toISOString() === e.utc &&
    (e.elapsed_ms === null ||
      (Number.isSafeInteger(e.elapsed_ms) && e.elapsed_ms >= 0)) &&
    (e.game_id === null || uuid(e.game_id)) &&
    (e.previous_game_id === null || uuid(e.previous_game_id)) &&
    ['unknown', 'hotseat', 'random', 'greedy', 'aggressive'].includes(
      e.opponent,
    ) &&
    ['Classic', 'Family', 'unknown'].includes(e.rule) &&
    reasons.includes(e.reason)
  );
}

function validSession(s: Session) {
  return (
    hasExactKeys(s, ['id', 'version', 'source', 'assistance', 'events']) &&
    uuid(s.id) &&
    typeof s.version === 'string' &&
    /^\d+\.\d+\.\d+$/.test(s.version) &&
    sources.includes(s.source) &&
    assistance.includes(s.assistance) &&
    Array.isArray(s.events) &&
    s.events.every(validEvent)
  );
}

function read(raw?: string): Log | null {
  if (raw === undefined) return { sessions: [] };
  try {
    const log: Log = JSON.parse(raw);
    const a = log.active;
    if (
      a !== undefined &&
      (!uuid(a.id) ||
        typeof a.local !== 'string' ||
        !Number.isSafeInteger(a.revision))
    )
      return null;
    if (Array.isArray(log.sessions) && log.sessions.every(validSession))
      return log;
  } catch {
    // Invalid local data is deletable, never copied into a file.
  }
  return null;
}

function rule(game?: Game) {
  if (!game) return 'unknown';
  return game.rollPolicy === 'standard' ? 'Classic' : 'Family';
}
function event(
  type: Kind,
  game?: Game,
  id: string | null = null,
  start?: Entry,
): Entry {
  const now = new Date();
  const elapsed = start ? now.getTime() - Date.parse(start.utc) : -1;
  const knownElapsed = elapsed < 0 ? null : elapsed;
  return {
    id: crypto.randomUUID(),
    type,
    utc: now.toISOString(),
    elapsed_ms: type === 'game_started' ? 0 : knownElapsed,
    game_id: id,
    previous_game_id: null,
    opponent: game?.mode ?? 'unknown',
    rule: rule(game),
    reason: game?.result?.reason ?? 'unknown',
  };
}

function history(log: Log, id: string) {
  return log.sessions.flatMap((s) => s.events).filter((e) => e.game_id === id);
}

function progress(
  log: Log,
  active: Active,
  session: Session,
  game: Game,
  humanMoved: boolean,
) {
  const prior = history(log, active.id);
  let start = prior.find((e) => e.type === 'game_started');
  const add = (kind: Kind) => {
    const entry = event(kind, game, active.id, start);
    session.events.push(entry);
    return entry;
  };
  if (!start && game.roll.length) start = add('game_started');
  if (humanMoved && !prior.some((e) => e.type === 'first_move'))
    add('first_move');
  if (emptyRoll(game)) add('forced_pass');
  if (game.result) add('game_finished');
  active.revision = game.revision;
}

export type Change = 'resume' | 'rematch' | 'automatic' | 'play';
function begin(
  log: Log,
  session: Session,
  before: Game,
  game: Game,
  change: Change,
) {
  const active = log.active;
  if (
    game.revision !== 0 ||
    game.start !== INITIAL_POSITION ||
    game.turn !== 1 ||
    active?.local === game.id
  )
    return;
  const id = crypto.randomUUID();
  log.active = { local: game.id, id, revision: 0 };
  if (
    change === 'rematch' &&
    before.result &&
    active?.local === before.id &&
    active.revision === before.revision
  ) {
    session.events.push({
      ...event('rematch_started', game, id),
      previous_game_id: active.id,
    });
  }
}

function apply(
  log: Log,
  session: Session,
  before: Game,
  game: Game,
  change: Change,
) {
  const active = log.active;
  if (before.id !== game.id) return begin(log, session, before, game, change);
  if (
    !active ||
    active.local !== game.id ||
    active.revision !== before.revision
  )
    return;
  if (
    change === 'resume' &&
    game.revision === active.revision &&
    !game.result
  ) {
    if (
      session.events.some(
        (e) => e.type === 'resumed' && e.game_id === active.id,
      )
    )
      return;
    const start = history(log, active.id).find(
      (e) => e.type === 'game_started',
    );
    session.events.push(event('resumed', game, active.id, start));
  } else if (game.revision > active.revision) {
    const moved =
      game.moves.length > (game.turn === before.turn ? before.moves.length : 0);
    progress(
      log,
      active,
      session,
      game,
      moved && change !== 'automatic' && !botToMove(game),
    );
  } else return;
}

// Consent is intentionally in memory. A new page cannot assume that the
// same people are at the screen. Only a matching revision may continue.
export class Playtest {
  private readonly store: PlayerStorage;
  private log: Log | null;
  private session?: Session;
  failed = false;

  constructor(store: PlayerStorage) {
    this.store = store;
    this.log = read(store.getString(PILOT));
  }
  get temporary() {
    return this.store.temporary();
  }
  get enabled() {
    return !!this.session;
  }
  get damaged() {
    return !this.log;
  }
  get help() {
    return this.session?.assistance ?? 'unknown';
  }
  private save() {
    const raw = JSON.stringify(this.log);
    if (raw.length <= 512_000 && this.store.writeOptional(PILOT, raw)) return;
    this.failed = true;
    this.stop();
    this.log = read(this.store.getString(PILOT));
  }
  enable(source: Source, help: Help) {
    if (
      !this.log ||
      this.session ||
      !sources.includes(source) ||
      !assistance.includes(help)
    )
      return;
    this.failed = false;
    this.session = {
      id: crypto.randomUUID(),
      version: client.version,
      source,
      assistance: help,
      events: [event('opened')],
    };
    this.log.sessions.push(this.session);
    this.save();
  }
  setHelp(help: Help) {
    if (!this.session || !assistance.includes(help)) return;
    this.session.assistance = help;
    this.save();
  }
  stop() {
    this.session = undefined;
  }
  clear() {
    this.stop();
    this.failed = false;
    this.store.write(PILOT);
    this.log = { sessions: [] };
  }
  transition(before: Game, game: Game, change: Change) {
    if (!this.session || !this.log) return;
    try {
      apply(this.log, this.session, before, game, change);
      this.save();
    } catch {
      this.stop();
    }
  }
  review() {
    if (!this.log?.sessions.length) return;
    const { sessions } = this.log;
    const events = sessions.flatMap((s) => s.events);
    const games = events.filter((e) => e.type === 'game_started');
    const finished = new Set(
      events.filter((e) => e.type === 'game_finished').map((e) => e.game_id),
    );
    return {
      format: 'fortemate-playtest-v1',
      started: games.length,
      completed: games.filter((e) => finished.has(e.game_id)).length,
      sessions,
    };
  }
}
