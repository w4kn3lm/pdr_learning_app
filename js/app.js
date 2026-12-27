import { loadCourse, loadPdrSection, preloadSessionImages } from './content.js';
import {
  applyMergedState,
  applyTheme,
  completeLesson,
  exportStateFile,
  getState,
  importStateFromText,
  mergeStates,
  recordReviewSession,
  resetProgress,
  setOnStateChange,
  setPref
} from './store.js';
import {
  getCloudSession,
  getSyncStatus,
  isCloudConfigured,
  onSyncStatusChange,
  pushResetState,
  scheduleCloudPush,
  signIn,
  signOut,
  signUp,
  syncNow
} from './cloud.js';
import {
  buildLessonSession,
  buildMistakeRetrySession,
  buildReviewSession,
  getLessonAccessMap,
  getStudiedSections
} from './engine.js';
import { sound } from './sound.js';
import { esc, linkifyRefsInHtml, linkifyVisualRefs } from './richText.js';
import { closeVisualPopup, isVisualPopupOpen, openVisualPopup } from './visualPopup.js';
import { renderPathView, setPathReturnTarget } from './views/pathView.js';
import { renderPdrView, resetPdrViewState, setPdrTargetSection } from './views/pdrView.js';
import { renderVisualsView, resetVisualsViewState } from './views/visualsView.js';
import { mountLessonView } from './views/lessonView.js';
import { renderSummaryView } from './views/summaryView.js';

const appRoot = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');

let course = null;
let activeCleanup = null;
let toastTimer = null;
let activeTab = 'tests';
let authTab = 'signin';
let authFeedback = null;

function formatSyncLabel(status) {
  switch (status?.state) {
    case 'syncing':
      return 'Синхронізація…';
    case 'synced':
      return 'Синхронізовано';
    case 'offline':
      return 'Офлайн (збережено локально)';
    case 'error':
      return status.error ? `Помилка: ${status.error}` : 'Помилка синхронізації';
    default:
      return 'Готово до синхронізації';
  }
}

async function runCloudSync({ rerender = true } = {}) {
  if (!isCloudConfigured() || !getCloudSession()) return { ok: false, skipped: true };
  const res = await syncNow(getState, applyMergedState, mergeStates);
  if (rerender && res.ok && !activeCleanup && !modalRoot.querySelector('.modal-backdrop')) {
    const savedScrollY = window.scrollY;
    if (activeTab === 'tests') {
      setPathReturnTarget({ scrollY: savedScrollY });
    }
    renderActiveTab();
  }
  return res;
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast">${esc(message)}</div>`;
  toastTimer = setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 2600);
}

function closeModal() {
  modalRoot.innerHTML = '';
}

function getCommonHandlers() {
  return {
    onSwitchTab(tab) {
      if (!tab) return;
      sound.tap();
      if (tab === activeTab) {
        if (tab === 'pdr') resetPdrViewState();
        else if (tab === 'visuals') resetVisualsViewState();
        renderActiveTab();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      activeTab = tab;
      renderActiveTab();
      window.scrollTo({ top: 0 });
    },
    onToggleSound() {
      const next = !getState().prefs.sound;
      setPref('sound', next);
      if (next) sound.tap();
      showToast(next ? 'Звук увімкнено' : 'Звук вимкнено');
      renderActiveTab();
    },
    onOpenSettings() {
      sound.tap();
      openSettingsModal();
    },
    onStartLesson(lessonKey) {
      const state = getState();
      const accessMap = getLessonAccessMap(course, state);
      if (accessMap.get(lessonKey) === 'locked') return;
      const lesson = course.allLessons.find((l) => l.key === lessonKey);
      if (!lesson) return;
      sound.tap();
      startLesson(lesson);
    },
    onOpenReviewModal() {
      openReviewCheckModal();
    },
    onOpenVisualItem(item) {
      if (!item || !course?.visuals?.byKey) return;
      openVisualPopup({
        item,
        visualsByKey: course.visuals.byKey,
        loadPdrSection,
        onJumpToPdrSection: jumpToPdrSection
      });
    }
  };
}

function jumpToPdrSection(sectionNumber, clauseId = null) {
  if (activeCleanup) return;
  closeModal();
  closeVisualPopup();
  activeTab = 'pdr';
  setPdrTargetSection(sectionNumber, clauseId);
  renderActiveTab();
  window.scrollTo({ top: 0 });
}

function renderActiveTab() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  closeModal();
  closeVisualPopup();

  const handlers = getCommonHandlers();
  if (activeTab === 'pdr') {
    renderPdrView(appRoot, course, handlers);
  } else if (activeTab === 'visuals') {
    renderVisualsView(appRoot, course, handlers);
  } else {
    renderPathView(appRoot, course, handlers);
  }
}

