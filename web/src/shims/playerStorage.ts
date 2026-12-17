import { JOURNAL, recordGame } from '../replay.ts';
import type { Game } from '../../../src/core/game.ts';
// One snapshot of the player namespace per lock tenure. A failed write
// switches the whole session to memory, including deletes and later reads.
const PREFIX = 'dicechess-player:';
const isWorkerKey = (key: string) => key.startsWith('dicechess-tv.bot.');
export const GAME = 'dicechess-tv.game.v2';
export const LEDGER = 'dicechess-tv.ledger.v1';

export class PlayerStorage {
  private readonly values = new Map<string, string>();
  private disk?: Storage;
  private readonly listeners = new Set<() => void>();

  constructor(disk?: Storage) {
    if (!disk) return;
    try {
      for (let i = 0; i < disk.length; i++) {
        const name = disk.key(i);
        if (!name?.startsWith(PREFIX)) continue;
        const key = name.slice(PREFIX.length);
        if (isWorkerKey(key)) continue;
        const value = disk.getItem(name);
        if (value !== null) this.values.set(key, value);
      }
      this.disk = disk;
    } catch {
      this.values.clear();
    }
  }

  temporary = () => !this.disk;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getString(key: string) {
    return this.values.get(key);
  }

  write(key: string, value?: string) {
    const previous = this.values.get(key);
    if (value === undefined) this.values.delete(key);
    else this.values.set(key, value);
    // Worker messages are private to the current page and never restored.
    if (!this.disk || isWorkerKey(key)) return;
    try {
      const name = PREFIX + key;
      if ((this.disk.getItem(name) ?? undefined) !== previous)
        throw new Error('Storage changed');
      if (value === undefined) this.disk.removeItem(name);
      else this.disk.setItem(name, value);
    } catch {
      this.disk = undefined;
      for (const listener of this.listeners) listener();
    }
  }

  // Optional data must not force saves into temporary play on quota failure.
  writeOptional(key: string, value: string) {
    if (this.disk) {
      try {
        const name = PREFIX + key;
        if ((this.disk.getItem(name) ?? undefined) !== this.values.get(key))
          return false;
        // Probe only the growth, leaving room for subsequent saves even
        // after collection stops. The probe never contains participant data.
        const growth = value.length - (this.values.get(key)?.length ?? 0);
        if (growth > 0) {
          const probe = PREFIX + 'quota-probe';
          this.disk.setItem(probe, ' '.repeat(growth + 65536));
          this.disk.removeItem(probe);
        }
        this.disk.setItem(name, value);
      } catch {
        return false;
      }
    }
    this.values.set(key, value);
    return true;
  }

  // The resume snapshot takes priority. A torn pair cannot pass the
  // revision and engine checks on review. Never invent missing history.
  commit(raw: string) {
    const before = this.getString(GAME);
    this.write(GAME, raw);
    if (before === raw) return;
    try {
      const previous: Game | undefined = before
        ? JSON.parse(before)
        : undefined;
      const updated = recordGame(
        previous,
        JSON.parse(raw),
        this.getString(JOURNAL),
      );
      if (updated !== undefined) this.write(JOURNAL, updated);
    } catch {
      // Preserve a damaged journal for explicit deletion. Play stays available.
    }
  }

  // A restored temporary page also gets a fresh worker mailbox.
  memoryCopy() {
    const copy = new PlayerStorage();
    for (const [key, value] of this.values) {
      if (!isWorkerKey(key)) copy.values.set(key, value);
    }
    return copy;
  }

  detach() {
    this.disk = undefined;
    this.listeners.clear();
  }
}

let active: PlayerStorage | undefined;

// An old worker retains its own detached store, never the next owner's.
export class MMKV {
  private readonly storage: PlayerStorage;
  constructor() {
    if (!active) throw new Error('Player storage is not open');
    this.storage = active;
  }
  getString(key: string) {
    return this.storage.getString(key);
  }
  set(key: string, value: string) {
    if (key === GAME) this.storage.commit(value);
    else this.storage.write(key, value);
  }
  delete(key: string) {
    this.storage.write(key);
    if (key === GAME) this.storage.write(JOURNAL);
  }
}

function persistentStore() {
  try {
    return new PlayerStorage(window.localStorage);
  } catch {
    return new PlayerStorage();
  }
}

// pageshow can arrive before our own previous Web Lock has actually been
// released. Wait only for this document's retired writer, never another tab.
let retiring = Promise.resolve();

export function openPlayer(
  show: (store: PlayerStorage | null) => void,
  temporary?: PlayerStorage,
) {
  let closed = false;
  let release: (() => void) | undefined;
  const start = (store: PlayerStorage) => {
    if (closed) return;
    active = store;
    show(store);
  };
  async function acquire() {
    if (closed) return;
    if (temporary) {
      start(temporary);
      return;
    }
    // Do not queue a stale tab. A retry always opens the latest disk state.
    await navigator.locks.request(
      PREFIX,
      { ifAvailable: true },
      async (lock) => {
        if (closed) return;
        if (!lock) {
          show(null);
          return;
        }
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        start(persistentStore());
        await held;
      },
    );
  }
  // An insecure context can lack Web Locks. A sandbox can reject access.
  const tenure = retiring.then(acquire).catch(() => {
    if (!release) start(new PlayerStorage());
  });
  return () => {
    closed = true;
    active?.detach();
    active = undefined;
    retiring = tenure;
    release?.();
  };
}
