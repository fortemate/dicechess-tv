import React from 'react';
import { assistance, sources, type Playtest } from './playtest';

export const Pilot = React.createContext<Playtest | null>(null);

function exportSummary(text: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([text], { type: 'application/json' }),
  );
  link.download = 'dice-chess-playtest.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function Panel({ pilot }: { readonly pilot: Playtest }) {
  const [source, setSource] =
    React.useState<(typeof sources)[number]>('unknown');
  const [help, setHelp] = React.useState(pilot.help);
  const [confirm, setConfirm] = React.useState(false);
  const [, refresh] = React.useReducer((n) => n + 1, 0);
  const file = pilot.review();
  const text = JSON.stringify(file, null, 2);
  return (
    <>
      <p>
        Optional · {pilot.enabled ? 'On for this visit' : 'Off'}. Start a new
        game after opting in, or resume a previously measured game. Reloading
        turns collection off.
      </p>
      <p>
        With both players’ permission, save session and game IDs, version,
        source, help, rules, opponent, times, first roll, first human move,
        passes, resumes, results and rematches. No names, move lists or dice
        values.
      </p>
      <p>
        Anyone using this browser can inspect saved summaries until deleted.
        Nothing is sent. Game records are separate. Leave this off for tests and
        demos.
      </p>
      {pilot.failed && (
        <p>
          Collection stopped. Storage is unavailable or the summary is full.
          Review saved data before deleting.
        </p>
      )}
      {pilot.temporary && (
        <p>
          Changes apply to this visit only. Earlier summaries may remain in
          browser storage.
        </p>
      )}
      {pilot.damaged ? (
        <p>Unreadable summary. Delete it to start over.</p>
      ) : (
        <>
          {!pilot.enabled && (
            <label>
              <span>How did you find us?</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as typeof source)}
              >
                {sources.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>Help from another person</span>
            <select
              value={help}
              onChange={(e) => {
                const value = e.target.value as typeof help;
                setHelp(value);
                pilot.setHelp(value);
              }}
            >
              {assistance.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {pilot.enabled ? (
            <button
              onClick={() => {
                pilot.stop();
                refresh();
              }}
            >
              Stop collecting
            </button>
          ) : (
            <button
              disabled={!globalThis.crypto?.randomUUID}
              onClick={() => {
                pilot.enable(source, help);
                refresh();
              }}
            >
              Start collecting
            </button>
          )}
        </>
      )}
      {file && (
        <>
          <p>
            {file.sessions.length} visits · {file.started} started ·{' '}
            {file.completed} finished · {file.started - file.completed}{' '}
            incomplete
          </p>
          <details>
            <summary>Inspect summary</summary>
            <pre>{text}</pre>
            <button onClick={() => exportSummary(text)}>
              Save summary JSON
            </button>
          </details>
        </>
      )}
      {(file || pilot.damaged) &&
        (confirm ? (
          <div>
            <p>
              Stop collecting and delete all local playtest summaries? Saved
              games and downloaded files are unchanged.
            </p>
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button
              onClick={() => {
                pilot.clear();
                setConfirm(false);
              }}
            >
              Yes, delete summaries
            </button>
          </div>
        ) : (
          <button className="erase" onClick={() => setConfirm(true)}>
            Delete summaries
          </button>
        ))}
    </>
  );
}

export function PlaytestButton() {
  const pilot = React.useContext(Pilot);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [open, setOpen] = React.useState(false);
  React.useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (!pilot) return null;
  return (
    <>
      <button
        className="record-button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Playtest{pilot.enabled ? ' · On' : ''}
      </button>
      {open && (
        <dialog
          className="record pilot"
          aria-labelledby="pilot-heading"
          ref={dialog}
          onKeyDown={(e) => e.stopPropagation()}
          onClose={() => setOpen(false)}
        >
          <header>
            <h2 id="pilot-heading">Playtest summary</h2>
            <button onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <Panel pilot={pilot} />
        </dialog>
      )}
    </>
  );
}
