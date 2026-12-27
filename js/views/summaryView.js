import { esc } from '../richText.js';

export function renderSummaryView(root, result, handlers) {
  const {
    lesson,
    xpEarned,
    accuracy,
    streak,
    wasFirstTime,
    streakUpdatedToday,
    totalQuestions = 0,
    firstAttemptCorrect = 0,
    mistakesCount = Math.max(0, totalQuestions - firstAttemptCorrect),
    missedQuestions = [],
    isCustomReview = false
  } = result;

  const isSectionExam = lesson.type === 'section_exam';
  const isMvs20Exam = lesson.type === 'review_check' && lesson.mode === 'mvs_exam';

  let heading = accuracy === 100 ? 'Бездоганно!' : accuracy >= 75 ? 'Урок пройдено!' : 'Добра практика!';
  let subtitle = wasFirstTime
    ? `«${lesson.module?.title || lesson.section?.code || ''} · ${lesson.label}» зараховано. Наступний крок відкрито!`
    : `Повторне проходження «${lesson.module?.title || lesson.section?.code || ''} · ${lesson.label}» завершено.`;
  let verdictHtml = '';
  let iconClass = '';

  if (isSectionExam) {
    const passed = accuracy >= 90 || mistakesCount <= 2;
    heading = passed ? 'Іспит розділу складено!' : 'Перевірку розділу завершено';
    subtitle = wasFirstTime
      ? `«${lesson.section.code}: ${lesson.section.title}» — суцільний тест МВС зараховано.`
      : `Повторна суцільна перевірка «${lesson.section.code}: ${lesson.section.title}» завершена.`;
    iconClass = passed ? '' : 'warn';
    verdictHtml = `
      <div class="summary-verdict ${passed ? 'pass' : 'fail'}">
        Правильно: <strong>${firstAttemptCorrect} з ${totalQuestions}</strong> · Помилок: <strong>${mistakesCount}</strong>
      </div>
    `;
  } else if (isMvs20Exam) {
    const maxMistakes = lesson.examPassMaxMistakes ?? 2;
    const passed = mistakesCount <= maxMistakes;
    heading = passed ? 'Іспит МВС складено!' : 'Потрібна додаткова практика';
    subtitle = `Симуляція екзамену МВС (${lesson.sectionCount} ${lesson.sectionCount === 1 ? 'розділ' : 'розділів'}). Поріг складання: ≤ ${maxMistakes} помилок.`;
    iconClass = passed ? '' : 'fail';
    verdictHtml = `
      <div class="summary-verdict ${passed ? 'pass' : 'fail'}">
        ${passed ? 'Складено' : 'Не складено'} · Правильно: <strong>${firstAttemptCorrect} з ${totalQuestions}</strong> · Помилок: <strong>${mistakesCount}</strong>
      </div>
    `;
  } else if (isCustomReview) {
    heading = accuracy >= 90 ? 'Чудовий результат!' : accuracy >= 70 ? 'Добре повторення!' : 'Слабкі місця зафіксовано';
    subtitle = `${lesson.label} завершено.`;
    verdictHtml = `
      <div class="summary-verdict ${mistakesCount <= 2 ? 'pass' : 'neutral'}">
        Правильно: <strong>${firstAttemptCorrect} з ${totalQuestions}</strong> · Помилок: <strong>${mistakesCount}</strong>
      </div>
    `;
  }

  const statsClass = streakUpdatedToday ? 'summary-stats' : 'summary-stats two-cols';
  const streakStatHtml = streakUpdatedToday
    ? `
      <div class="summary-stat">
        <div class="summary-stat-val streak">${streak}</div>
        <div class="summary-stat-label">Стрік (дн.)</div>
      </div>
    `
    : '';

  const retryBtnHtml =
    Array.isArray(missedQuestions) && missedQuestions.length > 0 && handlers.onRetryMistakes
      ? `
        <button type="button" class="btn btn-secondary btn-block" id="btn-summary-retry" style="margin-bottom: 10px;">
          Повторити помилки (${missedQuestions.length})
        </button>
      `
      : '';

  root.innerHTML = `
    <main class="summary-shell">
      <div class="container">
        <div class="summary-card">
          <div class="summary-icon ${iconClass}" aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <h1 class="summary-title">${heading}</h1>
          <p class="summary-sub">${esc(subtitle)}</p>
          ${verdictHtml}

          <div class="${statsClass}">
            <div class="summary-stat">
              <div class="summary-stat-val xp">+${xpEarned}</div>
              <div class="summary-stat-label">Досвід XP</div>
            </div>
            <div class="summary-stat">
              <div class="summary-stat-val acc">${accuracy}%</div>
              <div class="summary-stat-label">Точність</div>
            </div>
            ${streakStatHtml}
          </div>

          ${retryBtnHtml}
          <button type="button" class="btn btn-primary btn-block" id="btn-summary-done">
            Продовжити
          </button>
        </div>
      </div>
    </main>
  `;

  root.querySelector('#btn-summary-retry')?.addEventListener('click', () => {
    handlers.onRetryMistakes(missedQuestions);
  });

  root.querySelector('#btn-summary-done')?.addEventListener('click', () => {
    handlers.onDone();
  });
}
