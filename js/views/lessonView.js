import { recordAnswer } from '../store.js';
import { shuffleArray } from '../engine.js';
import { sound } from '../sound.js';
import { esc, linkifyVisualRefs } from '../richText.js';

const KEYS_UA = ['А', 'Б', 'В', 'Г'];

const CHEVRON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
const BOOK_SMALL_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`;

export function renderBulletsList(bullets, expandedSet) {
  if (!Array.isArray(bullets) || bullets.length === 0) return '';
  return `
    <ul class="theory-bullets">
      ${bullets
        .map((raw, idx) => {
          const b = typeof raw === 'string' ? { text: raw } : raw;
          if (!b.image) {
            return `<li>${esc(b.text)}</li>`;
          }
          const isOpen = expandedSet.has(idx);
          return `
            <li class="has-demo ${isOpen ? 'open' : ''}">
              <button
                type="button"
                class="theory-bullet-toggle"
                data-bullet-idx="${idx}"
                aria-expanded="${isOpen}"
              >
                <span>${esc(b.text)}</span>
                <span class="bullet-chevron">${CHEVRON_SVG}</span>
              </button>
              ${
                isOpen
                  ? `
                    <div class="theory-bullet-media">
                      <div class="theory-bullet-img-frame">
                        <img src="${esc(b.image)}" alt="${esc(b.caption || b.text)}">
                      </div>
                      ${b.caption ? `<p class="theory-bullet-caption">${esc(b.caption)}</p>` : ''}
                    </div>
                  `
                  : ''
              }
            </li>
          `;
        })
        .join('')}
    </ul>
  `;
}

export function mountLessonView(root, session, handlers) {
  const theoryCards = session.theoryCards || [];
  const queue = session.queue.map((item) => ({ ...item }));
  const totalOriginal = queue.length;

  let phase = theoryCards.length > 0 ? 'theory' : 'quiz';
  let theoryIndex = 0;
  let expandedBullets = new Set();
  let lastAnimatedKey = null;

  let qIndex = 0;
  let resolvedOriginal = 0;
  let firstAttemptCorrect = 0;
  const seenQuestionIds = new Set();
  const missedQuestions = [];
  const singlePass = Boolean(session.singlePass);

  let selectedValue = null;
  let checkedState = null;
  let matchState = null;

  function initQuestionState() {
    selectedValue = null;
    checkedState = null;
    matchState = null;

    const item = queue[qIndex];
    if (item && item.question.type === 'matching') {
      const pairs = item.question.pairs.map((p, idx) => ({ ...p, pairId: idx }));
      matchState = {
        leftItems: pairs,
        rightItems: shuffleArray(pairs),
        selectedLeft: null,
        selectedRight: null,
        matchedSet: new Set(),
        mismatchPair: null,
        hadMistake: false,
        busy: false
      };
    }
  }

  function getProgressPercent() {
    const totalSteps = theoryCards.length + totalOriginal;
    if (totalSteps === 0) return 100;
    const doneSteps = phase === 'theory' ? theoryIndex : theoryCards.length + resolvedOriginal;
    return Math.min(100, Math.round((doneSteps / totalSteps) * 100));
  }

  function handleCheck() {
    if (checkedState || selectedValue === null) return;
    const item = queue[qIndex];
    const q = item.question;

    let isCorrect = false;
    if (q.type === 'single_choice' || q.type === 'image_choice') {
      isCorrect = selectedValue === q.correctIndex;
    } else if (q.type === 'true_false') {
      isCorrect = selectedValue === q.correct;
    }

    finalizeQuestionOutcome(item, isCorrect);
  }

  function finalizeQuestionOutcome(item, isCorrect) {
    const q = item.question;
    const isFirstAttempt = !seenQuestionIds.has(q.id);
    seenQuestionIds.add(q.id);

    if (isCorrect) {
      sound.correct();
      resolvedOriginal += 1;
      if (isFirstAttempt) {
        firstAttemptCorrect += 1;
        recordAnswer(q.id, true);
      }
      checkedState = { isCorrect: true };
    } else {
      sound.wrong();
      if (isFirstAttempt) {
        recordAnswer(q.id, false);
        missedQuestions.push(q);
      }
      if (singlePass) {
        resolvedOriginal += 1;
      } else {
        // Silently re-queue missed question to the end of the lesson
        queue.push({
          ...item,
          isRetry: true
        });
      }
      checkedState = { isCorrect: false };
    }

    render();
  }

  function finalizeMatchingOutcome(item, hadMistake) {
    const q = item.question;
    const isFirstAttempt = !seenQuestionIds.has(q.id);
    seenQuestionIds.add(q.id);

    // Completing all pairs always shows "Правильно!" and never re-queues at the end.
    // Mistakes during pairing still affect accuracy % and SRS.
    sound.correct();
    resolvedOriginal += 1;
    if (isFirstAttempt) {
      if (!hadMistake) {
        firstAttemptCorrect += 1;
        recordAnswer(q.id, true);
      } else {
        recordAnswer(q.id, false);
        missedQuestions.push(q);
      }
    }
    checkedState = { isCorrect: true };
    render();
  }

  function handleContinue() {
    if (!checkedState) return;
    sound.tap();
    qIndex += 1;
    if (qIndex >= queue.length) {
      cleanup();
      const accuracy = totalOriginal > 0 ? Math.round((firstAttemptCorrect / totalOriginal) * 100) : 100;
      const xpEarned = firstAttemptCorrect * 10 + 20;
      const mistakesCount = totalOriginal - firstAttemptCorrect;
      handlers.onComplete({
        lesson: session.lesson,
        accuracy,
        xpEarned,
        totalQuestions: totalOriginal,
        firstAttemptCorrect,
        mistakesCount,
        missedQuestions,
        isExam: Boolean(session.isExam),
        isCustomReview: Boolean(session.isCustomReview)
      });
      return;
    }
    initQuestionState();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleMatchTap(side, pairId) {
    if (!matchState || matchState.busy || checkedState) return;
    if (matchState.matchedSet.has(pairId)) return;

    sound.tap();
    if (side === 'left') {
      matchState.selectedLeft = matchState.selectedLeft === pairId ? null : pairId;
    } else {
      matchState.selectedRight = matchState.selectedRight === pairId ? null : pairId;
    }

    if (matchState.selectedLeft !== null && matchState.selectedRight !== null) {
      const leftId = matchState.selectedLeft;
      const rightId = matchState.selectedRight;

      if (leftId === rightId) {
        matchState.matchedSet.add(leftId);
        matchState.selectedLeft = null;
        matchState.selectedRight = null;
        sound.correct();

        if (matchState.matchedSet.size === matchState.leftItems.length) {
          const item = queue[qIndex];
          finalizeMatchingOutcome(item, matchState.hadMistake);
          return;
        }
      } else {
        matchState.hadMistake = true;
        matchState.mismatchPair = { left: leftId, right: rightId };
        matchState.busy = true;
        sound.wrong();
        render();
        setTimeout(() => {
          if (!matchState) return;
          matchState.mismatchPair = null;
          matchState.selectedLeft = null;
          matchState.selectedRight = null;
          matchState.busy = false;
          render();
        }, 420);
        return;
      }
    }

    render();
  }

  function onKeyDown(e) {
    // Do not intercept keys when a reference modal or visual popup is open over the lesson
    if (document.querySelector('#popup-root .popup-backdrop, #modal-root .modal-backdrop')) return;

    if (phase === 'theory') {
      if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        advanceTheory();
      } else if (e.key === 'ArrowLeft' && theoryIndex > 0) {
        e.preventDefault();
        theoryIndex -= 1;
        expandedBullets = new Set();
        render();
      }
      return;
    }

    const item = queue[qIndex];
    if (!item) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      if (checkedState) {
        handleContinue();
      } else if (selectedValue !== null) {
        handleCheck();
      }
      return;
    }

    if (checkedState) return;
    const q = item.question;
    if (q.type === 'single_choice' || q.type === 'image_choice') {
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= q.options.length) {
        sound.tap();
        selectedValue = num - 1;
        render();
      }
    } else if (q.type === 'true_false') {
      if (e.key === '1') {
        sound.tap();
        selectedValue = true;
        render();
      } else if (e.key === '2') {
        sound.tap();
        selectedValue = false;
        render();
      }
    }
  }

  function advanceTheory() {
    sound.tap();
    expandedBullets = new Set();
    if (theoryIndex < theoryCards.length - 1) {
      theoryIndex += 1;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      phase = 'quiz';
      initQuestionState();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function confirmExit() {
    const hasProgress = phase === 'quiz' ? (qIndex > 0 || checkedState !== null) : theoryIndex > 0;
    if (!hasProgress || window.confirm('Вийти з уроку? Поточний прогрес уроку не збережеться.')) {
      cleanup();
      handlers.onExit();
    }
  }

  function renderTheoryBody(shouldAnimate) {
    const card = theoryCards[theoryIndex];
    const dotsHtml = theoryCards
      .map((_, i) => `<span class="theory-dot ${i === theoryIndex ? 'active' : ''}"></span>`)
      .join('');

    return `
      <div class="stage-tag-row">
        <span class="tag tag-theory">Теорія · ${theoryIndex + 1} з ${theoryCards.length}</span>
        ${card.ruleRef ? `<span class="tag tag-rule">${esc(card.ruleRef)}</span>` : ''}
      </div>

      <article class="theory-card ${shouldAnimate ? 'animate-in' : ''}">
        <h1 class="theory-title">${esc(card.title)}</h1>
        ${
          card.image
            ? `<div class="theory-image-wrap"><div class="sign-frame"><img src="${esc(card.image)}" alt="${esc(card.title)}"></div></div>`
            : ''
        }
        ${card.body ? `<p class="theory-body">${esc(card.body)}</p>` : ''}
        ${renderBulletsList(card.bullets, expandedBullets)}
        <div class="theory-dots">${dotsHtml}</div>
      </article>
    `;
  }

  function renderQuestionBody(shouldAnimate) {
    const item = queue[qIndex];
    const q = item.question;

    const tags = [];
    if (session.lesson.type === 'section_exam') {
      tags.push(`<span class="tag tag-official">Суцільний тест МВС · ${esc(session.lesson.section.code)}</span>`);
    } else if (session.lesson.type === 'review_check') {
      tags.push(`<span class="tag tag-official">${esc(session.lesson.label || 'Перевірка знань')}</span>`);
    } else if (q.official || session.lesson.type === 'exam') {
      tags.push(`<span class="tag tag-official">Іспит МВС</span>`);
    }
    if (item.isRetry) {
      tags.push(`<span class="tag tag-retry">Виправлення помилки</span>`);
    } else if (item.isReview) {
      tags.push(`<span class="tag tag-review">Повторення</span>`);
    }

    let interactiveHtml = '';

    if (q.type === 'single_choice') {
      interactiveHtml = `
        <div class="options-list">
          ${q.options
            .map((opt, idx) => {
              let cls = 'option-btn';
              if (checkedState) {
                if (idx === q.correctIndex) cls += ' correct';
                else if (idx === selectedValue) cls += ' wrong';
              } else if (selectedValue === idx) {
                cls += ' selected';
              }
              return `
                <button type="button" class="${cls}" data-opt-idx="${idx}" ${checkedState ? 'disabled' : ''}>
                  <span class="option-key">${KEYS_UA[idx] || idx + 1}</span>
                  <span>${esc(opt)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    } else if (q.type === 'true_false') {
      const choices = [
        { val: true, label: 'Так' },
        { val: false, label: 'Ні' }
      ];
      interactiveHtml = `
        <div class="options-list true-false">
          ${choices
            .map((ch) => {
              let cls = 'option-btn tf-btn';
              if (checkedState) {
                if (ch.val === q.correct) cls += ' correct';
                else if (ch.val === selectedValue) cls += ' wrong';
              } else if (selectedValue === ch.val) {
                cls += ' selected';
              }
              return `
                <button type="button" class="${cls}" data-tf-val="${ch.val}" ${checkedState ? 'disabled' : ''}>
                  <span>${ch.label}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    } else if (q.type === 'image_choice') {
      interactiveHtml = `
        <div class="image-grid">
          ${q.options
            .map((opt, idx) => {
              let cls = 'image-option';
              if (checkedState) {
                if (idx === q.correctIndex) cls += ' correct';
                else if (idx === selectedValue) cls += ' wrong';
              } else if (selectedValue === idx) {
                cls += ' selected';
              }
              return `
                <button type="button" class="${cls}" data-opt-idx="${idx}" ${checkedState ? 'disabled' : ''}>
                  <div class="image-option-box">
                    <img src="${esc(opt.image)}" alt="Варіант ${esc(opt.label || KEYS_UA[idx])}">
                  </div>
                  <span class="image-option-label">${esc(opt.label || KEYS_UA[idx])}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    } else if (q.type === 'matching' && matchState) {
      const leftHtml = matchState.leftItems
        .map((p) => {
          let cls = 'match-chip';
          if (matchState.matchedSet.has(p.pairId)) cls += ' matched';
          else if (matchState.mismatchPair?.left === p.pairId) cls += ' mismatch';
          else if (matchState.selectedLeft === p.pairId) cls += ' selected';

          return `
            <button type="button" class="${cls}" data-match-side="left" data-pair-id="${p.pairId}">
              ${p.leftImage ? `<img src="${esc(p.leftImage)}" alt="${esc(p.left)}">` : ''}
              <span>${esc(p.left)}</span>
            </button>
          `;
        })
        .join('');

      const rightHtml = matchState.rightItems
        .map((p) => {
          let cls = 'match-chip';
          if (matchState.matchedSet.has(p.pairId)) cls += ' matched';
          else if (matchState.mismatchPair?.right === p.pairId) cls += ' mismatch';
          else if (matchState.selectedRight === p.pairId) cls += ' selected';

          return `
            <button type="button" class="${cls}" data-match-side="right" data-pair-id="${p.pairId}">
              <span>${esc(p.right)}</span>
            </button>
          `;
        })
        .join('');

      interactiveHtml = `
        <p class="matching-hint">Обери елемент ліворуч і відповідну пару праворуч (${matchState.matchedSet.size}/${matchState.leftItems.length})</p>
        <div class="matching-grid">
          <div class="matching-col">${leftHtml}</div>
          <div class="matching-col">${rightHtml}</div>
        </div>
      `;
    }

    return `
      ${tags.length ? `<div class="stage-tag-row">${tags.join('')}</div>` : ''}
      <div class="question-card ${shouldAnimate ? 'animate-in' : ''}">
        <h1 class="question-prompt">${esc(q.prompt)}</h1>
        ${
          q.image
            ? `<div class="question-media"><div class="sign-frame"><img src="${esc(q.image)}" alt="Ілюстрація до питання"></div></div>`
            : ''
        }
        ${interactiveHtml}
      </div>
    `;
  }

  function renderFooterOrFeedback() {
    if (phase === 'theory') {
      const isLast = theoryIndex === theoryCards.length - 1;
      return `
        <footer class="lesson-footer">
          <div class="container footer-actions-row">
            ${
              theoryIndex > 0
                ? `<button type="button" class="btn btn-secondary" id="btn-theory-prev" style="flex: 0 0 110px;">Назад</button>`
                : ''
            }
            <button type="button" class="btn btn-primary btn-block" id="btn-theory-next">
              ${isLast ? 'Перейти до завдань' : 'Далі'}
            </button>
          </div>
        </footer>
      `;
    }

    const item = queue[qIndex];
    const q = item.question;

    if (checkedState) {
      const ok = checkedState.isCorrect;
      const titleIcon = ok
        ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`
        : `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

      const ruleBtn = q.ruleRef
        ? `<button type="button" class="tag tag-rule tag-rule-btn" id="btn-open-rule-ref" title="Відкрити текст пункту ПДР">${BOOK_SMALL_SVG}<span>${esc(q.ruleRef)}</span></button>`
        : '';

      return `
        <div class="feedback-sheet ${ok ? 'correct' : 'wrong'}" role="status">
          <div class="container">
            <div class="feedback-header">
              <div class="feedback-title">
                ${titleIcon}
                <span>${ok ? 'Правильно!' : 'Є помилка'}</span>
              </div>
              ${ruleBtn}
            </div>
            <p class="feedback-explanation">${linkifyVisualRefs(q.explanation, handlers.visualsByKey)}</p>
            <button type="button" class="btn btn-block ${ok ? 'btn-primary' : 'btn-danger'}" id="btn-continue">
              Далі
            </button>
          </div>
        </div>
      `;
    }

    if (q.type === 'matching') {
      return `
        <footer class="lesson-footer">
          <div class="container">
            <button type="button" class="btn btn-primary btn-block" disabled>
              З'єднай усі пари (${matchState.matchedSet.size}/${matchState.leftItems.length})
            </button>
          </div>
        </footer>
      `;
    }

    return `
      <footer class="lesson-footer">
        <div class="container">
          <button type="button" class="btn btn-primary btn-block" id="btn-check" ${selectedValue === null ? 'disabled' : ''}>
            Перевірити
          </button>
        </div>
      </footer>
    `;
  }

  function render() {
    const currentKey = phase === 'theory' ? `t:${theoryIndex}` : `q:${qIndex}`;
    const shouldAnimate = currentKey !== lastAnimatedKey;
    lastAnimatedKey = currentKey;

    const pct = getProgressPercent();
    const stepText =
      phase === 'theory'
        ? `${theoryIndex + 1}/${theoryCards.length}`
        : `${Math.min(resolvedOriginal + (checkedState?.isCorrect ? 0 : 1), totalOriginal)}/${totalOriginal}`;

    root.innerHTML = `
      <div class="lesson-shell">
        <header class="lesson-header">
          <div class="container lesson-header-inner">
            <button type="button" class="icon-btn" id="btn-exit-lesson" aria-label="Закрити урок">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
            <div class="lesson-progress-wrap">
              <div class="lesson-progress-track">
                <div class="progress-fill" style="width: ${pct}%"></div>
              </div>
            </div>
            <span class="lesson-step-counter">${stepText}</span>
          </div>
        </header>

        <main class="lesson-body">
          <div class="container">
            ${phase === 'theory' ? renderTheoryBody(shouldAnimate) : renderQuestionBody(shouldAnimate)}
          </div>
        </main>

        ${renderFooterOrFeedback()}
      </div>
    `;

    root.querySelector('#btn-exit-lesson')?.addEventListener('click', confirmExit);

    if (phase === 'theory') {
      root.querySelectorAll('[data-bullet-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-bullet-idx'), 10);
          sound.tap();
          if (expandedBullets.has(idx)) expandedBullets.delete(idx);
          else expandedBullets.add(idx);
          render();
        });
      });

      root.querySelector('#btn-theory-prev')?.addEventListener('click', () => {
        sound.tap();
        expandedBullets = new Set();
        theoryIndex = Math.max(0, theoryIndex - 1);
        render();
      });
      root.querySelector('#btn-theory-next')?.addEventListener('click', advanceTheory);
    } else {
      root.querySelectorAll('[data-opt-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.tap();
          selectedValue = parseInt(btn.getAttribute('data-opt-idx'), 10);
          render();
        });
      });

      root.querySelectorAll('[data-tf-val]').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.tap();
          selectedValue = btn.getAttribute('data-tf-val') === 'true';
          render();
        });
      });

      root.querySelectorAll('[data-match-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const side = btn.getAttribute('data-match-side');
          const pairId = parseInt(btn.getAttribute('data-pair-id'), 10);
          handleMatchTap(side, pairId);
        });
      });

      root.querySelector('#btn-check')?.addEventListener('click', handleCheck);
      root.querySelector('#btn-continue')?.addEventListener('click', handleContinue);
      root.querySelector('#btn-open-rule-ref')?.addEventListener('click', () => {
        const item = queue[qIndex];
        if (item?.question?.ruleRef && handlers.onOpenRuleRef) {
          sound.tap();
          handlers.onOpenRuleRef(item.question.ruleRef, item.question);
        }
      });
    }
  }

  function cleanup() {
    window.removeEventListener('keydown', onKeyDown);
  }

  if (phase === 'quiz') {
    initQuestionState();
  }
  window.addEventListener('keydown', onKeyDown);
  render();

  return cleanup;
}
