const STORAGE_KEY = 'pdr_state_v1';

// Leitner review intervals in days for boxes 0..4
const BOX_INTERVAL_DAYS = [0, 1, 3, 7, 14];
const DAY_MS = 24 * 60 * 60 * 1000;

function defaultState() {
  return {
    version: 1,
    xp: 0,
    streak: {
      count: 0,
      lastActiveDate: null
    },
    completedLessons: {},
    srs: {},
    prefs: {
      theme: 'auto',
      sound: true,
      freeSectionAccess: false
    }
  };
}

export function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateStr(d);
}

let state = loadFromStorage();
let onChangeCallback = null;

export function setOnStateChange(cb) {
  onChangeCallback = typeof cb === 'function' ? cb : null;
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return sanitizeState(parsed);
  } catch {
    return defaultState();
  }
}

function sanitizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: 1,
    xp: Number.isFinite(raw.xp) && raw.xp >= 0 ? Math.floor(raw.xp) : 0,
    streak: {
      count: Number.isFinite(raw.streak?.count) && raw.streak.count >= 0 ? Math.floor(raw.streak.count) : 0,
      lastActiveDate: typeof raw.streak?.lastActiveDate === 'string' ? raw.streak.lastActiveDate : null
    },
    completedLessons: raw.completedLessons && typeof raw.completedLessons === 'object' ? raw.completedLessons : {},
    srs: raw.srs && typeof raw.srs === 'object' ? raw.srs : {},
    prefs: {
      theme: ['auto', 'light', 'dark'].includes(raw.prefs?.theme) ? raw.prefs.theme : 'auto',
      sound: typeof raw.prefs?.sound === 'boolean' ? raw.prefs.sound : true,
      freeSectionAccess: Boolean(raw.prefs?.freeSectionAccess)
    }
  };
}

function save({ notify = true } = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Failed to save state:', err);
  }
  if (notify && onChangeCallback) {
    try {
      onChangeCallback(state);
    } catch {
      // ignore listener errors
    }
  }
}

export function mergeStates(localRaw, remoteRaw) {
  const local = sanitizeState(localRaw);
  const remote = sanitizeState(remoteRaw);

  const completedLessons = {};
  const allLessonKeys = new Set([
    ...Object.keys(local.completedLessons),
    ...Object.keys(remote.completedLessons)
  ]);
  for (const key of allLessonKeys) {
    const a = local.completedLessons[key];
    const b = remote.completedLessons[key];
    if (a && !b) completedLessons[key] = a;
    else if (!a && b) completedLessons[key] = b;
    else if (a && b) {
      completedLessons[key] = {
        completedAt: Math.max(a.completedAt || 0, b.completedAt || 0),
        bestAccuracy: Math.max(a.bestAccuracy || 0, b.bestAccuracy || 0),
        attempts: Math.max(a.attempts || 0, b.attempts || 0)
      };
    }
  }

  const srs = {};
  const allQIds = new Set([...Object.keys(local.srs), ...Object.keys(remote.srs)]);
  for (const qid of allQIds) {
    const a = local.srs[qid];
    const b = remote.srs[qid];
    if (a && !b) srs[qid] = a;
    else if (!a && b) srs[qid] = b;
    else if (a && b) {
      const aTime = a.lastSeenAt || 0;
      const bTime = b.lastSeenAt || 0;
      if (bTime > aTime) {
        srs[qid] = b;
      } else if (aTime > bTime) {
        srs[qid] = a;
      } else {
        const aTotal = (a.correctCount || 0) + (a.wrongCount || 0);
        const bTotal = (b.correctCount || 0) + (b.wrongCount || 0);
        srs[qid] = bTotal > aTotal ? b : a;
      }
    }
  }

  const aDate = local.streak.lastActiveDate || '';
  const bDate = remote.streak.lastActiveDate || '';
  let streak;
  if (aDate === bDate) {
    streak = {
      count: Math.max(local.streak.count || 0, remote.streak.count || 0),
      lastActiveDate: local.streak.lastActiveDate
    };
  } else if (bDate > aDate) {
    streak = { ...remote.streak };
  } else {
    streak = { ...local.streak };
  }

  return {
    version: 1,
    xp: Math.max(local.xp, remote.xp),
    streak,
    completedLessons,
    srs,
    // Keep device-local UI preferences (theme, sound, freeSectionAccess)
    prefs: { ...local.prefs }
  };
}

