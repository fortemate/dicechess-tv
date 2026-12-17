import {
  newGame,
  rollGame,
  nextTurn,
  moveGame,
  viewGame,
  decodeGame,
} from '../../src/core/game.ts';
import { test, before, after, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import bench from '../vite.config.ts';
import { formatBench, parseBench, stepShortcut } from '../src/marks.ts';
import player from '../vite.player.config.ts';
import { GAME, LEDGER } from '../src/shims/playerStorage.ts';

let server: PreviewServer;
let browser: Browser;
let url: string;
const saved = 'dicechess-player:' + GAME;
const ledger = 'dicechess-player:' + LEDGER;
before(async () => {
  server = await preview({
    ...player,
    configFile: false,
    base: '/web/',
    preview: { host: '127.0.0.1', port: 0 },
  });
  url = server.resolvedUrls!.local[0];
  browser =
    process.env.BROWSER === 'webkit'
      ? await webkit.launch()
      : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function fresh(t: TestContext, hasTouch = false) {
  const context = await browser.newContext({ hasTouch });
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  return context.newPage();
}
const see = (p: Page, text: string) =>
  p.getByText(text, { exact: true }).first().waitFor();
async function keys(p: Page, ...list: string[]) {
  for (const key of list) await p.keyboard.press(key);
}
const read = (p: Page, key = saved) =>
  p.evaluate((k) => localStorage.getItem(k), key);
async function home(p: Page) {
  await p.goto(url);
  await see(p, 'Play a bot');
}
async function roll(p: Page) {
  await keys(p, 'Enter', 'Enter');
  await p.waitForFunction(() => document.body.innerText.includes('pick up'));
}

test('the bench accepts shifted B, C and V but leaves browser shortcuts alone', async (t) => {
  const previewBench = await preview({
    ...bench,
    configFile: false,
    base: '/bench/',
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => previewBench.close());
  const p = await fresh(t);
  await p.goto(previewBench.resolvedUrls!.local[0]);
  await p.waitForSelector('main, [data-testid="option"]');
  let state = parseBench('');
  for (const key of ['B', 'C', 'V']) {
    state = stepShortcut(state, key)!;
    await p.keyboard.press('Shift+Key' + key);
    await p.waitForURL((url) => url.search === formatBench(state));
  }
  assert.equal(
    await p.evaluate(() =>
      ['Tab', 'M', 'ArrowRight', 'Enter', 'Escape', 'B'].every((key) =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            shiftKey: true,
            ctrlKey: key === 'B',
            bubbles: true,
            cancelable: true,
          }),
        ),
      ),
    ),
    true,
  );
});

test('one writer, handoff after a move, rotation and page restoration', async (t) => {
  const a = await fresh(t);
  await home(a);
  await a.evaluate(() =>
    localStorage.setItem('dicechess-tv-web:dicechess-tv.game.v2', 'bench'),
  );
  await roll(a);
  const rolled = decodeGame((await read(a))!);
  const b = await a.context().newPage();
  await b.goto(url);
  await see(b, 'Try again');
  await a.bringToFront();
  await keys(a, 'Enter', 'Enter');
  await a.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).revision === 2,
    saved,
  );
  const committed = await read(a);
  await a.evaluate(() => window.dispatchEvent(new Event('blur')));
  await a.evaluate(() => window.dispatchEvent(new Event('focus')));
  const { moves } = decodeGame(committed!);
  assert.equal(moves.length, 1);
  assert.ok(viewGame(rolled).legal.includes(moves[0]));
  await a.setViewportSize({ width: 390, height: 844 });
  await a.setViewportSize({ width: 844, height: 390 });
  await b.bringToFront();
  await keys(b, 'ArrowLeft', 'Enter', 'Enter');
  await see(b, 'Try again');
  assert.equal(await read(b), committed);
  await a.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    ),
  );
  await b.getByText('Try again').click();
  await see(b, 'Resume');
  await keys(b, 'Enter');
  assert.equal(await read(b), committed);
  await b.getByText('White to play', { exact: false }).first().waitFor();
  await a.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await see(a, 'Try again');
  await b.close();
  await a.reload();
  await see(a, 'Resume');
  assert.equal(await read(a), committed);
  assert.equal(await read(a, 'dicechess-tv-web:' + GAME), 'bench');
});

