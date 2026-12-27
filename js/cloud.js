import { SUPABASE_ANON_KEY, SUPABASE_URL } from './cloudConfig.js';

const SESSION_KEY = 'pdr_cloud_session_v1';
const DEBOUNCE_MS = 1200;

let session = loadSession();
let syncStatus = {
  state: navigator.onLine ? 'idle' : 'offline',
  lastSyncedAt: null,
  error: null
};
let pushTimer = null;
let pendingPushGetter = null;
let inflightSync = null;
const statusListeners = new Set();

function baseUrl() {
  return String(SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function anonKey() {
  return String(SUPABASE_ANON_KEY || '').trim();
}

export function isCloudConfigured() {
  return Boolean(baseUrl() && anonKey());
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.access_token || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSession(next) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function getCloudSession() {
  return session;
}

export function getSyncStatus() {
  return { ...syncStatus };
}

function setSyncStatus(patch) {
  syncStatus = { ...syncStatus, ...patch };
  for (const fn of statusListeners) {
    try {
      fn(getSyncStatus());
    } catch {
      // ignore listener errors
    }
  }
}

export function onSyncStatusChange(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

function translateAuthError(rawMsg) {
  const msg = String(rawMsg || '').toLowerCase();
  if (msg.includes('invalid login credentials')) return 'Невірний email або пароль.';
  if (msg.includes('email not confirmed')) return 'Підтвердіть email перед входом (перевірте пошту).';
  if (msg.includes('user already registered') || msg.includes('already exists')) {
    return 'Користувач із таким email уже зареєстрований.';
  }
  if (msg.includes('password should be at least')) return 'Пароль має містити щонайменше 6 символів.';
  if (msg.includes('unable to validate email') || msg.includes('invalid format') || msg.includes('valid email')) {
    return 'Введіть коректну адресу email.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Забагато спроб. Зачекайте трохи і спробуйте ще раз.';
  }
  if (msg.includes('failed to fetch') || msg.includes('network')) {
    return 'Немає з’єднання з інтернетом.';
  }
  return rawMsg || 'Сталася помилка. Спробуйте ще раз.';
}

async function apiFetch(path, { method = 'GET', body = null, token = null, headers = {} } = {}) {
  const url = `${baseUrl()}${path}`;
  const reqHeaders = {
    apikey: anonKey(),
    Authorization: `Bearer ${token || anonKey()}`,
    ...headers
  };
  if (body !== null && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    method,
    headers: reqHeaders,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { ok: res.ok, status: res.status, data };
}

function normalizeSessionPayload(data) {
  if (!data?.access_token || !data?.user?.id) return null;
  const expiresAt =
    typeof data.expires_at === 'number'
      ? data.expires_at
      : Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600);
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    expires_at: expiresAt,
    user: {
      id: data.user.id,
      email: data.user.email || ''
    }
  };
}

async function ensureFreshToken() {
  if (!session) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - 90 > nowSec) {
    return session.access_token;
  }
  if (!session.refresh_token) return session.access_token;

  const { ok, status, data } = await apiFetch('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: { refresh_token: session.refresh_token }
  });
  if (ok) {
    const refreshed = normalizeSessionPayload(data);
    if (refreshed) {
      saveSession(refreshed);
      return refreshed.access_token;
    }
  } else if (status === 400 || status === 401) {
    saveSession(null);
    setSyncStatus({ state: 'idle', error: null });
    return null;
  }
  return session.access_token;
}

export async function signUp(email, password) {
  if (!isCloudConfigured()) {
    return { ok: false, error: 'Хмарна синхронізація ще не налаштована (js/cloudConfig.js).' };
  }
  try {
    const { ok, data } = await apiFetch('/auth/v1/signup', {
      method: 'POST',
      body: { email: String(email).trim(), password: String(password) }
    });
    if (!ok) {
      const msg = data?.msg || data?.error_description || data?.message || '';
      return { ok: false, error: translateAuthError(msg) };
    }
    const normalized = normalizeSessionPayload(data);
    if (normalized) {
      saveSession(normalized);
      return { ok: true, needsConfirmation: false, session: normalized };
    }
    // Supabase may return user object without session when email confirmation is enabled
    return {
      ok: true,
      needsConfirmation: true,
      message: 'Акаунт створено! Перевірте вашу пошту для підтвердження email, а потім увійдіть.'
    };
  } catch (err) {
    return { ok: false, error: translateAuthError(err?.message) };
  }
}

export async function signIn(email, password) {
  if (!isCloudConfigured()) {
    return { ok: false, error: 'Хмарна синхронізація ще не налаштована (js/cloudConfig.js).' };
  }
  try {
    const { ok, data } = await apiFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: String(email).trim(), password: String(password) }
    });
    if (!ok) {
      const msg = data?.msg || data?.error_description || data?.message || '';
      return { ok: false, error: translateAuthError(msg) };
    }
    const normalized = normalizeSessionPayload(data);
    if (!normalized) {
      return { ok: false, error: 'Не вдалося отримати сесію авторизації.' };
    }
    saveSession(normalized);
    return { ok: true, session: normalized };
  } catch (err) {
    return { ok: false, error: translateAuthError(err?.message) };
  }
}

