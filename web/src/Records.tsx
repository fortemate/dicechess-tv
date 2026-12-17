import React from 'react';
import { decodeGame } from '../../src/core/game.ts';
import { GAME, type PlayerStorage } from './shims/playerStorage.ts';
import { JOURNAL, recordedTurns, reviewGame, type Replay } from './replay.ts';
import './records.css';

const OpenRecord = React.createContext<(() => void) | null>(null);
export function RecordButton() {
  const open = React.useContext(OpenRecord);
  return (
    open && (
      <button className="record-button" onClick={open}>
        Game record
      </button>
    )
  );
}

function inspect(store: PlayerStorage) {
  const raw = store.getString(JOURNAL);
  const saved = store.getString(GAME);
  if (!saved) return { message: 'No saved game yet.' };
  if (!raw)
    return {
      message: 'No record for this game. Recording begins with your next game.',
    };
  try {
    return { file: reviewGame(decodeGame(saved), raw) };
  } catch {
    return {
      message:
        'Incomplete or damaged record. Export is unavailable. You can still play.',
    };
  }
}

function resultText(score: number | null) {
  if (score === 0) return 'Draw';
  return score === 1 ? 'White wins' : 'Black wins';
}

function RecordFile({ file }: Readonly<{ file: Replay }>) {
  const [notice, setNotice] = React.useState('');
  const text = JSON.stringify(file, null, 2);
  const { game, seats, final } = file;
  const download = new File([text], 'dice-chess-' + game.id + '.json', {
    type: 'application/json',
  });
  const data = { files: [download] };
  const save = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(download);
    link.download = download.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  const share = async () => {
    try {
      await navigator.share(data);
      setNotice('Shared.');
    } catch (error) {
      setNotice(
        error instanceof DOMException && error.name === 'AbortError'
          ? 'Sharing canceled.'
          : 'Could not share. Try saving the file.',
      );
    }
  };
  return (
    <>
      <p>
        {file.status === 'complete' ? 'Finished' : 'In progress'} ·{' '}
        {game.game_rules.roll_policy === 'opening-pawn' ? 'Family' : 'Classic'}{' '}
        · {seats.kind === 'bot' ? seats.algorithm : 'Two players'}
      </p>
      <p>
        Verified locally. A new game or rematch replaces this record. Share only
        with both players’ permission.
      </p>
      <ol className="turn-log">
        {recordedTurns(file).map((turn) => (
          <li key={turn.turn_number}>
            {turn.active_color === 'w' ? 'White' : 'Black'} ·{' '}
            {turn.dice.join(' ')} ·{' '}
            {turn.moves.join(' ') ||
              (file.forced_passes.includes(turn.turn_number)
                ? 'Forced pass'
                : 'No moves played')}
          </li>
        ))}
      </ol>
      {final.reason && (
        <p>
          {final.reason.replaceAll('-', ' ')} · {resultText(game.result)}
        </p>
      )}
      <details>
        <summary>Inspect JSON</summary>
        <pre>{text}</pre>
      </details>
      <button onClick={save}>Save JSON</button>
      {navigator.canShare?.(data) && (
        <button onClick={share}>Share file</button>
      )}
      {notice && <output>{notice}</output>}
    </>
  );
}

export function Records({
  store,
  children,
}: React.PropsWithChildren<{ store: PlayerStorage }>) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [record, setRecord] = React.useState<ReturnType<typeof inspect>>();
  const [confirm, setConfirm] = React.useState(false);
  const open = React.useCallback(() => {
    setRecord(inspect(store));
    setConfirm(false);
    dialog.current?.showModal();
  }, [store]);
  function remove() {
    store.write(JOURNAL);
    setRecord({
      message: store.temporary()
        ? 'Record removed from this session. Earlier data may remain in browser storage.'
        : 'Record deleted. Your saved game is unchanged.',
    });
    setConfirm(false);
  }
  return (
    <OpenRecord.Provider value={open}>
      {children}
      <dialog
        className="record"
        aria-labelledby="record-heading"
        ref={dialog}
        onKeyDown={(event) => event.stopPropagation()}
        onClose={() => setRecord(undefined)}
      >
        <header>
          <h2 id="record-heading">Game record</h2>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </header>
        {record?.file && <RecordFile file={record.file} />}
        {record?.message && <p>{record.message}</p>}
        {record &&
          store.getString(JOURNAL) &&
          (confirm ? (
            <div>
              <p>
                Delete this record? You can keep playing, but this game will no
                longer be recorded.
              </p>
              <button onClick={() => setConfirm(false)}>Cancel</button>
              <button onClick={remove}>Yes, delete</button>
            </div>
          ) : (
            <button className="erase" onClick={() => setConfirm(true)}>
              Delete record
            </button>
          ))}
      </dialog>
    </OpenRecord.Provider>
  );
}
