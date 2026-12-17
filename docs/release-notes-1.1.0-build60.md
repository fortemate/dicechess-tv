# Dice Chess 1.1.0, build 60

## Changes since 1.0.5 (build 59)

- Choose **Family** or **Classic** in **Settings → Game rules** with Left, Right or OK. The choice applies to new games and rematches, both with a friend and against the computer.
- **Family** is the default when you have no saved preference. White and Black each get a pawn on the first die of their first turn. The other two dice are random. From turn three onward, all three dice are random.
- **Classic** keeps all three dice random on every turn.
- Resume a game with its original rules even after changing Settings. Games saved before the rules option use Classic. Tutorial rolls stay fixed.

See [the rules change](https://github.com/fortemate/dicechess-tv/pull/588), [remote and rematch tests](../native/test/firstTurnPawn.test.tsx) and [save migration tests](../test/game.test.ts).

## Packages

| File                               | Target                                    |
| ---------------------------------- | ----------------------------------------- |
| `dicechess-tv-native_armv7.vpkg`   | Physical Fire TV Stick running Vega OS    |
| `dicechess-tv-native_aarch64.vpkg` | Vega Virtual Device on Apple silicon      |
| `dicechess-tv-native_x86_64.vpkg`  | Vega Virtual Device on Linux or Intel Mac |

Verify downloads against `SHA256SUMS.txt`. A developer package can have a different signature from an Amazon Appstore installation. Uninstalling erases local games, results and settings. Keep your store installation if you need that data. Older builds cannot read games saved in the new format.
