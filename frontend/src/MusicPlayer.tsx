// MusicPlayer.tsx
// Item 5: quiet looping background music with a mute the player can actually
// find. Two things make this behave rather than annoy:
//
//  1. Browsers block autoplay with sound until the user interacts with the
//     page. So we don't fight it — we attempt to play, and if we're blocked we
//     wait for the first click/keypress and start then.
//  2. The preference persists in localStorage, so muting once stays muted, and
//     we default to a low volume rather than blasting anyone.

import { useEffect, useRef, useState } from "react";
import { subscribeAudioDuck } from "./audioBus";

const STORAGE_KEY = "megalomania_music_muted";
const VOLUME_KEY = "megalomania_music_volume";
const DEFAULT_VOLUME = 0.18; // deliberately quiet

// localStorage is NOT guaranteed to work. In Safari private browsing (and with
// some privacy extensions / enterprise policies) `setItem` throws
// QuotaExceededError. An unguarded write inside a React effect takes the whole
// app down with it — verified: this white-screened the entire dashboard for any
// private-browsing user. A music preference must never be able to do that, so
// every access is wrapped and failure just means "don't remember the setting".
function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* preference simply won't persist this session */
  }
}

export function MusicPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState<boolean>(() => safeGet(STORAGE_KEY) === "true");
  const [volume, setVolume] = useState<number>(() => {
    const v = Number(safeGet(VOLUME_KEY));
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : DEFAULT_VOLUME;
  });
  const [showSlider, setShowSlider] = useState(false);
  // H5 Games Ads policy: no game sound may play while an ad is on screen.
  const [ducked, setDucked] = useState(false);

  useEffect(() => subscribeAudioDuck(setDucked), []);

  // Create the audio element once.
  useEffect(() => {
    const a = new Audio("/megalomania-theme.mp3");
    a.loop = true;
    a.volume = muted ? 0 : volume;
    audioRef.current = a;

    let cleanupGesture: (() => void) | undefined;

    const tryPlay = () => {
      if (safeGet(STORAGE_KEY) === "true") return;
      a.play().catch(() => {
        // Autoplay blocked — start on the first real user gesture instead.
        const onGesture = () => {
          if (safeGet(STORAGE_KEY) !== "true") a.play().catch(() => {});
          window.removeEventListener("pointerdown", onGesture);
          window.removeEventListener("keydown", onGesture);
        };
        window.addEventListener("pointerdown", onGesture);
        window.addEventListener("keydown", onGesture);
        cleanupGesture = () => {
          window.removeEventListener("pointerdown", onGesture);
          window.removeEventListener("keydown", onGesture);
        };
      });
    };
    tryPlay();

    return () => {
      cleanupGesture?.();
      a.pause();
      a.src = "";
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reflect mute/volume/duck changes onto the element and persist the user's
  // own preference (ducking is transient and must never be persisted).
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const silent = muted || ducked;
    a.volume = silent ? 0 : volume;
    safeSet(STORAGE_KEY, String(muted));
    safeSet(VOLUME_KEY, String(volume));
    if (silent) {
      a.pause();
    } else if (a.paused) {
      a.play().catch(() => {});
    }
  }, [muted, volume, ducked]);

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2"
      onMouseEnter={() => setShowSlider(true)}
      onMouseLeave={() => setShowSlider(false)}
    >
      {showSlider && !muted && (
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => setVolume(Number(e.target.value) / 100)}
          aria-label="Music volume"
          className="w-24 accent-[var(--accent-primary)] bg-transparent"
        />
      )}
      <button
        onClick={() => setMuted((m) => !m)}
        aria-label={muted ? "Unmute music" : "Mute music"}
        title={muted ? "Unmute music" : "Mute music"}
        className="w-10 h-10 rounded-full bg-[var(--bg-panel)]/90 border border-white/10 backdrop-blur flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] shadow-lg shadow-black/30"
      >
        {muted ? <MutedIcon /> : <SoundIcon />}
      </button>
    </div>
  );
}

function SoundIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function MutedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  );
}
