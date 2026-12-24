import { JOURNAL, reviewGame, verifyReplay } from '../src/replay.ts';
import { current } from './receipt.ts';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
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
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import bench from '../vite.config.ts';
import { formatBench, parseBench, stepShortcut } from '../src/marks.ts';
import player from '../vite.player.config.ts';
import { GAME, LEDGER } from '../src/shims/playerStorage.ts';
import { collect, output, reload, saveCoverage } from './measure/browser.ts';

const staged = process.env.WEB_CANDIDATE ? current() : undefined;
function assets(target: 'player' | 'bench') {
  if (!staged) return output(target);
  return { outDir: resolve(staged, target === 'player' ? 'web' : 'bench') };
}

let server: PreviewServer;
let browser: Browser;
let url: string;
const saved = 'dicechess-player:' + GAME;
const ledger = 'dicechess-player:' + LEDGER;
before(async () => {
  server = await preview({
    ...player,
    build: assets('player'),
    configFile: false,
    appType: 'mpa',
    base: '/web/',
    preview: { host: '127.0.0.1', port: 0 },
  });
  url = server.resolvedUrls!.local[0];
  const target = process.env.BROWSER ?? 'chromium';
  if (target === 'firefox') browser = await firefox.launch();
  else if (target === 'webkit') browser = await webkit.launch();
  else {
    assert.equal(target, 'chromium');
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
  }
  console.log(target, browser.version());
});
after(async () => {
  await browser?.close();
  await server?.close();
  saveCoverage();
});

async function fresh(t: TestContext, hasTouch = false) {
  const context = await browser.newContext({ hasTouch });
  t.after(async () => {
    try {
      for (const page of context.pages()) await collect(page);
    } finally {
      await context.close();
    }
  });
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
  await collect(p);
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
    build: assets('bench'),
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

// Closing a tab or dispatching pagehide can complete before the browser
// releases its Web Lock. The player deliberately makes a single, nonqueued
// attempt, so wait for the other writer to retire before trying to open.
async function waitForWriterRelease(page: Page) {
  await page.waitForFunction(
    async () => {
      const { held } = await navigator.locks.query();
      return !held?.some((lock) => lock.name === 'dicechess-player:');
    },
    undefined,
    { polling: 50 },
  );
}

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
  // Exercise stray game keys without activating the autofocused retry.
  // An outstanding retry could acquire the lock just as A releases it.
  await b.getByText('Try again').blur();
  await keys(b, 'ArrowLeft', 'Enter', 'Enter');
  await see(b, 'Try again');
  assert.equal(await read(b), committed);
  await a.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    ),
  );
  await waitForWriterRelease(b);
  await b.getByText('Try again').click();
  await see(b, 'Resume');
  await keys(b, 'Enter');
  assert.equal(await read(b), committed);
  const expected =
    decodeGame(committed!).phase === 'handoff'
      ? "White's turn is over"
      : 'White to play';
  await b.getByText(expected, { exact: false }).first().waitFor();
  await a.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await see(a, 'Try again');
  await collect(b);
  await b.close();
  await a.bringToFront();
  await waitForWriterRelease(a);
  // Retry in the restored document before testing a fresh navigation.
  // This separates failure to reacquire the writer from failure to reload.
  await a.getByText('Try again').click();
  await see(a, 'Resume');
  assert.equal(await read(a), committed);
  await reload(a);
  assert.equal(await read(a), committed);
  await see(a, 'Resume');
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
    await reload(p);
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
  await reload(p);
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
  await reload(p);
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
  const record = reviewGame(
    resumed,
    (await read(p, 'dicechess-player:' + JOURNAL))!,
  );
  assert.equal(record.seats.algorithm, 'random-king-capture');
  assert.equal(record.game.turns.length, 1);
  assert.deepEqual(record.game.turns[0].dice, before.roll);
  assert.ok(record.game.turns[0].moves.length);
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
  await reload(p);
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
  await reload(p);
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
  await reload(p);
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
  await reload(p);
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
        const board = await p.locator('.squares').boundingBox();
        const footer = await p.locator('footer').boundingBox();
        assert.ok(
          board &&
            footer &&
            board.x >= -1 &&
            board.y >= -1 &&
            board.x + board.width <= width + 1 &&
            board.y + board.height <= height + 1 &&
            board.x + board.width <= footer.x + 1 &&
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
      const prompt = bot
        ? 'Choose your opponent'
        : 'Select a die or use the button below';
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
            document.body.dataset.jobs = String(
              Number(document.body.dataset.jobs ?? 0) + 1,
            );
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
      const jobs = await p.locator('body').getAttribute('data-jobs');
      await resize(p, 390, 844);
      await resize(p, 844, 390);
      assert.equal(await p.locator('body').getAttribute('data-jobs'), jobs);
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
  await reload(p);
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
  await see(p, 'Rook');
  await resize(p, 320, 568);
  await p.getByText('Rook', { exact: true }).tap();
  await hit(p, 'a8').tap();
  await hit(p, 'e8').tap();
  await see(p, 'Rematch');
  await p.getByText('Rematch', { exact: true }).tap();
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
  await see(p, 'roll three dice');
  await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  assert.ok(await p.locator('.primary').isVisible());
});

