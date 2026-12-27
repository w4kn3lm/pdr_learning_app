import { esc, linkifyRefsInHtml, linkifyVisualRefs } from './richText.js';

const popupRoot = () => document.getElementById('popup-root');

const CLOSE_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

export function isVisualPopupOpen() {
  const root = popupRoot();
  return Boolean(root && root.querySelector('.popup-backdrop'));
}

export function closeVisualPopup() {
  const root = popupRoot();
  if (root) root.innerHTML = '';
}

function getBadgeLabel(item) {
  if (item.badge) return item.badge;
  if (item.kind === 'sign') {
    return item.code && item.code.startsWith('7.') ? `Табличка ${item.code}` : `Знак ${item.code}`;
  }
  if (item.kind === 'marking') return `Розмітка ${item.code}`;
  if (item.kind === 'special') return 'Розпізнавальний знак';
  return item.ruleRef || item.code || 'Схема';
}

function renderSingleItemHtml(item, visualsByKey) {
  const badge = getBadgeLabel(item);
  const descHtml = item.descriptionHtml
    ? linkifyRefsInHtml(item.descriptionHtml, visualsByKey)
    : `<p>${linkifyVisualRefs(item.description || '', visualsByKey)}</p>`;

  return `
    <div class="popup-backdrop" id="visual-popup-backdrop">
      <div class="visual-popup-panel" role="dialog" aria-modal="true" aria-label="${esc(badge)}">
        <div class="visual-popup-head">
          <span class="tag ${item.kind === 'marking' ? 'tag-review' : 'tag-theory'}">${esc(badge)}</span>
          <button type="button" class="icon-btn" id="btn-close-popup" aria-label="Закрити">
            ${CLOSE_SVG}
          </button>
        </div>
        ${
          item.image
            ? `
              <div class="visual-popup-img-wrap ${item.kind === 'illustration' ? 'wide' : ''}">
                <img src="${esc(item.image)}" alt="${esc(item.title || badge)}">
              </div>
            `
            : ''
        }
        <h3 class="visual-popup-title">${esc(item.title || badge)}</h3>
        <div class="visual-popup-desc">${descHtml}</div>
        <button type="button" class="btn btn-primary btn-block" id="btn-popup-ok">Зрозуміло</button>
      </div>
    </div>
  `;
}

