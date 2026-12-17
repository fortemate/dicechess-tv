// The board renderer. It draws what boardView() describes and nothing else:
// it does not know the rules, does not decide legality and emits no moves.
// A controller supplies the position, cursor, selection, legal actions and last
// move, and reads move intent from the input layer instead of from here.
//
// When the position changes by one action, the piece that moved slides to its
// square (#131): src/core/moveAnimation.ts works out what traveled, and the
// slide runs on the native driver. It is presentation only: the game has
// already moved on, and the remote is never held up.
import React from 'react';
import { Animated, Easing, View } from 'react-native';
import {
  fileOf,
  pieceAt,
  rankOf,
  type Square as BoardSquare,
} from '../../src/core/board';
import {
  boardView,
  type BoardInput,
  type SquareView,
} from '../../src/core/boardView';
import {
  movePlan,
  type MovePlan,
  type Slide,
} from '../../src/core/moveAnimation';
import { DEFAULT_HIGHLIGHTS, type HighlightStyle } from './highlightsSetting';
import { PIECES } from './pieces';
import { Square } from './Square';
import { useReducedMotion } from './useReducedMotion';

export type BoardProps = BoardInput & {
  // Edge length of the whole board in pixels. The caller decides it from the
  // space available, so the board stays responsive on any panel.
  size: number;
  highlights?: HighlightStyle;
};

// How long a piece takes to reach its square. The TV guidance of #51 keeps a
// transition under about 300 ms, and a turn has up to three of them.
export const SLIDE_MS = 220;

// Where a square's top-left corner is, from White's side or, flipped, from
// Black's: the same order boardView() renders in.
const cornerOf = (square: string, flipped: boolean, edge: number) => ({
  x: (flipped ? 7 - fileOf(square) : fileOf(square)) * edge,
  y: (flipped ? rankOf(square) : 7 - rankOf(square)) * edge,
});

// A piece in flight, drawn above the grid.
const Flight = ({
  slide,
  progress,
  edge,
  flipped,
}: {
  slide: Slide;
  progress: Animated.Value;
  edge: number;
  flipped: boolean;
}) => {
  const Piece = PIECES[slide.piece as keyof typeof PIECES];
  const start = cornerOf(slide.from, flipped, edge);
  const end = cornerOf(slide.to, flipped, edge);
  const along = (from: number, to: number) =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <Animated.View
      testID="flight"
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: edge,
        height: edge,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [
          { translateX: along(start.x, end.x) },
          { translateY: along(start.y, end.y) },
        ],
      }}
    >
      {Piece ? <Piece size={Math.round(edge * 0.92)} /> : null}
    </Animated.View>
  );
};

// While pieces are in flight, their destinations show what stood there before:
// the taken piece, or nothing. En passant keeps the taken pawn on its own
// square. Everything is as the new position has it once they land.
const inFlight = (rows: SquareView[][], plan: MovePlan): SquareView[][] => {
  const landing = new Set(plan.slides.map((slide) => slide.to));
  return rows.map((row) =>
    row.map((view) => {
      if (plan.taken?.square === view.square)
        return { ...view, piece: plan.taken.piece };
      return landing.has(view.square) ? { ...view, piece: null } : view;
    }),
  );
};

type Motion = { id: number; plan: MovePlan; progress: Animated.Value };

