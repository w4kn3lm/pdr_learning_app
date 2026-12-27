import { getEffectiveStreak, getState } from '../store.js';
import { esc, linkifyVisualRefs } from '../richText.js';
import { sound } from '../sound.js';
import { bindChromeHandlers, renderBottomNavHtml, renderTopBarHtml } from './chrome.js';

const viewState = {
  selectedGroupId: null,
  query: '',
  categoryFilter: 'all'
};

const ICONS = {
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  chevronRight: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`,
  search: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  clear: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
};

const CATEGORY_LABELS = [
  { id: 'all', label: 'Усі' },
  { id: 'illustrations', label: 'Схеми до ПДР' },
  { id: 'signs', label: 'Дорожні знаки' },
  { id: 'markings', label: 'Розмітка' }
];

const CATEGORY_HEADINGS = {
  illustrations: 'Схеми та ілюстрації до розділів ПДР',
  signs: 'Дорожні знаки · Розділ 33',
  markings: 'Дорожня розмітка · Розділ 34'
};

export function resetVisualsViewState() {
  viewState.selectedGroupId = null;
  viewState.query = '';
  viewState.categoryFilter = 'all';
}

function getPreviewThumb(group) {
  const firstWithImg = (group.items || []).find((it) => it.image);
  return firstWithImg ? firstWithImg.image : '';
}

function renderGroupBrowseHtml(groups, categoryFilter) {
  const filteredGroups =
    categoryFilter === 'all'
      ? groups
      : groups.filter((g) => g.category === categoryFilter);

  const cats = ['illustrations', 'signs', 'markings'];
  return cats
    .map((cat) => {
      const subset = filteredGroups.filter((g) => g.category === cat);
      if (subset.length === 0) return '';
      const cards = subset
        .map((g) => {
          const thumb = getPreviewThumb(g);
          const count = (g.items || []).length;
          return `
            <button type="button" class="visual-group-card" data-visual-group="${esc(g.id)}">
              <div class="visual-group-thumb">
                ${thumb ? `<img src="${esc(thumb)}" alt="" width="46" height="46">` : ''}
              </div>
              <div class="visual-group-info">
                <span class="visual-group-code">${esc(g.code)}</span>
                <span class="visual-group-title">${esc(g.title)}</span>
                <span class="visual-group-sub">${count} ${count === 1 ? 'зображення' : count < 5 ? 'зображення' : 'елементів'}</span>
              </div>
              <span class="pdr-chevron">${ICONS.chevronRight}</span>
            </button>
          `;
        })
        .join('');
      return `
        <section class="visual-cat-section">
          <h2 class="visual-cat-heading">${esc(CATEGORY_HEADINGS[cat])}</h2>
          <div class="visual-groups-list">${cards}</div>
        </section>
      `;
    })
    .join('');
}

function renderIllustrationCard(item, visualsByKey) {
  return `
    <article class="visual-illus-card">
      <div class="visual-illus-head">
        <span class="tag tag-theory">${esc(item.ruleRef || item.code || 'Схема')}</span>
      </div>
      <div class="visual-illus-img-wrap">
        <img src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy">
      </div>
      <h3 class="visual-illus-title">${esc(item.title)}</h3>
      <p class="visual-illus-desc">${linkifyVisualRefs(item.description || '', visualsByKey)}</p>
    </article>
  `;
}

function renderCompactSignCard(item) {
  const badge =
    item.badge ||
    (item.kind === 'marking'
      ? `Розмітка ${item.code}`
      : item.code?.startsWith('7.')
      ? `Табличка ${item.code}`
      : `Знак ${item.code}`);

  return `
    <button type="button" class="visual-sign-card" data-open-visual="${esc(item.id)}">
      <div class="visual-sign-thumb">
        ${item.image ? `<img src="${esc(item.image)}" alt="${esc(item.title)}" width="50" height="50" loading="lazy">` : ''}
      </div>
      <div class="visual-sign-info">
        <div class="visual-sign-code">${esc(badge)}</div>
        <div class="visual-sign-title">${esc(item.title)}</div>
        ${item.description ? `<div class="visual-sign-preview">${esc(item.description)}</div>` : ''}
      </div>
    </button>
  `;
}

function renderSearchResultsHtml(groups, query, categoryFilter, visualsByKey) {
  const q = query.trim().toLowerCase();
  const filteredGroups =
    categoryFilter === 'all'
      ? groups
      : groups.filter((g) => g.category === categoryFilter);

  const sectionsHtml = [];
  let totalHits = 0;

  for (const g of filteredGroups) {
    const matches = (g.items || []).filter((it) => {
      const hay = `${it.code || ''} ${it.badge || ''} ${it.title || ''} ${it.description || ''}`.toLowerCase();
      return hay.includes(q);
    });
    if (matches.length === 0) continue;
    totalHits += matches.length;

    const body =
      g.category === 'illustrations'
        ? `<div class="visual-illus-list">${matches.map((it) => renderIllustrationCard(it, visualsByKey)).join('')}</div>`
        : `<div class="visual-signs-list">${matches.map((it) => renderCompactSignCard(it)).join('')}</div>`;

    sectionsHtml.push(`
      <section class="visual-cat-section">
        <h2 class="visual-cat-heading">${esc(g.code)} · ${esc(g.title)} (${matches.length})</h2>
        ${body}
      </section>
    `);
  }

  if (totalHits === 0) {
    return `<div class="empty-state-card">Нічого не знайдено за запитом «${esc(query)}».</div>`;
  }
  return sectionsHtml.join('');
}

export function renderVisualsView(root, course, handlers) {
  const state = getState();
  const streak = getEffectiveStreak();
  const groups = course.visuals?.groups || [];
  const visualsByKey = course.visuals?.byKey;

  const findItemById = (id) => {
    for (const g of groups) {
      const found = (g.items || []).find((it) => it.id === id);
      if (found) return found;
    }
    return visualsByKey?.get(id) || null;
  };

  if (viewState.selectedGroupId) {
    const group = groups.find((g) => g.id === viewState.selectedGroupId);
    if (group) {
      const itemsHtml =
        group.category === 'illustrations'
          ? `<div class="visual-illus-list">${group.items.map((it) => renderIllustrationCard(it, visualsByKey)).join('')}</div>`
          : `<div class="visual-signs-list">${group.items.map((it) => renderCompactSignCard(it)).join('')}</div>`;

      root.innerHTML = `
        ${renderTopBarHtml(course, state, streak)}
        <main class="tab-main">
          <div class="container">
            <div class="pdr-subbar">
              <button type="button" class="back-pill-btn" id="btn-visuals-back">
                ${ICONS.back}
                <span>Усі розділи</span>
              </button>
              <div class="pdr-subbar-badge">${esc(group.code)}</div>
            </div>
            <div class="pdr-detail-head">
              <h1 class="pdr-detail-title">${esc(group.title)}</h1>
              <p class="pdr-detail-sub">${esc(group.subtitle || '')}</p>
            </div>
            <div id="visuals-group-items">${itemsHtml}</div>
          </div>
        </main>
        ${renderBottomNavHtml('visuals')}
      `;
      bindChromeHandlers(root, handlers);

      root.querySelector('#btn-visuals-back')?.addEventListener('click', () => {
        sound.tap();
        viewState.selectedGroupId = null;
        renderVisualsView(root, course, handlers);
        window.scrollTo({ top: 0 });
      });

      root.querySelectorAll('[data-open-visual]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = findItemById(btn.getAttribute('data-open-visual'));
          if (item && handlers.onOpenVisualItem) {
            sound.tap();
            handlers.onOpenVisualItem(item);
          }
        });
      });
      return;
    }
    viewState.selectedGroupId = null;
  }

  root.innerHTML = `
    ${renderTopBarHtml(course, state, streak)}
    <main class="tab-main">
      <div class="container">
        <div class="tab-hero-card">
          <div class="tab-hero-eyebrow">Візуальний довідник</div>
          <h1 class="tab-hero-title">Знаки, розмітка та схеми</h1>
          <p class="tab-hero-desc">Усі зображення з тестів та теорії, а також повний офіційний каталог знаків і розмітки ПДР України.</p>
        </div>

        <div class="search-bar">
          <span class="search-icon">${ICONS.search}</span>
          <input
            type="search"
            id="visuals-search"
            placeholder="Пошук знака, розмітки чи схеми (напр. 5.1)…"
            value="${esc(viewState.query)}"
            autocomplete="off"
          >
          <button type="button" class="search-clear" id="visuals-clear" aria-label="Очистити" ${viewState.query ? '' : 'hidden'}>${ICONS.clear}</button>
        </div>

        <div class="filter-chips" role="tablist" aria-label="Категорія зображень">
          ${CATEGORY_LABELS.map(
            (cat) => `
              <button
                type="button"
                class="filter-chip ${viewState.categoryFilter === cat.id ? 'active' : ''}"
                data-cat-filter="${cat.id}"
              >${esc(cat.label)}</button>
            `
          ).join('')}
        </div>

        <div id="visuals-content"></div>
      </div>
    </main>
    ${renderBottomNavHtml('visuals')}
  `;
  bindChromeHandlers(root, handlers);

  const contentEl = root.querySelector('#visuals-content');
  const searchInput = root.querySelector('#visuals-search');
  const clearBtn = root.querySelector('#visuals-clear');

  const updateContent = () => {
    if (!contentEl) return;
    if (viewState.query.trim()) {
      contentEl.innerHTML = renderSearchResultsHtml(groups, viewState.query, viewState.categoryFilter, visualsByKey);
    } else {
      contentEl.innerHTML = renderGroupBrowseHtml(groups, viewState.categoryFilter);
    }

    contentEl.querySelectorAll('[data-visual-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.tap();
        viewState.selectedGroupId = btn.getAttribute('data-visual-group');
        renderVisualsView(root, course, handlers);
        window.scrollTo({ top: 0 });
      });
    });

    contentEl.querySelectorAll('[data-open-visual]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = findItemById(btn.getAttribute('data-open-visual'));
        if (item && handlers.onOpenVisualItem) {
          sound.tap();
          handlers.onOpenVisualItem(item);
        }
      });
    });
  };

  searchInput?.addEventListener('input', () => {
    viewState.query = searchInput.value;
    if (clearBtn) clearBtn.hidden = !viewState.query;
    updateContent();
  });

  clearBtn?.addEventListener('click', () => {
    viewState.query = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    clearBtn.hidden = true;
    updateContent();
  });

  root.querySelectorAll('[data-cat-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.tap();
      viewState.categoryFilter = btn.getAttribute('data-cat-filter');
      root.querySelectorAll('[data-cat-filter]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-cat-filter') === viewState.categoryFilter);
      });
      updateContent();
    });
  });

  updateContent();
}