test('completed game is counted once across reloads', async (t) => {
  const p = await fresh(t);
  await home(p);
  await roll(p);
  await keys(p, 'm', 'ArrowDown', 'Enter', 'ArrowDown', 'Enter');
  await p.waitForFunction((k) => !!localStorage.getItem(k), ledger);
  const counted = await read(p, ledger);
  const done = await read(p);
  assert.equal(JSON.parse(done!).phase, 'ended');
  assert.equal(JSON.parse(counted!).hotseat.black, 1);
  for (let i = 0; i < 2; i++) {
    await p.reload();
    await see(p, 'Play together');
    assert.equal(await read(p), done);
    assert.equal(await read(p, ledger), counted);
  }
});

test('reload during bot search resumes the same game and completes one turn', async (t) => {
  const p = await fresh(t);
  await home(p);
  await p.evaluate(() =>
    localStorage.setItem('dicechess-player:dicechess-tv.playAs.v1', 'b'),
  );
  await p.reload();
  await see(p, 'Play a bot');
  // Suppress the reply so reload happens with an outstanding job.
  await p.evaluate(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener('message', (e) => e.stopImmediatePropagation());
      }
    };
  });
  const launched = p.waitForEvent('worker');
  await keys(p, 'ArrowDown', 'Enter', 'Enter');
  await launched;
  const before = JSON.parse((await read(p))!);
  await p.reload();
  await see(p, 'Resume');
  await keys(p, 'Enter');
  await p.waitForFunction(
    () => document.body.innerText.includes('Black to play'),
    undefined,
    { timeout: 15000 },
  );
  const resumed = JSON.parse((await read(p))!);
  assert.equal(resumed.id, before.id);
  assert.equal(resumed.rollPolicy, before.rollPolicy);
  assert.equal(resumed.human, 'b');
  assert.equal(resumed.turn, 2);
  assert.equal(
    await p.evaluate(() =>
      Object.keys(localStorage).some((k) => k.includes('.bot.')),
    ),
    false,
  );
});

test('denied storage allows temporary play', async (t) => {
  const p = await fresh(t);
  await p.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Denied', 'SecurityError');
      },
    }),
  );
  await home(p);
  await p.getByRole('status').waitFor();
  await roll(p);
});

test('quota failure keeps the new turn in memory and the previous save on disk', async (t) => {
  const p = await fresh(t);
  await home(p);
  await roll(p);
  const old = await read(p);
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await keys(p, 'Enter', 'Enter');
  await p.getByRole('status').waitFor();
  assert.equal(await read(p), old);
  await p.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    );
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    );
  });
  await see(p, 'Resume');
  await p.getByRole('status').waitFor();
  await p.reload();
  await see(p, 'Resume');
  assert.equal(await read(p), old);
});

test('unreadable game and future ledger require separate confirmations', async (t) => {
  const p = await fresh(t);
  await home(p);
  await p.evaluate(
    ([g, l]) => {
      localStorage.setItem(g, '{');
      localStorage.setItem(l, '{"schema":999}');
    },
    [saved, ledger],
  );
  await p.reload();
  await p.getByText('Reset game…').click();
  await p.getByText('Cancel').click();
  assert.equal(await read(p), '{');
  await p.getByText('Reset game…').click();
  await p.getByText('Delete saved game').click();
  await see(p, 'Reset score history…');
  assert.equal(await read(p), null);
  assert.equal(await read(p, ledger), '{"schema":999}');
});

test('without Web Locks the player leaves persistent saves untouched', async (t) => {
  const p = await fresh(t);
  await p.addInitScript(() =>
    Object.defineProperty(navigator, 'locks', { value: undefined }),
  );
  await home(p);
  await p.getByRole('status').waitFor();
  await roll(p);
  assert.equal(await read(p), null);
});