async function resize(p: Page, width: number, height: number) {
  await p.setViewportSize({ width, height });
  await p.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function visibleBox(p: Page, selector: string) {
  const box = await p.locator(selector).boundingBox();
  const { width, height } = p.viewportSize()!;
  assert.ok(
    box &&
      box.width > 0 &&
      box.height > 0 &&
      box.x >= -1 &&
      box.y >= -1 &&
      box.x + box.width <= width + 1 &&
      box.y + box.height <= height + 1,
    selector + ' outside ' + width + 'x' + height + ' ' + JSON.stringify(box),
  );
  return box;
}

test('the same flipped board fits phones, split views and tablets through selection and a spent die', async (t) => {
  const black = nextTurn(rollGame(newGame('hotseat', 'resize'), [4, 4, 4]));
  const p = await resumeTouch(t, rollGame(black, [1, 1, 1]));
  await hit(p, 'h7').tap();
  await selected(p, 'h7');
  const boardNode = await p.locator('.squares').elementHandle();
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [568, 272],
    [768, 1024],
    [1024, 768],
    [1366, 768],
    [420, 640],
  ]) {
    const snapshot = await read(p);
    await resize(p, width, height);
    const board = await visibleBox(p, '.squares');
    const header = await visibleBox(p, '.rival');
    assert.ok(header.height >= 44);
    await visibleBox(p, '.avatar');
    const dice = await visibleBox(p, '.dice');
    const actions = await visibleBox(p, '.actions');
    assert.ok(Math.abs(board.width - board.height) < 1 && board.width >= 240);
    if (width > height)
      assert.ok(
        board.x + board.width <= header.x + 1 &&
          board.x + board.width <= dice.x + 1,
      );
    else
      assert.ok(
        header.y + header.height <= board.y + 1 &&
          board.y + board.height <= dice.y + 1,
      );
    assert.ok(dice.y + dice.height <= actions.y + 1);
    assert.ok(await boardNode!.evaluate((node) => node.isConnected));
    assert.equal(await read(p), snapshot);
    if (width === 568) {
      await selected(p, 'h7');
      await hit(p, 'h5').tap();
      await afterMoves(p, 1);
    }
    const a = await visibleBox(p, '[data-action="a2"]');
    const h = await visibleBox(p, '[data-action="h7"]');
    assert.ok(
      h.x < a.x && h.y > a.y && Math.abs(8 * h.width - board.width) < 2,
    );
    if (decodeGame((await read(p))!).moves.length)
      assert.match(await p.locator('.meta').innerText(), /1 spent/);
    else await selected(p, 'h7');
  }
  await p.keyboard.press('m');
  await p.getByText('Settings', { exact: true }).tap();
  await resize(p, 568, 272);
  await visibleBox(p, '.actions');
  await hit(p, 'option-7').scrollIntoViewIfNeeded();
  await visibleBox(p, '[data-action="option-7"]');
});

