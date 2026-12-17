import React from 'react';
import { voiceCaption } from '../../src/core/voiceCaption';
import { isBotMode, sideName, opposite } from '../../src/core/game';
import { opponentName } from '../../src/core/announcements';
import { Portrait, PORTRAIT_OF } from '../../native/src/Portrait';
import { hostName, hostPortrait } from '../../native/src/hostSetting';
import type { InputLayout } from '../../native/src/directInput';

// Zoom the production square grid as one unit. Fractional CSS pixels are
// shared by artwork, hit areas and animated pieces during a resize.
export function BoardFrame({
  node: board,
  side,
}: NonNullable<InputLayout['board']>) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const node = box.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      node.style.setProperty('--fit', String(Math.min(width, height) / side));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [side]);
  return (
    <div className="board-frame" ref={box}>
      <div className="squares">{board}</div>
    </div>
  );
}

export function Match({ match }: { match: NonNullable<InputLayout['match']> }) {
  const {
    game,
    host,
    headline,
    prompt,
    caption,
    dice,
    spent,
    selection,
    note,
  } = match;
  const bot = isBotMode(game.mode);
  const rule = game.rollPolicy === 'opening-pawn' ? 'Family' : 'Classic';
  const character = isBotMode(game.mode)
    ? PORTRAIT_OF[game.mode]
    : host === 'off'
      ? null
      : hostPortrait(host);
  const name = bot
    ? opponentName(game)
    : host === 'off'
      ? 'Play together'
      : hostName(host);
  return (
    <>
      <header className="rival">
        {character && (
          <div className="avatar">
            <Portrait character={character} kind="card" size={96} />
          </div>
        )}
        <div className="dialogue">
          <b>{name}</b>
          <span>
            {' '}
            · {bot && game.human ? sideName(opposite(game.human)) : 'Hot Seat'}
          </span>
          <div className="caption" aria-live="polite">
            {caption
              ? voiceCaption(caption)
              : bot && game.human
                ? 'You play ' + sideName(game.human) + '.'
                : 'Two players · One board'}
          </div>
        </div>
      </header>
      <div className="turn">
        <div className="meta">
          {rule} · Turn {game.turn}
          {spent > 0 && ' · ' + spent + ' spent'}
        </div>
        <strong>{headline}</strong>
        <div className="dice">{dice}</div>
        <div className="prompt">
          {selection && <b>{selection.toUpperCase()} · </b>}
          {note && <span>{note} </span>}
          <span>
            {prompt.startsWith('OK: ')
              ? 'Select a die or use the button below'
              : prompt}
          </span>
        </div>
      </div>
    </>
  );
}