test('Classic resumes Black with two dice and the board turned', async (t) => {
  const p = await fresh(t);
  await home(p);
  const black = nextTurn(rollGame(newGame('hotseat', 'classic'), [4, 4, 4]));
  const game = moveGame(rollGame(black, [1, 1, 1]), 'e7e5');
  await p.evaluate(
    ({ key, value }) => {
      localStorage.setItem(key, value);
      localStorage.setItem('dicechess-player:dicechess-tv.turnBoard.v1', 'on');
    },
    { key: saved, value: JSON.stringify(game) },
  );
  await p.reload();
  await see(p, 'Resume');
  await keys(p, 'Enter');
  await p.getByText('Black to play', { exact: false }).first().waitFor();
  const top = await p.locator('[aria-label^="a1"]').first().boundingBox();
  const bottom = await p.locator('[aria-label^="a8"]').first().boundingBox();
  assert.ok(top && bottom && top.y < bottom.y);
  const resumed = decodeGame((await read(p))!);
  assert.deepEqual(resumed, game);
  assert.equal(viewGame(resumed).remaining.length, 2);
});

const resign = async (p: Page) => {
  await keys(p, 'm', 'ArrowDown', 'Enter', 'ArrowDown', 'Enter');
  await see(p, 'Rematch');
  await see(p, 'Main menu');
};

test('keyboard home, active rule, new preference and hotseat rematch', async (t) => {
  const p = await fresh(t);
  await home(p);
  assert.equal(await p.locator(':focus').innerText(), 'Play together');
  assert.equal(
    await p.getByText('Family', { exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  await keys(p, 'ArrowRight');
  await see(
    p,
    'All three dice are random from the first roll. A turn can pass without a move.',
  );
  await p.reload();
  await see(p, 'Play together');
  await keys(p, 'Enter', 'Enter');
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).roll.length === 3,
    saved,
  );
  const old = decodeGame((await read(p))!);
  assert.equal(old.rollPolicy, 'standard');
  await keys(
    p,
    'm',
    'ArrowDown',
    'ArrowDown',
    'ArrowDown',
    'ArrowDown',
    'Enter',
  );
  await see(p, 'Resume');
  await keys(p, 'ArrowLeft', 'Enter');
  assert.deepEqual(decodeGame((await read(p))!), old);
  await resign(p);
  await keys(p, 'Enter');
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).phase === 'roll',
    saved,
  );
  const freshGame = decodeGame((await read(p))!);
  assert.notEqual(freshGame.id, old.id);
  assert.equal(freshGame.mode, 'hotseat');
  assert.equal(freshGame.rollPolicy, 'opening-pawn');
  await resign(p);
  await keys(p, 'ArrowDown', 'Enter');
  await see(p, 'Play together');
});