test('lesson dice and roll remain reachable beside scrollable instructions', async (t) => {
  const p = await fresh(t, true);
  await home(p);
  await p.getByText('Learn', { exact: true }).tap();
  for (const [w, h] of [
    [320, 568],
    [568, 272],
    [768, 1024],
    [1024, 768],
  ]) {
    await resize(p, w, h);
    await visibleBox(p, '.squares');
    await visibleBox(p, '.sheet.lesson');
    const dice = await visibleBox(p, '.lesson-dice');
    const roll = await visibleBox(p, '.primary');
    assert.ok(dice.y + dice.height <= roll.y + 1);
  }
  await p.locator('.primary').tap();
  await hit(p, 'a2').tap();
  await selected(p, 'a2');
});

test('keyboard focus stays inside a scrollable sheet after rotation', async (t) => {
  const p = await fresh(t);
  await resize(p, 390, 844);
  await home(p);
  await p.getByText('Settings', { exact: true }).click();
  await keys(p, ...Array<string>(7).fill('ArrowDown'));
  await resize(p, 568, 272);
  const check = async (index: number) => {
    const sheet = await visibleBox(p, '.sheet');
    const item = await visibleBox(p, '[data-action="option-' + index + '"]');
    assert.ok(
      item.y >= sheet.y - 1 &&
        item.y + item.height <= sheet.y + sheet.height + 1,
    );
  };
  await check(7);
  await keys(p, ...Array<string>(7).fill('ArrowUp'));
  await check(0);
  await keys(p, ...Array<string>(7).fill('ArrowDown'));
  await check(7);
});

test('the responsive caption uses U.S. spelling for Thinkle’s introduction', async (t) => {
  const p = await fresh(t);
  await p.addInitScript(() => {
    localStorage.setItem('dicechess-player:dicechess-tv.host.v1', 'thinkle');
    // Keep the first recorded introduction first in the shuffle.
    Math.random = () => 0.99999;
  });
  await home(p);
  await p.getByText('Play together').click();
  await see(p, 'Hmm... the dice favor no one, young or old.');
});

test('audio needs a gesture, uses one soundtrack and remembers master mute', async (t) => {
  const p = await fresh(t, true);
  await p.setViewportSize({ width: 320, height: 568 });
  const requests: string[] = [];
  p.on('request', (req) => {
    if (req.url().endsWith('.mp3')) requests.push(req.url());
  });
  await p.addInitScript(() => {
    const songs = new Set<HTMLMediaElement>();
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      songs.add(this);
      document.body.dataset.songs = String(songs.size);
      this.addEventListener(
        'playing',
        () => (document.body.dataset.music = 'playing'),
      );
      this.addEventListener(
        'pause',
        () => (document.body.dataset.music = 'paused'),
      );
      return play.call(this);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.body.dataset.clip = String(this.buffer?.duration);
      return start.apply(this, args);
    };
  });
  await home(p);
  assert.deepEqual(requests, []);
  await p.getByText('Play together').tap();
  await p.waitForFunction(() => Number(document.body.dataset.clip) > 0);
  await p.waitForFunction(() => document.body.dataset.music === 'playing');
  const mute = p.locator('.mute');
  await visibleBox(p, '.mute');
  await visibleBox(p, '.primary');
  await p.locator('.primary').tap();
  await p.waitForFunction(() => document.body.innerText.includes('pick up'));
  const position = await read(p);
  await p.evaluate(() => {
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    }
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await p.waitForFunction(() => document.body.dataset.music === 'paused');
  await p.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p.waitForFunction(() => document.body.dataset.music === 'playing');
  assert.equal(await p.locator('body').getAttribute('data-songs'), '1');
  assert.equal(await read(p), position);
  await mute.tap();
  await p.waitForFunction(() => document.body.dataset.music === 'paused');
  assert.equal(await mute.getAttribute('aria-pressed'), 'true');
  await reload(p);
  await see(p, 'Resume');
  requests.length = 0;
  await p.getByText('Resume', { exact: true }).tap();
  await see(p, 'Unmute');
  assert.deepEqual(requests, []);
  assert.equal(await read(p), position);
  await mute.tap();
  await p.waitForFunction(() => document.body.dataset.music === 'playing');
});

