# Dice Chess in the browser

## Web Edition

See the [release checklist](RELEASE.md) for the verified candidate preview,
physical device matrix, asset inventory and owner rollback steps.

The player and the TV test bench share React Native Web, the game controller,
keyboard input and the bot worker. Each has its own entry, build output and
storage prefix. Both need the root engine install and the web dependencies.
The Vega SDK and a native install are unnecessary.

From the repository root, run the following to try the player.

```bash
npm ci
npm ci --prefix web
npm test --prefix web
npm run build:player --prefix web
npm run preview:player --prefix web
```

Open `/web/` on the preview server, normally <http://localhost:4173/web/>.
The standalone output is `web/player/dist/`. Serve its contents under a
directory with a trailing slash. The site workflow publishes only the bench.

[The build tests](test/targets.test.ts) check relative HTML references, the
worker and portrait files referenced by the player bundle and the SHA-256
digests of its audio assets. See [Web audio](AUDIO.md) for permissions,
playback behavior and the Safari and Chrome device script.

### Touch and mouse

Tap a menu item, card or setting to choose it. In Settings the minus and
plus buttons adjust the highlighted row. Tap a die or the highlighted action
in the controls to roll or hand over. Tap a piece and then its destination.
Tap the piece again or choose Back to cancel, or tap another playable piece
to switch. The Menu button also works during a bot turn.

The player uses each rendered square's algebraic address. It uses the same
move and promotion choices as the keyboard. Pointer gestures leave native
scrolling and pinch zoom enabled.

### Responsive layout

The player measures the area inside the device safe insets and any temporary
storage banner. In portrait the rival and caption sit above the board. In
landscape the board sits to the left of the controls. Only the board scales
as a unit. The browser keeps the same mounted game, worker and input handlers
through changes in viewport size. Dialogs and lesson text scroll independently.

[Portrait](evidence/portrait.png) and [landscape](evidence/landscape.png)
show one game in Chrome with an emulated touch viewport. The recovery suite
checks the layout in both orientations, including a 568 × 272 short window.
These checks do not replace testing on physical phones and tablets.

### Player smoke test

Open `/web/?view=compare&ui=1` in a fresh browser profile with the Network
panel open. Use arrows to navigate, Enter to select, M for the menu and Escape
to go back.

1. Expect **Play together**, **Play a bot** and **Learn** with portraits.
   Use Up and Down to move through the menu. Left and Right change the
   opening rule for new games. Family guarantees a pawn on each side's
   first roll. Classic rolls all three dice at random. A saved game keeps
   its rule, shown next to **Resume**. Learn uses fixed tutorial rolls.
2. Press P until **Black** is selected under **Play a bot as**.
   Choose **Play a bot** and Rolly. Look for a
   caption in his speech bubble while he plays the first turn.
3. Check that the JavaScript, CSS, portrait PNGs and bot worker load from
   `/web/assets/` without errors. No audio should load before your first
   gesture. Afterward, use **Mute** to silence all three channels or
   adjust Sounds, Voices and Music individually in Settings.
4. Resize the window and reload. Check that you can resume the same game
   and that B, C and V do not switch views. Back from home should offer a
   return button. After returning, one arrow press should move the selection
   by one item.
5. Finish a match or resign through the menu. Check that **Rematch** starts
   a fresh game under the current rule preference with the same opponent
   and color choice. **Main menu** returns to the opening screen.

The portrait, caption, network and bot checks passed locally in headless
Chrome and Playwright WebKit. Physical phone and tablet checks are pending.

The [portrait notice](../native/portraits/NOTICE.txt)
applies to the images included in this build.

### Saved games and recovery

Use HTTPS or localhost. One tab at a time holds a Web Lock for the player
on this origin. To continue elsewhere, close the first tab and choose
**Try again** in the other one. The second tab then reads the latest save.
Switching apps or rotating the screen keeps the same session. Leaving the
page releases the lock. A page restored from the back/forward cache must
acquire it again. The diagnostic bench keeps separate keys.

