import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newGame,
  rollGame,
  moveGame,
  nextTurn,
  resignGame,
  agreeDraw,
  type Game,
} from '../../src/core/game.ts';
import { PILOT, Playtest, type Change } from '../src/playtest.ts';
import { PlayerStorage } from '../src/shims/playerStorage.ts';
import { JOURNAL } from '../src/replay.ts';

function visit() {
  const store = new PlayerStorage();
  const pilot = new Playtest(store);
  let game = newGame('hotseat', 'placeholder');
  const step = (next: Game, change: Change = 'play') => {
    pilot.transition(game, next, change);
    pilot.transition(game, next, change);
    game = next;
    return next;
  };
  return { store, pilot, step };
}
function events(pilot: Playtest) {
  return pilot.review()!.sessions.flatMap((s) => s.events);
}

test('no prior activity, test positions or withdrawn visits enter the summary', () => {
  const { store, pilot, step } = visit();
  const start = step(newGame('hotseat', 'before'));
  assert.equal(store.getString(PILOT), undefined);
  pilot.enable('unknown', 'unknown');
  pilot.enable('invitation', 'assisted');
  step(rollGame(start, [1, 1, 1]));
  const fixture = step(
    newGame('hotseat', 'fixture', '4k3/8/8/8/8/8/8/4K3 w - - 0 1'),
  );
  step(resignGame(fixture));
  assert.deepEqual(
    events(pilot).map((e) => e.type),
    ['opened'],
  );
  const game = step(newGame('hotseat', 'not-exported'));
  const saved = store.getString(PILOT);
  pilot.stop();
  const paused = step(rollGame(game, [1, 1, 1]));
  assert.equal(store.getString(PILOT), saved);
  pilot.enable('community', 'unassisted');
  step(moveGame(paused, 'e2e4'));
  assert.equal(events(pilot).length, 2);
  assert.equal(pilot.review()!.started, 0);
  assert.ok(!JSON.stringify(pilot.review()).includes('not-exported'));
  store.write(JOURNAL, 'independent');
  pilot.clear();
  assert.equal(store.getString(PILOT), undefined);
  assert.equal(store.getString(JOURNAL), 'independent');
  assert.equal(pilot.enabled, false);
});

test('first roll, forced pass, real human action, finish and linked rematch count once', () => {
  const { pilot, step } = visit();
  pilot.enable('invitation', 'unknown');
  pilot.setHelp('assisted');
  const game = step(newGame('hotseat', 'one'));
  const passed = step(rollGame(game, [4, 4, 4]));
  const black = step(rollGame(nextTurn(passed), [1, 1, 1]));
  const moved = step(moveGame(black, 'e7e5'));
  step(agreeDraw(moved));
  const rematch = step(
    newGame('hotseat', 'two', undefined, null, null, 'opening-pawn'),
    'rematch',
  );
  step(rollGame(rematch, [4, 4, 4]));
  const file = pilot.review()!;
  assert.equal(file.started, 2);
  assert.equal(file.completed, 1);
  assert.equal(file.sessions[0].assistance, 'assisted');
  const list = events(pilot);
  assert.deepEqual(
    list.map((e) => e.type),
    [
      'opened',
      'game_started',
      'forced_pass',
      'first_move',
      'game_finished',
      'rematch_started',
      'game_started',
    ],
  );
  assert.equal(list[4].reason, 'agreed-draw');
  assert.equal(list[5].previous_game_id, list[1].game_id);
  assert.equal(list[6].rule, 'Family');
  assert.equal(list[5].game_id, list[6].game_id);
  assert.equal(new Set(list.map((e) => e.id)).size, list.length);
  assert.equal(list[1].elapsed_ms, 0);
  assert.ok(list[3].elapsed_ms! >= 0);
});

test('bot and automatic moves never become human moves, including on resignation', () => {
  for (const mode of ['random', 'hotseat'] as const) {
    const { pilot, step } = visit();
    pilot.enable('fortemate', 'unknown');
    const start = step(
      newGame(mode, 'one', undefined, mode === 'random' ? 'b' : null),
    );
    const roll = step(rollGame(start, [1, 1, 1]));
    const move = step(
      moveGame(roll, 'e2e4'),
      mode === 'random' ? 'play' : 'automatic',
    );
    step(resignGame(move));
    assert.deepEqual(
      events(pilot).map((e) => e.type),
      ['opened', 'game_started', 'game_finished'],
    );
  }
});

test('reload requires fresh consent and resumes a measured revision without backfill', () => {
  const { store, pilot, step } = visit();
  pilot.enable('unknown', 'unknown');
  const start = step(newGame('hotseat', 'one'));
  const roll = step(rollGame(start, [1, 1, 1]));
  const next = new Playtest(store);
  next.transition(roll, roll, 'resume');
  assert.equal(events(next).length, 2);
  next.enable('community', 'unknown');
  next.transition(roll, roll, 'resume');
  next.transition(roll, roll, 'resume');
  next.transition(roll, moveGame(roll, 'e2e4'), 'play');
  const list = events(next);
  assert.deepEqual(
    list.map((e) => e.type),
    ['opened', 'game_started', 'opened', 'resumed', 'first_move'],
  );
  assert.equal(list[1].game_id, list[4].game_id);
  assert.notEqual(next.review()!.sessions[0].id, next.review()!.sessions[1].id);
});

test('a summary with a free-form field or unrecognized source can only be deleted', () => {
  const { store, pilot } = visit();
  pilot.enable('unknown', 'unknown');
  const file = pilot.review()!;
  const session = file.sessions[0];
  for (const invalid of [
    '{',
    JSON.stringify({
      sessions: [{ ...session, source: 'https://example.com' }],
    }),
    JSON.stringify({
      sessions: [
        { ...session, events: [{ ...session.events[0], name: 'hidden' }] },
      ],
    }),
  ]) {
    store.write(PILOT, invalid);
    const damaged = new Playtest(store);
    assert.equal(damaged.damaged, true);
    damaged.enable('unknown', 'unknown');
    assert.equal(damaged.review(), undefined);
    damaged.clear();
    assert.equal(damaged.damaged, false);
  }
});

test('failed optional writes stop the visit and retain the prior readable summary', () => {
  const { pilot, store } = visit();
  pilot.enable('unknown', 'unknown');
  const prior = store.getString(PILOT);
  store.writeOptional = () => false;
  pilot.setHelp('assisted');
  assert.equal(pilot.enabled, false);
  assert.equal(pilot.failed, true);
  assert.equal(store.getString(PILOT), prior);
  assert.equal(pilot.review()!.sessions[0].assistance, 'unknown');
});

test('a fresh game after returning Home is not a rematch and a result before rolling has no elapsed time', () => {
  const { pilot, step } = visit();
  pilot.enable('unknown', 'unknown');
  const start = step(newGame('hotseat', 'one'));
  step(resignGame(start));
  const next = step(newGame('hotseat', 'two'));
  step(rollGame(next, [1, 1, 1]));
  assert.deepEqual(
    events(pilot).map((e) => e.type),
    ['opened', 'game_finished', 'game_started'],
  );
  assert.equal(events(pilot)[1].elapsed_ms, null);
  assert.equal(pilot.review()!.completed, 0);
});