test('blocked music and missing clips leave captions and controls available', async (t) => {
  const p = await fresh(t, true);
  const errors: string[] = [];
  p.on('pageerror', (err) => errors.push(err.message));
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException('Denied', 'NotAllowedError'));
  });
  await p.route('**/*.mp3', (route) => route.fulfill({ status: 404 }));
  await home(p);
  await p.getByText('Learn', { exact: true }).tap();
  await see(p, 'THINKLE');
  await p.locator('.primary').tap();
  await hit(p, 'a2').tap();
  await selected(p, 'a2');
  assert.equal(await p.locator('[data-testid=tumble]').count(), 0);
  await p.locator('.mute').dblclick();
  assert.equal(await p.locator('.mute').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
});

test('a late decode after hide cannot speak over the restored session', async (t) => {
  const p = await fresh(t, true);
  await p.addInitScript(() => {
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (data) {
      const result = await decode.call(this, data);
      document.body.dataset.waiting = 'true';
      await new Promise<void>((resolve) =>
        window.addEventListener('finish-decode', () => resolve(), {
          once: true,
        }),
      );
      document.body.dataset.delivered = 'true';
      return result;
    };
    AudioBufferSourceNode.prototype.start = function () {
      document.body.dataset.stale = 'true';
    };
    const close = AudioContext.prototype.close;
    AudioContext.prototype.close = function () {
      document.body.dataset.closed = 'true';
      return close.call(this);
    };
  });
  await home(p);
  await p.getByText('Play together').tap();
  await p.waitForFunction(() => document.body.dataset.waiting === 'true');
  await p.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('finish-decode'));
  });
  await p.waitForFunction(() => document.body.dataset.delivered === 'true');
  assert.equal(await p.locator('body').getAttribute('data-stale'), null);
  await p.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    );
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    );
  });
  await see(p, 'Play together');
  assert.equal(await p.locator('body').getAttribute('data-closed'), 'true');
});

test('focus while hidden cannot advance the bot turn', async (t) => {
  const p = await fresh(t);
  await home(p);
  await p.evaluate(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener(
          'message',
          () => {
            Object.defineProperty(document, 'visibilityState', {
              configurable: true,
              value: 'hidden',
            });
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('focus'));
            document.body.dataset.hiddenReply = 'yes';
          },
          { once: true },
        );
      }
    };
  });
  await p.getByText('Black', { exact: true }).click();
  await p.getByText('Play a bot', { exact: true }).click();
  await keys(p, 'Enter');
  await p.waitForFunction(() => document.body.dataset.hiddenReply === 'yes');
  const held = await read(p);
  // Let the client collect the real worker response and the reveal timer
  // expire in wall time. The game's active clock must not advance.
  await p.waitForTimeout(3300);
  assert.equal(await read(p), held);
  await p.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).turn === 2,
    saved,
    { timeout: 15000 },
  );
  assert.equal(decodeGame((await read(p))!).id, decodeGame(held!).id);
});

test('holiday lights are limited to the launch season and Home', async (t) => {
  const p = await fresh(t);
  await p.clock.setFixedTime(new Date('2026-12-25T12:00:00Z'));
  await home(p);
  assert.ok(await p.locator('.lobby.winter').isVisible());
  await keys(p, 'Enter');
  await p.locator('.squares').waitFor();
  assert.equal(await p.locator('.winter').count(), 0);
  await p.clock.setFixedTime(new Date('2027-01-09T12:00:00Z'));
  await home(p);
  assert.equal(await p.locator('.winter').count(), 0);
});

for (const pending of [true, false]) {
  test(
    'a move ' +
      (pending ? 'cancels pending' : 'preserves playing') +
      ' dice audio',
    async (t) => {
      const p = await fresh(t);
      await p.addInitScript((hold) => {
        localStorage.setItem('dicechess-player:dicechess-tv.voices.v1', 'off');
        AudioContext.prototype.decodeAudioData = async function () {
          document.body.dataset.dice = 'decoding';
          if (hold)
            await new Promise<void>((resolve) =>
              window.addEventListener('release-dice', () => resolve(), {
                once: true,
              }),
            );
          return this.createBuffer(1, this.sampleRate * 3, this.sampleRate);
        };
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          document.body.dataset.dice = 'playing';
          this.addEventListener(
            'ended',
            () => (document.body.dataset.dice = 'ended'),
          );
          return start.apply(this, args);
        };
        const stop = AudioBufferSourceNode.prototype.stop;
        AudioBufferSourceNode.prototype.stop = function (...args) {
          document.body.dataset.dice = 'stopped';
          return stop.apply(this, args);
        };
      }, pending);
      await home(p);
      await roll(p);
      await p.waitForFunction(
        (state) => document.body.dataset.dice === state,
        pending ? 'decoding' : 'playing',
      );
      await keys(p, 'Enter', 'Enter');
      await afterMoves(p, 1);
      const state = await p.evaluate(async () => {
        window.dispatchEvent(new Event('release-dice'));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
        return document.body.dataset.dice;
      });
      assert.equal(state, pending ? 'decoding' : 'playing');
    },
  );
}