Without Web Locks or storage access, play is temporary. If a write fails,
the session uses memory for all subsequent changes. Reloading can restore
only the last successful save. If the game or score history is unreadable,
close the tab to preserve it or confirm deletion of that item only.

Run the browser tests from `web/`. The suite previews the player and bench
on separate loopback ports.
Use `CHROME_CHANNEL=chrome npm run test:recovery` for installed Chrome.

```sh
npx playwright install chromium webkit
npm run build
npm run build:player
npm run test:recovery
BROWSER=webkit npm run test:recovery
```

[Browser tests](test/recovery.browser.ts) exercise two tabs, real reloads,
a pending bot job, a finished match, orientation, temporary play and reset
confirmation. Focus and page transitions are simulated. Test actual app
switching, process eviction and device rotation on hardware before the pilot.

### Game records and offline verification

Open **Game record** from Home, the game menu or the result screen. Check
the turns or open **Inspect JSON** before choosing **Save JSON**. On devices
that support sharing JSON files, **Share file** opens the system share sheet.
Canceling leaves the record available. Ask both players before sharing.

One local record follows the current game. Save a copy before starting a
new game or rematch. **Delete record** removes the journal and stops recording
that game without deleting the resume snapshot or score. Tutorials and the TV
bench do not write player records. Temporary play keeps records in memory.
Missing history, incompatible versions and interrupted writes prevent export
without preventing play. A game still in progress can be saved as such.

From the repository root with the matching root and web dependencies installed:

```sh
node web/test/verify-replay.ts game.json
node web/test/verify-replay.ts game.json --analytics > completed-game.json
```

