import { newGame, rollGame } from '../../src/core/game';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react-test-renderer';
import {
  Targets,
  type DirectActions,
  type InputLayout,
  type InputHost,
} from '../src/directInput';
import type { HomeProps } from '../src/GameScreen';
import type { HomeId } from '../src/screen';
import { initialTutorial, tutorialReducer } from '../src/tutorial';
import { RULES } from '../../src/core/rules';
import { setStored } from './stubs/react-native-mmkv.mjs';
import {
  fakeTimers,
  fixedOptions,
  isHost,
  launch,
  send,
  text,
} from './support';
import { focusedLabel } from './options';

fakeTimers();

// Exercise the bindings on the actual rendered views. The browser supplies
// clicks through the same provider; here the renderer invokes them directly.
const Home = () => null;
const Input: InputHost = ({
  board,
  lessonDice,
  match,
  children,
  square,
  option,
  primary,
}) => (
  <Targets.Provider
    value={{
      square: square && ((id) => ({ target: id, tap: () => square(id) })),
      option: option && ((i) => ({ target: i, tap: () => option(i) })),
      primary: primary && { target: 'dice', tap: primary.run },
    }}
  >
    {board?.node}
    {lessonDice}
    {match?.dice}
    {children}
  </Targets.Provider>
);

function player() {
  const { root } = launch({
    options: fixedOptions({ roll: () => [1, 1, 1] }),
    presentation: { Home, Input, hotseatRematch: true },
  });
  const controls = (): DirectActions & InputLayout =>
    root.findByType(Input).props as DirectActions & InputLayout;
  const open = (id: HomeId) =>
    act(() => {
      (root.findByType(Home).props as HomeProps).dispatch({
        kind: 'homeChoice',
        id,
      });
    });
  const tap = (target: string | number) =>
    act(() => {
      const hit = root.findAll(
        (node) => isHost(node, 'View') && node.props.target === target,
      )[0];
      assert.ok(hit, 'Missing target ' + target);
      hit.props.tap();
    });
  const primary = (label: string) => {
    const button = controls().primary;
    assert.ok(button);
    assert.equal(button.label, label);
    act(button.run);
  };
  return { root, controls, open, tap, primary };
}

test('direct play completes all six lessons, including a retry, pass and closing choice', () => {
  const { root, controls, open, tap, primary } = player();
  open('learn');
  tap('dice');
  tap('a2');
  tap('a2'); // Cancel the selection.
  tap('a2');
  tap('a4');
  tap('b2');
  tap('b4');
  tap('c2');
  tap('c4');
  primary('Continue');
  primary('Roll dice');
  tap('g1');
  tap('f3');
  primary('Continue');
  tap('dice');
  for (const id of ['e2', 'e4', 'f1', 'c4', 'd1', 'h5']) tap(id);
  primary('Continue');
  tap('dice');
  primary('Pass turn');
  primary('Continue');
  tap('dice');
  tap('d1');
  tap('d2');
  primary('Try again');
  tap('dice');
  tap('d1');
  tap('d5');
  primary('Continue');
  tap('dice');
  tap('a1');
  tap('a8');
  primary('Continue');
  assert.match(text(root), /All lessons done/);
  assert.equal(controls().primary, undefined);
  tap(1);
  assert.equal(controls().match?.game.mode, 'hotseat');
  assert.equal(controls().primary?.label, 'roll three dice');
});

test('direct tutorial input ignores premature choices and stray taps', () => {
  const fresh = initialTutorial();
  assert.equal(tutorialReducer(fresh, { square: 'a2' }), fresh);
  assert.equal(tutorialReducer(fresh, { choice: 0 }), fresh);
  const rolled = tutorialReducer(fresh, 'select');
  const picked = tutorialReducer(rolled, { square: 'a2' });
  assert.equal(picked.focus.selected, 'a2');
  assert.equal(tutorialReducer(picked, { square: 'e6' }), picked);
  assert.equal(tutorialReducer(picked, { square: 'a2' }).focus.selected, null);
});

test('direct controls navigate reference pages and return to Home', () => {
  const { root, open, tap, controls } = player();
  open('rules');
  tap(1);
  assert.equal(focusedLabel(root), RULES[1].title);
  act(() => controls().option!(99));
  assert.equal(focusedLabel(root), RULES[1].title);
  act(controls().back);
  open('about');
  act(controls().back);
  open('learn');
  act(controls().back);
  assert.ok(root.findByType(Home));
});

test('menu actions work across settings, cancellation and a hotseat rematch', () => {
  setStored({ 'dicechess-tv.highlights.v1': 'high-contrast' });
  const { root, open, tap, controls } = player();
  open('hotseat');
  tap('dice');
  tap('a2');
  act(controls().back);
  tap('b2');
  assert.equal(controls().match?.selection, 'b2');
  tap('b4');
  assert.equal(controls().match?.spent, 1);
  act(controls().menu!);
  tap(6);
  assert.match(text(root), /Settings/);
  const old = focusedLabel(root);
  act(() => controls().adjust!('left'));
  assert.notEqual(focusedLabel(root), old);
  act(controls().back);
  tap(1);
  tap(1);
  assert.match(text(root), /Black wins/);
  tap(0);
  assert.equal(controls().primary?.label, 'roll three dice');
});

test('the opponent and color targets start a game with the chosen bot', () => {
  setStored({ 'dicechess-tv.playAs.v1': 'ask' });
  const { root, open, tap, controls } = player();
  open('computer');
  tap(0);
  assert.match(text(root), /Play Rolly as/);
  tap(1);
  assert.equal(controls().primary?.label, 'roll three dice');
  send('enter');
  assert.ok(controls().square);
});

test('a resumed pawn can promote only to the pieces offered by its roll', () => {
  const game = rollGame(
    newGame('hotseat', 'promotion', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'),
    [1, 4, 5],
  );
  setStored({ 'dicechess-tv.game.v2': JSON.stringify(game) });
  const { root, open, tap, controls } = player();
  open('resume');
  tap('a7');
  tap('a8');
  assert.equal(focusedLabel(root), 'Queen');
  act(() => controls().option!(2));
  assert.equal(focusedLabel(root), 'Queen');
  tap(1);
  assert.ok(
    root.findAll(
      (node) =>
        isHost(node, 'View') &&
        node.props.target === 'a8' &&
        /rook/i.test(node.props['aria-label']),
    ).length,
  );
});
