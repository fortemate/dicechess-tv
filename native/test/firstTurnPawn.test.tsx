import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MMKV } from './stubs/react-native-mmkv.mjs';
import {
  initialState,
  screenReducer,
  settingsOptions,
  type ScreenOptions,
  type ScreenState,
} from '../src/screen';
import {
  readFirstTurnPawn,
  saveFirstTurnPawn,
} from '../src/firstTurnPawnSetting';
import type { BoardKey } from '../../src/core/boardInput';
import { decodeGame, newGame, type Game } from '../../src/core/game';
import { focusedLabel } from './options';
import { fakeTimers, fixedOptions, launch, memoryStore, send } from './support';

fakeTimers();

const KEY = 'dicechess-tv.firstTurnPawn.v1';

// Queen, rook, king: no legal move at the initial position unless the first die
// becomes a pawn (#534).
const BLOCKED_OPENING = [5, 4, 6];

const makeOptions = (roll = () => BLOCKED_OPENING): ScreenOptions =>
  fixedOptions({ roll, newId: () => 'first-pawn' });

const drive = (
  state: ScreenState,
  options: ScreenOptions,
  ...keys: BoardKey[]
): ScreenState =>
  keys.reduce(
    (current, key) => screenReducer(current, { kind: 'key', key }, options),
    state,
  );

const onBoard = (game: Game, options: ScreenOptions): ScreenState => ({
  ...initialState(options, game),
  overlay: { kind: 'none' },
});

test('Family is the default and preserves explicit prototype choices', () => {
  assert.equal(readFirstTurnPawn(memoryStore()), true);
  assert.equal(readFirstTurnPawn(memoryStore({ [KEY]: 'off' })), false);
  assert.equal(readFirstTurnPawn(memoryStore({ [KEY]: 'on' })), true);
  assert.equal(readFirstTurnPawn(memoryStore({ [KEY]: 'maybe' })), true);
  const store = memoryStore();
  saveFirstTurnPawn(store, true);
  assert.equal(readFirstTurnPawn(store), true);
  saveFirstTurnPawn(store, false);
  assert.equal(readFirstTurnPawn(store), false);
});

test('Classic opening rolls keep all three rolled dice', () => {
  const options = makeOptions();
  const state = drive(
    initialState(options, undefined, { firstTurnPawn: false }),
    options,
    'select',
  );
  assert.equal(state.game.rollPolicy, 'standard');
  const rolled = drive(state, options, 'select');
  assert.deepEqual(rolled.game.roll, [5, 4, 6]);
  assert.equal(rolled.game.phase, 'handoff');
});

test('by default in Hot Seat, turns 1 and 2 fix the first die to a pawn and turn 3 rolls all three dice', () => {
  const options = makeOptions();
  let state = drive(initialState(options), options, 'select');
  assert.equal(state.game.rollPolicy, 'opening-pawn');

  // Turn 1 (White): [5, 4, 6] becomes [1, 4, 6]. White plays the pawn on e2
  // and the unblocked king on e1, then hands off to Black.
  state = drive(state, options, 'select');
  assert.equal(state.game.turn, 1);
  assert.deepEqual(state.game.roll, [1, 4, 6]);
  assert.equal(state.game.phase, 'move');
  state = drive(state, options, 'select', 'select', 'select', 'select');
  assert.equal(state.game.phase, 'handoff');

  // Relaunch with Classic selected for future games and resume the handoff.
  const saved = decodeGame(JSON.stringify(state.game));
  state = drive(
    initialState(options, saved, { firstTurnPawn: false }),
    options,
    'select',
  );
  assert.equal(state.firstTurnPawn, false);
  // Turn 2 (Black): [5, 4, 6] also becomes [1, 4, 6] on the handoff roll.
  state = drive(state, options, 'select');
  assert.equal(state.game.turn, 2);
  assert.deepEqual(state.game.roll, [1, 4, 6]);
  assert.equal(state.game.phase, 'move');
  state = drive(state, options, 'select', 'select', 'select', 'select');
  assert.equal(state.game.phase, 'handoff');

  // Turn 3 (White): all three dice roll normally again.
  state = drive(state, options, 'select');
  assert.equal(state.game.turn, 3);
  assert.deepEqual(state.game.roll, [5, 4, 6]);
});