The first command checks the versioned file against the installed engine,
including the exact dice order, legal UCI paths, forced passes, side changes,
final DFEN, revision and outcome. Bot moves are replayed without running a
new search. Verification checks consistency and cannot authenticate the author.
The second command requires a finished game and prints the
[Analytics GameIngest payload](https://github.com/fortemate/dicechess-analytics/blob/cace114db63a2f2e9bbcfcd900ff9baee34c79c8/docs/src/content/docs/ingestion.md)
for a future trusted writer. The [CLI](test/verify-replay.ts)
reads a local file and writes to the terminal without network requests.

The [replay tests](test/replay.test.ts) exercise engine verification and
rejection of inconsistent files. The [browser tests](test/recovery.browser.ts)
check the downloaded file, simulated share cancellation and retry, and deletion.
Native sharing on physical phones still needs verification in
[#587](https://github.com/fortemate/dicechess-tv/issues/587).

The file uses a random game UUID. The local save key and player identities
stay out of the export. Both rules use `mode: classic` (no doubling). Family
uses the `opening-pawn` preset and roll policy, including each side's first
pawn in the ordered dice. The envelope retains the seat configuration and
engine algorithm separately from Analytics player profiles. A playable roll
abandoned before any move is preserved as `unplayed_roll` outside the payload.
An actual forced pass stays in the turn list with empty moves. Automatic draws
by move or turn limit retain their exact reason in `final` and map to
`unknown` in Analytics. No endpoint, credentials or background upload are
part of the player.

### Optional playtest summary

Open **Playtest** on Home. Leave it off for tests and demonstrations.
Adults participating in a shared game should agree before selecting **Start
collecting**. Choose a source and report any help from another person, or
leave either answer unknown. You can update help for the current visit.
Use **Stop collecting** to withdraw. Closing the game, reloading or restoring
a retired page also ends consent. To resume measurement after a reload,
opt in again before selecting **Resume**.

Anyone with access to this browser profile can inspect stored visits.
**Inspect summary** shows the JSON that **Save summary JSON** downloads.
**Delete summaries** stops collection and removes all visits independently
of game records, scores and downloaded copies. Temporary play only changes
memory. A failed write or a summary over 512,000 JSON characters stops
collection and keeps the last saved summary available for review.

The [player implementation](src/playtest.ts) groups events by opt-in session.
Each visit gets a random ID, a client version, a manually selected source
and an assistance label. A shared game represents a pair. No account or
persistent person identifier is assigned. Summary IDs are separate from
replay IDs. A local save reference and revision stay out of the file.

- `opened` marks opt-in. Time before consent is unknown. A game must begin
  from the normal initial position during collection to qualify. A save
  advanced while collection was off cannot fill the gap later.
- `game_started` marks the first roll, including a forced pass.
  `first_move` requires a human action. Bot moves and automatic moves do
  not qualify. `forced_pass` records a roll without a legal move.
- `resumed` marks the first Home resume per game and visit.
  `rematch_started` links the new game to its predecessor on the result screen.
  A rematch enters the started count only after its own first roll.
- `game_finished` includes the terminal reason. A game without a result stays
  incomplete. Resigning before rolling can produce a finish outside the
  started and completed counts.

Events include a random ID and UTC time. Elapsed milliseconds count wall
time since the first roll, including breaks. A missing baseline or a clock
earlier than the start gives `null`. Unknown categories use `unknown`.
The [unit tests](test/playtest.test.ts) exercise eligibility and deduplication.
The [browser tests](test/recovery.browser.ts) exercise touch, offline export,
reload, withdrawal, deletion and simulated page restoration. Physical phone
checks remain in [#587](https://github.com/fortemate/dicechess-tv/issues/587).

### Coverage and SonarQube Cloud

Run these commands from the repository root with the pinned Node version.

```sh
npm ci
npm ci --prefix web
(cd web && npx playwright install chromium-headless-shell webkit)
npm run coverage:web
```

On Linux, use `install --with-deps` as CI does. To use an installed Chrome
instead of the headless shell, set `CHROME_CHANNEL=chrome`. The full
`npm run coverage` also requires `npm ci --prefix native`.

The scanner analyzes both browser targets under `web/src/`. It treats
`web/test/` as tests. Only the coverage command instruments the original
TS and TSX with Istanbul before Node and Vite transform them. It builds
temporary copies under `coverage/browser/`. Normal builds and the standalone
recovery command use the regular player and bench.

The runner starts every source except type declarations at zero, runs the
Node tests, then runs the recovery suite in Chromium and WebKit. It collects
page counters before reloads, navigation and tab teardown. A worker runs
in a separate global scope, so worker-only code stays at zero. Shared
core and Vega sources keep their own reports. The merged `coverage/web.lcov`
has one record per web source. Its line metric counts executable statements
by line and differs from the previous Node report that counted physical
lines. Sonar also measures branches and limits PR results to changed code.

For missing hits, check the per-engine summaries and the player and bench
entry points in the coverage log. Missing browser data or a failed suite
stops the job before the scan. For import errors, check the repository-relative
`SF:` paths and Sonar scanner warnings. Only trusted CI runs have a scan token.

## TV test bench

A way to hand the game to a tester without an emulator. The bench draws the
screens in [`native/src/`](../native/src/) with
[react-native-web](https://necolas.github.io/react-native-web/), on a 16:9 stage
of the television's own 960 x 540 dp, scaled to fit the browser window. The
keyboard plays the remote.

It exists for two questions:

- **How the board's marks read**, including to color-blind people: each mark can
  be switched on its own, and the whole screen can be viewed through a
  color-vision simulation.
- **How the remote's navigation feels**: the same input path as the television,
  from arrow keys, with a count of the presses spent.

It is not the product and not a second client. Nothing here changes the game;
the bench swaps only the platform underneath it. What it shows is evidence from
a browser, not from the Vega Virtual Device or a Fire TV Stick: colors on a
monitor, a keyboard's repeat rate and the browser's media stack all differ from
the television's.

### Running the bench

```bash
npm ci           # at the root: the engine, which src/core/ imports
cd web
npm ci
npm run dev      # http://localhost:5173/
npm run build    # into dist/, a static site
npm test         # the address format of the variants
```

`dist/` is self-contained and uses relative paths, so it can be served from any
directory of any static host.

The project site's deployment builds it and publishes it with the site, at
<https://dicechess-tv.fortemate.com/bench/>, on every push to `main` that
touches the bench or what it draws
([`deploy-site.yaml`](../.github/workflows/deploy-site.yaml)). Like the site's
tester pages it is unlisted: nothing links to it, and it asks search engines
not to index it.

### Bench keys

| Key                 | Remote                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| Arrow keys          | D-pad                                                                                             |
| Enter or Space      | OK                                                                                                |
| Escape or Backspace | Back                                                                                              |
| M                   | Menu (verified in tests; not device evidence)                                                     |
| B                   | toggle live game / side-by-side step view (verified in `test/marks.test.ts`; not device evidence) |
| C                   | next vision filter (verified in `test/marks.test.ts`; not device evidence)                        |
| V                   | next preset (verified in `test/marks.test.ts`; not device evidence)                               |

Back where the television would close the app shows that it would, and the next
key launches it again from its saved game. **New session** forgets the saved
game and settings; the browser keeps them otherwise, like the television. A
browser with nothing saved opens as a fresh install does, on Thinkle's offer of
the tutorial (#244).

### Variants in the address

Every choice is in the page's address, and only what differs from the television
is written, so the bare address is the game as it ships. **Tester link** copies
the current marks with the controls hidden (`ui=0`), for handing one exact
variant to someone.

| Parameter  | Mark                                      | Options (first is the television's)                                             |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------------------- |
| `movable`  | a piece that can move now                 | `fill`, `fill-corners`, `corners`, `outline`, `pedestal`, `badge`, `none`       |
| `selected` | the picked-up piece                       | `tint-frame`, `raised`, `warm-frame`, `warm-pedestal`, `frame`, `solid`, `lift` |
| `dest`     | where it can go                           | `dot`, `dot-ringed`, `dot-large`, `diamond`, `fill`, `corners`, `outline`       |
| `target`   | the destination under the cursor          | `cursor-only`, `bullseye`, `fill`, `ghost`                                      |
| `cursor`   | the remote's cursor                       | `frame`, `two-tone-bold`, `fill-two-tone`, `brackets`, `thick`, `two-tone`      |
| `last`     | both squares of the last action           | `tint`, `outline`, `none`                                                       |
| `palette`  | the colors of all of them                 | `tv`, `okabe-ito`, `high-contrast`                                              |
| `cvd`      | color-vision simulation                   | `none`, `protanopia`, `deuteranopia`, `tritanopia`, `achromatopsia`             |
| `view`     | live game or side-by-side step comparison | `game`, `compare`                                                               |
| `ui`       | `0` hides the bench's controls            |                                                                                 |

`fill`, `fill-corners` and `corners` are variants A, B and C of the
color-vision check on the project site (#105, #108). With every mark at its
first option and the `tv` palette, the board is drawn by
`native/src/Square.tsx` itself, which also honors the in-game `Highlights`
setting (`Standard`, `Enhanced`, `Color-blind` and `High contrast`, #404); any
other bench URL override is drawn by [`src/Square.tsx`](src/Square.tsx) in the
same layers. In `compare` view, the
stage draws Step 1 (choosing a piece) and Step 2 (choosing a destination, empty
and capture squares of both colors) side by side, and the arrow keys move the
cursor on both boards at once (#401; verified in [`test/marks.test.ts`](test/marks.test.ts), browser bench rather than device evidence).

The simulation uses the severity-1 matrices of Machado, Oliveira and Fernandes
(2009) for the three dichromacies, and luminance alone for achromatopsia. It
shows where colors collapse into each other; it does not replace testers with
those deficiencies.

### How the bench is put together

- [`vite.config.ts`](vite.config.ts) aliases every `@amazon-devices/*` package to a
  stand-in in [`src/shims/`](src/shims/), and swaps one import:
  `native/src/Board.tsx` draws its squares with `src/Square.tsx` here.
- `react-native` is react-native-web, except that the window is always 960 x 540,
  the size Vega reports.
- The effects come from the audio sprite in `native/sprite/`, played on HTML audio
  elements. The music is left out: the app finds no catalog and leaves the
  Music row out of Settings.
- React is pinned to the version `native/` uses, so both draw with the same
  React. The engine is not a dependency here: `src/core/` imports it from the
  root install, so the bench always plays the engine the game is checked with.

The bench serves the vendored cues as files anyone can download. The JDSherbert
license forbids redistributing the raw files; the owner has the author's
written permission for the bench.
