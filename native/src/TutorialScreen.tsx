// The tutorial screen. Same board, same input, same controller as a real game.
//
// It is given no store and no ledger, which is what makes "the tutorial never
// changes W/D/L or the saved real game" structural rather than a promise.
//
// Thinkle the wizard teaches it (#264). The panel reads from the top: the
// lesson's title, his portrait with his name and the lesson's number, his
// bubble, and the task in plain words. The dice and the key hint stand at the
// bottom, where a game has the player's badge, so they keep their place however
// much he says, and his bubble may take the room between. After the last lesson
// the task gives way to a choice: a first game, or the main menu (#244).
import React from 'react';
import type { DirectActions, InputHost } from './directInput';
import { View, Text, useWindowDimensions } from 'react-native';
import { emptyRoll, viewGame } from '../../src/core/game';
import {
  CLOSING_LINES,
  TUTORIAL,
  isMissed,
  taskAt,
  tutorLinesAt,
} from '../../src/core/tutorial';
import { movableSquares, type BoardKey } from '../../src/core/boardInput';
import { Board } from './Board';
import { Dice } from './Dice';
import { diceOf } from '../../src/core/dice';
import { useRemoteInput } from './useRemoteInput';
import { THEME } from './theme';
import { Option } from './Option';
import { Teacher, TeacherTitle } from './Teacher';
import { useTutorialVoice, type TutorialVoice } from './useTutorialVoice';
import { BOARD_GAP, boardSide, drawnSide, safeInsets } from './layout';
import type { GameChoice } from './screen';
import type { HighlightStyle } from './highlightsSetting';
import {
  CLOSING_CHOICES,
  initialTutorial,
  tutorialReducer,
  step,
  type TutorialInput,
  type TutorialState,
} from './tutorial';

export type TutorialScreenProps = {
  Input?: InputHost;
  // Leaving, with the game chosen on the closing screen to start, if any.
  onExit: (next: GameChoice | null) => void;
  // Diagnostic seam for device checks, as on the game screen.
  onState?: (report: string) => void;
  // Where Thinkle's lines are said: the game's sounds, which honor the Voices
  // setting. Without it the tutorial is silent and his bubble still shows.
  voice?: TutorialVoice;
  highlights?: HighlightStyle;
};

// A line of text has room below its baseline. This pulls the hint's baseline
// down to the board's bottom edge, as the title's capitals meet its top one:
// measured on the Virtual Device (#264), to within a pixel of a 1080p capture.
const HINT_DESCENT = 5;

// What OK and Back do now. Back cancels a selection before it leaves, as in a
// game, so the hint says which of the two it will do. The closing screen's
// choices say what OK does there, so it has no hint. Each keeps to one line,
// as the game's hints do (#240, native/test/hints.test.tsx).
export const hint = (state: TutorialState): string => {
  if (state.complete)
    return state.index + 1 < TUTORIAL.length
      ? 'Done. OK: next lesson · Back: leave'
      : 'Done. OK: finish · Back: leave';
  if (emptyRoll(state.game)) return 'OK: pass the turn · Back: leave';
  if (isMissed(step(state), state.game)) return 'OK: try again · Back: leave';
  return state.focus.selected
    ? 'Back: put the piece down'
    : 'Back: leave the tutorial';
};

function lessonAction(state: TutorialState): string {
  if (state.complete) return 'Continue';
  if (emptyRoll(state.game)) return 'Pass turn';
  if (isMissed(step(state), state.game)) return 'Try again';
  return 'Roll dice';
}

function lessonControls(
  state: TutorialState,
  choosing: boolean,
  dispatch: React.Dispatch<TutorialInput>,
): DirectActions {
  const back = () => dispatch('back');
  if (state.finished) return { back, option: (choice) => dispatch({ choice }) };
  if (choosing) return { back, square: (square) => dispatch({ square }) };
  return {
    back,
    primary: { label: lessonAction(state), run: () => dispatch('select') },
  };
}

