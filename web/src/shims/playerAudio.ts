// One audio graph per mounted player. Nothing opens until a trusted gesture.
// Keep the long soundtrack streaming. Decode only the current short cues.
import type { Music } from '../../../native/src/music';
import type { MusicRole } from '../../../native/src/screen';
import {
  CUE_DELAY_MS,
  LINE_TAIL_MS,
  speechTiming,
  type Sounds,
} from '../../../native/src/sound';
import { CUE_FILES } from '../../../native/src/cueFiles';
import { VOICE_FILES } from '../../../native/src/voiceFiles';
import catalogue from '../../../native/music/music.json';

const urls = import.meta.glob<string>(
  [
    '../../../native/sounds/kenney-{casino-audio,interface-sounds,music-jingles}/*.mp3',
    '../../../native/voices/elevenlabs-dicechess-*/*.mp3',
    '../../../native/music/pepka-prygni-dicechess/*.mp3',
  ],
  { eager: true, query: '?url&no-inline', import: 'default' },
);

type Channel = 'voice' | 'board' | 'dice' | 'result';
type Clip = {
  abort: AbortController;
  started: boolean;
  timer?: number;
  source?: AudioScheduledSourceNode;
  gain?: GainNode;
};

export function createPlayerAudio(initialMute: boolean) {
  let context: AudioContext | undefined;
  let resuming: Promise<void> | undefined;
  let suspensionRequested = false;
  let muted = initialMute,
    suspended = false,
    disposed = false;
  let effects = true,
    voices = true,
    enabled = true;
  let soundVolume = 1,
    voiceVolume = 1,
    musicVolume = 1;
  let role: MusicRole | null = null;
  let song: HTMLAudioElement | undefined;
  let bed: GainNode | undefined;
  let loaded: MusicRole | null = null;

  let delay: number | undefined;
  const clips = new Map<Channel, Clip>();
  const blocked = () => disposed || muted || suspended || document.hidden;

  function levels() {
    if (bed && loaded && context) {
      const db = catalogue.tracks[loaded].gainDb;
      const gain =
        musicVolume * 10 ** (db / 20) * (clips.has('voice') ? 0.35 : 1);
      bed.gain.setTargetAtTime(gain, context.currentTime, 0.06);
    }
    for (const [key, clip] of clips) {
      if (clip.gain)
        clip.gain.gain.value = key === 'voice' ? voiceVolume : soundVolume;
    }
  }

  function syncMusic() {
    if (!context || blocked() || !enabled || !role || delay !== undefined) {
      song?.pause();
      return;
    }
    try {
      if (!song) {
        const element = new Audio();
        element.loop = true;
        const gain = context.createGain();
        context
          .createMediaElementSource(element)
          .connect(gain)
          .connect(context.destination);
        song = element;
        bed = gain;
      }
      if (loaded !== role) {
        song.pause();
        song.src = urls['../../../native/music/' + catalogue.tracks[role].file];
        loaded = role;
        levels();
      }
      if (!song.paused) return;
      // play() changes paused synchronously. A rejected or interrupted
      // request leaves the element available for the next real gesture.
      void song.play().catch(() => {});
    } catch {
      /* Media support is optional. */
    }
  }

  function stop(key: Channel) {
    const clip = clips.get(key);
    if (!clip) return;
    clips.delete(key);
    clip.abort.abort();
    window.clearTimeout(clip.timer);
    if (clip.source) {
      clip.source.onended = null;
      try {
        clip.source.stop();
      } catch {
        /* A source may still be waiting to start. */
      }
      clip.source.disconnect();
    }
    clip.gain?.disconnect();
    if (key === 'voice') levels();
  }

  // A short percussive tone replaces the TV-only tabletop recordings.
  function knock(ctx: AudioContext, capture: boolean) {
    const tone = ctx.createOscillator();
    tone.frequency.setValueAtTime(capture ? 330 : 520, ctx.currentTime);
    tone.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 0.07);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.26, ctx.currentTime);
    envelope.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    tone.connect(envelope);
    return { tone, envelope };
  }

  function play(key: Channel, file: string, wait = 0, ended?: () => void) {
    stop(key);
    const ctx = context;
    if (!ctx || blocked()) return;
    const clip: Clip = { abort: new AbortController(), started: false };
    clips.set(key, clip);
    const current = () => clips.get(key) === clip;
    const finish = () => {
      if (!current()) return;
      stop(key);
      ended?.();
    };
    const start = async () => {
      if (!current()) return;
      try {
        clip.timer = window.setTimeout(
          () => {
            if (current()) stop(key);
          },
          key === 'voice' ? 3000 : 1000,
        );
        const gain = ctx.createGain();
        clip.gain = gain;
        gain.connect(ctx.destination);
        if (key === 'board') {
          const { tone, envelope } = knock(ctx, file === 'piece_capture');
          envelope.connect(gain);
          clip.source = tone;
        } else {
          const url = urls['../../../native/' + file];
          if (!url) throw new Error('Unavailable cue');
          const response = await fetch(url, { signal: clip.abort.signal });
          if (!response.ok) throw new Error('Unavailable cue');
          const buffer = await ctx.decodeAudioData(
            await response.arrayBuffer(),
          );
          if (!current()) return;
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(gain);
          clip.source = source;
        }
        // WebKit can decode the opening line before the first resume resolves.
        // Wait within this clip's deadline, never across a mute or suspension.
        if (ctx.state !== 'running') await resuming;
        if (!current()) return;
        if (blocked() || ctx.state !== 'running') {
          stop(key);
          return;
        }
        window.clearTimeout(clip.timer);
        levels();
        clip.source.onended = () => {
          if (key === 'voice')
            clip.timer = window.setTimeout(finish, LINE_TAIL_MS);
          else finish();
        };
        clip.source.start();
        clip.started = true;
        if (key === 'board') clip.source.stop(ctx.currentTime + 0.1);
      } catch {
        if (current()) stop(key);
      }
    };
    if (wait) clip.timer = window.setTimeout(start, wait);
    else void start();
  }

  function silence() {
    for (const key of clips.keys()) stop(key);
    song?.pause();
    if (context && !disposed) {
      suspensionRequested = true;
      void context.suspend().catch(() => {});
    }
  }
  function resume() {
    if (!context || blocked()) return;
    // A rapid focus can arrive before suspend() has updated state.
    if (suspensionRequested || context.state !== 'running') {
      suspensionRequested = false;
      resuming = context.resume().catch(() => {});
    }
    syncMusic();
  }
  function unlock() {
    if (blocked()) return;
    try {
      context ??= new AudioContext();
      resume();
    } catch {
      /* Captions and the game remain available without audio. */
    }
  }
  function setSuspended(value: boolean) {
    if (value === suspended) return;
    suspended = value;
    if (value) silence();
    else resume();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(delay);
    silence();
    song?.removeAttribute('src');
    song?.load();
    if (context) void context.close().catch(() => {});
  }
  const sounds: Sounds = {
    play(cues) {
      // A committed step supersedes queued effects, even on a silent move.
      // Speech follows its own timeline. Let audible effects finish.
      for (const [key, clip] of clips) {
        if (key !== 'voice' && !clip.started) stop(key);
      }
      if (!effects) return;
      for (const cue of cues) {
        if (
          cue === 'castle' ||
          cue === 'piece_move' ||
          cue === 'piece_capture'
        ) {
          play('board', cue);
          continue;
        }
        const files = CUE_FILES[cue];
        const channel =
          cue === 'dice_roll' || cue === 'turn_handoff' ? 'dice' : 'result';
        play(
          channel,
          'sounds/' + files[Math.floor(Math.random() * files.length)],
          CUE_DELAY_MS[cue],
        );
      }
    },
    say(line, ended) {
      const clip = VOICE_FILES[line.id];
      if (!voices || !clip) {
        stop('voice');
        return;
      }
      play('voice', 'voices/' + clip.file, speechTiming(line)?.delayMs, ended);
    },
    stopLine: () => stop('voice'),
    setMuted(value) {
      effects = !value;
      if (value) {
        stop('dice');
        stop('board');
        stop('result');
      }
    },
    setVoices(on) {
      voices = on;
      if (!on) stop('voice');
    },
    setSoundVolume(value) {
      soundVolume = value;
      levels();
    },
    setVoiceVolume(value) {
      voiceVolume = value;
      levels();
    },
    setSuspended,
    dispose,
  };
  const music: Music = {
    setRole(next, pauseMs = 0) {
      window.clearTimeout(delay);
      role = next;
      delay = pauseMs
        ? window.setTimeout(() => {
            delay = undefined;
            syncMusic();
          }, pauseMs)
        : undefined;
      syncMusic();
    },
    setVolume(value) {
      musicVolume = value;
      levels();
    },
    setEnabled(on) {
      enabled = on;
      syncMusic();
    },
    setDucked() {}, // The voice channel above owns ducking.
    setCatalogue() {}, // The approved catalog is compiled into this adapter.
    setSuspended,
    dispose,
  };
  return {
    sounds,
    music,
    dispose,
    unlock,
    setMute(value: boolean) {
      muted = value;
      if (value) silence();
    },
  };
}
