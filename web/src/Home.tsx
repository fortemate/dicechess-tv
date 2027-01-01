import { PlaytestButton } from './PlaytestDialog';
import { RecordButton } from './Records';
import { Mute } from './Mute';
import React from 'react';
import type { HomeProps } from '../../native/src/GameScreen';
import { homeItems, isResumable, type HomeId } from '../../native/src/screen';
import {
  PLAY_AS_CHOICES,
  cyclePlayAs,
  playAsName,
} from '../../native/src/playAsSetting';
import rolly from '../../native/portraits/rolly-card-336.png';
import thinkle from '../../native/portraits/thinkle-card-336.png';
import cat from '../../native/portraits/cat-card-336.png';
import { pressBack } from './shims/kepler';
import './home.css';

const titles: Partial<Record<HomeId, string>> = {
  hotseat: 'Play together',
  computer: 'Play a bot',
  learn: 'Learn',
  resume: 'Resume',
  rules: 'Rules',
};
const portraits: Partial<Record<HomeId, string>> = {
  hotseat: cat,
  computer: rolly,
  learn: thinkle,
};

export function Home({ state, dispatch }: HomeProps) {
  // Local calendar dates for the 2026 holiday launch only.
  const now = Date.now();
  const winter =
    now >= new Date(2026, 11, 17).getTime() &&
    now < new Date(2027, 0, 8).getTime();
  const menu = React.useRef<HTMLDivElement>(null);
  const items = homeItems(isResumable(state));
  const index = state.overlay.kind === 'home' ? state.overlay.index : 0;
  React.useLayoutEffect(() => {
    menu.current?.querySelectorAll('button')[index]?.focus();
  }, [index]);
  const family = state.firstTurnPawn;
  const game = state.game;
  const navigate = (e: React.KeyboardEvent) => {
    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      e.nativeEvent.isComposing
    )
      return;
    if (e.key === 'Escape' && !document.fullscreenElement) {
      e.preventDefault();
      if (!e.repeat) pressBack();
    } else if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      if (!e.repeat)
        dispatch({ kind: 'playAs', choice: cyclePlayAs(state.playAs) });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const buttons = Array.from(
        menu.current!.querySelectorAll<HTMLButtonElement>(':scope > button'),
      );
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[
        i < 0
          ? index
          : (i + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) %
            buttons.length
      ].focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.repeat) return;
      const group = (e.target as HTMLElement).closest('.switch');
      if (group) {
        const buttons = Array.from(group.querySelectorAll('button'));
        const i = buttons.indexOf(e.target as HTMLButtonElement);
        const next =
          buttons[
            (i + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) %
              buttons.length
          ];
        next.focus();
        next.click();
      } else dispatch({ kind: 'opening', family: !family });
    } else if (e.repeat && (e.key === 'Enter' || e.key === ' '))
      e.preventDefault();
  };
  return (
    <div className={winter ? 'lobby winter' : 'lobby'} onKeyDown={navigate}>
      <div className="lobby-left">
        <div className="wordmark">FORTEMATE</div>
        <h1>Dice Chess</h1>
        <div className="choices" ref={menu}>
          {items.map(({ id, label }) => (
            <button
              key={id}
              className={portraits[id] || id === 'resume' ? 'launch' : 'minor'}
              onClick={() => dispatch({ kind: 'homeChoice', id })}
            >
              {portraits[id] && <img src={portraits[id]} alt="" />}
              <span>{titles[id] ?? label}</span>
              {id === 'resume' && (
                <small>
                  Turn {game.turn} ·{' '}
                  {game.rollPolicy === 'opening-pawn' ? 'Family' : 'Classic'}
                </small>
              )}
            </button>
          ))}
          <Mute />
          <RecordButton />
          <PlaytestButton />
        </div>
      </div>
      <div className="setup">
        <h2>New game</h2>
        <div role="group" aria-label="Opening rules" className="switch">
          {[true, false].map((value) => (
            <button
              key={String(value)}
              aria-pressed={family === value}
              onClick={() => dispatch({ kind: 'opening', family: value })}
            >
              {value ? 'Family' : 'Classic'}
            </button>
          ))}
        </div>
        <p aria-live="polite">
          {family
            ? 'Each side gets at least one pawn on its first roll.'
            : 'All three dice are random from the first roll. A turn can pass without a move.'}
        </p>
        <h3>Play a bot as</h3>
        <div role="group" aria-label="Your color" className="switch colors">
          {PLAY_AS_CHOICES.map((choice) => (
            <button
              key={choice}
              aria-pressed={state.playAs === choice}
              onClick={() => dispatch({ kind: 'playAs', choice })}
            >
              {playAsName(choice)}
            </button>
          ))}
        </div>
        <a className="privacy" href="./privacy.html">
          Privacy and credits
        </a>
        <div className="hint">← → Change rules · P Change color</div>
      </div>
    </div>
  );
}
