// Keep the prototype key. Only an explicit Classic choice overrides Family.
import type { KeyValueStore } from './mmkvStore';

const KEY = 'dicechess-tv.firstTurnPawn.v1';

export const readFirstTurnPawn = (store: KeyValueStore): boolean =>
  store.getString(KEY) !== 'off';

export const saveFirstTurnPawn = (store: KeyValueStore, on: boolean): void =>
  store.set(KEY, on ? 'on' : 'off');
