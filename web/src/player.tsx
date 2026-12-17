import React from 'react';
import { createRoot } from 'react-dom/client';
import { Playtest, type Change } from './playtest';
import { Pilot } from './PlaytestDialog';
import { App, type AppProps } from '../../native/src/App';
import { installKeyboard } from './keyboard';
import { createBotWorker } from './shims/botWorker';
import { onAppExit } from './shims/kepler';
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

import { Master } from './Mute';
import { createPlayerAudio } from './shims/playerAudio';
import { Input } from './Input';
import { guardClicks } from './pointer';
import { Records } from './Records';
import { Home } from './Home';

function playerHost(pilot: Playtest): NonNullable<AppProps['presentation']> {
  return {
    Home,
    Input,
    hotseatRematch: true,
    onTransition(before, after) {
      let change: Change = 'play';
      if (before.overlay.kind === 'result') change = 'rematch';
      else if (before.overlay.kind === 'home' && after.overlay.kind === 'none')
        change = 'resume';
      else if (after.automaticMove) change = 'automatic';
      if (before.game !== after.game || change === 'resume')
        pilot.transition(before.game, after.game, change);
    },
  };
}

const MUTE = 'masterMute.v1';

function Game({ store }: { store: PlayerStorage }) {
  const [pilot] = React.useState(() => new Playtest(store));
  const presentation = React.useMemo(() => playerHost(pilot), [pilot]);
  const [muted, setMuted] = React.useState(
    () => store.getString(MUTE) === 'on',
  );
  const [audio] = React.useState(() => createPlayerAudio(muted));
  React.useLayoutEffect(() => {
    const gesture = (e: Event) => {
      if (
        !e.isTrusted ||
        (e.target instanceof Element && e.target.closest('.mute'))
      )
        return;
      if (
        e instanceof KeyboardEvent &&
        (e.repeat ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          ![
            'Enter',
            ' ',
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
          ].includes(e.key))
      )
        return;
      audio.unlock();
    };
    document.addEventListener('keydown', gesture, true);
    document.addEventListener('click', gesture, true);
    return () => {
      document.removeEventListener('keydown', gesture, true);
      document.removeEventListener('click', gesture, true);
      audio.dispose();
    };
  }, [audio]);
  const toggle = (event: React.MouseEvent) => {
    audio.setMute(!muted);
    if (muted && event.isTrusted) audio.unlock();
    setMuted(!muted);
    store.write(MUTE, muted ? 'off' : 'on');
  };
  return (
    <Master.Provider value={{ muted, toggle }}>
      <Pilot.Provider value={pilot}>
        <Records store={store}>
          <App
            createWorker={createBotWorker}
            presentation={presentation}
            sounds={audio.sounds}
            music={audio.music}
          />
        </Records>
      </Pilot.Provider>
    </Master.Provider>
  );
}

function Player({ store }: { store: PlayerStorage }) {
  React.useEffect(guardClicks, []);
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

  return (
    <main>
      {exited ? (
        <button autoFocus onClick={() => setExited(false)}>
          Return to Dice Chess
        </button>
      ) : (
        <Game store={store} />
      )}
    </main>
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
        <Player store={store} />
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
