import React from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { App } from '../../native/src/App';
import { THEME } from '../../native/src/theme';
import { installKeyboard } from './keyboard';
import { createBotWorker } from './shims/botWorker';
import { onAppExit } from './shims/kepler';
import { TV_HEIGHT, TV_WIDTH } from './shims/react-native';
import { useScale } from './useScale';
import { flushSync } from 'react-dom';
import { decodeGame } from '../../src/core/game';
import { decodeLedger } from '../../src/core/ledger';
import {
  GAME,
  LEDGER,
  openPlayer,
  type PlayerStorage,
} from './shims/playerStorage';
import './player.css';

import { Input, Controls } from './Input';
import { guardClicks } from './pointer';
import { Home } from './Home';

const presentation = { Home, Input, hotseatRematch: true };

function Player() {
  const [controls, setControls] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(guardClicks, []);
  const host = React.useRef<HTMLElement>(null);
  const scale = useScale(host);
  const [exited, setExited] = React.useState(false);

  React.useEffect(() => {
    if (exited) return;
    const detachExit = onAppExit(() => setExited(true));
    const detachKeyboard = installKeyboard();
    return () => {
      detachKeyboard();
      detachExit();
    };
  }, [exited]);

  // The player reuses the TV layout until the responsive shell (#599).
  return (
    <>
      <main ref={host} style={{ background: THEME.background }}>
        {exited ? (
          <button autoFocus onClick={() => setExited(false)}>
            Return to Dice Chess
          </button>
        ) : (
          <div style={{ zoom: scale }}>
            <View style={{ width: TV_WIDTH, height: TV_HEIGHT }}>
              <Controls.Provider value={controls}>
                <App
                  createWorker={createBotWorker}
                  presentation={presentation}
                />
              </Controls.Provider>
            </View>
          </div>
        )}
      </main>
      {!exited && (
        <footer aria-label="Game controls">
          <div className="actions" ref={setControls} />
          <span>
            <kbd>↑ ↓ ← →</kbd> Move
          </span>
          <span>
            <kbd>Enter</kbd> Select
          </span>
          <span>
            <kbd>Esc</kbd> Back
          </span>
          <span>
            <kbd>M</kbd> Menu
          </span>
        </footer>
      )}
    </>
  );
}

// Validate before mounting App: its TV recovery policy clears unreadable saves.
function unreadable(store: PlayerStorage) {
  for (const [key, decode] of [
    [GAME, decodeGame],
    [LEDGER, decodeLedger],
  ] as const) {
    const value = store.getString(key);
    if (value === undefined) continue;
    try {
      decode(value);
    } catch {
      return key;
    }
  }
  return null;
}

function Session({ store }: { store: PlayerStorage }) {
  const temporary = React.useSyncExternalStore(
    store.subscribe,
    store.temporary,
  );
  const [damaged, setDamaged] = React.useState(() => unreadable(store));
  const [confirming, confirm] = React.useState(false);
  const item = damaged === GAME ? 'game' : 'score history';
  return (
    <div className="session">
      {temporary && (
        <aside role="status">
          Temporary play. Changes will be lost on reload or close.
        </aside>
      )}
      {damaged ? (
        <main>
          <section>
            <h1>Cannot read saved {item}</h1>
            <p>
              The save may belong to another version. You can close this tab to
              keep it.
            </p>
            {confirming ? (
              <>
                <button autoFocus onClick={() => confirm(false)}>
                  Cancel
                </button>
                <button
                  onClick={() => {
                    store.write(damaged);
                    confirm(false);
                    setDamaged(unreadable(store));
                  }}
                >
                  Delete saved {item}
                </button>
              </>
            ) : (
              <button onClick={() => confirm(true)}>Reset {item}…</button>
            )}
          </section>
        </main>
      ) : (
        <Player />
      )}
    </div>
  );
}

const root = createRoot(document.getElementById('root')!);
let close: (() => void) | undefined;
let current: PlayerStorage | null = null;
let memory: PlayerStorage | undefined;
function open() {
  close?.();
  close = openPlayer((store) => {
    current = store;
    root.render(
      store ? (
        <Session store={store} />
      ) : (
        <main>
          <section>
            <h1>Dice Chess is open in another tab</h1>
            <p>Close that tab, then load the latest save here.</p>
            <button autoFocus onClick={open}>
              Try again
            </button>
          </section>
        </main>
      ),
    );
  }, memory);
}
function hide() {
  if (!close) return;
  // Retire keyboard and worker subscriptions before releasing the lock.
  flushSync(() => root.render(null));
  memory = current?.temporary() ? current.memoryCopy() : undefined;
  current = null;
  close?.();
  close = undefined;
}
function restore(event: PageTransitionEvent) {
  if (event.persisted && !close) open();
}
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', restore);
open();
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', restore);
    hide();
    root.unmount();
  });
