# Dice Chess 1.1.0 release candidate

Build 60 follows the GitHub release `v1.0.5+59`. Check the highest Amazon submission and Live App Testing build before uploading. If 60 has already been used, choose a higher build number. Update the release notes heading, both release document filenames and their links, and the build commands before rebuilding and repeating validation.

## Upgrade check

The owner verified Classic and Family on a physical Fire TV Stick 4K Select with the [#588](https://github.com/fortemate/dicechess-tv/pull/588) test build numbered 1.0.5 (59). That build already writes schema 5. Updating it tests installation over a developer package. The [schema migration tests](../test/game.test.ts) cover older saves.

On the candidate, check the saved preference and any available game before starting a new one. Check both players' opening rolls, change the rule during a game and resume it. Verify the next rematch uses the new choice. Try Back during a bot turn, return from Home and listen for overlapping speech. Record which steps were observed on hardware.

## Final packaging

After merge, follow the [release procedure](../CONTRIBUTING.md#releases) on the merged commit. Rebuild all three targets in a clean directory, verify the package identities, assets, notices and checksums, and validate the final ARMv7 upgrade. Store-signed upgrades require separate verification.

Before publishing, check that the [GitHub notes](release-notes-1.1.0-build60.md) and tag match the version and build number in every package. If the store still serves 1.0.4 (58), the update also includes the [additional English voice recordings](release-notes-1.0.5-build59.md).

## Suggested Appstore text

The [game rules tests](../native/test/firstTurnPawn.test.tsx) cover the opening rolls, both opponent modes and changing the preference mid-game. Copy only the paragraph below into the store listing.

> Choose Family or Classic in Settings. Family gives each side a pawn die on its first turn. Classic rolls all three dice at random. Play with a friend or against the computer. Changing the rules leaves your current game intact.
