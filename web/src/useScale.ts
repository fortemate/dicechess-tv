import React from 'react';
import { TV_HEIGHT, TV_WIDTH } from './shims/react-native';

// Fit the existing TV screens without remounting the app on resize.
export const useScale = (host: React.RefObject<HTMLElement | null>) => {
  const [scale, setScale] = React.useState(1);
  React.useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const fit = () =>
      setScale(
        Math.min(
          element.clientWidth / TV_WIDTH,
          element.clientHeight / TV_HEIGHT,
        ),
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [host]);
  return scale;
};
