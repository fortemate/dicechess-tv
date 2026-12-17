# Web Edition audio

## Distribution scope

The player is for publication by Fortemate as part of Dice Chess. The source
license does not grant rights to republish the recordings. A fork needs its
own clearance or replacements. Do not publish the output as an audio library.

| Player content                                            | Files | Permission and evidence                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dice throws, handoff, promotion, no move and game results |     9 | Kenney [Casino Audio](../native/sounds/kenney-casino-audio/LICENSE.txt), [Interface Sounds](../native/sounds/kenney-interface-sounds/LICENSE.txt) and [Music Jingles](../native/sounds/kenney-music-jingles/LICENSE.txt) are CC0. The [sound lock](../native/sounds/sounds.lock.json) identifies each file.                                                                                                       |
| Moves, captures and castling                              |     0 | Web Audio synthesizes a short impact. No JDSherbert files or TV sprite ship with the player. The [bench permission](README.md) applies to the diagnostic build.                                                                                                                                                                                                                                                   |
| Bots, hosts and tutorial speech                           |   446 | The [nine ElevenLabs packs](../native/voices/voices.json) include the bots, Rolly, Prowla and Thinkle, their expansions and Thinkle's lessons. Each pack's LICENSE.txt allows Fortemate to distribute recordings in its Dice Chess applications on any platform. See the [bot notice](../native/voices/elevenlabs-dicechess-bots/LICENSE.txt).                                                                    |
| Menu, calm, tense and critical music                      |     4 | Music by pepka-prygni – [author's channel](https://www.youtube.com/@genreexplorer-h5o). The [original notice](../native/music/pepka-prygni-dicechess/LICENSE.txt) covers Fire TV. On December 17, 2026, Fortemate's owner confirmed separate author permission for all four [catalog tracks](../native/music/music.json) in Web Edition. Preserve the original MP3s including Suno metadata and the About credit. |

Run **npm test --prefix web** before distributing a player build. The
[output check](test/targets.test.ts) hashes the actual Vite assets and compares
the complete list against the three approved Kenney packs, nine voice packs
and four music roles. Review new files and permissions before changing it.

## Playback and recovery

The [browser recovery suite](test/recovery.browser.ts) exercises the built
player in headless Chrome and Playwright WebKit. It simulates blur and focus,
hidden tabs, pagehide and pageshow, denied playback, missing clips and late
audio decodes. It also checks that a move cancels a pending dice sound while
a sound already playing can finish. Real calls, screen locks and device
audio output require the [physical checks below](#physical-device-checks).

A trusted click, tap or game key unlocks one audio context. The soundtrack
uses one streaming element and loops the full track for the current role.
Short effects and speech load on demand. New speech replaces the old line
and lowers the music. Captions, moves and bot timing work without a decoder
or permission to play. A later gesture can retry blocked playback.

Mute affects every channel and preserves individual Settings levels. The
choice uses the same storage lifetime as the game, including temporary play.
The board and dice follow the browser's reduced motion preference.

Blur or hidden visibility pauses the shared activity and music, cancels
short clips and invalidates pending decodes. Returning to the same visible,
focused page keeps the live session. A pending bot result must still match
the game, revision and position. A pagehide tears down the graph and releases
the writer lock. A persisted pageshow reacquires the lock and restores the
snapshot, including an in-memory copy for temporary play. A full reload can
restore only persistent storage. Choose Resume to continue a saved match.

## Physical device checks

Run on iOS Safari and Android Chrome over HTTPS. Record OS, browser, device,
build, observations and any deviations in [#587](https://github.com/fortemate/dicechess-tv/issues/587).
Headless tests are separate from physical device evidence.

1. Open a fresh player with system audio available. Wait on Home. Expect
   silence and no audio downloads. Tap Learn once. Check Thinkle's voice,
   the matching caption and quieter music under speech. Roll once and move.
2. Lock the phone during a line, then unlock and return. Switch apps twice,
   including during a notification or call. Listen for silence while away
   and one soundtrack on return. Check for overlapping or stale speech.
3. Play Black against a bot. Switch away during its first search, then return.
   Check one completed bot turn and no extra roll. Select a piece, rotate,
   spend one die and repeat. Compare side, selection, position and dice.
4. Tap Mute, reload and resume. Expect silence with captions and the same
   position. Unmute and adjust Sounds, Voices and Music separately. Try
   blocked playback and reduced motion. Check that moves remain possible.
5. Navigate away and back. If the page was restored, check Resume and the
   saved roll. Finish or resign and choose Rematch. Check a fresh board,
   one soundtrack and no late move or speech from the previous game.
