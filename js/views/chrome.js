import { esc } from '../richText.js';
import { getCloudSession, getSyncStatus } from '../cloud.js';

const ICONS = {
  flame: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.7 2.2c.3 2.5-.9 4.5-2.2 6.1-1.4 1.7-2.5 3.1-2.5 5.3a4 4 0 0 0 8 0c0-1.6-.7-3-1.6-4.2 2.9 1.2 4.6 3.7 4.6 6.6a7 7 0 1 1-14 0c0-3.3 1.7-5.9 3.6-8.1 1.6-1.8 3.2-3.4 4.1-5.7Z"/></svg>`,
  spark: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"/></svg>`,
  soundOn: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>`,
  soundOff: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
  settings: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z"/></svg>`,
  tabTests: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  tabPdr: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
  tabVisuals: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10.29 3.86-8.48 14.7A2 2 0 0 0 3.53 21h16.94a2 2 0 0 0 1.72-2.44L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/></svg>`
};

export function renderTopBarHtml(course, state, streak) {
  const cloudSession = getCloudSession();
  const syncState = cloudSession ? getSyncStatus().state : '';
  const cloudDotHtml = cloudSession
    ? `<span class="cloud-dot ${esc(syncState)}" id="top-cloud-dot" aria-hidden="true"></span>`
    : '';

  return `
    <header class="top-bar">
      <div class="container top-bar-inner">
        <div class="brand">
          <img class="brand-mark" src="assets/icons/icon.svg" alt="ПДР" width="32" height="32">
          <span class="brand-title"><span class="brand-full">${esc(course.title)}</span><span class="brand-short">ПДР 2026</span></span>
        </div>
        <div class="stats-strip">
          <div class="stat-pill streak" title="Серія днів підряд">
            ${ICONS.flame}
            <span>${streak}</span>
          </div>
          <div class="stat-pill xp" title="Досвід (XP)">
            ${ICONS.spark}
            <span>${state.xp} XP</span>
          </div>
          <button type="button" class="icon-btn" id="btn-quick-sound" aria-label="Звук" title="${state.prefs.sound ? 'Вимкнути звук' : 'Увімкнути звук'}">
            ${state.prefs.sound ? ICONS.soundOn : ICONS.soundOff}
          </button>
          <button type="button" class="icon-btn icon-btn-settings" id="btn-open-settings" aria-label="Налаштування" title="Налаштування">
            ${ICONS.settings}
            ${cloudDotHtml}
          </button>
        </div>
      </div>
    </header>
  `;
}

export function renderBottomNavHtml(activeTab) {
  const tabs = [
    { id: 'tests', label: 'Тести', icon: ICONS.tabTests },
    { id: 'pdr', label: 'ПДР', icon: ICONS.tabPdr },
    { id: 'visuals', label: 'Знаки', icon: ICONS.tabVisuals }
  ];

  return `
    <nav class="bottom-nav" aria-label="Розділи додатку">
      <div class="bottom-nav-inner">
        ${tabs
          .map(
            (t) => `
              <button
                type="button"
                class="bottom-nav-btn ${activeTab === t.id ? 'active' : ''}"
                data-nav-tab="${t.id}"
                aria-current="${activeTab === t.id ? 'page' : 'false'}"
              >
                <span class="bottom-nav-icon">${t.icon}</span>
                <span class="bottom-nav-label">${t.label}</span>
              </button>
            `
          )
          .join('')}
      </div>
    </nav>
  `;
}

export function bindChromeHandlers(root, handlers) {
  root.querySelector('#btn-quick-sound')?.addEventListener('click', () => {
    handlers.onToggleSound?.();
  });

  root.querySelector('#btn-open-settings')?.addEventListener('click', () => {
    handlers.onOpenSettings?.();
  });

  root.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-nav-tab');
      handlers.onSwitchTab?.(tab);
    });
  });
}