test('review, save and delete a game record across rotation, interruption and reload', async (t) => {
  const p = await fresh(t, true);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  await p.addInitScript(() => {
    let shared = false;
    Object.defineProperties(navigator, {
      canShare: { value: () => true },
      share: {
        value: async (data: ShareData) => {
          if (!shared) {
            shared = true;
            throw new DOMException('Canceled', 'AbortError');
          }
          document.body.dataset.shared = await data.files![0].text();
        },
      },
    });
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await home(p);
  await button('Play together').tap();
  await keys(p, 'Enter', 'Enter', 'Enter');
  await afterMoves(p, 1);
  const committed = await read(p);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await reload(p);
  await see(p, 'Resume');
  await button('Game record').tap();
  await see(p, 'Save JSON');
  await p.locator('summary').tap();
  const raw = await p.locator('dialog pre').innerText();
  const file = verifyReplay(raw);
  assert.equal(file.status, 'in_progress');
  assert.deepEqual(file.game.turns[0].moves, decodeGame(committed!).moves);
  await button('Share file').tap();
  await see(p, 'Sharing canceled.');
  await p.setViewportSize({ width: 390, height: 844 });
  await button('Share file').tap();
  await see(p, 'Shared.');
  assert.equal(await p.evaluate(() => document.body.dataset.shared), raw);
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    button('Save JSON').tap(),
  ]);
  assert.equal(readFileSync(await download.path(), 'utf8'), raw);
  await button('Delete record').tap();
  await button('Cancel').tap();
  await button('Close').tap();
  await p.getByText('Resume', { exact: true }).tap();
  await button('Menu').tap();
  await keys(p, 'ArrowDown', 'Enter', 'ArrowDown', 'Enter');
  await see(p, 'Rematch');
  await button('Game record').tap();
  await p.locator('summary').tap();
  const done = verifyReplay(await p.locator('dialog pre').innerText());
  assert.equal(done.status, 'complete');
  assert.equal(done.game.termination, 'resign');
  assert.equal(done.game.id, file.game.id);
  await button('Close').tap();
  await p.getByText('Rematch', { exact: true }).tap();
  await button('Menu').tap();
  await button('Game record').tap();
  await p.locator('summary').tap();
  const rematch = verifyReplay(await p.locator('dialog pre').innerText());
  assert.notEqual(rematch.game.id, file.game.id);
  assert.deepEqual(rematch.game.turns, []);
  await button('Delete record').tap();
  await button('Yes, delete').tap();
  assert.ok(await read(p));
  assert.equal(await read(p, 'dicechess-player:' + JOURNAL), null);
  await button('Close').tap();
  await button('Game record').tap();
  await see(
    p,
    'No record for this game. Recording begins with your next game.',
  );
  await keys(p, 'Escape');
  await p.locator('dialog').waitFor({ state: 'hidden' });
});

test('lessons never record turns and incomplete history cannot be downloaded', async (t) => {
  const p = await fresh(t);
  await home(p);
  await p.getByText('Learn', { exact: true }).click();
  await p.locator('.lesson').waitFor();
  await keys(p, 'Enter');
  const key = 'dicechess-player:' + JOURNAL;
  assert.equal(await read(p, key), null);
  await reload(p);
  await see(p, 'Play together');
  await roll(p);
  await p.evaluate((k) => localStorage.setItem(k, 'bad'), key);
  await reload(p);
  await p.getByRole('button', { name: 'Game record' }).click();
  await see(
    p,
    'Incomplete or damaged record. Export is unavailable. You can still play.',
  );
  assert.equal(await p.getByText('Save JSON').count(), 0);
});

