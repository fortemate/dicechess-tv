import {
  newGame,
  rollGame,
  moveGame,
  resignGame,
  decodeGame,
} from '../../src/core/game.ts';
import { JOURNAL, reviewGame } from '../src/replay.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME, PlayerStorage } from '../src/shims/playerStorage.ts';

function disk() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => data.delete(k),
    clear: () => data.clear(),
  } satisfies Storage;
}

test('retired writers and stale worker messages cannot reach a new session', () => {
  const storage = disk();
  const old = new PlayerStorage(storage);
  old.write(GAME, 'first');
  const job = 'dicechess-tv.bot.request.v1';
  old.write(job, 'pending');
  assert.equal(old.memoryCopy().getString(job), undefined);
  old.detach();
  const next = new PlayerStorage(storage);
  assert.equal(next.getString(job), undefined);
  next.write(GAME, 'next');
  old.write(GAME, 'stale');
  old.write('dicechess-tv.bot.response.v1', 'late');
  assert.equal(new PlayerStorage(storage).getString(GAME), 'next');
  assert.equal(storage.length, 1);
});

test('unexpected storage changes switch to memory for writes and deletes', () => {
  const storage = disk();
  const session = new PlayerStorage(storage);
  session.write(GAME, 'before');
  storage.setItem('dicechess-player:' + GAME, 'external');
  session.write(GAME, 'local');
  assert.equal(session.temporary(), true);
  assert.equal(session.getString(GAME), 'local');
  session.write(GAME);
  assert.equal(session.getString(GAME), undefined);
  assert.equal(new PlayerStorage(storage).getString(GAME), 'external');
});

test('bench reset leaves every player key intact on the same origin', async (t) => {
  const { clearSaved } = await import('../src/shims/mmkv.ts');
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const keys = ['game', 'ledger', 'setting', 'bot.request'];
  const values = Object.fromEntries(
    keys.flatMap((key) =>
      ['dicechess-tv-web:', 'dicechess-player:'].map((prefix) => [
        prefix + key,
        key,
      ]),
    ),
  );
  const store = {
    ...values,
    removeItem(key: string) {
      Reflect.deleteProperty(store, key);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: store,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  clearSaved();
  for (const key of keys) {
    assert.equal(Reflect.get(store, 'dicechess-player:' + key), key);
    assert.equal(Reflect.has(store, 'dicechess-tv-web:' + key), false);
  }
});

test('restoring a snapshot ignores persisted worker keys and preserves ordinary saves', () => {
  const storage = disk();
  const job = 'dicechess-tv.bot.request.v1';
  storage.setItem('dicechess-player:' + job, 'stale');
  storage.setItem('dicechess-player:' + GAME, 'saved');
  const session = new PlayerStorage(storage);
  assert.equal(session.getString(job), undefined);
  assert.equal(session.memoryCopy().getString(GAME), 'saved');
});

test('a failed journal write cannot certify a newer on-disk snapshot, even at game end', () => {
  for (const finish of [false, true]) {
    const storage = disk();
    const store = new PlayerStorage(storage);
    const start = newGame('hotseat', 'interrupted');
    store.commit(JSON.stringify(start));
    const rolled = rollGame(start, [1, 1, 1]);
    store.commit(JSON.stringify(rolled));
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (key.endsWith(JOURNAL)) throw new Error('Storage full');
      return write(key, value);
    };
    const game = finish ? resignGame(rolled) : moveGame(rolled, 'e2e4');
    store.commit(JSON.stringify(game));
    assert.equal(store.temporary(), true);
    assert.equal(
      reviewGame(game, store.getString(JOURNAL)!).final.revision,
      game.revision,
    );
    const restored = new PlayerStorage(storage);
    assert.deepEqual(decodeGame(restored.getString(GAME)!), game);
    assert.throws(() => reviewGame(game, restored.getString(JOURNAL)!));
  }
});

test('optional summary quota failure leaves the save writer on disk', () => {
  const storage = disk();
  const session = new PlayerStorage(storage);
  assert.equal(session.writeOptional('optional', 'first'), true);
  const write = storage.setItem;
  storage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(session.writeOptional('optional', 'second'), false);
  assert.equal(session.getString('optional'), 'first');
  storage.setItem = write;
  assert.equal(session.temporary(), false);
  session.write(GAME, 'saved');
  assert.equal(new PlayerStorage(storage).getString(GAME), 'saved');
});

test('decline an optional write that would consume space needed by the next game save', () => {
  const storage = disk();
  const session = new PlayerStorage(storage);
  const set = storage.setItem;
  storage.setItem = (key, value) => {
    if (value.length > 100) throw new Error('near quota');
    return set(key, value);
  };
  assert.equal(session.writeOptional('optional', 'small'), false);
  session.write(GAME, 'new game');
  assert.equal(storage.length, 1);
  assert.equal(new PlayerStorage(storage).getString(GAME), 'new game');
});