test('in Family against the computer, both the person and the bot get a first-turn pawn on turns 1 and 2', () => {
  const options = makeOptions();

  // Person plays White, bot plays Black.
  let asWhite = onBoard(
    newGame('random', 'vs-bot-w', undefined, 'w', 'w', 'opening-pawn'),
    options,
  );
  asWhite = drive(asWhite, options, 'select');
  assert.equal(asWhite.game.turn, 1);
  assert.deepEqual(asWhite.game.roll, [1, 4, 6]);
  // White plays the pawn on e2 and the king on e1, then hands off to the bot.
  asWhite = drive(
    asWhite,
    options,
    'select',
    'select',
    'select',
    'select',
    'select',
  );
  assert.equal(asWhite.game.turn, 2);
  // Bot rolls on turn 2: first die is a pawn.
  asWhite = screenReducer(asWhite, { kind: 'bot' }, options);
  assert.deepEqual(asWhite.game.roll, [1, 4, 6]);
  assert.equal(asWhite.game.phase, 'move');
  // Bot completes its turn and hands back to White for turn 3.
  while (asWhite.game.turn === 2)
    asWhite = screenReducer(asWhite, { kind: 'bot' }, options);
  assert.equal(asWhite.game.turn, 3);
  asWhite = drive(asWhite, options, 'select');
  assert.deepEqual(asWhite.game.roll, [5, 4, 6]);

  // Person plays Black, bot opens as White on turn 1.
  let asBlack = onBoard(
    newGame('random', 'vs-bot-b', undefined, 'b', 'b', 'opening-pawn'),
    options,
  );
  asBlack = screenReducer(asBlack, { kind: 'bot' }, options);
  assert.equal(asBlack.game.turn, 1);
  assert.deepEqual(asBlack.game.roll, [1, 4, 6]);
  while (asBlack.game.turn === 1)
    asBlack = screenReducer(asBlack, { kind: 'bot' }, options);
  assert.equal(asBlack.game.turn, 2);
  // Person rolls on turn 2: first die is a pawn.
  asBlack = drive(asBlack, options, 'select');
  assert.deepEqual(asBlack.game.roll, [1, 4, 6]);
  assert.equal(asBlack.game.phase, 'move');
});

const resignAndRematch = (state: ScreenState, options: ScreenOptions) => {
  const over = drive(
    state,
    options,
    'back',
    'down',
    'select',
    'down',
    'select',
  );
  assert.equal(over.game.phase, 'ended');
  return drive(over, options, 'select', 'select').game;
};

test('a saved Classic game uses the default Family preference for a rematch', () => {
  const options = makeOptions();
  const classic = onBoard(newGame('random', 'old-game'), options);
  const rolled = drive(classic, options, 'select');
  assert.deepEqual(rolled.game.roll, BLOCKED_OPENING);
  const again = resignAndRematch(rolled, options);
  assert.equal(again.rollPolicy, 'opening-pawn');
  assert.deepEqual(again.roll, [1, 4, 6]);
});

test('choosing Classic during a Family game changes only the rematch', () => {
  const options = makeOptions();
  const family = onBoard(
    newGame('random', 'family', undefined, 'w', 'w', 'opening-pawn'),
    options,
  );
  const rolled = drive(family, options, 'select');
  assert.deepEqual(rolled.game.roll, [1, 4, 6]);

  // Open Settings from the game menu and switch Game rules to Classic.
  const settings = drive(rolled, options, 'back', 'up', 'select');
  const changed = drive(
    settings,
    options,
    'down',
    'down',
    'down',
    'down',
    'right',
  );
  assert.equal(changed.firstTurnPawn, false);
  const resumed = drive(changed, options, 'back', 'back');
  assert.deepEqual(resumed.game, rolled.game);

  const again = resignAndRematch(resumed, options);
  assert.equal(again.rollPolicy, 'standard');
  assert.deepEqual(again.roll, BLOCKED_OPENING);
  assert.equal(again.phase, 'handoff');
});

test('Settings cycles Game rules with OK and either arrow across launches', () => {
  const options = makeOptions();
  assert.equal(
    settingsOptions({ ...initialState(options), musicAvailable: false })[4],
    'Game rules: Family',
  );
  let root = launch({ options }).root;
  send('up', 'up', 'enter', 'down', 'down', 'down', 'down');
  assert.equal(focusedLabel(root), 'Game rules: Family');
  send('enter');
  assert.equal(focusedLabel(root), 'Game rules: Classic');
  const store = new MMKV();
  assert.equal(store.getString(KEY), 'off');

  root = launch({ options }).root;
  send('up', 'up', 'enter', 'down', 'down', 'down', 'down');
  assert.equal(focusedLabel(root), 'Game rules: Classic');
  send('left');
  assert.equal(focusedLabel(root), 'Game rules: Family');
  assert.equal(store.getString(KEY), 'on');
  send('right');
  assert.equal(focusedLabel(root), 'Game rules: Classic');
  assert.equal(store.getString(KEY), 'off');
});

test('changing Game rules mid-turn and relaunching keeps the Family opening for Black', () => {
  const options = makeOptions();
  const first = launch({ options });
  send('enter', 'enter', 'enter', 'enter');
  assert.match(first.state(), /turn 1 \| phase move/);
  send('back', 'up', 'enter', 'down', 'down', 'down', 'down', 'right');
  assert.equal(focusedLabel(first.root), 'Game rules: Classic');
  assert.equal(new MMKV().getString(KEY), 'off');

  const resumed = launch({ options });
  send('enter', 'enter', 'enter');
  assert.match(resumed.state(), /turn 1 \| phase handoff/);
  send('enter');
  assert.match(resumed.state(), /turn 2 \| phase move/);
  assert.match(resumed.state(), /dice "PRK"/);
});