function mountQuizSession(session, returnContext = {}) {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  closeModal();
  closeVisualPopup();

  const entryScrollY = typeof returnContext.scrollY === 'number' ? returnContext.scrollY : window.scrollY;
  const originLesson = returnContext.lesson || (session.lesson?.key ? session.lesson : null);

  preloadSessionImages(session.queue);
  window.scrollTo({ top: 0 });

  activeCleanup = mountLessonView(appRoot, session, {
    visualsByKey: course.visuals?.byKey,
    onExit() {
      activeCleanup = null;
      if (originLesson?.key) {
        setPathReturnTarget({
          lessonKey: originLesson.key,
          sectionId: originLesson.sectionId,
          scrollY: entryScrollY
        });
      } else {
        setPathReturnTarget({ scrollY: entryScrollY });
      }
      renderActiveTab();
    },
    onComplete(stats) {
      activeCleanup = null;
      const isLesson = Boolean(stats.lesson?.key);
      const res = isLesson
        ? completeLesson(stats.lesson.key, {
            xpEarned: stats.xpEarned,
            accuracy: stats.accuracy
          })
        : { wasFirstTime: false, ...recordReviewSession({ xpEarned: stats.xpEarned }) };

      sound.complete();
      renderSummaryView(
        appRoot,
        {
          ...stats,
          streak: res.streak,
          wasFirstTime: res.wasFirstTime,
          streakUpdatedToday: res.streakUpdatedToday
        },
        {
          onDone() {
            sound.tap();
            if (isLesson) {
              let targetLesson = stats.lesson;
              if (res.wasFirstTime) {
                const accessMap = getLessonAccessMap(course, getState());
                const nextActive = course.allLessons.find((l) => accessMap.get(l.key) === 'active');
                if (nextActive) targetLesson = nextActive;
              }
              setPathReturnTarget({
                lessonKey: targetLesson.key,
                sectionId: targetLesson.sectionId,
                scrollY: entryScrollY
              });
            } else {
              setPathReturnTarget({ scrollY: entryScrollY });
            }
            renderActiveTab();
          },
          onRetryMistakes(missedQuestions) {
            sound.tap();
            const retrySession = buildMistakeRetrySession(
              missedQuestions,
              `Повтор помилок · ${stats.lesson.label || 'Тест'}`
            );
            mountQuizSession(retrySession, { scrollY: entryScrollY, lesson: originLesson });
          }
        }
      );
      window.scrollTo({ top: 0 });
    },
    onOpenRuleRef(ruleRef, question) {
      openRuleRefModal(ruleRef, question);
    }
  });
}

function startLesson(lesson) {
  const entryScrollY = window.scrollY;
  const session = buildLessonSession(course, lesson, getState());
  if (!session.queue || session.queue.length === 0) {
    showToast('Для цього етапу ще немає питань.');
    return;
  }
  mountQuizSession(session, { scrollY: entryScrollY, lesson });
}