function renderRangeItemsHtml(items, kind, rangeLabel) {
  const label = kind === 'marking' ? `Розмітка ${rangeLabel}` : `Знаки ${rangeLabel}`;
  const cards = items
    .map(
      (item) => `
        <button type="button" class="popup-range-item" data-popup-item-key="${esc(`${item.kind}:${item.code}`)}">
          <div class="popup-range-thumb">
            ${item.image ? `<img src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy">` : ''}
          </div>
          <div class="popup-range-info">
            <div class="popup-range-code">${esc(getBadgeLabel(item))}</div>
            <div class="popup-range-title">${esc(item.title)}</div>
          </div>
        </button>
      `
    )
    .join('');

  return `
    <div class="popup-backdrop" id="visual-popup-backdrop">
      <div class="visual-popup-panel" role="dialog" aria-modal="true" aria-label="${esc(label)}">
        <div class="visual-popup-head">
          <span class="tag ${kind === 'marking' ? 'tag-review' : 'tag-theory'}">${esc(label)}</span>
          <button type="button" class="icon-btn" id="btn-close-popup" aria-label="Закрити">
            ${CLOSE_SVG}
          </button>
        </div>
        <p class="visual-popup-hint">Оберіть елемент для детального опису:</p>
        <div class="visual-popup-range-list">${cards}</div>
        <button type="button" class="btn btn-secondary btn-block" id="btn-popup-ok">Закрити</button>
      </div>
    </div>
  `;
}

function renderRuleClauseHtml(clause, sectionNumber, visualsByKey) {
  const body = clause
    ? linkifyRefsInHtml(clause.html || `<p>${esc(clause.plainText || '')}</p>`, visualsByKey)
    : '<p>Текст пункту не знайдено.</p>';

  return `
    <div class="popup-backdrop" id="visual-popup-backdrop">
      <div class="visual-popup-panel" role="dialog" aria-modal="true" aria-label="ПДР ${esc(clause?.id || '')}">
        <div class="visual-popup-head">
          <span class="tag tag-theory">ПДР ${esc(clause?.id || '')}</span>
          <button type="button" class="icon-btn" id="btn-close-popup" aria-label="Закрити">
            ${CLOSE_SVG}
          </button>
        </div>
        <div class="visual-popup-desc pdr-clause-body">${body}</div>
        <div class="popup-actions-row">
          ${
            sectionNumber
              ? `<button type="button" class="btn btn-secondary" id="btn-popup-jump-pdr">Розділ ${sectionNumber}</button>`
              : ''
          }
          <button type="button" class="btn btn-primary" id="btn-popup-ok">Зрозуміло</button>
        </div>
      </div>
    </div>
  `;
}

function bindCommonDismiss(root) {
  root.querySelector('#visual-popup-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'visual-popup-backdrop') closeVisualPopup();
  });
  root.querySelector('#btn-close-popup')?.addEventListener('click', closeVisualPopup);
  root.querySelector('#btn-popup-ok')?.addEventListener('click', closeVisualPopup);
}

export async function openVisualPopup({
  kind,
  code,
  codes,
  item,
  visualsByKey,
  loadPdrSection,
  onJumpToPdrSection
}) {
  const root = popupRoot();
  if (!root) return;

  if (item) {
    root.innerHTML = renderSingleItemHtml(item, visualsByKey);
    bindCommonDismiss(root);
    return;
  }

  // Handle cross-referenced ПДР rule clauses (e.g. TRI_9.10)
  if (kind === 'rule' && code) {
    const secMatch = String(code).match(/^(\d+)/);
    const secNum = secMatch ? parseInt(secMatch[1], 10) : null;
    if (!secNum || !loadPdrSection) return;

    root.innerHTML = `
      <div class="popup-backdrop" id="visual-popup-backdrop">
        <div class="visual-popup-panel" role="dialog" aria-modal="true">
          <div class="visual-popup-head">
            <span class="tag tag-theory">ПДР ${esc(code)}</span>
            <button type="button" class="icon-btn" id="btn-close-popup" aria-label="Закрити">${CLOSE_SVG}</button>
          </div>
          <p class="visual-popup-hint">Завантаження тексту…</p>
        </div>
      </div>
    `;
    bindCommonDismiss(root);

    try {
      const secData = await loadPdrSection(secNum);
      const clauses = secData.clauses || [];
      let clause = clauses.find((c) => c.id === code);
      if (!clause) {
        // Fallback prefix match (e.g. "2.9.а" -> "2.9")
        clause = clauses.find((c) => code.startsWith(c.id + '.') || c.id.startsWith(code));
      }
      if (!isVisualPopupOpen()) return;
      root.innerHTML = renderRuleClauseHtml(clause || { id: code, plainText: `Пункт ${code} знаходиться у розділі ${secNum} ПДР.` }, secNum, visualsByKey);
      bindCommonDismiss(root);
      root.querySelector('#btn-popup-jump-pdr')?.addEventListener('click', () => {
        closeVisualPopup();
        if (onJumpToPdrSection) onJumpToPdrSection(secNum, clause?.id || code);
      });
    } catch (err) {
      if (!isVisualPopupOpen()) return;
      root.innerHTML = renderRuleClauseHtml({ id: code, plainText: err.message || 'Не вдалося завантажити пункт ПДР.' }, null, visualsByKey);
      bindCommonDismiss(root);
    }
    return;
  }

  // Multiple codes (range like 3.35–3.38)
  if (Array.isArray(codes) && codes.length > 1) {
    const items = codes
      .map((c) => visualsByKey.get(`${kind}:${c}`))
      .filter(Boolean);
    if (items.length === 0) return;
    if (items.length === 1) {
      root.innerHTML = renderSingleItemHtml(items[0], visualsByKey);
      bindCommonDismiss(root);
      return;
    }
    const rangeLabel = `${items[0].code}–${items[items.length - 1].code}`;
    root.innerHTML = renderRangeItemsHtml(items, kind, rangeLabel);
    bindCommonDismiss(root);
    root.querySelectorAll('[data-popup-item-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-popup-item-key');
        const picked = visualsByKey.get(key);
        if (picked) {
          root.innerHTML = renderSingleItemHtml(picked, visualsByKey);
          bindCommonDismiss(root);
        }
      });
    });
    return;
  }

  // Single sign, marking, or special alias
  const lookupKey = `${kind}:${code}`;
  const found = visualsByKey.get(lookupKey) || visualsByKey.get(code);
  if (!found) return;

  root.innerHTML = renderSingleItemHtml(found, visualsByKey);
  bindCommonDismiss(root);
}