const pilotKey = 'dicechess-player:playtest.v1';
test('declining playtest leaves normal games and records available without measurement', async (t) => {
  const p = await fresh(t, true);
  await home(p);
  await p.getByRole('button', { name: 'Playtest' }).tap();
  await p.getByRole('button', { name: 'Close' }).tap();
  await p.getByText('Play together', { exact: true }).tap();
  await keys(p, 'Enter', 'Enter', 'Enter');
  await afterMoves(p, 1);
  assert.equal(await read(p, pilotKey), null);
  assert.ok(await read(p, 'dicechess-player:' + JOURNAL));
});

test('touch playtest is opt-in, local, resumable and exports only on request', async (t) => {
  const p = await fresh(t, true);
  const requests: string[] = [];
  p.on('request', (req) => {
    if (
      req.method() !== 'GET' ||
      (!req.url().startsWith(url) && /^https?:/.test(req.url())) ||
      (req.resourceType() === 'fetch' && !req.url().endsWith('.mp3')) ||
      ['ping', 'xhr', 'websocket'].includes(req.resourceType())
    )
      requests.push(req.url());
  });
  let downloads = 0;
  p.on('download', () => downloads++);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url + '?source=private-query');
  const tap = (name: string) =>
    p.getByRole('button', { name, exact: true }).tap();
  await tap('Playtest');
  await p.getByLabel('How did you find us?').selectOption('invitation');
  await tap('Start collecting');
  await tap('Close');
  await tap('Play together');
  await keys(p, 'Enter', 'Enter', 'Enter');
  await afterMoves(p, 1);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await reload(p);
  await see(p, 'Resume');
  await p.context().setOffline(true);
  await tap('Playtest');
  await see(p, 'Start collecting');
  await tap('Start collecting');
  await p.getByLabel('Help from another person').selectOption('assisted');
  await tap('Close');
  await p.getByText('Resume', { exact: true }).tap();
  await resign(p);
  await p.getByText('Rematch', { exact: true }).tap();
  await see(p, 'Menu');
  await p.setViewportSize({ width: 390, height: 844 });
  await resign(p);
  await p.getByText('Main menu', { exact: true }).tap();
  await tap('Playtest · On');
  await tap('Stop collecting');
  await p.getByText('Inspect summary', { exact: true }).tap();
  const raw = await p.locator('.pilot pre').innerText();
  const file = JSON.parse(raw);
  assert.equal(file.sessions[0].source, 'invitation');
  assert.equal(file.sessions[1].assistance, 'assisted');
  assert.equal(file.started, 1);
  assert.equal(file.completed, 1);
  assert.doesNotMatch(
    raw,
    /private-query|moves|dice|local|position|userAgent/i,
  );
  assert.deepEqual(
    file.sessions.flatMap((s: { events: { type: string }[] }) =>
      s.events.map((e) => e.type),
    ),
    [
      'opened',
      'game_started',
      'first_move',
      'opened',
      'resumed',
      'game_finished',
      'rematch_started',
      'game_finished',
    ],
  );
  assert.equal(downloads, 0);
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    tap('Save summary JSON'),
  ]);
  assert.equal(readFileSync(await download.path(), 'utf8'), raw);
  assert.equal(downloads, 1);
  const journal = await read(p, 'dicechess-player:' + JOURNAL);
  await tap('Delete summaries');
  await tap('Cancel');
  await tap('Delete summaries');
  await tap('Yes, delete summaries');
  assert.equal(await read(p, pilotKey), null);
  assert.equal(await read(p, 'dicechess-player:' + JOURNAL), journal);
  assert.deepEqual(requests, []);
});

test('restoring the page does not duplicate pilot events or renew consent', async (t) => {
  const p = await fresh(t);
  await home(p);
  const click = (name: string) =>
    p.getByRole('button', { name, exact: true }).click();
  await click('Playtest');
  await click('Start collecting');
  await click('Close');
  await click('Play together');
  await keys(p, 'Enter', 'Enter', 'Enter');
  await afterMoves(p, 1);
  const prior = await read(p, pilotKey);
  assert.ok(prior?.includes('first_move'));
  await p.evaluate(() => {
    for (const type of ['pagehide', 'pageshow'])
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }));
  });
  await see(p, 'Resume');
  await click('Playtest');
  await see(p, 'Start collecting');
  assert.equal(await read(p, pilotKey), prior);
});

