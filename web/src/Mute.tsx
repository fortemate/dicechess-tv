import React from 'react';
export const Master = React.createContext<{
  muted: boolean;
  toggle: (event: React.MouseEvent) => void;
} | null>(null);
export function Mute() {
  const master = React.useContext(Master);
  if (!master) return null;
  return (
    <button
      className="mute"
      aria-label="Mute all audio"
      aria-pressed={master.muted}
      onClick={master.toggle}
    >
      {master.muted ? 'Unmute' : 'Mute'}
    </button>
  );
}