for (const color of ['White', 'Black']) {
  test(
    'Rolly rematch preserves ' + color + ' and fits after resizing',
    async (t) => {
      const p = await fresh(t);
      await home(p);
      await keys(p, 'p');
      if (color === 'Black') await keys(p, 'p');
      assert.equal(
        await p
          .getByRole('button', { name: color, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await keys(p, 'ArrowDown', 'Enter', 'Enter');
      await p.waitForFunction(
        () => document.body.innerText.includes('to play · you'),
        undefined,
        { timeout: 15000 },
      );
      if (color === 'White') await keys(p, 'Enter');
      const previous = decodeGame((await read(p))!);
      assert.equal(previous.human, color === 'White' ? 'w' : 'b');
      for (const [width, height] of [
        [1280, 720],
        [1366, 768],
        [1024, 680],
      ]) {
        await p.setViewportSize({ width, height });
        await p.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const board = await p.locator('main > div').first().boundingBox();
        const footer = await p.locator('footer').boundingBox();
        assert.ok(
          board &&
            footer &&
            board.x >= -1 &&
            board.y >= -1 &&
            board.x + board.width <= width + 1 &&
            board.y + board.height <= footer.y + 1 &&
            footer.y + footer.height <= height + 1,
        );
      }
      await resign(p);
      await keys(p, 'Enter');
      await p.waitForFunction(
        ([k, id]) => JSON.parse(localStorage.getItem(k)!).id !== id,
        [saved, previous.id],
      );
      const next = decodeGame((await read(p))!);
      assert.equal(next.mode, previous.mode);
      assert.equal(next.colour, previous.colour);
      assert.equal(next.human, previous.human);
    },
  );
}

for (const bot of [false, true]) {
  test(
    'holding Enter on Home does not ' +
      (bot ? 'choose an opponent' : 'roll the dice'),
    async (t) => {
      const p = await fresh(t);
      await home(p);
      if (bot) await keys(p, 'ArrowDown');
      const prompt = bot ? 'Choose your opponent' : 'OK: roll three dice';
      await p.keyboard.down('Enter');
      await see(p, prompt);
      // A repeat now targets the document because Home has unmounted.
      await p.keyboard.down('Enter');
      await p.keyboard.up('Enter');
      await p.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      assert.equal(
        await p.getByText(prompt, { exact: true }).isVisible(),
        true,
      );
      await keys(p, 'Enter');
      await p.getByText(prompt, { exact: true }).waitFor({ state: 'hidden' });
    },
  );
}

// Hold a real reply at the worker boundary. No production timing overrides.
for (const replace of [false, true]) {
  test(
    'a late reply after blur and pause ' +
      (replace ? 'cannot affect a replacement' : 'continues once after resume'),
    async (t) => {
      const p = await fresh(t);
      await home(p);
      await p.evaluate(() => {
        const Original = window.Worker;
        window.Worker = class extends Original {
          constructor(...args: ConstructorParameters<typeof Worker>) {
            super(...args);
            this.addEventListener(
              'message',
              (e) => {
                e.stopImmediatePropagation();
                document.body.dataset.reply = 'ready';
                window.addEventListener(
                  'deliver',
                  () =>
                    this.dispatchEvent(
                      new MessageEvent('message', { data: e.data }),
                    ),
                  { once: true },
                );
              },
              { once: true },
            );
          }
        };
      });
      await p.getByText('Black', { exact: true }).click();
      await p.getByText('Play a bot', { exact: true }).click();
      await keys(p, 'Enter');
      await p.waitForFunction(() => document.body.dataset.reply === 'ready');
      await keys(p, 'm');
      await see(p, 'Resign');
      const pending = await read(p);
      if (replace) {
        await keys(p, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter');
        await see(p, 'Resume');
        await keys(p, 'ArrowDown', 'Enter', 'ArrowDown', 'Enter');
        await p.waitForFunction(
          (k) => JSON.parse(localStorage.getItem(k)!).mode === 'hotseat',
          saved,
        );
      }
      const current = await read(p);
      await p.evaluate(() => {
        // Only the client removes a populated response from the in-memory
        // mailbox, after checking the reply. Ignore the initial empty clear.
        const remove = Map.prototype.delete;
        Map.prototype.delete = function (key) {
          const consumed =
            key === 'dicechess-tv.bot.response.v1' && this.has(key);
          const deleted = remove.call(this, key);
          if (consumed) {
            Map.prototype.delete = remove;
            document.body.dataset.reply = 'consumed';
          }
          return deleted;
        };
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('deliver'));
        window.dispatchEvent(new Event('focus'));
      });
      await p.waitForFunction(() => document.body.dataset.reply === 'consumed');
      assert.equal(await read(p), current);
      if (replace) {
        assert.notEqual(current, pending);
        await keys(p, 'Enter');
        await p.waitForFunction(
          (k) => JSON.parse(localStorage.getItem(k)!).revision === 1,
          saved,
        );
        assert.equal(decodeGame((await read(p))!).mode, 'hotseat');
      } else {
        await keys(p, 'Enter');
        await p.waitForFunction(
          () => document.body.innerText.includes('Black to play'),
          undefined,
          { timeout: 15000 },
        );
        const game = decodeGame((await read(p))!);
        assert.equal(game.turn, 2);
        assert.equal(game.id, decodeGame(pending!).id);
      }
    },
  );
}

const selected = (p: Page, id: string) =>
  p.locator('[data-action="' + id + '"][aria-label*="picked up"]').waitFor();
const afterMoves = (p: Page, count: number) =>
  p.waitForFunction(
    ({ key, count }) =>
      JSON.parse(localStorage.getItem(key)!).moves.length === count,
    { key: saved, count },
  );
const hit = (p: Page, id: string) =>
  p.locator('[data-action="' + id + '"]').first();
async function resumeTouch(t: TestContext, game: ReturnType<typeof newGame>) {
  const p = await fresh(t, true);
  await p.setViewportSize({ width: 390, height: 844 });
  await home(p);
  await p.evaluate(
    ({ key, value }) => {
      localStorage.setItem(key, value);
      localStorage.setItem('dicechess-player:dicechess-tv.turnBoard.v1', 'on');
    },
    { key: saved, value: JSON.stringify(game) },
  );
  await p.reload();
  await p.getByText('Resume', { exact: true }).tap();
  return p;
}

test('tap a promotion after rotating, then capture the king and rematch', async (t) => {
  const game = rollGame(
    newGame('hotseat', 'promotion', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'),
    [1, 4, 5],
  );
  const p = await resumeTouch(t, game);
  await hit(p, 'a7').tap();
  await selected(p, 'a7');
  await p.setViewportSize({ width: 844, height: 390 });
  await hit(p, 'a8').tap();
  await p.getByText('Rook', { exact: true }).tap();
  await hit(p, 'a8').tap();
  await hit(p, 'e8').tap();
  await see(p, 'Rematch');
  await p.getByText('Rematch').tap();
  await hit(p, 'dice').tap();
  const next = decodeGame((await read(p))!);
  assert.notEqual(next.id, game.id);
  assert.equal(next.roll.length, 3);
});

test('touch alone from home through handoff, with cancellation and a new selection', async (t) => {
  const p = await fresh(t, true);
  await p.setViewportSize({ width: 390, height: 844 });
  await home(p);
  await p.getByText('Play together').tap();
  await hit(p, 'dice').tap();
  await afterMoves(p, 0);
  let game = decodeGame((await read(p))!);
  // Family guarantees a pawn, but the other dice restrict which pawns can move.
  const legal = viewGame(game).legal;
  const first = legal[0].slice(0, 2);
  const other = legal.find((move) => !move.startsWith(first))!.slice(0, 2);
  await hit(p, first).tap();
  await selected(p, first);
  await p.getByRole('button', { name: 'Back', exact: true }).tap();
  await hit(p, other).tap();
  await selected(p, other);
  let previous = '';
  for (let n = 0; n < 3 && game.phase === 'move'; n++) {
    const choices = viewGame(game).legal;
    const move = choices.find((m) => !m.startsWith(previous)) ?? choices[0];
    const from = move.slice(0, 2);
    // Reusing the piece just moved is a separate gesture.
    if (previous === from) await p.waitForTimeout(320);
    await hit(p, from).tap();
    await selected(p, from);
    previous = move.slice(2, 4);
    await hit(p, previous).tap();
    await afterMoves(p, n + 1);
    game = decodeGame((await read(p))!);
    assert.equal(game.moves[n], move);
  }
  assert.equal(game.phase, 'handoff');
  await p.locator('.primary').tap();
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).turn === 2,
    saved,
  );
  assert.equal(decodeGame((await read(p))!).turn, 2);
});

test('switch from a mouse to the keyboard and back on the flipped board', async (t) => {
  const black = nextTurn(rollGame(newGame('hotseat', 'black'), [4, 4, 4]));
  const p = await resumeTouch(t, rollGame(black, [1, 1, 1]));
  await p.setViewportSize({ width: 1280, height: 720 });
  await hit(p, 'h7').click();
  await keys(p, 'Escape', 'Enter');
  await hit(p, 'h5').dblclick();
  assert.deepEqual(decodeGame((await read(p))!).moves, ['h7h5']);
  await p.getByRole('button', { name: 'Menu', exact: true }).click();
  await p.getByText('Settings', { exact: true }).click();
  await hit(p, 'option-0').click();
  await keys(p, 'Escape');
  await see(p, 'Resume game');
});

test('pointer cancellation, scroll, drag and a second finger reject stray clicks', async (t) => {
  const p = await fresh(t, true);
  await home(p);
  await p.getByText('Settings', { exact: true }).tap();
  const row = hit(p, 'option-0');
  const label = await row.innerText();
  for (const reason of ['pointercancel', 'scroll', 'drag', 'multi']) {
    await row.evaluate((el, reason) => {
      const fire = (type: string, pointerId = 1, x = 10) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerType: 'touch',
            pointerId,
            isPrimary: pointerId === 1,
            clientX: x,
            detail: 1,
          }),
        );
      fire('pointerdown');
      if (reason === 'multi') {
        fire('pointerdown', 2);
        fire('pointerup', 2);
      }
      if (reason === 'scroll') el.dispatchEvent(new Event('scroll'));
      if (reason === 'drag') fire('pointermove', 1, 50);
      fire(reason === 'pointercancel' ? 'pointercancel' : 'pointerup');
      fire('click');
    }, reason);
    assert.equal(await row.innerText(), label);
  }
  await row.tap();
  assert.notEqual(await row.innerText(), label);
  await p.getByRole('button', { name: 'Back', exact: true }).tap();
  await see(p, 'Play together');
});

