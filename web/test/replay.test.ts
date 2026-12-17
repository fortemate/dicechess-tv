import lock from '../../package-lock.json' with { type: 'json' };
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agreeDraw,
  decodeGame,
  moveGame,
  newGame,
  nextTurn,
  resignGame,
  rollGame,
  viewGame,
  type Game,
} from '../../src/core/game.ts';
import { botReply } from '../../src/core/bot.ts';
import {
  JOURNAL,
  replayTurns,
  reviewGame,
  verifyReplay,
  type Replay,
} from '../src/replay.ts';
import { GAME, PlayerStorage } from '../src/shims/playerStorage.ts';

function commit(store: PlayerStorage, game: Game) {
  store.commit(JSON.stringify(game));
  return game;
}
function review(store: PlayerStorage) {
  const snapshot = decodeGame(store.getString(GAME)!);
  const file = reviewGame(snapshot, store.getString(JOURNAL)!);
  assert.deepEqual(verifyReplay(JSON.stringify(file)), file);
  assert.equal(file.final.dfen, viewGame(snapshot).dfen);
  assert.equal(file.final.revision, snapshot.revision);
  return file;
}

for (const policy of ['standard', 'opening-pawn'] as const) {
  test(
    policy + ' preserves ordered rolls, separate turns and a mid-turn draw',
    () => {
      const store = new PlayerStorage();
      const start = commit(
        store,
        newGame('hotseat', 'local', undefined, null, null, policy),
      );
      const id = review(store).game.id;
      let game = commit(store, rollGame(start, [4, 4, 4]));
      while (game.phase === 'move')
        game = commit(store, moveGame(game, viewGame(game).legal[0]));
      const second = commit(store, rollGame(nextTurn(game), [2, 1, 1]));
      const move = commit(store, moveGame(second, viewGame(second).legal[0]));
      const copy = store.memoryCopy();
      commit(copy, move);
      const pending = review(copy);
      assert.equal(pending.status, 'in_progress');
      assert.equal(pending.game.result, null);
      assert.deepEqual(pending.forced_passes, policy === 'standard' ? [1] : []);
      assert.deepEqual(
        pending.game.turns.map((t) => t.active_color),
        ['w', 'b'],
      );
      assert.deepEqual(
        pending.game.turns[1].dice,
        policy === 'standard' ? [2, 1, 1] : [1, 1, 1],
      );
      const end = commit(copy, agreeDraw(move));
      commit(copy, end);
      const file = review(copy);
      assert.equal(file.game.id, id);
      assert.equal(file.game.result, 0);
      assert.equal(file.game.termination, 'draw_agreement');
      assert.equal(file.game.mode, 'classic');
      assert.equal(
        file.game.game_rules.preset_id,
        policy === 'standard' ? 'dice-chess' : 'opening-pawn',
      );
      assert.equal(file.game.turns.length, 2);
      assert.equal(file.game.turns[1].moves.length, 1);
      assert.equal(JSON.stringify(file).includes('"local"'), false);
      commit(copy, newGame('hotseat', 'rematch'));
      assert.notEqual(review(copy).game.id, id);
    },
  );
  test(
    policy +
      ' records the complete bot path once and a resignation before the next roll',
    () => {
      const store = new PlayerStorage();
      const start = commit(
        store,
        newGame('random', 'bot', undefined, 'b', 'random', policy),
      );
      let game = commit(store, rollGame(start, [1, 1, 2]));
      const reply = botReply(game);
      for (const action of reply.moves)
        game = commit(store, moveGame(game, action));
      const next = commit(store, nextTurn(game));
      commit(store, resignGame(next));
      const file = review(store);
      assert.deepEqual(file.seats, {
        kind: 'bot',
        algorithm: 'random-king-capture',
        human_color: 'b',
      });
      assert.equal(file.game.result, 1);
      assert.equal(file.final.turn_number, 2);
      assert.equal(file.game.turns.length, 1);
      assert.deepEqual(file.game.turns[0].moves, reply.moves);
    },
  );
}

