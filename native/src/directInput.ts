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
export type InputHost = React.ComponentType<
  React.PropsWithChildren<DirectActions>
>;
export const Targets = React.createContext<{
  square?: (square: Square) => object;
  option?: (index: number) => object;
  primary?: object;
}>({});
