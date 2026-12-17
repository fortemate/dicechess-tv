import { RecordButton } from './Records';
import { Mute } from './Mute';
import React from 'react';
import { BoardFrame, Match } from './Table';
import { Targets, type InputHost } from '../../native/src/directInput';

// React Native Web forwards click and dataSet to the rendered View.
// Use the square's own identity, including during the board's flip animation.
const target = (id: string, onClick: () => void, focused?: boolean) => ({
  dataSet: { action: id, focused: focused || undefined },
  onClick,
});

export const Input: InputHost = ({
  children,
  board,
  lessonDice,
  page,
  match,
  square,
  option,
  primary,
  menu,
  back,
  adjust,
}) => {
  // The shared remote moves a logical cursor without moving DOM focus.
  // Leave manual scrolling alone between cursor changes and resizes.
  const sheet = React.useRef<HTMLDivElement>(null);
  const last = React.useRef<Element | null>(null);
  React.useLayoutEffect(() => {
    const current = sheet.current?.querySelector('[data-focused]') ?? null;
    if (current !== last.current) current?.scrollIntoView({ block: 'nearest' });
    last.current = current;
  });
  React.useLayoutEffect(() => {
    if (!sheet.current) return;
    const observer = new ResizeObserver(() =>
      last.current?.scrollIntoView({ block: 'nearest' }),
    );
    observer.observe(sheet.current);
    return () => observer.disconnect();
  }, [page]);

  return (
    <Targets.Provider
      value={{
        square: square && ((s) => target(s, () => square(s))),
        option:
          option &&
          ((i, focused) => target('option-' + i, () => option(i), focused)),
        primary: primary && target('dice', primary.run),
      }}
    >
      <div className={board ? 'surface play' : 'surface modal'}>
        {board && <BoardFrame {...board} />}
        {match ? (
          <Match match={match} />
        ) : (
          <div ref={sheet} key={page} className={'sheet ' + page}>
            {page === 'about' && (
              <p>
                Web Edition uses synthesized piece sounds. The JDSherbert credit
                below applies to the TV game only.
              </p>
            )}
            {children}
          </div>
        )}
        {lessonDice && <div className="lesson-dice">{lessonDice}</div>}
        <footer aria-label="Game controls">
          <div className="actions">
            <button onClick={() => back()}>Back</button>
            {adjust && (
              <>
                <button
                  aria-label="Decrease setting"
                  onClick={() => adjust('left')}
                >
                  −
                </button>
                <button
                  aria-label="Increase setting"
                  onClick={() => adjust('right')}
                >
                  +
                </button>
              </>
            )}
            {primary && (
              <button className="primary" onClick={primary.run}>
                {primary.label}
              </button>
            )}
            {menu && <button onClick={menu}>Menu</button>}
            <Mute />
            {page === 'menu' && !adjust && <RecordButton />}
          </div>
          <span>↑ ↓ ← → Move · Enter Select · Esc Back · M Menu</span>
        </footer>
      </div>
    </Targets.Provider>
  );
};