test('the verifier rejects gaps, illegal paths, metadata and outcome changes', () => {
  const store = new PlayerStorage();
  const game = commit(
    store,
    newGame('hotseat', 'local', undefined, null, null, 'opening-pawn'),
  );
  const rolled = commit(store, rollGame(game, [1, 1, 2]));
  const moved = commit(store, moveGame(rolled, 'e2e4'));
  commit(store, resignGame(moved));
  const file = review(store);
  assert.equal(file.game.result, -1);
  const reject = (change: (copy: Replay) => void) => {
    const copy = structuredClone(file);
    change(copy);
    assert.throws(() => verifyReplay(JSON.stringify(copy)));
  };
  reject((x) => x.game.turns[0].moves.push('a1a8'));
  reject((x) => (x.game.turns[0].dice[0] = 6));
  reject((x) => (x.game.turns[0].active_color = 'b'));
  reject((x) => x.game.turns[0].turn_number++);
  reject((x) => (x.game.turns = []));
  reject((x) =>
    x.game.turns.push({
      ...x.game.turns[0],
      turn_number: 2,
      active_color: 'b',
    }),
  );
  reject((x) => (x.game.result = 1));
  reject((x) => (x.final.dfen = 'bad'));
  reject((x) => (x.game.game_rules.layout = 'chess960'));
  reject((x) => (x.game.id = 'bad'));
  reject((x) => (x.status = 'in_progress'));
  reject((x) => (x.engine_version = 'bad'));
  reject((x) => (x.forced_passes = [1]));
  reject((x) => Object.assign(x.game.turns[0], { username: 'unexpected' }));
  assert.throws(() => verifyReplay('{'));
});

test('promotion, castling and early king capture follow the engine turn tree', () => {
  const replay = (board: string, dice: number[], move: string) => {
    const start = newGame(
      'hotseat',
      'fixture',
      board + ' w ' + (move === 'e1g1' ? 'KQ' : '-') + ' - 0 1',
    );
    return replayTurns(start, [
      { turn_number: 1, active_color: 'w', dice, moves: [move] },
    ]).game;
  };
  assert.equal(
    viewGame(replay('4k3/P7/8/8/8/8/8/4K3', [1, 4, 5], 'a7a8r')).remaining,
    'RQ',
  );
  assert.equal(
    viewGame(replay('4k3/8/8/8/8/8/8/R3K2R', [6, 4, 4], 'e1g1')).remaining,
    'R',
  );
  assert.deepEqual(replay('4k3/4Q3/8/8/8/8/8/K7', [5, 5, 5], 'e7e8').result, {
    winner: 'w',
    reason: 'king-captured',
  });
});

test('missing, deleted, damaged and interrupted journals never become complete by resuming', () => {
  const store = new PlayerStorage();
  const start = commit(store, newGame('hotseat', 'old'));
  const raw = store.getString(JOURNAL)!;
  store.write(JOURNAL);
  const roll = commit(store, rollGame(start, [1, 1, 1]));
  assert.equal(store.getString(JOURNAL), undefined);
  store.write(JOURNAL, raw);
  assert.throws(() => review(store));
  const moved = commit(store, moveGame(roll, 'e2e4'));
  assert.equal(store.getString(JOURNAL), raw);
  store.write(JOURNAL, 'broken');
  commit(store, resignGame(moved));
  assert.equal(store.getString(JOURNAL), 'broken');
  assert.equal(decodeGame(store.getString(GAME)!).phase, 'ended');
  assert.throws(() => review(store));
});

test('Analytics receives true passes but never a fake pass after an abandoned roll', () => {
  for (const end of [resignGame, agreeDraw]) {
    const store = new PlayerStorage();
    const start = commit(store, newGame('hotseat', 'local'));
    const rolled = commit(store, rollGame(start, [1, 1, 1]));
    assert.equal(review(store).game.turns.length, 1);
    commit(store, end(rolled));
    const file = review(store);
    assert.deepEqual(file.game.turns, []);
    assert.deepEqual(file.unplayed_roll?.dice, [1, 1, 1]);
    assert.deepEqual(file.forced_passes, []);
    const next = commit(store, newGame('hotseat', 'next'));
    const pass = commit(store, rollGame(next, [4, 4, 4]));
    commit(store, end(pass));
    const forced = review(store);
    assert.equal(forced.unplayed_roll, null);
    assert.deepEqual(forced.forced_passes, [1]);
    assert.equal(forced.game.turns.length, 1);
  }
});

test('Family captures the king with two dice left and records the last move once', () => {
  const store = new PlayerStorage();
  let game = commit(
    store,
    newGame('hotseat', 'win', undefined, null, null, 'opening-pawn'),
  );
  for (const [dice, moves] of [
    [
      [1, 5, 5],
      ['e2e4', 'd1h5', 'h5f7'],
    ],
    [
      [1, 4, 4],
      ['a7a6', 'a8a7', 'a7a8'],
    ],
    [[5, 5, 5], ['f7e8']],
  ] as const) {
    if (game.phase === 'handoff') game = nextTurn(game);
    game = commit(store, rollGame(game, [...dice]));
    for (const move of moves) game = commit(store, moveGame(game, move));
  }
  const file = review(store);
  assert.equal(
    file.engine_version,
    lock.packages['node_modules/@fortemate/dicechess-engine'].version,
  );
  assert.equal(file.game.termination, 'king_captured');
  assert.equal(file.game.result, 1);
  assert.deepEqual(file.game.turns[2].moves, ['f7e8']);
  assert.equal(viewGame(game).remaining, 'QQ');
});