// The slide for the latest change of position, when it was one action. It is
// worked out while rendering, so the first frame of the new position already
// shows the piece on its old square instead of flashing it on the new one.
const useMotion = (board: string, lastMove: string | null): Motion | null => {
  const reduced = useReducedMotion();
  const [state, setState] = React.useState<{
    board: string;
    motion: Motion | null;
  }>({ board, motion: null });
  if (state.board !== board) {
    // Nothing slides until the platform has said it does not ask for less
    // motion: a move before that answer is simply drawn.
    const plan =
      reduced === false ? movePlan(state.board, board, lastMove) : null;
    setState({
      board,
      motion: plan
        ? {
            id: (state.motion?.id ?? 0) + 1,
            plan,
            progress: new Animated.Value(0),
          }
        : null,
    });
  }
  const motion = state.board === board ? state.motion : null;
  React.useEffect(() => {
    if (!motion) return;
    const slide = Animated.timing(motion.progress, {
      toValue: 1,
      duration: SLIDE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    slide.start(({ finished }) => {
      if (finished)
        setState((current) =>
          current.motion === motion ? { ...current, motion: null } : current,
        );
    });
    return () => slide.stop();
  }, [motion]);
  return motion;
};

// How long the board fades out and in when it turns for a player (#120).
export const FLIP_FADE_MS = 100;

const useFlipFade = (flipped: boolean) => {
  const reduced = useReducedMotion();
  const [opacity] = React.useState(() => new Animated.Value(1));
  // The orientation on screen, and whether the board has faded out to turn, as
  // the effects below know them. Refs, so that turning the board does not re-run
  // the fade out, whose cleanup would stop the fade in (#120).
  const displayedRef = React.useRef(flipped);
  const fadedOut = React.useRef(false);
  const [state, setState] = React.useState<{
    target: boolean;
    displayed: boolean;
  }>({ target: flipped, displayed: flipped });

  if (state.target !== flipped) {
    setState({
      target: flipped,
      displayed: reduced !== false ? flipped : state.displayed,
    });
  } else if (reduced !== false && state.displayed !== state.target) {
    // Less motion asked for while the board faded out to turn: it is shown
    // turned at once, and stays so once the motion is back.
    setState({ ...state, displayed: state.target });
  }

  const fade = React.useCallback(
    (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: FLIP_FADE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    [opacity],
  );

  // The board fades out on the side it is leaving, and only then turns.
  React.useEffect(() => {
    if (reduced !== false || displayedRef.current === state.target) {
      // With less motion the board turns at once; and a fade out cut short by
      // turning back leaves the board as it was. Either way it is fully shown.
      displayedRef.current = state.target;
      fadedOut.current = false;
      opacity.setValue(1);
      return;
    }

    let live = true;
    const fadeOut = fade(0);
    fadeOut.start(({ finished }) => {
      if (!live || !finished) return;
      displayedRef.current = state.target;
      fadedOut.current = true;
      setState((current) => ({ ...current, displayed: current.target }));
    });
    return () => {
      live = false;
      fadeOut.stop();
    };
  }, [state.target, opacity, reduced, fade]);

  // It fades back in once the render that turned it is done, so the side it
  // left never shows again on the way in. Started from the fade out's end, the
  // fade in ran ahead of that render on the Vega Virtual Device, and the old
  // side came back for a moment before the turned board replaced it.
  React.useEffect(() => {
    if (!fadedOut.current || state.displayed !== state.target) return;
    fadedOut.current = false;
    const fadeIn = fade(1);
    fadeIn.start();
    return () => fadeIn.stop();
  }, [state.displayed, state.target, fade]);

  const displayed = reduced !== false ? flipped : state.displayed;
  return { displayed, opacity };
};

// Memoized (#312): the game screen renders on every key, bot step and timer,
// and the board's inputs are primitives or memoized there, so those renders
// skip the board unless one of them changed. Its own state still renders it:
// a slide landing, the board turning.
export const Board = React.memo(function Board({
  size,
  highlights = DEFAULT_HIGHLIGHTS,
  ...input
}: BoardProps) {
  const edge = Math.floor(size / 8);
  const { displayed: flipped, opacity } = useFlipFade(input.flipped ?? false);
  const motion = useMotion(input.board, input.lastMove ?? null);
  const rows = boardView({ ...input, flipped });
  const shown = motion ? inFlight(rows, motion.plan) : rows;
  const carried =
    input.selected &&
    (highlights === 'colour-blind' || highlights === 'high-contrast')
      ? pieceAt(input.board, input.selected as BoardSquare)
      : null;
  return (
    <View style={{ width: edge * 8, height: edge * 8 }}>
      <Animated.View style={{ width: edge * 8, height: edge * 8, opacity }}>
        {/* Each row is kept by its rank, which a turn does not change: its
            first square does, and keyed by that a turn remounted all 64. */}
        {shown.map((row) => (
          <View key={row[0].square[1]} style={{ flexDirection: 'row' }}>
            {row.map((view) => (
              <Square
                key={view.square}
                view={view}
                edge={edge}
                highlights={highlights}
                carried={view.cursor && view.destination ? carried : null}
              />
            ))}
          </View>
        ))}
        {motion?.plan.slides.map((slide) => (
          <Flight
            key={`${motion.id}-${slide.from}`}
            slide={slide}
            progress={motion.progress}
            edge={edge}
            flipped={flipped}
          />
        ))}
      </Animated.View>
    </View>
  );
});