export async function signOut() {
  clearTimeout(pushTimer);
  pendingPushGetter = null;
  const oldToken = session?.access_token;
  saveSession(null);
  setSyncStatus({ state: 'idle', lastSyncedAt: null, error: null });

  if (isCloudConfigured() && oldToken) {
    try {
      await apiFetch('/auth/v1/logout', { method: 'POST', token: oldToken });
    } catch {
      // ignore offline logout failures
    }
  }
}

async function upsertRemoteState(token, userId, statePayload) {
  const { ok, status, data } = await apiFetch('/rest/v1/user_progress?on_conflict=user_id', {
    method: 'POST',
    token,
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: {
      user_id: userId,
      state: statePayload,
      updated_at: new Date().toISOString()
    }
  });
  if (!ok) {
    const msg = data?.message || data?.error || `HTTP ${status}`;
    throw new Error(msg);
  }
}

export async function syncNow(getLocalState, applyMergedState, mergeStatesFn) {
  if (!isCloudConfigured() || !session) return { ok: false, skipped: true };
  if (!navigator.onLine) {
    setSyncStatus({ state: 'offline', error: null });
    return { ok: false, offline: true };
  }
  if (inflightSync) return inflightSync;

  inflightSync = (async () => {
    setSyncStatus({ state: 'syncing', error: null });
    try {
      const token = await ensureFreshToken();
      if (!token || !session) {
        return { ok: false, error: 'Сесія закінчилася. Увійдіть ще раз.' };
      }

      const userId = session.user.id;
      const pullRes = await apiFetch(
        `/rest/v1/user_progress?user_id=eq.${encodeURIComponent(userId)}&select=state,updated_at`,
        { method: 'GET', token }
      );
      if (!pullRes.ok) {
        const msg = pullRes.data?.message || `HTTP ${pullRes.status}`;
        throw new Error(msg);
      }

      const localState = getLocalState();
      const row = Array.isArray(pullRes.data) ? pullRes.data[0] : null;
      const remoteState = row?.state && typeof row.state === 'object' ? row.state : null;

      const merged = remoteState ? mergeStatesFn(localState, remoteState) : localState;
      if (remoteState && typeof applyMergedState === 'function') {
        applyMergedState(merged);
      }

      // Push merged progress (without device-specific UI prefs overwriting other devices; prefs are kept local on merge)
      await upsertRemoteState(token, userId, merged);

      setSyncStatus({ state: 'synced', lastSyncedAt: Date.now(), error: null });
      return { ok: true, merged, hadRemote: Boolean(remoteState) };
    } catch (err) {
      const isOffline = !navigator.onLine || /failed to fetch|network/i.test(String(err?.message));
      setSyncStatus({
        state: isOffline ? 'offline' : 'error',
        error: isOffline ? null : String(err?.message || 'Помилка синхронізації')
      });
      return { ok: false, offline: isOffline, error: String(err?.message || '') };
    } finally {
      inflightSync = null;
    }
  })();

  return inflightSync;
}

export function scheduleCloudPush(getLocalState) {
  if (!isCloudConfigured() || !session) return;
  pendingPushGetter = getLocalState;
  clearTimeout(pushTimer);

  if (!navigator.onLine) {
    setSyncStatus({ state: 'offline', error: null });
    return;
  }

  pushTimer = setTimeout(async () => {
    const getter = pendingPushGetter;
    pendingPushGetter = null;
    if (!getter || !session) return;
    if (!navigator.onLine) {
      pendingPushGetter = getter;
      setSyncStatus({ state: 'offline', error: null });
      return;
    }

    setSyncStatus({ state: 'syncing', error: null });
    try {
      const token = await ensureFreshToken();
      if (!token || !session) return;
      await upsertRemoteState(token, session.user.id, getter());
      setSyncStatus({ state: 'synced', lastSyncedAt: Date.now(), error: null });
    } catch (err) {
      const isOffline = !navigator.onLine || /failed to fetch|network/i.test(String(err?.message));
      if (isOffline) pendingPushGetter = getter;
      setSyncStatus({
        state: isOffline ? 'offline' : 'error',
        error: isOffline ? null : String(err?.message || 'Помилка синхронізації')
      });
    }
  }, DEBOUNCE_MS);
}

export async function pushResetState(freshState) {
  if (!isCloudConfigured() || !session || !navigator.onLine) return { ok: false };
  clearTimeout(pushTimer);
  pendingPushGetter = null;
  setSyncStatus({ state: 'syncing', error: null });
  try {
    const token = await ensureFreshToken();
    if (!token || !session) return { ok: false };
    await upsertRemoteState(token, session.user.id, freshState);
    setSyncStatus({ state: 'synced', lastSyncedAt: Date.now(), error: null });
    return { ok: true };
  } catch (err) {
    setSyncStatus({ state: 'error', error: String(err?.message || 'Помилка синхронізації') });
    return { ok: false };
  }
}

window.addEventListener('online', () => {
  if (session && pendingPushGetter) {
    scheduleCloudPush(pendingPushGetter);
  }
});

window.addEventListener('offline', () => {
  if (session) {
    setSyncStatus({ state: 'offline', error: null });
  }
});
