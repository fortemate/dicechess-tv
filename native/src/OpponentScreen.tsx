// The choice of local opponent (#115): one card each, side by side, walked with
// the arrows. A card shows the opponent's face, name and level, and one line on
// how it plays. It shows no record against the opponent: the results are kept,
// but a count by side cannot tell who was holding the remote, and the people
// who play on one TV change from one evening to the next.
//
// Like the menus, the screen only draws what the reducer in screen.ts says:
// the focused card, whether OK is held on it, and what OK will do.
import React from 'react';
import { Targets } from './directInput';
import { View, Text, useWindowDimensions } from 'react-native';
import { OPPONENTS } from '../../src/core/opponents';
import type { Opponent } from '../../src/core/opponents';
import { PORTRAIT_OF, Portrait } from './Portrait';
import { THEME } from './theme';
import { safeInsets } from './layout';
import type { PlayAs } from './playAsSetting';

const LEVELS = ['Easy', 'Medium', 'Hard'] as const;

// What OK on a card does, as the hint says it (#345): it plays in the color
// Settings names, or, set to Ask, opens the choice of color.
const OK_DOES: Readonly<Record<PlayAs, string>> = {
  ask: 'choose a color',
  random: 'play',
  w: 'play White',
  b: 'play Black',
};

export const opponentHint = (playAs: PlayAs): string =>
  `Arrows: choose · OK: ${OK_DOES[playAs]} · Back: return`;

export const OPPONENT_TITLE = 'Choose your opponent';

// A card as a screen reader names it (#257): what the card shows, in the order
// it shows it, the rings of the level left to the word beside them.
export const cardLabel = ({ name, level, style }: Opponent): string =>
  `${name}, ${level}. ${style.replace(/\.$/, '')}`;
const GAP = 24;

// The level as filled and empty rings, which read the same whatever the
// viewer's color vision; the word beside them says it outright.
const Pips = ({ level }: { level: Opponent['level'] }) => {
  const filled = LEVELS.indexOf(level) + 1;
  return (
    <View style={{ flexDirection: 'row', marginLeft: 10 }}>
      {LEVELS.map((name, i) => (
        <View
          key={name}
          testID={i < filled ? 'pip-filled' : 'pip-empty'}
          style={{
            width: 14,
            height: 14,
            borderRadius: 7,
            borderWidth: 2,
            borderColor: '#f0f4f8',
            backgroundColor: i < filled ? '#f0f4f8' : 'transparent',
            marginRight: 6,
          }}
        />
      ))}
    </View>
  );
};

const Card = ({
  index,
  opponent,
  width,
  focused,
  pressed,
}: {
  index: number;
  opponent: Opponent;
  width: number;
  focused: boolean;
  pressed: boolean;
}) => {
  const fill = pressed ? THEME.pressedFill : THEME.focusFill;
  return (
    <View
      testID="opponent"
      {...React.useContext(Targets).option?.(index, focused)}
      // No `accessible`: on Vega it makes a view focusable, and the remote's
      // focus is the reducer's (Option.tsx).
      role="button"
      aria-label={cardLabel(opponent)}
      style={{
        width,
        paddingVertical: 18,
        paddingHorizontal: 16,
        borderRadius: 16,
        borderWidth: 3,
        borderColor: focused ? THEME.cursor : '#2f4d66',
        backgroundColor: focused ? fill : 'transparent',
        alignItems: 'center',
        transform: [{ scale: focused && pressed ? 0.97 : 1 }],
      }}
    >
      <Portrait character={PORTRAIT_OF[opponent.mode]} kind="card" size={112} />
      <Text style={{ color: '#f0f4f8', fontSize: 32, marginTop: 10 }}>
        {opponent.name}
      </Text>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}
      >
        <Text style={{ color: '#f0f4f8', fontSize: 22 }}>{opponent.level}</Text>
        <Pips level={opponent.level} />
      </View>
      <Text
        style={{
          color: '#aab8c9',
          fontSize: 20,
          textAlign: 'center',
          marginTop: 10,
          minHeight: 78,
        }}
      >
        {opponent.style}
      </Text>
    </View>
  );
};

export const OpponentScreen = ({
  index,
  pressed,
  playAs = 'random',
}: {
  // The focused card.
  index: number;
  // OK is held on it.
  pressed: boolean;
  // The color Settings names, which says what OK does.
  playAs?: PlayAs;
}) => {
  const { width, height } = useWindowDimensions();
  const insets = safeInsets(width, height);
  const card = Math.floor(
    (width - 2 * insets.x - GAP * (OPPONENTS.length - 1)) / OPPONENTS.length,
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: THEME.background,
        paddingHorizontal: insets.x,
        paddingVertical: insets.y,
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#f0f4f8', fontSize: 38, marginBottom: 20 }}>
        {OPPONENT_TITLE}
      </Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {OPPONENTS.map((opponent, i) => (
          <Card
            key={opponent.mode}
            index={i}
            opponent={opponent}
            width={card}
            focused={i === index}
            pressed={pressed}
          />
        ))}
      </View>
      <Text style={{ color: '#aab8c9', fontSize: 20, marginTop: 20 }}>
        {opponentHint(playAs)}
      </Text>
    </View>
  );
};
