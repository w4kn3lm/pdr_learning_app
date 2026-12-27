import { getEffectiveStreak, getState } from '../store.js';
import { loadPdrIndex, loadPdrSection } from '../content.js';
import { esc, linkifyRefsInHtml } from '../richText.js';
import { sound } from '../sound.js';
import { bindChromeHandlers, renderBottomNavHtml, renderTopBarHtml } from './chrome.js';

const viewState = {
  selectedSection: null,
  listQuery: '',
  sectionQuery: '',
  expandedDemos: new Set(),
  pendingClauseId: null
};

const ICONS = {
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  chevronRight: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`,
  chevronDown: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
  search: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  clear: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
};

export function resetPdrViewState() {
  viewState.selectedSection = null;
  viewState.listQuery = '';
  viewState.sectionQuery = '';
  viewState.expandedDemos = new Set();
  viewState.pendingClauseId = null;
}

export function setPdrTargetSection(sectionNumber, clauseId = null) {
  viewState.selectedSection = Number(sectionNumber);
  viewState.sectionQuery = '';
  viewState.pendingClauseId = clauseId || null;
}

function getTestedSectionNumbers(course) {
  const nums = new Set();
  for (const s of course.sections || []) {
    const m = String(s.code || '').match(/(\d+)/);
    if (m) nums.add(parseInt(m[1], 10));
  }
  return nums;
}

function filterLongClauseHtml(html, queryLower) {
  // Split top-level <p>...</p> and <ul>...</ul> blocks for fast term filtering in clause 1.10
  const blocks = html.match(/<(p|ul|ol|div|h5|h6)\b[^>]*>[\s\S]*?<\/\1>/gi);
  if (!blocks || blocks.length < 4) return null;

  const matched = [];
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const plain = blk.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
    if (plain.includes(queryLower)) {
      matched.push(blk);
      // If a matched <p> is immediately followed by a <ul> list, keep its continuation list too
      if (/^<p\b/i.test(blk) && i + 1 < blocks.length && /^<(ul|ol)\b/i.test(blocks[i + 1])) {
        matched.push(blocks[i + 1]);
        i += 1;
      }
    }
  }
  return matched.length > 0 ? matched.join('') : null;
}

function renderDemosBlock(clauseId, demos, expandedSet) {
  if (!Array.isArray(demos) || demos.length === 0) return '';
  return `
    <div class="pdr-demos-list">
      ${demos
        .map((d, idx) => {
          const key = `${clauseId}:${idx}`;
          const isOpen = expandedSet.has(key);
          return `
            <div class="pdr-demo-item ${isOpen ? 'open' : ''}">
              <button
                type="button"
                class="pdr-demo-toggle"
                data-demo-key="${esc(key)}"
                aria-expanded="${isOpen}"
              >
                <span>Схема: ${esc(d.title)}</span>
                <span class="bullet-chevron">${ICONS.chevronDown}</span>
              </button>
              ${
                isOpen
                  ? `
                    <div class="pdr-demo-media">
                      <div class="theory-bullet-img-frame">
                        <img src="${esc(d.image)}" alt="${esc(d.title)}" loading="lazy">
                      </div>
                      ${d.caption ? `<p class="theory-bullet-caption">${esc(d.caption)}</p>` : ''}
                    </div>
                  `
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderSectionListItems(sections, testedNums, query) {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? sections.filter(
        (s) =>
          String(s.number).includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(q)
      )
    : sections;

  if (filtered.length === 0) {
    return `<div class="empty-state-card">Нічого не знайдено за запитом «${esc(query)}».</div>`;
  }

  return filtered
    .map(
      (sec) => `
        <button type="button" class="pdr-section-card" data-pdr-section="${sec.number}">
          <span class="pdr-section-num">${sec.number}</span>
          <span class="pdr-section-info">
            <span class="pdr-section-title">${esc(sec.title)}</span>
            <span class="pdr-section-meta">
              ${sec.clausesCount} ${sec.clausesCount === 1 ? 'пункт' : sec.clausesCount < 5 ? 'пункти' : 'пунктів'}
              ${testedNums.has(sec.number) ? '<span class="pdr-tested-badge">Є тести</span>' : ''}
            </span>
          </span>
          <span class="pdr-chevron">${ICONS.chevronRight}</span>
        </button>
      `
    )
    .join('');
}

function renderClausesHtml(secData, course, query) {
  const q = query.trim().toLowerCase();
  const clauses = secData.clauses || [];
  const visualsByKey = course.visuals?.byKey;
  const clauseDemos = course.visuals?.clauseDemos || {};

  const cards = [];
  for (const cl of clauses) {
    let bodyHtml = cl.html || `<p>${esc(cl.plainText || '')}</p>`;

    if (q) {
      const idMatch = cl.id.toLowerCase().includes(q) || (cl.title || '').toLowerCase().includes(q);
      const textMatch = (cl.plainText || '').toLowerCase().includes(q);
      if (!idMatch && !textMatch) continue;

      if (!idMatch && textMatch) {
        const narrowed = filterLongClauseHtml(bodyHtml, q);
        if (narrowed) bodyHtml = narrowed;
      }
    }

    const enhancedHtml = linkifyRefsInHtml(bodyHtml, visualsByKey);
    const demosHtml = q ? '' : renderDemosBlock(cl.id, clauseDemos[cl.id], viewState.expandedDemos);

    cards.push(`
      <article class="pdr-clause-card" id="pdr-clause-${esc(cl.id)}">
        <div class="pdr-clause-head">
          <span class="pdr-clause-num">${esc(cl.title || cl.id)}</span>
        </div>
        <div class="pdr-clause-body">${enhancedHtml}</div>
        ${demosHtml}
      </article>
    `);
  }

  if (cards.length === 0) {
    return `<div class="empty-state-card">У розділі ${secData.number} нічого не знайдено за запитом «${esc(query)}».</div>`;
  }
  return cards.join('');
}

export async function renderPdrView(root, course, handlers) {
  const state = getState();
  const streak = getEffectiveStreak();
  const testedNums = getTestedSectionNumbers(course);

  if (viewState.selectedSection === null) {
    root.innerHTML = `
      ${renderTopBarHtml(course, state, streak)}
      <main class="tab-main">
        <div class="container">
          <div class="tab-hero-card">
            <div class="tab-hero-eyebrow">Офіційна редакція МВС</div>
            <h1 class="tab-hero-title">Правила дорожнього руху України</h1>
            <p class="tab-hero-desc">Усі 35 розділів для самостійного вивчення. Натискайте на підсвічені номери знаків або розмітки прямо в тексті.</p>
          </div>
          <div class="search-bar">
            <span class="search-icon">${ICONS.search}</span>
            <input
              type="search"
              id="pdr-list-search"
              placeholder="Пошук розділу за номером або назвою…"
              value="${esc(viewState.listQuery)}"
              autocomplete="off"
            >
            <button type="button" class="search-clear" id="pdr-list-clear" aria-label="Очистити" ${viewState.listQuery ? '' : 'hidden'}>${ICONS.clear}</button>
          </div>
          <div id="pdr-sections-list" class="pdr-sections-list">
            <div class="inline-loader"><div class="spinner" aria-hidden="true"></div></div>
          </div>
        </div>
      </main>
      ${renderBottomNavHtml('pdr')}
    `;
    bindChromeHandlers(root, handlers);

    try {
      const idx = await loadPdrIndex();
      const listEl = root.querySelector('#pdr-sections-list');
      if (!listEl || viewState.selectedSection !== null) return;

      const updateList = () => {
        listEl.innerHTML = renderSectionListItems(idx.sections, testedNums, viewState.listQuery);
        listEl.querySelectorAll('[data-pdr-section]').forEach((btn) => {
          btn.addEventListener('click', () => {
            sound.tap();
            viewState.selectedSection = parseInt(btn.getAttribute('data-pdr-section'), 10);
            viewState.sectionQuery = '';
            viewState.pendingClauseId = null;
            renderPdrView(root, course, handlers);
            window.scrollTo({ top: 0 });
          });
        });
      };

      const searchInput = root.querySelector('#pdr-list-search');
      const clearBtn = root.querySelector('#pdr-list-clear');
      searchInput?.addEventListener('input', () => {
        viewState.listQuery = searchInput.value;
        if (clearBtn) clearBtn.hidden = !viewState.listQuery;
        updateList();
      });
      clearBtn?.addEventListener('click', () => {
        viewState.listQuery = '';
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        clearBtn.hidden = true;
        updateList();
      });

      updateList();
    } catch (err) {
      const listEl = root.querySelector('#pdr-sections-list');
      if (listEl) {
        listEl.innerHTML = `<div class="empty-state-card">${esc(err.message)}</div>`;
      }
    }
    return;
  }

  // Section detail view
  const secNum = viewState.selectedSection;
  root.innerHTML = `
    ${renderTopBarHtml(course, state, streak)}
    <main class="tab-main">
      <div class="container">
        <div class="pdr-subbar">
          <button type="button" class="back-pill-btn" id="btn-pdr-back">
            ${ICONS.back}
            <span>Усі розділи</span>
          </button>
          <div class="pdr-subbar-badge">Розділ ${secNum}</div>
        </div>
        <div id="pdr-detail-head" class="pdr-detail-head">
          <h1 class="pdr-detail-title">Завантаження…</h1>
        </div>
        <div class="search-bar">
          <span class="search-icon">${ICONS.search}</span>
          <input
            type="search"
            id="pdr-clause-search"
            placeholder="Пошук пунктів або термінів у розділі ${secNum}…"
            value="${esc(viewState.sectionQuery)}"
            autocomplete="off"
          >
          <button type="button" class="search-clear" id="pdr-clause-clear" aria-label="Очистити" ${viewState.sectionQuery ? '' : 'hidden'}>${ICONS.clear}</button>
        </div>
        <div id="pdr-clauses-container" class="pdr-clauses-list">
          <div class="inline-loader"><div class="spinner" aria-hidden="true"></div></div>
        </div>
        <div id="pdr-pager" class="pdr-pager"></div>
      </div>
    </main>
    ${renderBottomNavHtml('pdr')}
  `;
  bindChromeHandlers(root, handlers);

  root.querySelector('#btn-pdr-back')?.addEventListener('click', () => {
    sound.tap();
    viewState.selectedSection = null;
    viewState.sectionQuery = '';
    viewState.pendingClauseId = null;
    renderPdrView(root, course, handlers);
    window.scrollTo({ top: 0 });
  });

  try {
    const [idx, secData] = await Promise.all([loadPdrIndex(), loadPdrSection(secNum)]);
    const container = root.querySelector('#pdr-clauses-container');
    if (!container || viewState.selectedSection !== secNum) return;

    const headEl = root.querySelector('#pdr-detail-head');
    if (headEl) {
      headEl.innerHTML = `
        <h1 class="pdr-detail-title">${secData.number}. ${esc(secData.title)}</h1>
        <p class="pdr-detail-sub">${secData.clauses.length} ${secData.clauses.length === 1 ? 'пункт' : secData.clauses.length < 5 ? 'пункти' : 'пунктів'}${testedNums.has(secNum) ? ' · Тести доступні у вкладці «Тести»' : ''}</p>
      `;
    }

    const bindDemoToggles = () => {
      container.querySelectorAll('[data-demo-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-demo-key');
          sound.tap();
          if (viewState.expandedDemos.has(key)) viewState.expandedDemos.delete(key);
          else viewState.expandedDemos.add(key);
          updateClauses();
        });
      });
    };

    const updateClauses = () => {
      container.innerHTML = renderClausesHtml(secData, course, viewState.sectionQuery);
      bindDemoToggles();
    };

    const searchInput = root.querySelector('#pdr-clause-search');
    const clearBtn = root.querySelector('#pdr-clause-clear');
    searchInput?.addEventListener('input', () => {
      viewState.sectionQuery = searchInput.value;
      if (clearBtn) clearBtn.hidden = !viewState.sectionQuery;
      updateClauses();
    });
    clearBtn?.addEventListener('click', () => {
      viewState.sectionQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      clearBtn.hidden = true;
      updateClauses();
    });

    updateClauses();

    // Scroll to requested clause if jumped from a cross-reference popup
    if (viewState.pendingClauseId) {
      const targetId = `pdr-clause-${viewState.pendingClauseId}`;
      viewState.pendingClauseId = null;
      requestAnimationFrame(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('highlight-pulse');
          setTimeout(() => el.classList.remove('highlight-pulse'), 1800);
        }
      });
    }

    // Bottom section pager
    const pagerEl = root.querySelector('#pdr-pager');
    const total = idx.sections.length;
    if (pagerEl) {
      pagerEl.innerHTML = `
        <button type="button" class="btn btn-secondary" id="btn-pdr-prev" ${secNum <= 1 ? 'disabled' : ''}>← Розділ ${Math.max(1, secNum - 1)}</button>
        <button type="button" class="btn btn-secondary" id="btn-pdr-next" ${secNum >= total ? 'disabled' : ''}>Розділ ${Math.min(total, secNum + 1)} →</button>
      `;
      pagerEl.querySelector('#btn-pdr-prev')?.addEventListener('click', () => {
        if (secNum <= 1) return;
        sound.tap();
        viewState.selectedSection = secNum - 1;
        viewState.sectionQuery = '';
        renderPdrView(root, course, handlers);
        window.scrollTo({ top: 0 });
      });
      pagerEl.querySelector('#btn-pdr-next')?.addEventListener('click', () => {
        if (secNum >= total) return;
        sound.tap();
        viewState.selectedSection = secNum + 1;
        viewState.sectionQuery = '';
        renderPdrView(root, course, handlers);
        window.scrollTo({ top: 0 });
      });
    }
  } catch (err) {
    const container = root.querySelector('#pdr-clauses-container');
    if (container) {
      container.innerHTML = `<div class="empty-state-card">${esc(err.message)}</div>`;
    }
  }
}
