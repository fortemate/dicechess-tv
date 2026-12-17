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

async function fresh(t: TestContext) {
  const context = await browser.newContext();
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
  await see(p, 'Skip');
  await keys(p, 'Escape');
  await see(p, 'Play the computer');
}
async function roll(p: Page) {
  await keys(p, 'Enter', 'Enter');
  await p.waitForFunction(() => document.body.innerText.includes('pick up'));
}

test('one writer, handoff after a move, rotation and page restoration', async (t) => {
  const a = await fresh(t);
  await home(a);
  await a.evaluate(() =>
    localStorage.setItem('dicechess-tv-web:dicechess-tv.game.v2', 'bench'),
  );
  await roll(a);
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
  assert.deepEqual(JSON.parse(committed!).moves, ['e2e4']);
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
  await see(b, 'Resume game');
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
  await see(a, 'Resume game');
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
    await see(p, 'Play a friend');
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
  await see(p, 'Play the computer');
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
  await see(p, 'Resume game');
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
  await see(p, 'Resume game');
  await p.getByRole('status').waitFor();
  await p.reload();
  await see(p, 'Resume game');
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
  await see(p, 'Resume game');
  await keys(p, 'Enter');
  await p.getByText('Black to play', { exact: false }).first().waitFor();
  const top = await p.locator('[aria-label^="a1"]').first().boundingBox();
  const bottom = await p.locator('[aria-label^="a8"]').first().boundingBox();
  assert.ok(top && bottom && top.y < bottom.y);
  const resumed = decodeGame((await read(p))!);
  assert.deepEqual(resumed, game);
  assert.equal(viewGame(resumed).remaining.length, 2);
});
