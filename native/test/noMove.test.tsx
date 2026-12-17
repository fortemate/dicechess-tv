// A roll with nothing to play, through the whole app (#85): what the screen
// says, what is heard, and when OK passes the turn.
// Steps the app schedules wait in a queue here, with the wait they asked for,
// so a test can look at the screen in between.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react-test-renderer';
import { reset } from './stubs/react-native-mmkv.mjs';
import { NO_MOVE_LINE } from '../src/GameScreen';
import { BOT_STEP_MS, OK_GUARD_MS, type ScreenOptions } from '../src/screen';
import { DISMISS_DELAY_MS } from '../src/useBotVoice';
import type { Sounds } from '../src/sound';
import { THEME } from '../src/theme';
import type { Cue } from '../../src/core/cues';
import {
  fakeTimers,
  fixedOptions,
  isHost,
  launchClassic,
  motion,
  send,
  styleOf,
  text,
  unmount,
  type Instance,
  type Style,
} from './support';

// The voices run on the test's clock: Rolly's opening line stands in the turn
// line's place while it shows (#168).
fakeTimers();

const scheduler = () => {
  const queue: { step: () => void; wait: number }[] = [];
  return {
    schedule: (step: () => void, wait: number) => {
      queue.push({ step, wait });
    },
    waits: () => queue.map(({ wait }) => wait),
    // Runs what waits now; what those steps schedule in turn waits for the next
    // call.
    next: () => {
      for (const { step } of queue.splice(0)) act(() => step());
    },
  };
};

// Every roll is the same one, and Random draws White.
const optionsFor = (
  roll: number[],
  clock: ReturnType<typeof scheduler>,
): ScreenOptions =>
  fixedOptions({ roll: () => [...roll], schedule: clock.schedule });

const recorder = () => {
  const self: Sounds & { played: Cue[][]; muted: boolean | null } = {
    played: [],
    muted: null,
    play(cues) {
      if (cues.length) self.played.push([...cues]);
    },
    setMuted(value) {
      self.muted = value;
    },
    setSoundVolume() {},
    say() {},
    stopLine() {},
    setVoices() {},
    setVoiceVolume() {},
    setSuspended() {},
    dispose() {},
  };
  return self;
};

// The dice faces, in order, by the color only a face has.
const faces = (root: Instance): Style[] =>
  root
    .findAll(
      (node) =>
        isHost(node, 'View') && styleOf(node).backgroundColor === THEME.die,
    )
    .map(styleOf);

const dimmedWithoutRing = (die: Style) =>
  die.borderWidth === 0 && (die.opacity as number) < 1;

