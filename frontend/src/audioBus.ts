// audioBus.ts
// Google's H5 Games Ads policy requires that NO game sound plays while an ad is
// visible. Megalomania has looping background music, so the ad flow must be able
// to duck it and restore it afterwards — without the ad code reaching into the
// music player's React state.
//
// This is a two-line pub/sub: MusicPlayer subscribes, the ad flow publishes.

type Listener = (ducked: boolean) => void;

const listeners = new Set<Listener>();
let ducked = false;

export function subscribeAudioDuck(fn: Listener): () => void {
  listeners.add(fn);
  fn(ducked);
  return () => listeners.delete(fn);
}

/** Silence game audio (an ad is on screen). */
export function duckAudio() {
  ducked = true;
  listeners.forEach((l) => l(true));
}

/** Restore game audio (the ad has finished or was dismissed). */
export function unduckAudio() {
  ducked = false;
  listeners.forEach((l) => l(false));
}

export function isDucked() {
  return ducked;
}
