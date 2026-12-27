import { getEffectiveStreak, getState } from '../store.js';
import {
  getCourseProgress,
  getLessonAccessMap,
  getModuleMastery,
  getSectionProgress,
  getStudiedSections
} from '../engine.js';
import { esc } from '../richText.js';
import { sound } from '../sound.js';
import { bindChromeHandlers, renderBottomNavHtml, renderTopBarHtml } from './chrome.js';

const viewState = {
  expandedSections: new Set(),
  initialized: false,
  searchQuery: '',
  filter: 'all' // 'all' | 'active' | 'done'
};

let pendingReturnTarget = null;

export function setPathReturnTarget(target) {
  pendingReturnTarget = target && typeof target === 'object' ? { ...target } : null;
}

const ICONS = {
  bolt: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"/></svg>`,
  shield: `<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>`,
  check: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  lock: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  chevronDown: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
  search: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  clear: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  layers: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`
};

function ensureDefaultExpanded(course, accessMap) {
  if (viewState.initialized) return;
  viewState.initialized = true;
  const activeLesson = course.allLessons.find((l) => accessMap.get(l.key) === 'active');
  if (activeLesson) {
    viewState.expandedSections.add(activeLesson.sectionId);
  } else if (course.sections.length > 0) {
    viewState.expandedSections.add(course.sections[0].id);
  }
}

function renderSectionInnerHtml(section, course, state, accessMap) {
  const modulesHtml = section.modules
    .map((mod) => {
      const mastery = getModuleMastery(mod, state);
      const lessons = course.allLessons.filter((l) => l.moduleId === mod.id);

      const stepsHtml = lessons
        .map((lesson, idx) => {
          const status = accessMap.get(lesson.key);
          const isLocked = status === 'locked';
          const isActive = status === 'active';
          const isDone = status === 'done';

          let icon = ICONS.lock;
          if (isDone) icon = ICONS.check;
          else if (isActive) icon = ICONS.bolt;

          const connector =
            idx > 0
              ? `<div class="trail-connector ${accessMap.get(lessons[idx - 1].key) === 'done' ? 'done' : ''}"></div>`
              : '';

          return `
            ${connector}
            <div class="trail-step">
              ${isActive ? `<span class="node-pill">Старт</span>` : ''}
              <button
                type="button"
                class="node-btn ${status}"
                data-lesson-key="${esc(lesson.key)}"
                ${isLocked ? 'disabled' : ''}
                aria-label="${esc(mod.title)} — ${esc(lesson.label)}"
              >
                ${icon}
              </button>
              <div class="node-caption ${isLocked ? 'locked' : ''}">
                Урок ${idx + 1}: ${esc(lesson.label)}
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <article class="module-block">
          <div class="module-header">
            <div>
              <h3 class="module-title">${esc(mod.title)}</h3>
              <p class="module-subtitle">${esc(mod.subtitle)}</p>
            </div>
            <div class="module-meta">
              <span class="mastery-badge ${mastery >= 80 ? 'high' : ''}">${mastery}%</span>
            </div>
          </div>
          <div class="lesson-trail">
            ${stepsHtml}
          </div>
        </article>
      `;
    })
    .join('');

  const examLesson = course.allLessons.find((l) => l.key === section.examLessonKey);
  let examCardHtml = '';
  if (examLesson) {
    const status = accessMap.get(examLesson.key) || 'locked';
    const isLocked = status === 'locked';
    const isDone = status === 'done';
    const completedMeta = state.completedLessons[examLesson.key];
    const bestScore = completedMeta?.bestAccuracy;

    let examIcon = ICONS.lock;
    if (isDone) examIcon = ICONS.check;
    else if (!isLocked) examIcon = ICONS.shield;

    examCardHtml = `
      <div class="section-exam-card ${status}">
        <div class="section-exam-info">
          <div class="section-exam-eyebrow">Фінал розділу</div>
          <h3 class="section-exam-title">Суцільний тест МВС</h3>
          <p class="section-exam-desc">
            Усі ${section.mvsCount} офіційних питань МВС із цього розділу за один прохід
            ${Number.isFinite(bestScore) ? ` · Найкраще: <strong>${bestScore}%</strong>` : ''}
          </p>
        </div>
        <button
          type="button"
          class="node-btn exam-node ${status}"
          data-lesson-key="${esc(examLesson.key)}"
          ${isLocked ? 'disabled' : ''}
          aria-label="${esc(section.code)} — Суцільний тест МВС"
        >
          ${examIcon}
        </button>
      </div>
    `;
  }

  return `${modulesHtml}${examCardHtml}`;
}

function renderSectionsListHtml(course, state, accessMap) {
  const q = viewState.searchQuery.trim().toLowerCase();
  const filter = viewState.filter;

  const filtered = course.sections.filter((section) => {
    const sp = getSectionProgress(course, section, state);
    const hasActive = course.allLessons.some(
      (l) => l.sectionId === section.id && accessMap.get(l.key) === 'active'
    );

    if (filter === 'active' && !hasActive) return false;
    if (filter === 'done' && !sp.isCompleted) return false;

    if (q) {
      const hay = `${section.code} ${section.title} ${section.description}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    return `<div class="empty-state-card">Жодного розділу не знайдено за поточним фільтром.</div>`;
  }

  return filtered
    .map((section) => {
      const sp = getSectionProgress(course, section, state);
      const isExpanded = Boolean(q) || viewState.expandedSections.has(section.id);
      const hasActive = course.allLessons.some(
        (l) => l.sectionId === section.id && accessMap.get(l.key) === 'active'
      );
      const firstLesson = course.allLessons.find((l) => l.sectionId === section.id);
      const isLocked = firstLesson ? accessMap.get(firstLesson.key) === 'locked' : true;

      let badgeHtml = `<span class="section-status-badge">${sp.completedCount}/${sp.totalCount}</span>`;
      if (sp.isCompleted) {
        badgeHtml = `<span class="section-status-badge done">✓ Пройдено</span>`;
      } else if (hasActive) {
        badgeHtml = `<span class="section-status-badge active">${sp.completedCount}/${sp.totalCount}</span>`;
      } else if (isLocked) {
        badgeHtml = `<span class="section-status-badge locked">🔒 ${sp.totalCount} етапів</span>`;
      }

      return `
        <section
          class="section-block ${isExpanded ? 'expanded' : ''} ${hasActive ? 'has-active' : ''}"
          style="--section-accent: ${esc(section.accent || '#16A34A')}"
        >
          <button
            type="button"
            class="section-banner section-accordion-btn"
            data-toggle-section="${esc(section.id)}"
            aria-expanded="${isExpanded}"
          >
            <div class="section-accordion-top">
              <div class="section-code">${esc(section.code)}</div>
              <div class="section-accordion-right">
                ${badgeHtml}
                <span class="section-accordion-chevron">${ICONS.chevronDown}</span>
              </div>
            </div>
            <h2 class="section-title">${esc(section.title)}</h2>
            <p class="section-desc">${esc(section.description)}</p>
            <div class="section-mini-progress">
              <div class="section-mini-fill" style="width: ${sp.percent}%"></div>
            </div>
          </button>
          ${isExpanded ? `<div class="section-accordion-body">${renderSectionInnerHtml(section, course, state, accessMap)}</div>` : ''}
        </section>
      `;
    })
    .join('');
}

