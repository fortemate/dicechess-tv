// @amazon-devices/react-native-w3cmedia in the browser: the AudioPlayer that
// native/src/sound.ts drives, on an HTMLAudioElement. Its API is already the
// W3C media element's, so this only maps the device path of a vendored file to
// the URL the bench serves it at.
//
// Nothing heard here says how the television sounds: the browser's media stack
// is not Vega's.
export const AudioContentType = {
  CONTENT_TYPE_MUSIC: 2,
  CONTENT_TYPE_SONIFICATION: 4,
} as const;
export const AudioUsageType = { USAGE_GAME: 6 } as const;

// Only the bench entry imports the effects. Vite would emit the files
// even if a player never constructed an AudioPlayer.
let effects: Record<string, string> = {};

export function registerEffects(urls: Record<string, string>): void {
  effects = urls;
}

export class AudioPlayer {
  private readonly element = new Audio();
  private path = '';

  // Kept as the device's player keeps them; the browser has no use for them.
  constructor(
    readonly contentType?: number,
    readonly usage?: number,
  ) {
    this.element.preload = 'auto';
  }

  initialize(): Promise<void> {
    return Promise.resolve();
  }

  // Lets the file go, as the device's player lets its decoder go.
  deinitialize(): Promise<void> {
    this.element.pause();
    this.element.removeAttribute('src');
    this.element.load();
    return Promise.resolve();
  }

  get src(): string {
    return this.path;
  }

  set src(path: string) {
    this.path = path;
    this.element.src = effects[path] ?? path;
  }

  get currentTime(): number {
    return this.element.currentTime;
  }

  get duration(): number {
    return this.element.duration;
  }

  set currentTime(seconds: number) {
    this.element.currentTime = seconds;
  }

  get volume(): number {
    return this.element.volume;
  }

  set volume(gain: number) {
    this.element.volume = Math.max(0, Math.min(1, gain));
  }

  play(): Promise<void> {
    return this.element.play();
  }

  pause(): void {
    this.element.pause();
  }

  addEventListener(event: string, listener: () => void): void {
    this.element.addEventListener(event, listener);
  }

  removeEventListener(event: string, listener: () => void): void {
    this.element.removeEventListener(event, listener);
  }
}
