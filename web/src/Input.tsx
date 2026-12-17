import React from 'react';
import { createPortal } from 'react-dom';
import { Targets, type InputHost } from '../../native/src/directInput';

export const Controls = React.createContext<HTMLElement | null>(null);

// React Native Web forwards click and dataSet to the rendered View.
// Use the square's own identity, including during the board's flip animation.
const target = (id: string, onClick: () => void) => ({
  dataSet: { action: id },
  onClick,
});

export const Input: InputHost = ({
  children,
  square,
  option,
  primary,
  menu,
  back,
  adjust,
}) => {
  const footer = React.useContext(Controls);
  return (
    <Targets.Provider
      value={{
        square: square && ((s) => target(s, () => square(s))),
        option: option && ((i) => target('option-' + i, () => option(i))),
        primary: primary && target('dice', primary.run),
      }}
    >
      {children}
      {footer &&
        createPortal(
          <>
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
          </>,
          footer,
        )}
    </Targets.Provider>
  );
};
