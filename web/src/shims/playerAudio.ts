// Keep the screens' existing caption timing. No devices, downloads or
// network requests are needed while the browser player is silent.
import { lateMusic, lateSounds } from '../../../native/src/lateAudio';
import type {
  createMusic as music,
  loadCatalogue as catalogue,
} from '../../../native/src/music';
import type { createSounds as sounds } from '../../../native/src/sound';

export const createMusic: typeof music = lateMusic;
export const createSounds: typeof sounds = lateSounds;
export const loadCatalogue: typeof catalogue = async () => null;
