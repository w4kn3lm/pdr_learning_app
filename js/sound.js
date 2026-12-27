import { getState } from './store.js';

let audioCtx = null;
let needsRecovery = false;

function getAudioContextClass() {
  return window.AudioContext || window.webkitAudioContext || null;
}

function recreateContext() {
  const Ctx = getAudioContextClass();
  if (!Ctx) return null;
  if (audioCtx) {
    try {
      audioCtx.close().catch(() => {});
    } catch {
      // ignore close errors on stale iOS contexts
    }
  }
  audioCtx = new Ctx();
  needsRecovery = false;
  return audioCtx;
}

function ensureContext() {
  if (!getState().prefs.sound) return null;
  const Ctx = getAudioContextClass();
  if (!Ctx) return null;

  if (!audioCtx || audioCtx.state === 'closed' || audioCtx.state === 'interrupted') {
    return recreateContext();
  }
  return audioCtx;
}

function recoverOnGesture() {
  if (!getState().prefs.sound) return;
  if (!audioCtx) return;

  if (audioCtx.state === 'closed' || audioCtx.state === 'interrupted') {
    const ctx = recreateContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return;
  }

  if (audioCtx.state !== 'running' || needsRecovery) {
    const target = audioCtx;
    needsRecovery = false;
    try {
      target.resume().catch(() => {
        // Fallback: recreate context synchronously on failure
        const fresh = recreateContext();
        fresh?.resume().catch(() => {});
      });
    } catch {
      const fresh = recreateContext();
      fresh?.resume().catch(() => {});
    }
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    needsRecovery = true;
  } else {
    needsRecovery = true;
    // Try best-effort resume immediately; next gesture guarantees full recovery on iOS
    if (audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
      audioCtx.resume().catch(() => {});
    }
  }
});

window.addEventListener('pageshow', () => {
  needsRecovery = true;
  if (audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
    audioCtx.resume().catch(() => {});
  }
});

window.addEventListener('pointerdown', recoverOnGesture, { capture: true, passive: true });
window.addEventListener('touchstart', recoverOnGesture, { capture: true, passive: true });

function scheduleTone(ctx, freq, duration, { type = 'sine', gain = 0.08, delay = 0 } = {}) {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function playTone(freq, duration, opts = {}) {
  const ctx = ensureContext();
  if (!ctx) return;

  if (ctx.state === 'running' && !needsRecovery) {
    try {
      scheduleTone(ctx, freq, duration, opts);
      return;
    } catch {
      // fall through to recovery
    }
  }

  needsRecovery = false;
  ctx
    .resume()
    .then(() => {
      if (ctx.state === 'running') {
        scheduleTone(ctx, freq, duration, opts);
      } else {
        const fresh = recreateContext();
        fresh?.resume().then(() => scheduleTone(fresh, freq, duration, opts)).catch(() => {});
      }
    })
    .catch(() => {
      const fresh = recreateContext();
      fresh?.resume().then(() => scheduleTone(fresh, freq, duration, opts)).catch(() => {});
    });
}

export const sound = {
  tap() {
    playTone(540, 0.045, { type: 'sine', gain: 0.035 });
  },
  correct() {
    playTone(523.25, 0.12, { type: 'triangle', gain: 0.08, delay: 0 });
    playTone(659.25, 0.18, { type: 'triangle', gain: 0.09, delay: 0.075 });
  },
  wrong() {
    playTone(220, 0.14, { type: 'sawtooth', gain: 0.045, delay: 0 });
    playTone(175, 0.2, { type: 'sawtooth', gain: 0.045, delay: 0.1 });
  },
  complete() {
    playTone(523.25, 0.12, { type: 'triangle', gain: 0.08, delay: 0 });
    playTone(659.25, 0.12, { type: 'triangle', gain: 0.08, delay: 0.09 });
    playTone(783.99, 0.14, { type: 'triangle', gain: 0.08, delay: 0.18 });
    playTone(1046.5, 0.28, { type: 'triangle', gain: 0.09, delay: 0.27 });
  }
};
