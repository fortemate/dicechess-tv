// The keyboard as the remote. Arrows are the D-pad, Enter or Space is OK, and
// Escape or Backspace is Back. A held key repeats as a held button does: the
// down event again on every repeat, then one release.
//
// Keys typed into the bench's own controls are theirs, not the game's.
import { deliver, pressBack } from './shims/kepler';

const REMOTE: Readonly<Record<string, string>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'select',
  NumpadEnter: 'select',
  ' ': 'select',
  m: 'menu',
  M: 'menu',
};

const BACK: ReadonlySet<string> = new Set(['Escape', 'Backspace']);

const DOWN = 0;
const UP = 1;

export type KeyboardOptions = {
  // Every press of a remote button, repeats not counted.
  onPress?: (button: string) => void;
  // A key that is not a remote button, for the bench's own shortcuts. Returns
  // whether it was used.
  onOther?: (key: string) => boolean;
  // Any key at all, before anything else sees it. Returns whether it was used.
  onAny?: () => boolean;
};

const isControl = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['A', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName));

export function installKeyboard(options: KeyboardOptions = {}): () => void {
  // The key may be released over a different control or with Shift held.
  const held = new Map<string, string>();
  const down = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing
    )
      return;
    if (event.key === 'Escape' && document.fullscreenElement) return;
    if (isControl(event.target)) {
      const target = event.target;
      if (
        !(target instanceof HTMLButtonElement) ||
        !target.closest('.session footer')
      )
        return;
      // Enter and Space activate the focused button, not the board. A held
      // Enter must not activate it again after its action changes the screen.
      if (REMOTE[event.key] === 'select') {
        if (event.repeat) event.preventDefault();
        return;
      }
      // Tab and modified keys keep native focus navigation. A game shortcut
      // hands focus back to the board so the next Enter confirms its cursor.
      if (event.shiftKey || (!REMOTE[event.key] && !BACK.has(event.key)))
        return;
      target.blur();
    }
    // Only the bench can claim shifted letters. Keep Shift+Tab, Shift+M
    // and other modified keys out of both the remote and the exit handler.
    if (event.shiftKey) {
      if (!event.repeat && options.onOther?.(event.key)) event.preventDefault();
      return;
    }
    if (!event.repeat && options.onAny?.()) {
      event.preventDefault();
      return;
    }
    const button = REMOTE[event.key];
    if (button) {
      event.preventDefault();
      const code = event.code || event.key;
      // A DOM button can unmount on keydown. Its repeats belong to the
      // original press, never to the screen that replaced it.
      if (event.repeat && held.get(code) !== button) return;
      if (!event.repeat) options.onPress?.(button);
      held.set(code, button);
      deliver({ eventType: button, eventKeyAction: DOWN });
      return;
    }
    if (BACK.has(event.key)) {
      event.preventDefault();
      if (event.repeat) return;
      options.onPress?.('back');
      pressBack();
      return;
    }
    if (!event.repeat && options.onOther?.(event.key)) event.preventDefault();
  };
  const up = (event: KeyboardEvent) => {
    const code = event.code || event.key;
    const button = held.get(code);
    if (!button) return;
    held.delete(code);
    deliver({ eventType: button, eventKeyAction: UP });
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}