function openReviewCheckModal() {
  const state = getState();
  const studied = getStudiedSections(course, state);
  const studiedIds = new Set(studied.map((s) => s.id));
  const selectedIds = new Set(studied.length > 0 ? studied.map((s) => s.id) : course.sections.slice(0, 1).map((s) => s.id));
  let mode = 'srs'; // 'srs' | 'mvs_exam' | 'mix'
  let count = 20;
  let officialOnly = false;

  const selectableSections = course.sections.filter((s) => studiedIds.has(s.id) || state.prefs.freeSectionAccess || studied.length === 0);

  function renderModal() {
    const canPickCount = mode !== 'mvs_exam';
    const availableCount = selectableSections
      .filter((s) => selectedIds.has(s.id))
      .reduce((acc, s) => acc + (mode === 'mvs_exam' || officialOnly ? s.mvsCount : s.totalQuestions), 0);

    const listHtml = selectableSections
      .map((sec) => {
        const checked = selectedIds.has(sec.id);
        const isStudied = studiedIds.has(sec.id);
        return `
          <label class="review-sec-item ${checked ? 'checked' : ''}">
            <input type="checkbox" data-review-sec="${esc(sec.id)}" ${checked ? 'checked' : ''}>
            <span class="review-sec-meta">
              <span class="review-sec-name">${esc(sec.code)} · ${esc(sec.title)}</span>
              <span class="review-sec-count">${sec.mvsCount} МВС / ${sec.totalQuestions} усього${isStudied ? ' · пройдено' : ''}</span>
            </span>
          </label>
        `;
      })
      .join('');

    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="review-backdrop">
        <div class="modal-panel" role="dialog" aria-modal="true" aria-label="Перевірка знань">
          <div class="modal-header">
            <h2 class="modal-title">Перевірка знань</h2>
            <button type="button" class="icon-btn" id="btn-close-modal" aria-label="Закрити">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          <div class="setting-group">
            <div class="setting-label">Режим перевірки</div>
            <div class="segmented" style="grid-template-columns: repeat(3, 1fr);">
              <button type="button" data-review-mode="srs" class="${mode === 'srs' ? 'active' : ''}">Слабкі місця</button>
              <button type="button" data-review-mode="mvs_exam" class="${mode === 'mvs_exam' ? 'active' : ''}">Іспит МВС</button>
              <button type="button" data-review-mode="mix" class="${mode === 'mix' ? 'active' : ''}">Мікс тем</button>
            </div>
            <div class="setting-desc" style="margin-top: 6px;">
              ${
                mode === 'mvs_exam'
                  ? '20 випадкових офіційних питань МВС (як на іспиті в ТСЦ: ≤ 2 помилок).'
                  : mode === 'srs'
                  ? 'Пріоритет питанням, де ви помилялися або давно не повторювали.'
                  : 'Змішаний тест (~70% МВС / ~30% тренувальних) з обраних розділів.'
              }
            </div>
          </div>

          ${
            canPickCount
              ? `
                <div class="setting-group">
                  <div class="setting-row" style="margin-bottom: 8px;">
                    <div class="setting-label">Кількість питань</div>
                    <label class="review-only-mvs">
                      <input type="checkbox" id="chk-only-mvs" ${officialOnly ? 'checked' : ''}>
                      <span>Лише МВС</span>
                    </label>
                  </div>
                  <div class="segmented">
                    <button type="button" data-review-count="15" class="${count === 15 ? 'active' : ''}">15</button>
                    <button type="button" data-review-count="20" class="${count === 20 ? 'active' : ''}">20</button>
                    <button type="button" data-review-count="30" class="${count === 30 ? 'active' : ''}">30</button>
                  </div>
                </div>
              `
              : ''
          }

          <div class="setting-group">
            <div class="setting-row" style="margin-bottom: 8px;">
              <div class="setting-label">Розділи (${selectedIds.size})</div>
              <div class="review-quick-links">
                <button type="button" class="link-btn" id="btn-sec-studied">Усі пройдені</button>
                <button type="button" class="link-btn" id="btn-sec-none">Зняти</button>
              </div>
            </div>
            <div class="review-section-checklist">${listHtml}</div>
          </div>

          <button type="button" class="btn btn-primary btn-block" id="btn-start-review" ${selectedIds.size === 0 || availableCount === 0 ? 'disabled' : ''}>
            Розпочати перевірку (${Math.min(mode === 'mvs_exam' ? 20 : count, availableCount)} пит.)
          </button>
        </div>
      </div>
    `;

    modalRoot.querySelector('#review-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'review-backdrop') closeModal();
    });
    modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', closeModal);

    modalRoot.querySelectorAll('[data-review-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.tap();
        mode = btn.getAttribute('data-review-mode');
        renderModal();
      });
    });

    modalRoot.querySelectorAll('[data-review-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.tap();
        count = parseInt(btn.getAttribute('data-review-count'), 10);
        renderModal();
      });
    });

    modalRoot.querySelector('#chk-only-mvs')?.addEventListener('change', (e) => {
      officialOnly = Boolean(e.target.checked);
      renderModal();
    });

    modalRoot.querySelector('#btn-sec-studied')?.addEventListener('click', () => {
      sound.tap();
      selectedIds.clear();
      const target = studied.length > 0 ? studied : selectableSections;
      for (const s of target) selectedIds.add(s.id);
      renderModal();
    });

    modalRoot.querySelector('#btn-sec-none')?.addEventListener('click', () => {
      sound.tap();
      selectedIds.clear();
      renderModal();
    });

    modalRoot.querySelectorAll('[data-review-sec]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.getAttribute('data-review-sec');
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        renderModal();
      });
    });

    modalRoot.querySelector('#btn-start-review')?.addEventListener('click', () => {
      const session = buildReviewSession(course, getState(), {
        mode,
        sectionIds: [...selectedIds],
        count,
        officialOnly
      });
      if (!session.queue.length) {
        showToast('Не знайдено питань у вибраних розділах.');
        return;
      }
      sound.tap();
      mountQuizSession(session);
    });
  }

  renderModal();
}

async function resolveRuleEntry(ruleRef, question) {
  if (!ruleRef) return null;
  const ref = String(ruleRef).trim();

  // 1. Exact/prefix lookup in section custom rules map (Sections 1 & 2)
  if (course.rulesByRef.has(ref)) {
    return course.rulesByRef.get(ref);
  }
  const parts = ref.split('·').map((p) => p.trim());
  for (const part of parts) {
    if (course.rulesByRef.has(part)) {
      return course.rulesByRef.get(part);
    }
  }
  for (const [key, entry] of course.rulesByRef.entries()) {
    if (ref.startsWith(key) || key.startsWith(ref)) {
      return entry;
    }
  }

  // 2. Road sign / plate lookup ("Знак 5.1", "Табличка 7.18")
  const signMatch = ref.match(/^(?:Знак|Табличка)\s+(\d+\.\d+(?:\.\d+)?)/i);
  if (signMatch && course.visuals?.byKey?.has(`sign:${signMatch[1]}`)) {
    const it = course.visuals.byKey.get(`sign:${signMatch[1]}`);
    return {
      ref,
      title: it.title,
      html: it.descriptionHtml || '',
      text: it.description || '',
      image: it.image || null,
      caption: it.badge || ref
    };
  }

  // 3. Road marking lookup ("Розмітка 1.2")
  const markMatch = ref.match(/^Розмітка\s+(\d+\.\d+(?:\.\d+)?)/i);
  if (markMatch && course.visuals?.byKey?.has(`marking:${markMatch[1]}`)) {
    const it = course.visuals.byKey.get(`marking:${markMatch[1]}`);
    return {
      ref,
      title: it.title,
      html: it.descriptionHtml || '',
      text: it.description || '',
      image: it.image || null,
      caption: it.badge || ref
    };
  }

  // 4. Official verbatim PDR clause lookup ("ПДР 12.4", "ПДР 15.9 г", "ПДР 35.12")
  const pdrMatch = ref.match(/ПДР\s+(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (pdrMatch) {
    const secNum = parseInt(pdrMatch[1], 10);
    if (secNum >= 1 && secNum <= 35) {
      try {
        const secData = await loadPdrSection(secNum);
        const clauses = secData.clauses || [];
        const fullCode = [pdrMatch[1], pdrMatch[2], pdrMatch[3]].filter(Boolean).join('.');
        const shortCode = [pdrMatch[1], pdrMatch[2]].filter(Boolean).join('.');

        let clause = clauses.find((c) => c.id === fullCode);
        if (!clause && shortCode) clause = clauses.find((c) => c.id === shortCode);
        if (!clause && shortCode) clause = clauses.find((c) => c.id.startsWith(shortCode + '.') || fullCode.startsWith(c.id + '.'));
        if (!clause && clauses.length > 0) clause = clauses[0];

        if (clause) {
          return {
            ref,
            title: clause.title && clause.title !== clause.id ? clause.title : `Пункт ${clause.id} ПДР України`,
            html: clause.html || '',
            text: clause.plainText || '',
            image: question?.image || null,
            caption: ''
          };
        }
      } catch {
        // fall through to explanation fallback
      }
    }
  }

  // 5. Fallback
  return {
    ref,
    title: ref,
    text: question?.explanation || 'Точний текст пункту ПДР відсутній у довіднику.',
    image: question?.image || null,
    caption: ''
  };
}

function renderRuleEntryBody(entry) {
  const visualsByKey = course.visuals?.byKey;
  if (entry.html) {
    return `<div class="rule-modal-text pdr-clause-body">${linkifyRefsInHtml(entry.html, visualsByKey)}</div>`;
  }
  return `<p class="rule-modal-text">${linkifyVisualRefs(entry.text || '', visualsByKey)}</p>`;
}

async function openRuleRefModal(ruleRef, question) {
  const multiRefs = Array.isArray(question?.ruleRefs) && question.ruleRefs.length > 0
    ? question.ruleRefs
    : null;

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="rule-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="Завантаження правила">
        <div class="modal-header">
          <h2 class="modal-title">${esc(multiRefs ? 'Визначення з ПДР' : ruleRef)}</h2>
          <button type="button" class="icon-btn" id="btn-close-modal" aria-label="Закрити">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="inline-loader"><div class="spinner" aria-hidden="true"></div></div>
      </div>
    </div>
  `;
  modalRoot.querySelector('#rule-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'rule-backdrop') closeModal();
  });
  modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', closeModal);

  if (multiRefs) {
    const resolved = await Promise.all(multiRefs.map((ref) => resolveRuleEntry(ref, question)));
    if (!modalRoot.querySelector('#rule-backdrop')) return;
    const seen = new Set();
    const entries = [];
    for (const entry of resolved) {
      if (entry && !seen.has(entry.ref)) {
        seen.add(entry.ref);
        entries.push(entry);
      }
    }

    if (entries.length > 0) {
      const listHtml = entries
        .map(
          (entry) => `
            <div class="rule-modal-entry">
              <div class="rule-modal-entry-head">
                <span class="tag tag-theory">${esc(entry.ref)}</span>
                ${entry.title && entry.title !== entry.ref ? `<h3 class="rule-modal-entry-title">${esc(entry.title)}</h3>` : ''}
              </div>
              ${renderRuleEntryBody(entry)}
              ${
                entry.image
                  ? `
                    <div class="rule-modal-media">
                      <div class="theory-bullet-img-frame">
                        <img src="${esc(entry.image)}" alt="${esc(entry.caption || entry.title || entry.ref)}">
                      </div>
                      ${entry.caption ? `<p class="theory-bullet-caption">${esc(entry.caption)}</p>` : ''}
                    </div>
                  `
                  : ''
              }
            </div>
          `
        )
        .join('');

      modalRoot.innerHTML = `
        <div class="modal-backdrop" id="rule-backdrop">
          <div class="modal-panel" role="dialog" aria-modal="true" aria-label="Визначення з ПДР">
            <div class="modal-header">
              <h2 class="modal-title">Визначення з ПДР</h2>
              <button type="button" class="icon-btn" id="btn-close-modal" aria-label="Закрити">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div class="rule-modal-list">${listHtml}</div>
            <button type="button" class="btn btn-primary btn-block" id="btn-rule-ok">Зрозуміло</button>
          </div>
        </div>
      `;

      modalRoot.querySelector('#rule-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'rule-backdrop') closeModal();
      });
      modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', closeModal);
      modalRoot.querySelector('#btn-rule-ok')?.addEventListener('click', closeModal);
      return;
    }
  }

  const entry = await resolveRuleEntry(ruleRef, question);
  if (!entry || !modalRoot.querySelector('#rule-backdrop')) return;

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="rule-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="${esc(entry.ref)}">
        <div class="modal-header">
          <h2 class="modal-title">${esc(entry.title || entry.ref)}</h2>
          <button type="button" class="icon-btn" id="btn-close-modal" aria-label="Закрити">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div class="stage-tag-row">
          <span class="tag tag-theory">${esc(entry.ref)}</span>
        </div>

        ${renderRuleEntryBody(entry)}

        ${
          entry.image
            ? `
              <div class="rule-modal-media">
                <div class="theory-bullet-img-frame">
                  <img src="${esc(entry.image)}" alt="${esc(entry.caption || entry.title || entry.ref)}">
                </div>
                ${entry.caption ? `<p class="theory-bullet-caption">${esc(entry.caption)}</p>` : ''}
              </div>
            `
            : ''
        }

        <button type="button" class="btn btn-primary btn-block" id="btn-rule-ok">Зрозуміло</button>
      </div>
    </div>
  `;

  modalRoot.querySelector('#rule-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'rule-backdrop') closeModal();
  });
  modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', closeModal);
  modalRoot.querySelector('#btn-rule-ok')?.addEventListener('click', closeModal);
}

function openSettingsModal() {
  let isAuthBusy = false;

  function renderCloudGroupHtml() {
    if (!isCloudConfigured()) {
      return `
        <div class="setting-group">
          <div class="setting-label">Акаунт і хмарна синхронізація</div>
          <div class="auth-box auth-setup-note">
            Хмарна синхронізація ще не підключена. Додайте ключі Supabase у <code>js/cloudConfig.js</code> і виконайте <code>supabase_setup.sql</code> (детальніше у <code>CLOUD_SYNC_SETUP.md</code>).
          </div>
        </div>
      `;
    }

    const cloudSession = getCloudSession();
    if (cloudSession) {
      const status = getSyncStatus();
      return `
        <div class="setting-group">
          <div class="setting-label">Акаунт і хмарна синхронізація</div>
          <div class="auth-box">
            <div class="account-row">
              <div class="account-meta">
                <div class="account-email">${esc(cloudSession.user?.email || 'Користувач')}</div>
                <div class="sync-pill ${esc(status.state)}" id="settings-sync-status">${esc(formatSyncLabel(status))}</div>
              </div>
            </div>
            <div class="setting-actions" style="margin-top: 12px;">
              <button type="button" class="btn btn-secondary" id="btn-cloud-sync-now" ${isAuthBusy || status.state === 'syncing' ? 'disabled' : ''}>Синхронізувати</button>
              <button type="button" class="btn btn-secondary" id="btn-cloud-logout" ${isAuthBusy ? 'disabled' : ''}>Вийти</button>
            </div>
          </div>
        </div>
      `;
    }

    const msgHtml = authFeedback
      ? `<div class="auth-msg ${esc(authFeedback.type)}">${esc(authFeedback.text)}</div>`
      : '';

    return `
      <div class="setting-group">
        <div class="setting-label">Акаунт і хмарна синхронізація</div>
        <div class="setting-desc">Автоматичне збереження прогресу між телефоном і комп'ютером.</div>
        <div class="auth-box" style="margin-top: 10px;">
          <div class="segmented" style="grid-template-columns: 1fr 1fr; margin-top: 0; margin-bottom: 10px;">
            <button type="button" data-auth-tab="signin" class="${authTab === 'signin' ? 'active' : ''}">Вхід</button>
            <button type="button" data-auth-tab="signup" class="${authTab === 'signup' ? 'active' : ''}">Реєстрація</button>
          </div>
          <form id="cloud-auth-form" class="auth-form">
            <input type="email" id="auth-email" class="auth-input" placeholder="Email" autocomplete="email" required ${isAuthBusy ? 'disabled' : ''}>
            <input type="password" id="auth-password" class="auth-input" placeholder="Пароль (від 6 символів)" autocomplete="${authTab === 'signin' ? 'current-password' : 'new-password'}" minlength="6" required ${isAuthBusy ? 'disabled' : ''}>
            ${msgHtml}
            <button type="submit" class="btn btn-primary btn-block" style="min-height: 44px; font-size: 14px;" ${isAuthBusy ? 'disabled' : ''}>
              ${isAuthBusy ? 'Зачекайте…' : authTab === 'signin' ? 'Увійти' : 'Створити акаунт'}
            </button>
          </form>
        </div>
      </div>
    `;
  }

  function renderSettings() {
    const { prefs, srs } = getState();
    const trackedCount = Object.keys(srs || {}).length;
    const mistakeCount = Object.values(srs || {}).filter((r) => r.box === 0 && r.wrongCount > 0).length;

    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="settings-backdrop">
        <div class="modal-panel" role="dialog" aria-modal="true" aria-label="Налаштування">
          <div class="modal-header">
            <h2 class="modal-title">Налаштування</h2>
            <button type="button" class="icon-btn" id="btn-close-modal" aria-label="Закрити">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          ${renderCloudGroupHtml()}

          <div class="setting-group">
            <div class="setting-label">Тема інтерфейсу</div>
            <div class="segmented" role="radiogroup" aria-label="Вибір теми">
              <button type="button" data-theme-choice="auto" class="${prefs.theme === 'auto' ? 'active' : ''}">Авто</button>
              <button type="button" data-theme-choice="light" class="${prefs.theme === 'light' ? 'active' : ''}">Світла</button>
              <button type="button" data-theme-choice="dark" class="${prefs.theme === 'dark' ? 'active' : ''}">Темна</button>
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-row">
              <div>
                <div class="setting-label">Звуковий фідбек</div>
                <div class="setting-desc">М'які сигнали при відповідях</div>
              </div>
              <button type="button" class="toggle-switch ${prefs.sound ? 'on' : ''}" id="btn-setting-sound" role="switch" aria-checked="${prefs.sound}"></button>
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-row">
              <div>
                <div class="setting-label">Вільний вибір розділу</div>
                <div class="setting-desc">Відкриває Урок 1 у кожному розділі (етапи всередині розділу залишаються послідовними)</div>
              </div>
              <button type="button" class="toggle-switch ${prefs.freeSectionAccess ? 'on' : ''}" id="btn-setting-free-access" role="switch" aria-checked="${Boolean(prefs.freeSectionAccess)}"></button>
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-label">Прогрес і резервна копія</div>
            <div class="setting-desc">Опрацьовано питань: ${trackedCount} · Потребують повтору: ${mistakeCount}</div>
            <div class="setting-actions">
              <button type="button" class="btn btn-secondary" id="btn-export">Експорт JSON</button>
              <button type="button" class="btn btn-secondary" id="btn-import">Імпорт JSON</button>
            </div>
            <input type="file" id="import-file-input" accept="application/json,.json" hidden>
          </div>

          <div class="setting-group">
            <div class="setting-label">Скидання прогресу</div>
            <div class="setting-desc">Очищає пройдені уроки, XP, стрік та історію повторень.</div>
            <button type="button" class="danger-zone-btn" id="btn-reset-progress">Скинути весь прогрес</button>
          </div>
        </div>
      </div>
    `;

    modalRoot.querySelector('#settings-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'settings-backdrop') closeModal();
    });
    modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', closeModal);

    modalRoot.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.tap();
        authTab = btn.getAttribute('data-auth-tab');
        authFeedback = null;
        renderSettings();
      });
    });

    modalRoot.querySelector('#cloud-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = modalRoot.querySelector('#auth-email')?.value || '';
      const password = modalRoot.querySelector('#auth-password')?.value || '';
      isAuthBusy = true;
      authFeedback = null;
      renderSettings();

      const res = authTab === 'signin' ? await signIn(email, password) : await signUp(email, password);
      isAuthBusy = false;

      if (!res.ok) {
        authFeedback = { type: 'error', text: res.error || 'Помилка авторизації.' };
        renderSettings();
        return;
      }

      if (res.needsConfirmation) {
        authTab = 'signin';
        authFeedback = { type: 'info', text: res.message };
        renderSettings();
        return;
      }

      authFeedback = null;
      await runCloudSync({ rerender: false });
      showToast('Увійшли та синхронізували прогрес');
      const savedScrollY = window.scrollY;
      if (activeTab === 'tests') setPathReturnTarget({ scrollY: savedScrollY });
      renderActiveTab();
      openSettingsModal();
    });

    modalRoot.querySelector('#btn-cloud-sync-now')?.addEventListener('click', async () => {
      isAuthBusy = true;
      renderSettings();
      const res = await runCloudSync({ rerender: false });
      isAuthBusy = false;
      if (res.ok) {
        showToast('Прогрес синхронізовано');
        const savedScrollY = window.scrollY;
        if (activeTab === 'tests') setPathReturnTarget({ scrollY: savedScrollY });
        renderActiveTab();
        openSettingsModal();
      } else {
        showToast(res.offline ? 'Немає інтернету' : res.error || 'Помилка синхронізації');
        renderSettings();
      }
    });

    modalRoot.querySelector('#btn-cloud-logout')?.addEventListener('click', async () => {
      isAuthBusy = true;
      renderSettings();
      await signOut();
      isAuthBusy = false;
      authFeedback = null;
      showToast('Ви вийшли з акаунту');
      renderActiveTab();
      openSettingsModal();
    });

    modalRoot.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-theme-choice');
        setPref('theme', val);
        sound.tap();
        renderSettings();
      });
    });

    modalRoot.querySelector('#btn-setting-sound')?.addEventListener('click', () => {
      const next = !getState().prefs.sound;
      setPref('sound', next);
      if (next) sound.tap();
      renderActiveTab();
      openSettingsModal();
    });

    modalRoot.querySelector('#btn-setting-free-access')?.addEventListener('click', () => {
      const next = !getState().prefs.freeSectionAccess;
      setPref('freeSectionAccess', next);
      sound.tap();
      showToast(next ? 'Усі розділи відкрито' : 'Послідовне відкриття увімкнено');
      renderActiveTab();
      openSettingsModal();
    });

    modalRoot.querySelector('#btn-export')?.addEventListener('click', () => {
      exportStateFile();
      showToast('Файл прогресу збережено');
    });

    const fileInput = modalRoot.querySelector('#import-file-input');
    modalRoot.querySelector('#btn-import')?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const res = importStateFromText(text);
      if (res.ok) {
        showToast('Прогрес успішно відновлено');
        closeModal();
        renderActiveTab();
      } else {
        showToast(res.error || 'Помилка імпорту');
      }
    });

    modalRoot.querySelector('#btn-reset-progress')?.addEventListener('click', () => {
      if (window.confirm('Точно скинути весь прогрес навчання? Цю дію не можна скасувати без JSON-бекапу.')) {
        resetProgress();
        if (getCloudSession()) {
          pushResetState(getState());
        }
        showToast('Прогрес скинуто');
        closeModal();
        renderActiveTab();
      }
    });
  }

  renderSettings();
}

