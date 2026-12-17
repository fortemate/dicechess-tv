import React from 'react';
import { BoardFrame, Match } from './Table';
import { Targets, type InputHost } from '../../native/src/directInput';

// React Native Web forwards click and dataSet to the rendered View.
// Use the square's own identity, including during the board's flip animation.
const target = (id: string, onClick: () => void) => ({
  dataSet: { action: id },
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
  return (
    <Targets.Provider
      value={{
        square: square && ((s) => target(s, () => square(s))),
        option: option && ((i) => target('option-' + i, () => option(i))),
        primary: primary && target('dice', primary.run),
      }}
    >
      <div className={board ? 'surface play' : 'surface modal'}>
        {board && <BoardFrame {...board} />}
        {match ? (
          <Match match={match} />
        ) : (
          <div key={page} className={'sheet ' + page}>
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
          </div>
          <span>↑ ↓ ← → Move · Enter Select · Esc Back · M Menu</span>
        </footer>
      </div>
    </Targets.Provider>
  );
};
