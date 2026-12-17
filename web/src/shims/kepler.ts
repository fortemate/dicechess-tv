// @amazon-devices/react-native-kepler in the browser: the remote's two input
// channels and the app-state manager, as native/src/ uses them.
//
// The shapes are the device's, as native/src/useRemoteInput.ts describes them:
// a lower-case eventType, eventKeyAction 0 on the way down and on every repeat
// while held, 1 on release; Back on a channel of its own that claims the press.
// ../keyboard.ts turns key presses into these events.
import { useEffect } from 'react';

export type HWEvent = { eventType: string; eventKeyAction: number };

type Handler = (event: HWEvent) => void;

const handlers = new Set<Handler>();

export function useTVEventHandler(callback: Handler): void {
  useEffect(() => {
    handlers.add(callback);
    return () => {
      handlers.delete(callback);
    };
  }, [callback]);
}

// Every mounted handler receives an event, as on a device.
export function deliver(event: HWEvent): void {
  for (const handler of [...handlers]) handler(event);
}

type BackListener = () => boolean;

const backListeners: BackListener[] = [];
let onExit: () => void = () => undefined;

const backHandler = {
  exitApp() {
    onExit();
  },
  addEventListener(_name: 'hardwareBackPress', listener: BackListener) {
    backListeners.push(listener);
    return {
      remove() {
        const at = backListeners.indexOf(listener);
        if (at !== -1) backListeners.splice(at, 1);
      },
    };
  },
};

export function useKeplerBackHandler() {
  return backHandler;
}

// The last listener to subscribe is asked first, and the first to claim Back
// keeps it. When nobody claims it the television closes the app.
export function pressBack(): void {
  for (let i = backListeners.length - 1; i >= 0; i--) {
    if (backListeners[i]()) return;
  }
  backHandler.exitApp();
}

// The browser host decides what to show when Back would close the TV app.
export function onAppExit(callback: () => void): () => void {
  onExit = callback;
  return () => {
    if (onExit === callback) onExit = () => undefined;
  };
}

// The app-state manager. A hidden tab is the app in the background; the
// browser window losing focus is Vega's blur.
type AppState = 'active' | 'background';
type Subscription = { remove(): void };

const currentState = (): AppState =>
  document.visibilityState === 'hidden' ? 'background' : 'active';

const appStateManager = {
  getCurrentState(): AppState {
    return currentState();
  },
  addEventListener(
    name: 'change' | 'blur' | 'focus',
    callback: (state: AppState) => void,
  ): Subscription {
    if (name === 'change') {
      const listener = () => callback(currentState());
      document.addEventListener('visibilitychange', listener);
      return {
        remove: () =>
          document.removeEventListener('visibilitychange', listener),
      };
    }
    // Vega treats focus as a full return. Some browsers deliver it while
    // the page is still hidden. Defer that signal until visibility catches up.
    let pending = false;
    const listener = () => {
      pending = name === 'focus' && currentState() === 'background';
      if (!pending) callback(currentState());
    };
    const visible = () => {
      if (pending && currentState() === 'active') listener();
    };
    const cancel = () => {
      pending = false;
    };
    window.addEventListener(name, listener);
    if (name === 'focus') {
      document.addEventListener('visibilitychange', visible);
      window.addEventListener('blur', cancel);
    }
    return {
      remove() {
        window.removeEventListener(name, listener);
        document.removeEventListener('visibilitychange', visible);
        window.removeEventListener('blur', cancel);
      },
    };
  },
};

export function useKeplerAppStateManager() {
  return appStateManager;
}