export const TutorialScreen = ({
  Input,
  onExit,
  onState,
  voice,
  highlights,
}: TutorialScreenProps) => {
  const { width, height } = useWindowDimensions();
  const [state, onKey] = React.useReducer(
    tutorialReducer,
    undefined,
    initialTutorial,
  );

  // OK held down, shown on the focused choice of the closing screen (#51).
  const [pressed, setPressed] = React.useState(false);

  // The tutorial always has somewhere to go back to, so it never lets Back
  // close the app.
  useRemoteInput((key: BoardKey, repeat: boolean) => onKey({ key, repeat }), {
    onBack: () => {
      onKey('back');
      return true;
    },
    onPress: setPressed,
    scope: `${state.index}:${state.complete}:${state.finished}:${state.game.phase}:${state.focus.selected}`,
  });

  React.useEffect(() => {
    if (state.exit) onExit(state.next);
  }, [state.exit, state.next, onExit]);

  React.useEffect(() => {
    const view = viewGame(state.game);
    onState?.(
      [
        `tutorial ${state.index + 1}/${TUTORIAL.length}`,
        `step ${step(state).id}`,
        `complete ${state.complete}`,
        `finished ${state.finished}`,
        `choice ${state.finished ? CLOSING_CHOICES[state.choice].label : '-'}`,
        `dice "${view.remaining}"`,
        `playable "${view.playable}"`,
        `cursor ${state.focus.cursor}`,
        `selected ${state.focus.selected ?? '-'}`,
        `last ${state.game.lastMove ?? '-'}`,
      ].join(' | '),
    );
  }, [onState, state]);

  const current = step(state);
  const board = viewGame(state.game);
  // The cursor frame shows only while the player chooses on the board (#206, #396).
  // Before the roll, at an unplayable roll, between steps and on the closing
  // screen there is nothing to choose, and a frame would suggest a piece
  // is picked before the dice say which may move.
  const choosing =
    !state.complete &&
    !state.finished &&
    state.game.phase === 'move' &&
    !isMissed(current, state.game) &&
    !emptyRoll(state.game);
  // Marked as in a game, except between steps, when the board takes no input.
  const movable = choosing ? movableSquares(board.legal) : null;
  const size = boardSide(width, height);
  const insets = safeInsets(width, height);

  const lesson = `Lesson ${state.index + 1} of ${TUTORIAL.length}`;
  const lines = state.finished
    ? CLOSING_LINES
    : tutorLinesAt(current, state.game, state.complete);
  useTutorialVoice(voice, lines);

  const surface = (
    <Board
      size={size}
      board={board.dfen.split(' ')[0]}
      legal={board.legal}
      lastMove={state.game.lastMove}
      selected={state.focus.selected}
      cursor={choosing ? state.focus.cursor : null}
      movable={movable}
      highlights={highlights}
    />
  );
  const dice = state.finished ? null : (
    <Dice
      dice={diceOf(state.game.roll, board.remaining, board.playable)}
      side={board.side}
      size={56}
    />
  );
  const lessonPanel = (
    /* As tall as the board and level with it, as the game's panel is between
          its badges: the title starts at the board's top edge and the hint ends
          at its bottom one. */
    <View style={{ flex: 1, height: drawnSide(size), paddingLeft: BOARD_GAP }}>
      <TeacherTitle>
        {state.finished ? 'That is the whole game' : current.title}
      </TeacherTitle>

      <Teacher
        caption={state.finished ? 'All lessons done' : lesson}
        text={lines.map((line) => line.text).join(' ')}
      />

      {/* Once the lesson is done there is nothing left to do on the board.
            After the last one, what comes next is chosen under his words. */}
      {state.finished ? (
        <View>
          {CLOSING_CHOICES.map(({ label }, i) => (
            <Option
              key={label}
              index={i}
              label={label}
              focused={i === state.choice}
              pressed={pressed}
            />
          ))}
        </View>
      ) : null}
      {state.finished || state.complete ? null : (
        <Text style={{ color: '#f0f4f8', fontSize: 24 }}>
          {taskAt(current, state.game)}
        </Text>
      )}

      <View style={{ flex: 1 }} />

      {/* After the last lesson there is nothing to roll, and the choices say
            what OK does. */}
      {state.finished ? null : (
        <>
          {!Input && dice}
          <Text
            style={{
              color: state.complete ? '#8aebaa' : '#98a9ba',
              fontSize: 22,
              marginBottom: -HINT_DESCENT,
            }}
          >
            {hint(state)}
          </Text>
        </>
      )}
    </View>
  );
  if (Input)
    return (
      <Input
        page="lesson"
        board={{ node: surface, side: drawnSide(size) }}
        lessonDice={dice}
        {...lessonControls(state, choosing, onKey)}
      >
        {lessonPanel}
      </Input>
    );
  return (
    <View
      style={{
        flex: 1,
        flexDirection: 'row',
        backgroundColor: THEME.background,
        alignItems: 'center',
        paddingHorizontal: insets.x,
        paddingVertical: insets.y,
      }}
    >
      {surface}
      {lessonPanel}
    </View>
  );
};