function setupGlobalInlineRefHandler() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.inline-ref');
    if (!btn || !course?.visuals?.byKey) return;
    e.preventDefault();
    e.stopPropagation();

    const kind = btn.getAttribute('data-ref-kind');
    const code = btn.getAttribute('data-ref-code');
    const codesAttr = btn.getAttribute('data-ref-codes');
    const codes = codesAttr ? codesAttr.split(',').map((s) => s.trim()).filter(Boolean) : null;

    sound.tap();
    openVisualPopup({
      kind,
      code,
      codes,
      visualsByKey: course.visuals.byKey,
      loadPdrSection,
      onJumpToPdrSection: activeCleanup ? null : jumpToPdrSection
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isVisualPopupOpen()) {
      closeVisualPopup();
    } else if (modalRoot.querySelector('.modal-backdrop')) {
      closeModal();
    }
  });
}

function registerServiceWorkerSafely() {
  if (!('serviceWorker' in navigator)) return;
  const isSecureContext =
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function init() {
  applyTheme();
  registerServiceWorkerSafely();
  setupGlobalInlineRefHandler();

  setOnStateChange(() => {
    if (getCloudSession()) {
      scheduleCloudPush(getState);
    }
  });

  onSyncStatusChange((status) => {
    const dot = document.getElementById('top-cloud-dot');
    if (dot) {
      dot.className = `cloud-dot ${status.state}`;
    }
    const label = document.getElementById('settings-sync-status');
    if (label) {
      label.className = `sync-pill ${status.state}`;
      label.textContent = formatSyncLabel(status);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && getCloudSession()) {
      runCloudSync({ rerender: true });
    }
  });

  try {
    course = await loadCourse();
    renderActiveTab();
    if (isCloudConfigured() && getCloudSession()) {
      runCloudSync({ rerender: true });
    }
  } catch (err) {
    console.error(err);
    appRoot.innerHTML = `
      <div class="loading-screen" style="padding: 24px; text-align: center;">
        <h2 style="margin: 0; color: var(--text);">Не вдалося завантажити курс</h2>
        <p style="max-width: 360px; margin: 0;">${esc(err.message)}</p>
        <p style="max-width: 360px; font-size: 13px;">Переконайтеся, що додаток відкрито через <code>start.bat</code> (локальний сервер), а не напряму як файл.</p>
      </div>
    `;
  }
}

init();