export function applyMergedState(merged) {
  state = sanitizeState(merged);
  save({ notify: false });
}

export function getState() {
  return state;
}

export function getEffectiveStreak() {
  const { count, lastActiveDate } = state.streak;
  if (!lastActiveDate || count <= 0) return 0;
  const today = getLocalDateStr();
  const yesterday = getYesterdayStr();
  if (lastActiveDate === today || lastActiveDate === yesterday) {
    return count;
  }
  return 0;
}

export function recordAnswer(questionId, isCorrect) {
  const now = Date.now();
  const prev = state.srs[questionId] || {
    box: 0,
    nextReviewAt: 0,
    correctCount: 0,
    wrongCount: 0,
    lastSeenAt: 0
  };

  let nextBox;
  if (isCorrect) {
    nextBox = Math.min(BOX_INTERVAL_DAYS.length - 1, prev.box + 1);
  } else {
    nextBox = 0;
  }

  const intervalDays = BOX_INTERVAL_DAYS[nextBox];
  state.srs[questionId] = {
    box: nextBox,
    nextReviewAt: now + intervalDays * DAY_MS,
    correctCount: prev.correctCount + (isCorrect ? 1 : 0),
    wrongCount: prev.wrongCount + (isCorrect ? 0 : 1),
    lastSeenAt: now
  };
  save();
}

export function completeLesson(lessonKey, { xpEarned, accuracy }) {
  const prev = state.completedLessons[lessonKey];
  const wasFirstTime = !prev;

  state.completedLessons[lessonKey] = {
    completedAt: Date.now(),
    bestAccuracy: prev ? Math.max(prev.bestAccuracy || 0, accuracy) : accuracy,
    attempts: (prev?.attempts || 0) + 1
  };

  state.xp += Math.max(0, Math.round(xpEarned));

  // Update daily streak
  const today = getLocalDateStr();
  const yesterday = getYesterdayStr();
  const streakUpdatedToday = state.streak.lastActiveDate !== today;
  if (streakUpdatedToday) {
    if (state.streak.lastActiveDate === yesterday) {
      state.streak.count += 1;
    } else {
      state.streak.count = 1;
    }
    state.streak.lastActiveDate = today;
  }

  save();
  return { wasFirstTime, streak: state.streak.count, totalXp: state.xp, streakUpdatedToday };
}

export function recordReviewSession({ xpEarned }) {
  state.xp += Math.max(0, Math.round(xpEarned));

  const today = getLocalDateStr();
  const yesterday = getYesterdayStr();
  const streakUpdatedToday = state.streak.lastActiveDate !== today;
  if (streakUpdatedToday) {
    if (state.streak.lastActiveDate === yesterday) {
      state.streak.count += 1;
    } else {
      state.streak.count = 1;
    }
    state.streak.lastActiveDate = today;
  }

  save();
  return { streak: state.streak.count, totalXp: state.xp, streakUpdatedToday };
}

export function setPref(key, value) {
  state.prefs[key] = value;
  if (key === 'theme') {
    applyTheme(value);
  }
  save();
}

export function applyTheme(theme = state.prefs.theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') {
    root.setAttribute('data-theme', theme);
  } else {
    root.removeAttribute('data-theme');
  }
}

export function exportStateFile() {
  const payload = JSON.stringify(state, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pdr-progress-${getLocalDateStr()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importStateFromText(jsonText) {
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || !('completedLessons' in parsed || 'srs' in parsed || 'xp' in parsed)) {
      return { ok: false, error: 'Файл не схожий на резервну копію прогресу ПДР.' };
    }
    state = sanitizeState(parsed);
    applyTheme(state.prefs.theme);
    save();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Некоректний JSON-файл.' };
  }
}

export function resetProgress() {
  const savedPrefs = { ...state.prefs };
  state = defaultState();
  state.prefs = savedPrefs;
  save();
}