test('the game and journal persist before an optional playtest write hits quota', async (t) => {
  const p = await fresh(t);
  await home(p);
  const click = (name: string) =>
    p.getByRole('button', { name, exact: true }).click();
  await click('Playtest');
  await click('Start collecting');
  await click('Close');
  await click('Play together');
  await see(p, 'Menu');
  await p.evaluate(
    ({ game, record }) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'dicechess-player:quota-probe') {
          document.body.dataset.savedFirst = String(
            JSON.parse(this.getItem(game)!).roll.length === 3 &&
              JSON.parse(this.getItem(record)!).turns.length === 1,
          );
          throw new DOMException('Full', 'QuotaExceededError');
        }
        set.call(this, key, value);
      };
    },
    { game: saved, record: 'dicechess-player:' + JOURNAL },
  );
  await keys(p, 'Enter');
  await p.waitForFunction(() => document.body.dataset.savedFirst !== undefined);
  assert.equal(
    await p.locator('body').getAttribute('data-saved-first'),
    'true',
  );
  await keys(p, 'Enter', 'Enter');
  await afterMoves(p, 1);
  assert.equal(
    await p.getByText('Temporary play.', { exact: false }).count(),
    0,
  );
});

test('candidate serves local assets and launches the bot cold and after a warm reload', async (t) => {
  const p = await fresh(t);
  const errors: string[] = [];
  const workers: string[] = [];
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('websocket', (socket) => errors.push(socket.url()));
  p.on('request', (req) => {
    const uri = req.url();
    if (uri.startsWith('blob:') || uri.startsWith('data:')) return;
    const path = uri.slice(url.length);
    if (
      !uri.startsWith(url) ||
      req.method() !== 'GET' ||
      req.postData() !== null ||
      !/^(?:assets\/[\w.-]+|privacy\.html|licenses\.txt)?$/.test(path)
    )
      errors.push(uri);
  });
  p.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  p.on('worker', (worker) => workers.push(worker.url()));
  await home(p);
  await p.setViewportSize({ width: 1280, height: 720 });
  await p.getByRole('link', { name: 'Privacy and credits' }).press('Enter');
  await see(p, 'Web Edition privacy');
  await p.getByText('Back to Dice Chess').click();
  await see(p, 'Play a bot');
  await p.getByRole('button', { name: 'Black', exact: true }).click();
  for (let i = 0; i < 2; i++) {
    if (i) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await reload(p);
      await see(p, 'Play a bot');
    }
    await p.getByText('Play a bot', { exact: true }).click();
    await keys(p, 'Enter');
    await p.waitForFunction(
      () => document.body.innerText.includes('Black to play'),
      undefined,
      { timeout: 15000 },
    );
    assert.equal(decodeGame((await read(p))!).turn, 2);
    await resign(p);
    await p.getByText('Main menu', { exact: true }).click();
    await see(p, 'Play a bot');
  }
  assert.equal(workers.length, 2);
  assert.equal(workers[0], workers[1]);
  assert.ok(workers[0].startsWith(url + 'assets/botTaskWorker-'));
  assert.deepEqual(errors, []);
});

test('candidate Classic pass survives reload and a switch to Family', async (t) => {
  const p = await fresh(t);
  await home(p);
  await keys(p, 'ArrowRight', 'Enter');
  // Supply a deterministic blocked rook roll in the browser fixture only.
  await p.evaluate(() => {
    Object.defineProperty(crypto, 'getRandomValues', {
      configurable: true,
      value: (bytes: Uint8Array) => bytes.fill(3),
    });
  });
  await keys(p, 'Enter');
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).phase === 'handoff',
    saved,
  );
  const before = await read(p);
  assert.deepEqual(decodeGame(before!).roll, [4, 4, 4]);
  await reload(p);
  await see(p, 'Resume');
  await keys(p, 'ArrowLeft', 'Enter');
  await see(p, 'Menu');
  assert.equal(await read(p), before);
  await p.locator('.primary').click();
  await p.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k)!).turn === 2,
    saved,
  );
  assert.equal(decodeGame((await read(p))!).rollPolicy, 'standard');
});
