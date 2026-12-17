import React from 'react';
import type { Square } from '../../src/core/board';

// The host binds the rendered choice itself. On TV there are no extra
// handlers, wrappers or focusable views.
export type DirectActions = {
  back: () => void;
  menu?: () => void;
  primary?: { label: string; run: () => void };
  square?: (square: Square) => void;
  option?: (index: number) => void;
  adjust?: (step: 'left' | 'right') => void;
};
// A browser can arrange the same board and controls independently of TV insets.
export type InputLayout = {
  page?: 'rules' | 'about' | 'opponent' | 'lesson' | 'menu';
  board?: { node: React.ReactElement; side: number };
  lessonDice?: React.ReactNode;
  match?: {
    game: import('../../src/core/game').Game;
    host: import('./hostSetting').HostChoice;
    caption?: string;
    headline: string;
    prompt: string;
    selection: string | null;
    dice: React.ReactNode;
    spent: number;
    note?: string;
  };
};
export type InputHost = React.ComponentType<
  React.PropsWithChildren<DirectActions & InputLayout>
>;
export const Targets = React.createContext<{
  square?: (square: Square) => object;
  option?: (index: number, focused: boolean) => object;
  primary?: object;
}>({});