test('a hotseat roll with nothing to play is announced and heard, and OK waits out the guard', () => {
  reset();
  const clock = scheduler();
  const sounds = recorder();
  const { root } = launchClassic({
    options: optionsFor([5, 4, 6], clock),
    sounds,
  });
  // A new hotseat game, then queen, rook and king: nothing can move.
  send('enter', 'enter');
  const shown = text(root);
  assert.match(shown, /No legal moves/);
  assert.doesNotMatch(shown, /to play/);
  assert.ok(shown.includes(NO_MOVE_LINE));
  // OK passes the turn, and the prompt says to whom (#232).
  assert.match(shown, /OK: Black's turn/);
  assert.deepEqual(sounds.played, [['dice_roll', 'no_move']]);
  const dice = faces(root);
  assert.equal(dice.length, 3);
  assert.ok(dice.every(dimmedWithoutRing));

  // A second OK, as from a double press, is ignored until the guard runs out.
  assert.deepEqual(clock.waits(), [OK_GUARD_MS]);
  send('enter');
  assert.match(text(root), /TURN 1/);
  clock.next();
  send('enter');
  assert.match(text(root), /TURN 2/);
  assert.match(text(root), /No legal moves/);
  assert.match(text(root), /OK: White's turn/);
});

// The guard's timer is the screen's to cancel: one left behind holds a
// callback, and on the app's real scheduler a timer, after the screen is gone.
test('the OK guard cancels its timer when the screen goes', () => {
  reset();
  const waiting: { wait: number; cancelled: boolean }[] = [];
  const options = fixedOptions({
    roll: () => [5, 4, 6],
    schedule: (_step, wait) => {
      const timer = { wait, cancelled: false };
      waiting.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  launchClassic({ options, sounds: recorder() });
  send('enter', 'enter');
  const guard = waiting.find(({ wait }) => wait === OK_GUARD_MS);
  assert.ok(guard, 'the empty roll is guarded');
  assert.equal(guard.cancelled, false);
  unmount();
  assert.equal(guard.cancelled, true);
});

test('against the bot both sides’ empty rolls are announced, and the bot’s waits for OK, which rolls', () => {
  reset();
  const clock = scheduler();
  const sounds = recorder();
  const { root } = launchClassic({
    options: optionsFor([5, 4, 6], clock),
    sounds,
  });
  // Play the computer, Rolly, on Random, which draws White; then roll.
  send('down', 'enter', 'enter', 'enter', 'enter');
  // Said aloud, the line stays until it has been said: under 6 s for the
  // longest (#159).
  act(() => mock.timers.tick(DISMISS_DELAY_MS * 3));
  assert.match(text(root), /No legal moves · you/);
  // OK passes the turn to Rolly, and the prompt says so (#232).
  assert.match(text(root), /OK: Rolly's turn/);
  assert.deepEqual(clock.waits(), [OK_GUARD_MS]);
  clock.next();
  send('enter');

  // The bot's roll comes at the usual pace, and its notice names it.
  assert.deepEqual(clock.waits(), [BOT_STEP_MS]);
  clock.next();
  let shown = text(root);
  assert.match(shown, /Rolly can't move/);
  assert.doesNotMatch(shown, /No legal moves/);
  assert.ok(shown.includes(NO_MOVE_LINE));
  assert.match(shown, /OK: roll three dice/);
  assert.doesNotMatch(shown, /Rolly is playing/);
  assert.ok(faces(root).every(dimmedWithoutRing));

  // Nothing passes the turn but the person: only the guard is waiting.
  assert.deepEqual(clock.waits(), [OK_GUARD_MS]);
  send('enter');
  assert.match(text(root), /TURN 2/);
  clock.next();
  assert.deepEqual(clock.waits(), []);
  assert.match(text(root), /Rolly can't move/);

  // One OK: the turn passes and the person's dice are thrown, heard as a roll.
  sounds.played.length = 0;
  send('enter');
  shown = text(root);
  assert.match(shown, /TURN 3/);
  assert.match(shown, /No legal moves · you/);
  assert.deepEqual(sounds.played, [['dice_roll', 'no_move']]);
});

test('the person’s dice thrown over the bot’s empty roll tumble in like any roll (#99, #149)', () => {
  const slides = motion;
  reset();
  const clock = scheduler();
  const { root } = launchClassic({
    options: optionsFor([5, 4, 6], clock),
    sounds: recorder(),
  });
  // Play the computer, Rolly, on Random, which draws White; roll nothing to
  // play, and once the guard is over pass the turn.
  send('down', 'enter', 'enter', 'enter', 'enter');
  clock.next();
  send('enter');
  // Rolly's roll leaves nothing to play either, and its three dice stay,
  // dimmed: the person's roll comes over dice, not into empty slots.
  clock.next();
  clock.next();
  assert.match(text(root), /Rolly can't move/);
  const dimmed = faces(root);
  assert.equal(dimmed.length, 3);
  assert.ok(dimmed.every(dimmedWithoutRing));

  // One OK passes its turn and throws the person's dice over its own: they
  // tumble in, as the dice do wherever there were none.
  slides.__holdSlides = true;
  slides.__heldSlides = [];
  send('enter');
  assert.match(text(root), /TURN 3/);
  const tumbling = root.findAll(
    (node) => isHost(node, 'Animated.View') && node.props.testID === 'tumble',
  );
  assert.equal(tumbling.length, 3);
});

test('a turn that ends with dice left dims them, with no notice, no cue and no guard', () => {
  reset();
  const clock = scheduler();
  const sounds = recorder();
  const { root } = launchClassic({
    options: optionsFor([2, 6, 6], clock),
    sounds,
  });
  // A new hotseat game and knight, king, king. The cursor waits on g1: OK picks
  // it up and lands on f3, OK plays it, and nothing can use the kings.
  send('enter', 'enter', 'enter', 'enter');
  const shown = text(root);
  // The turn is over, and OK starts Black's (#232).
  assert.match(shown, /White's turn is over/);
  assert.doesNotMatch(shown, /to play/);
  assert.match(shown, /OK: Black's turn/);
  assert.ok(!shown.includes(NO_MOVE_LINE));
  assert.deepEqual(sounds.played, [['dice_roll'], ['piece_move']]);
  const [knight, ...kings] = faces(root);
  assert.ok((knight.width as number) < 72, 'the spent knight shrinks');
  assert.equal(kings.length, 2);
  assert.ok(kings.every(dimmedWithoutRing));
  assert.ok(kings.every((king) => king.width === 72));

  // OK passes at once: there is nothing to guard.
  assert.deepEqual(clock.waits(), []);
  send('enter');
  assert.match(text(root), /TURN 2/);
});

test('with sound off, the empty roll still shows: the notice and the dimmed dice', () => {
  reset();
  const clock = scheduler();
  const sounds = recorder();
  const { root } = launchClassic({
    options: optionsFor([5, 4, 6], clock),
    sounds,
  });
  // Home, nothing saved: Settings is fifth, and without music in this build
  // the sound effects are its first row. Turn them off, go back up to a new
  // hotseat game, and roll.
  send('down', 'down', 'down', 'down', 'enter');
  send('enter');
  assert.equal(sounds.muted, true);
  send('back');
  send('up', 'up', 'up', 'up', 'enter', 'enter');
  const shown = text(root);
  assert.match(shown, /No legal moves/);
  assert.ok(shown.includes(NO_MOVE_LINE));
  assert.ok(faces(root).every(dimmedWithoutRing));
});
