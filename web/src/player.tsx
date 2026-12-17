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
import './player.css';

function Player() {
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

  // The keyboard build reuses the TV layout until the responsive shell (#599).
  return (
    <main ref={host} style={{ background: THEME.background }}>
      {exited ? (
        <button autoFocus onClick={() => setExited(false)}>
          Return to Dice Chess
        </button>
      ) : (
        <div style={{ zoom: scale }}>
          <View style={{ width: TV_WIDTH, height: TV_HEIGHT }}>
            <App createWorker={createBotWorker} />
          </View>
        </div>
      )}
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(<Player />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
