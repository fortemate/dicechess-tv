# Dice Chess 1.1.0, build 60

## Changes since 1.0.5 (build 59)

- Choose **Family** or **Classic** in **Settings → Game rules** with Left, Right or OK. The choice applies to new games and rematches, both with a friend and against the computer.
- **Family** is the default when you have no saved preference. White and Black each get a pawn on the first die of their first turn. The other two dice are random. From turn three onward, all three dice are random.
- **Classic** keeps all three dice random on every turn.
- Resume a game with its original rules even after changing Settings. Games saved before the rules option use Classic. The [tutorial tests](../test/tutorial.test.ts) verify that each lesson keeps its scripted roll.

See [the rules change](https://github.com/fortemate/dicechess-tv/pull/588), [remote and rematch tests](../native/test/firstTurnPawn.test.tsx) and [save migration tests](../test/game.test.ts).

## Packages

| File                               | Target                                    |
| ---------------------------------- | ----------------------------------------- |
| `dicechess-tv-native_armv7.vpkg`   | Physical Fire TV Stick running Vega OS    |
| `dicechess-tv-native_aarch64.vpkg` | Vega Virtual Device on Apple silicon      |
| `dicechess-tv-native_x86_64.vpkg`  | Vega Virtual Device on Linux or Intel Mac |

Verify downloads against `SHA256SUMS.txt`.

### Upgrades and saved games

On October 21, 2026, a physical Fire TV Stick [refused a developer-signed update over an Amazon-signed installation](../CONTRIBUTING.md#releases). If prompted to uninstall, keep the store installation to preserve local games, results and settings.

Builds from before [#588](https://github.com/fortemate/dicechess-tv/pull/588) cannot read new games saved in schema 5. Two builds carry the same 1.0.5 (59) version label. In a Node.js compatibility check, the [published 1.0.5 decoder](https://github.com/fortemate/dicechess-tv/blob/68275413eb7fe2cd4a05bd2cc6e38bcbc3a9adf7/src/core/game.ts#L441) rejected both Classic and Family saves from 1.1.0. The [#588 developer build decoder](https://github.com/fortemate/dicechess-tv/blob/1cb23c2a3cfd986f6cd0c6f8cac27d7b269c22f7/src/core/game.ts#L458) read both.