test('tap through rules and tutorial, then start a bot by tapping its card', async (t) => {
  const p = await fresh(t, true);
  await home(p);
  const back = () => p.getByRole('button', { name: 'Back', exact: true }).tap();
  await p.getByText('Rules', { exact: true }).tap();
  await hit(p, 'option-1').tap();
  await back();
  await p.getByText('Learn', { exact: true }).tap();
  await hit(p, 'dice').tap();
  await p.locator('[data-action][aria-label*="can move"]').first().tap();
  await back();
  // Two deliberate presses on the same spot, outside the double-tap window.
  await p.waitForTimeout(320);
  await back();
  await p.getByText('Black', { exact: true }).tap();
  await p.getByText('Play a bot', { exact: true }).tap();
  await hit(p, 'option-0').tap();
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k) ?? '{}').turn === 2,
    saved,
    { timeout: 15000 },
  );
  assert.equal(decodeGame((await read(p))!).human, 'b');
});

test('toolbar double clicks do not trap keyboard navigation', async (t) => {
  const p = await fresh(t);
  await home(p);
  await p.getByText('Settings', { exact: true }).click();
  await p.getByRole('button', { name: 'Increase setting' }).dblclick();
  await keys(p, 'Escape');
  assert.ok(await p.getByText('Play together', { exact: true }).isVisible());
});

test('toolbar focus keeps game shortcuts and native button activation separate', async (t) => {
  const p = await fresh(t);
  await home(p);
  await keys(p, 'Enter');
  const back = p.locator('footer').getByRole('button', { name: 'Back' });
  await back.focus();
  await keys(p, 'Escape');
  assert.ok(await p.getByText('Resign', { exact: true }).isVisible());
  await back.focus();
  await keys(p, 'ArrowDown', 'Enter');
  await see(p, 'Yes');
  await back.focus();
  await keys(p, 'Space');
  await see(p, 'Resign');
  await back.focus();
  await p.keyboard.down('Enter');
  await see(p, 'OK: roll three dice');
  await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  assert.ok(
    await p.getByText('OK: roll three dice', { exact: true }).isVisible(),
  );
});