export function renderPathView(root, course, handlers) {
  const state = getState();
  const streak = getEffectiveStreak();
  const accessMap = getLessonAccessMap(course, state);
  const progress = getCourseProgress(course, state);
  const studiedSections = getStudiedSections(course, state);
  const mistakeCount = Object.values(state.srs || {}).filter((r) => r.box === 0 && r.wrongCount > 0).length;
  const activeLesson = course.allLessons.find((l) => accessMap.get(l.key) === 'active');

  ensureDefaultExpanded(course, accessMap);

  const returnTarget = pendingReturnTarget;
  pendingReturnTarget = null;
  if (returnTarget?.sectionId) {
    viewState.expandedSections.add(returnTarget.sectionId);
  }

  const continueBtnHtml = activeLesson
    ? `
      <button type="button" class="btn btn-primary btn-block continue-cta-btn" id="btn-continue-next" data-lesson-key="${esc(activeLesson.key)}">
        Продовжити: ${esc(activeLesson.section.code)} · ${
          activeLesson.type === 'section_exam'
            ? 'Суцільний тест МВС'
            : activeLesson.label
        }
      </button>
    `
    : `<div class="course-all-done">Усі ${progress.totalCount} етапів курсу пройдено!</div>`;

  const canCheckKnowledge = studiedSections.length > 0 || Object.keys(state.srs || {}).length > 0;
  const reviewSub = canCheckKnowledge
    ? `Пройдено розділів: ${studiedSections.length} · Потребують повтору: ${mistakeCount}`
    : 'Завершіть хоча б один урок або дайте відповідь у тесті, щоб відкрити перевірку.';

  root.innerHTML = `
    ${renderTopBarHtml(course, state, streak)}

    <main class="path-main tab-main">
      <div class="container">
        <div class="course-summary-card">
          <div class="course-summary-top">
            <span class="course-summary-label">Прогрес курсу · ${progress.completedCount} з ${progress.totalCount} етапів</span>
            <span class="course-summary-pct">${progress.percent}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${progress.percent}%"></div>
          </div>
          ${continueBtnHtml}
        </div>

        <div class="review-hub-card">
          <div class="review-hub-head">
            <div class="review-hub-icon">${ICONS.layers}</div>
            <div>
              <h2 class="review-hub-title">Перевірка знань із пройдених розділів</h2>
              <p class="review-hub-desc">${esc(reviewSub)}</p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-block"
            id="btn-open-review-modal"
            ${canCheckKnowledge ? '' : 'disabled'}
          >
            Перевірити знання / Іспит МВС
          </button>
        </div>

        <div class="search-bar">
          <span class="search-icon">${ICONS.search}</span>
          <input
            type="search"
            id="path-section-search"
            placeholder="Пошук розділу ПДР (напр. обгін, 16, знаки)…"
            value="${esc(viewState.searchQuery)}"
            autocomplete="off"
          >
          <button type="button" class="search-clear" id="path-search-clear" aria-label="Очистити" ${viewState.searchQuery ? '' : 'hidden'}>${ICONS.clear}</button>
        </div>

        <div class="filter-chips" role="tablist" aria-label="Фільтр розділів">
          <button type="button" class="filter-chip ${viewState.filter === 'all' ? 'active' : ''}" data-path-filter="all">Усі (${course.sections.length})</button>
          <button type="button" class="filter-chip ${viewState.filter === 'active' ? 'active' : ''}" data-path-filter="active">Активні</button>
          <button type="button" class="filter-chip ${viewState.filter === 'done' ? 'active' : ''}" data-path-filter="done">Пройдені</button>
        </div>

        <div id="path-sections-list"></div>
      </div>
    </main>

    ${renderBottomNavHtml('tests')}
  `;

  bindChromeHandlers(root, handlers);

  const listEl = root.querySelector('#path-sections-list');
  const searchInput = root.querySelector('#path-section-search');
  const clearBtn = root.querySelector('#path-search-clear');

  function bindListEvents() {
    listEl?.querySelectorAll('[data-toggle-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-toggle-section');
        sound.tap();
        if (viewState.expandedSections.has(secId)) {
          viewState.expandedSections.delete(secId);
        } else {
          viewState.expandedSections.add(secId);
        }
        updateList();
      });
    });

    listEl?.querySelectorAll('[data-lesson-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-lesson-key');
        handlers.onStartLesson(key);
      });
    });
  }

  function updateList() {
    if (!listEl) return;
    listEl.innerHTML = renderSectionsListHtml(course, state, accessMap);
    bindListEvents();
  }

  root.querySelector('#btn-continue-next')?.addEventListener('click', () => {
    if (activeLesson) handlers.onStartLesson(activeLesson.key);
  });

  root.querySelector('#btn-open-review-modal')?.addEventListener('click', () => {
    sound.tap();
    handlers.onOpenReviewModal?.();
  });

  searchInput?.addEventListener('input', () => {
    viewState.searchQuery = searchInput.value;
    if (clearBtn) clearBtn.hidden = !viewState.searchQuery;
    updateList();
  });

  clearBtn?.addEventListener('click', () => {
    viewState.searchQuery = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    clearBtn.hidden = true;
    updateList();
  });

  root.querySelectorAll('[data-path-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.tap();
      viewState.filter = btn.getAttribute('data-path-filter');
      root.querySelectorAll('[data-path-filter]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-path-filter') === viewState.filter);
      });
      updateList();
    });
  });

  updateList();

  if (returnTarget) {
    requestAnimationFrame(() => {
      if (returnTarget.lessonKey) {
        const el = root.querySelector(`[data-lesson-key="${CSS.escape(returnTarget.lessonKey)}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'instant', block: 'center' });
          return;
        }
      }
      if (typeof returnTarget.scrollY === 'number') {
        window.scrollTo({ top: returnTarget.scrollY, behavior: 'instant' });
      }
    });
  }
}
