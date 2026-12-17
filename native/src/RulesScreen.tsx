// The rules guide: topics on the left, the chosen one on the right.
//
// One level of navigation, because a remote makes every extra level expensive.
// Up and down move between topics and the text changes as they do, so nothing
// has to be opened and closed. Back leaves.
//
// The shape follows what the Chess Hero beta does well — a reference split into
// short named topics rather than one long page. The content does not: theirs
// describes their game, and this is checked against our engine in
// test/rules.test.ts.
import React from 'react';
import type { InputHost } from './directInput';
import { View, Text, useWindowDimensions } from 'react-native';
import { RULES } from '../../src/core/rules';
import { sentences } from '../../src/core/announcements';
import type { BoardKey } from '../../src/core/boardInput';
import { useRemoteInput } from './useRemoteInput';
import { THEME } from './theme';
import { Option } from './Option';
import { safeInsets } from './layout';
import { announce, useScreenReader } from './announcer';

export type RulesScreenProps = {
  Input?: InputHost;
  onExit: () => void;
  onState?: (report: string) => void;
};

/** State of the rules guide navigation. */
export type RulesState = { index: number; exit: boolean };

/** Initial state opening on the first topic without exit requested. */
export const INITIAL_RULES_STATE: RulesState = { index: 0, exit: false };

/**
 * Pure reducer for the rules guide remote navigation.
 *
 * Up and down cycle through the rules topics. OK (select) keeps the selected
 * topic open without leaving (#237). Back and menu request screen exit.
 */
export const rulesReducer = (
  state: RulesState,
  key: BoardKey | number,
): RulesState => {
  if (state.exit) return state;
  if (typeof key === 'number')
    return RULES[key] ? { ...state, index: key } : state;
  if (key === 'back' || key === 'menu') return { ...state, exit: true };
  if (key === 'left' || key === 'right' || key === 'select') return state;
  const step = key === 'up' ? -1 : 1;
  return {
    ...state,
    index: (state.index + step + RULES.length) % RULES.length,
  };
};

export const RulesScreen = ({ Input, onExit, onState }: RulesScreenProps) => {
  const { width, height } = useWindowDimensions();
  const [state, onKey] = React.useReducer(rulesReducer, INITIAL_RULES_STATE);
  // OK held down, shown on the focused topic (#51).
  const [pressed, setPressed] = React.useState(false);

  useRemoteInput(onKey as (key: BoardKey) => void, {
    onBack: () => {
      (onKey as (key: BoardKey) => void)('back');
      return true;
    },
    onPress: setPressed,
  });

  React.useEffect(() => {
    if (state.exit) onExit();
  }, [state.exit, onExit]);

  const current = RULES[state.index];

  React.useEffect(() => {
    onState?.(`rules ${state.index + 1}/${RULES.length} | topic ${current.id}`);
  }, [onState, state.index, current.id]);

  // A screen reader is told the topic focus moves to and what it says, the
  // guide's name first as it opens (#257). Moving on cuts it short.
  const reader = useScreenReader();
  const told = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!reader) {
      told.current = null;
      return;
    }
    if (told.current === state.index) return;
    const opening = told.current === null;
    told.current = state.index;
    announce({
      text: sentences([
        ...(opening ? ['Rules reference'] : []),
        `${current.title}, ${state.index + 1} of ${RULES.length}`,
        ...current.lines,
      ]),
      interrupt: true,
    });
  }, [reader, state.index, current]);

  const content = (
    <View
      style={{
        flex: 1,
        flexDirection: 'row',
        backgroundColor: THEME.background,
        paddingHorizontal: safeInsets(width, height).x,
        paddingVertical: 40,
      }}
    >
      <View style={{ width: '38%', paddingRight: 32 }}>
        <Text
          style={{
            color: '#8dc9b6',
            fontSize: 20,
            letterSpacing: 2,
            marginBottom: 14,
          }}
        >
          RULES REFERENCE
        </Text>
        {RULES.map((entry, i) => (
          <Option
            key={entry.id}
            index={i}
            label={entry.title}
            focused={i === state.index}
            pressed={pressed}
            fontSize={24}
          />
        ))}
      </View>

      <View style={{ flex: 1, maxHeight: height - 80 }}>
        <Text style={{ color: '#f0f4f8', fontSize: 36, marginBottom: 18 }}>
          {current.title}
        </Text>
        {current.lines.map((line) => (
          <Text
            key={line}
            style={{ color: '#d7dce5', fontSize: 24, marginBottom: 12 }}
          >
            {line}
          </Text>
        ))}
        <Text style={{ color: '#98a9ba', fontSize: 20, marginTop: 20 }}>
          Up/Down: another topic · Back: return
        </Text>
      </View>
    </View>
  );
  return Input ? (
    <Input page="rules" back={() => onExit()} option={onKey}>
      {content}
    </Input>
  ) : (
    content
  );
};
