# Web Edition release candidate

**Decision pending.** This is a private test step before a first public pilot.
The proposed address is `https://dicechess-tv.fortemate.com/web/`.
Record owner approval of that exact address and candidate digest in
[#587](https://github.com/fortemate/dicechess-tv/issues/587) before publication.
The [site workflow](../.github/workflows/deploy-site.yaml) still ships the site
and bench only. The player has no production deployment step.

## Reproduce the candidate

Use a clean checkout with the Node version from [mise.toml](../mise.toml).
Run from the root. A native install and the Vega SDK are unnecessary.

```sh
npm ci
npm ci --prefix web
npm run candidate --prefix web
id=$(cat dist/web-candidate/current.txt)
(cd "dist/web-candidate/$id" && shasum -a 256 -c SHA256SUMS)
(cd web && ./node_modules/.bin/playwright install chromium-headless-shell firefox webkit)
BROWSER=chromium npm run smoke --prefix web
BROWSER=firefox npm run smoke --prefix web
BROWSER=webkit npm run smoke --prefix web
npm run preview:candidate --prefix web
```

On Linux install Playwright's system dependencies and start PulseAudio as
in [CI](../.github/workflows/ci.yaml). A silent virtual output can test playback
events. It cannot establish audible quality. Use `CHROME_CHANNEL=chrome` for
installed Chrome. The coverage job exercises instrumented builds separately.

The ID is the SHA-256 of the sorted SHA256SUMS file for **both** outputs.
Archive the entire ID directory with the source commit and run URL. Compare
the ID with the approved value before every handoff. A local checksum alone
does not authenticate a build. Smoke and preview recheck the inventory.
Use a clean checkout again if a build fails. Never substitute an older ID.

Preview binds to loopback on port 4174. Visit [/web/](http://127.0.0.1:4174/web/)
and [/bench/](http://127.0.0.1:4174/bench/). For a temporary device preview on
a trusted network, set PREVIEW_HOST to the test interface address and
PREVIEW_CERT and PREVIEW_KEY to files outside the checkout for a certificate
trusted on the devices. Restart preview and open its HTTPS address ending
in `/web/`. Stop the process after testing. Plain HTTP on a LAN may lose
persistent saves or sharing. Do not treat temporary play as a reload pass.

## Distribution inventory

- The [packager](test/candidate.ts) checks the production files. It expects
  a worker, entry script, stylesheet, two HTML pages, software licenses,
  11 PNGs and 459 MP3s. [Build tests](test/targets.test.ts) check the module
  graph. Vite emits dependency notices in `licenses.txt`. Retain the
  [code license](../LICENSE), the corresponding source commit and
  [notices](../THIRD_PARTY_NOTICES.md) with the release.
- The [icon](../native/icon/NOTICE.txt) and five pairs of
  [portraits](../native/portraits/NOTICE.txt) are for Fortemate clients.
  The [portrait lock](../native/portraits/portraits.lock.json) identifies the
  exact bytes. RhosGFX pieces and emoji are CC0. Castle and winter SVGs live
  in this repository and are embedded in the player styles.
- Treat every audio URL as a raw download. [Audio permissions](AUDIO.md)
  cover Kenney effects, Fortemate application voices and the four credited
  pepka-prygni tracks. The separate Web Edition grant for music is recorded
  there. Preserve MP3 metadata. The bench's JDSherbert permission does not
  extend to this player. Piece sounds use synthesis. If permission changes,
  block release, remove the affected imports and update the reviewed list.
  Retest with captions and muted or missing audio. Muting alone still ships files.
- Home links to [browser privacy and credits](player/public/privacy.html).
  Check saves, record deletion, playtest withdrawal and deliberate exports.
  Distinguish normal asset requests and hosting logs from sending game data.

## Candidate evidence

On December 18, 2026 the macOS and Linux builds produced the same ID,
`7583db5988abf025b925a3941bed3fe69f8d1a8d863bc599f68a013c9050eb4f`.
Evidence applies only to these bytes. Recheck after changes to either target.

| Environment                                      | Input and viewport                                          | Result                                                                                                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS 27.2.1, Chrome 159.0.8154.109              | Automated keyboard, pointer, simulated touch                | 12 smoke checks passed                                                                                                                                                                                                      |
| Linux, Playwright Noble container, Firefox 159.0 | Automated keyboard, pointer, simulated touch, virtual audio | 12 smoke checks passed                                                                                                                                                                                                      |
| macOS 27.2.1, Playwright WebKit 27.2             | Automated keyboard, pointer, simulated touch                | 12 smoke checks passed                                                                                                                                                                                                      |
| macOS 27.2.1, desktop Safari 27.2                | Keyboard and controls, existing window size unmeasured      | Family move, mute, reload, resume with one die spent after choosing Classic, resignation and Classic rematch passed. Exact dimensions, resize, audio output, reduced motion, worker and downloads unverified on this build. |

The [smoke suite](test/recovery.browser.ts) includes 1280 × 720 and 1366 × 768,
smaller simulated touch viewports, keyboard focus, a forced Classic pass,
handoff, reload during bot search, result, rematch, storage denial, both file
exports, sound after a gesture and reduced motion with blocked playback.
The bot check observes local GET requests and worker URLs on a fresh context
and another game after reload. Cache reuse depends on the server and browser.
Check network caching again on the release host. A fresh desktop Safari check
at both sizes remains open. Record all remaining gaps before sign-off.

## Physical device checks

Use the staged player over HTTPS. Leave Playtest off for device fixtures.
Record one row per device and rule in the issue. No hardware passes are
claimed by the automated suite. The bench never counts as a player check.

| Device        | Browser        | Family  | Classic |
| ------------- | -------------- | ------- | ------- |
| iPhone        | Safari         | Pending | Pending |
| Android phone | Chrome         | Pending | Pending |
| Tablet        | Record browser | Pending | Pending |

1. Start with a fresh profile and no keyboard. Check silence until a gesture,
   then speech, captions, music and mute. Follow the [audio script](AUDIO.md#physical-device-checks).
2. Play together. Select a piece, rotate, move it and rotate again. Check
   highlights, remaining dice and safe insets with browser bars open and
   collapsed. Try tablet split view where available.
3. Reload mid-turn. Change the next game's rule and resume. Verify the same
   rule, dice and position. Pass control and play the second side. Complete
   the game, inspect the result and save JSON before a rematch. Try canceling
   and retrying native sharing when offered. Check the rematch has a new record.
4. Play Black against a bot. Lock during search, unlock, switch apps and return.
   Check one legal reply, no duplicate move or overlapping audio. Reload and
   resume. Repeat with the other rule. Record any process eviction separately.

Copy this line for each run. Mark unsupported features and untested steps.

```text
Date | git SHA | candidate ID | device/model | OS | browser/version | CSS viewport portrait/landscape | input | rule | steps 1–4 | gaps or reproduction
```

## Owner publication and rollback

1. Confirm [#584](https://github.com/fortemate/dicechess-tv/issues/584),
   [#599](https://github.com/fortemate/dicechess-tv/issues/599) and
   [#600](https://github.com/fortemate/dicechess-tv/issues/600), all hardware
   results, rights, privacy and address approval. Hold if a required check fails.
2. The baseline [site deployment](https://github.com/fortemate/dicechess-tv/actions/runs/50176498398)
   was built from `4d261ea` without a public player. Immediately before launch,
   record the then-live deployment version privately and preserve its complete
   static output. Confirm that version is available for rollback. There is no
   earlier public player for the first release.
3. In a separate approved publication change, preserve the current site build
   and bench. Add only the verified candidate's `web/` directory as
   `site/dist/web/` after the site build. Keep the approved bytes pinned on
   subsequent site deploys. Never copy the receipt, development files or a
   second bench into the site. Stage and compare file hashes before the owner
   runs the site deployment. No Amazon release is involved.
4. On the approved URL check the trailing slash, fresh and cached reloads,
   worker MIME type and path, audio, saved game recovery, both downloads,
   privacy and licenses. Check the site root, store links and `/bench/`.
   Inspect the network for unexpected requests before inviting players.
5. On a broken launch, lost save, unexpected transmission or rights concern,
   pause invitations and restore the recorded previous full deployment.
   Revert the publication change before another main deployment. Verify the
   root, store links and bench again. The first rollback should remove the
   player path. Preserve browser storage and check resume on a corrected build.
   Record the failure, restored version and smoke results privately.
