/**
 * Lesson queue builder, sequential or per-section unlocking, mastery,
 * 70% official MVS / 30% casual interleaving across module stages,
 * 100% MVS coverage guarantee per module, full-section continuous MVS exams,
 * and past-sections knowledge check / SRS review sessions.
 */

export function getLessonAccessMap(course, state) {
  const map = new Map();
  const freeAccess = Boolean(state?.prefs?.freeSectionAccess);

  if (!freeAccess) {
    let foundActive = false;
    for (const lesson of course.allLessons) {
      if (state.completedLessons[lesson.key]) {
        map.set(lesson.key, 'done');
      } else if (!foundActive) {
        map.set(lesson.key, 'active');
        foundActive = true;
      } else {
        map.set(lesson.key, 'locked');
      }
    }
    return map;
  }

  // Free section access: unlock Lesson 1 of every section independently,
  // while keeping stages and the final MVS exam inside each section sequential.
  const lessonsBySec = new Map();
  for (const lesson of course.allLessons) {
    if (!lessonsBySec.has(lesson.sectionId)) lessonsBySec.set(lesson.sectionId, []);
    lessonsBySec.get(lesson.sectionId).push(lesson);
  }
  for (const lessons of lessonsBySec.values()) {
    let foundActive = false;
    for (const lesson of lessons) {
      if (state.completedLessons[lesson.key]) {
        map.set(lesson.key, 'done');
      } else if (!foundActive) {
        map.set(lesson.key, 'active');
        foundActive = true;
      } else {
        map.set(lesson.key, 'locked');
      }
    }
  }
  return map;
}

export function getCourseProgress(course, state) {
  const totalCount = course.allLessons.length;
  let completedCount = 0;
  for (const lesson of course.allLessons) {
    if (state.completedLessons[lesson.key]) completedCount++;
  }
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  return { completedCount, totalCount, percent };
}

export function getSectionProgress(course, section, state) {
  const lessons = course.allLessons.filter((l) => l.sectionId === section.id);
  const totalCount = lessons.length;
  let completedCount = 0;
  for (const l of lessons) {
    if (state.completedLessons[l.key]) completedCount++;
  }
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const examDone = Boolean(section.examLessonKey && state.completedLessons[section.examLessonKey]);
  const isCompleted = totalCount > 0 && completedCount === totalCount;
  const hasStarted = completedCount > 0;
  return { completedCount, totalCount, percent, examDone, hasStarted, isCompleted };
}

export function getStudiedSections(course, state) {
  const srs = state.srs || {};
  return course.sections.filter((section) => {
    const lessons = course.allLessons.filter((l) => l.sectionId === section.id);
    if (lessons.some((l) => Boolean(state.completedLessons[l.key]))) return true;
    for (const mod of section.modules || []) {
      if ((mod.questions || []).some((q) => Boolean(srs[q.id]))) return true;
    }
    return false;
  });
}

export function getModuleMastery(mod, state) {
  let doneLessons = 0;
  for (let i = 0; i < mod.lessonsCount; i++) {
    if (state.completedLessons[`${mod.id}:${i}`]) doneLessons++;
  }
  const lessonPart = mod.lessonsCount > 0 ? doneLessons / mod.lessonsCount : 0;

  let qScoreSum = 0;
  for (const q of mod.questions) {
    const rec = state.srs[q.id];
    if (rec) {
      qScoreSum += Math.min(1, rec.box / 3);
    }
  }
  const qPart = mod.questions.length > 0 ? qScoreSum / mod.questions.length : 0;

  return Math.round((lessonPart * 0.55 + qPart * 0.45) * 100);
}

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function reviewUrgencyScore(q, srsMap, now) {
  const rec = srsMap[q.id];
  if (!rec) {
    return 45 + Math.random() * 5;
  }

  let score = 0;
  if (rec.box === 0 && rec.wrongCount > 0) {
    score += 120 + Math.min(rec.wrongCount * 10, 40);
  }
  if (rec.nextReviewAt <= now) {
    const overdueDays = Math.max(0, (now - rec.nextReviewAt) / (24 * 60 * 60 * 1000));
    score += 70 + Math.min(overdueDays * 5, 30);
  }
  score += (4 - rec.box) * 12;
  const ageMinutes = Math.max(0, (now - (rec.lastSeenAt || 0)) / 60000);
  score += Math.min(ageMinutes * 0.15, 18);

  return score + Math.random() * 6;
}

/**
 * Strongly prioritize NEVER-SEEN questions inside the current module so the learner
 * covers the entire rule section without repeating the same handful of questions.
 */
function currentPoolScore(q, srsMap, now) {
  const rec = srsMap[q.id];
  let score = 0;

  if (!rec) {
    score += 220;
    if (q.tier === 'core') score += 8;
  } else {
    if (rec.box === 0 && rec.wrongCount > 0) {
      score += 130 + Math.min(rec.wrongCount * 8, 25);
    } else if (rec.nextReviewAt <= now) {
      score += 75;
    } else {
      score += (4 - rec.box) * 15;
    }
    const ageMinutes = Math.max(0, (now - (rec.lastSeenAt || 0)) / 60000);
    score += Math.min(ageMinutes * 0.2, 20);
  }

  return score + Math.random() * 8;
}

function separateConsecutiveMatching(list) {
  const shuffled = shuffleArray(list);
  for (let i = 1; i < shuffled.length; i++) {
    if (shuffled[i].question.type === 'matching' && shuffled[i - 1].question.type === 'matching') {
      const swapIdx = shuffled.findIndex((it, idx) => idx > i && it.question.type !== 'matching');
      if (swapIdx !== -1) {
        [shuffled[i], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[i]];
      }
    }
  }
  return shuffled;
}

export function buildLessonSession(course, lesson, state) {
  const now = Date.now();
  const srsMap = state.srs || {};

  // End-of-section continuous MVS exam: ALL official MVS questions in that section, single pass
  if (lesson.type === 'section_exam') {
    const sec = lesson.section;
    const allMvs = [];
    for (const mod of sec.modules || []) {
      for (const q of mod.questions || []) {
        if (q.official === true) {
          allMvs.push({
            question: q,
            isReview: false,
            isRetry: false,
            sourceModuleTitle: mod.title
          });
        }
      }
    }
    return {
      lesson,
      theoryCards: [],
      singlePass: true,
      isExam: true,
      queue: separateConsecutiveMatching(allMvs)
    };
  }

  const mod = lesson.module;
  const officialPool = mod.questions.filter((q) => q.official === true);
  const casualPool = mod.questions.filter((q) => !q.official);

  // Count how many lessons in this module remain uncompleted (including the current one)
  let remainingUncompleted = 0;
  for (let i = 0; i < mod.lessonsCount; i++) {
    if (!state.completedLessons[`${mod.id}:${i}`]) remainingUncompleted++;
  }
  const remainingLessons = Math.max(
    1,
    state.completedLessons[lesson.key] ? 1 : remainingUncompleted
  );

  const unseenOfficialCount = officialPool.filter((q) => !srsMap[q.id]).length;
  const neededUnseenMvs = Math.ceil(unseenOfficialCount / remainingLessons);

  // Tighter stage pacing (~10-13 questions/stage) while guaranteeing 100% MVS coverage per module
  let mvsTarget = Math.max(6, Math.ceil(officialPool.length / mod.lessonsCount));
  if (neededUnseenMvs > mvsTarget) {
    mvsTarget = Math.min(11, neededUnseenMvs);
  }
  mvsTarget = Math.min(mvsTarget, officialPool.length);

  const casualTarget = Math.min(
    casualPool.length,
    Math.max(2, Math.round((mvsTarget * 3) / 7))
  );

  // Review candidates from previously completed modules (only for practice lessons)
  let reviewMvs = [];
  let reviewCasual = [];
  if (lesson.lessonIndex > 0) {
    const modIdx = course.allModules.findIndex((m) => m.id === mod.id);
    const prevMvsPool = [];
    const prevCasualPool = [];

    for (let i = 0; i < modIdx; i++) {
      const prevMod = course.allModules[i];
      if (state.completedLessons[`${prevMod.id}:0`]) {
        for (const q of prevMod.questions) {
          const entry = { question: q, sourceModuleTitle: prevMod.title };
          if (q.official) prevMvsPool.push(entry);
          else prevCasualPool.push(entry);
        }
      }
    }

    if (prevMvsPool.length > 0) {
      reviewMvs = prevMvsPool
        .map((item) => ({ ...item, score: reviewUrgencyScore(item.question, srsMap, now) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);
    }

    if (prevCasualPool.length > 0) {
      reviewCasual = prevCasualPool
        .map((item) => ({ ...item, score: reviewUrgencyScore(item.question, srsMap, now) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 1);
    }
  }

  // Guarantee enough fresh unseen MVS questions from the current module are always included
  const currentMvsNeeded = Math.max(neededUnseenMvs, mvsTarget - reviewMvs.length);
  const currentMvsCount = Math.min(officialPool.length, Math.max(0, currentMvsNeeded));
  const currentCasualCount = Math.min(casualPool.length, Math.max(0, casualTarget - reviewCasual.length));

  const pickedMvs = officialPool
    .map((q) => ({
      question: q,
      sourceModuleTitle: mod.title,
      score: currentPoolScore(q, srsMap, now)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, currentMvsCount);

  const pickedCasual = casualPool
    .map((q) => ({
      question: q,
      sourceModuleTitle: mod.title,
      score: currentPoolScore(q, srsMap, now)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, currentCasualCount);

  const combined = [
    ...pickedMvs.map((item) => ({
      question: item.question,
      isReview: false,
      isRetry: false,
      sourceModuleTitle: item.sourceModuleTitle
    })),
    ...pickedCasual.map((item) => ({
      question: item.question,
      isReview: false,
      isRetry: false,
      sourceModuleTitle: item.sourceModuleTitle
    })),
    ...reviewMvs.map((item) => ({
      question: item.question,
      isReview: true,
      isRetry: false,
      sourceModuleTitle: item.sourceModuleTitle
    })),
    ...reviewCasual.map((item) => ({
      question: item.question,
      isReview: true,
      isRetry: false,
      sourceModuleTitle: item.sourceModuleTitle
    }))
  ];

  return {
    lesson,
    theoryCards: [],
    singlePass: false,
    isExam: false,
    queue: separateConsecutiveMatching(combined)
  };
}

export function buildReviewSession(course, state, options = {}) {
  const mode = options.mode || 'srs'; // 'srs' | 'mvs_exam' | 'mix'
  const officialOnly = mode === 'mvs_exam' ? true : Boolean(options.officialOnly);
  const desiredCount = mode === 'mvs_exam' ? 20 : Math.max(5, Math.min(60, Number(options.count) || 20));
  const srsMap = state.srs || {};
  const now = Date.now();

  let selectedIds = Array.isArray(options.sectionIds) && options.sectionIds.length > 0
    ? new Set(options.sectionIds)
    : new Set(getStudiedSections(course, state).map((s) => s.id));

  if (selectedIds.size === 0 && course.sections.length > 0) {
    selectedIds.add(course.sections[0].id);
  }

  const pool = [];
  for (const sec of course.sections) {
    if (!selectedIds.has(sec.id)) continue;
    for (const mod of sec.modules || []) {
      for (const q of mod.questions || []) {
        if (officialOnly && q.official !== true) continue;
        pool.push({
          question: q,
          sourceModuleTitle: `${sec.code} · ${mod.title}`
        });
      }
    }
  }

  let picked = [];
  if (mode === 'mvs_exam') {
    picked = pool
      .map((item) => {
        const rec = srsMap[item.question.id];
        const pref = !rec ? 20 : rec.box === 0 && rec.wrongCount > 0 ? 15 : 0;
        return { ...item, score: pref + Math.random() * 100 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, desiredCount);
  } else if (mode === 'srs') {
    picked = pool
      .map((item) => ({ ...item, score: reviewUrgencyScore(item.question, srsMap, now) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, desiredCount);
  } else {
    // 'mix': ~70% official MVS / ~30% casual
    const mvsItems = shuffleArray(pool.filter((it) => it.question.official === true));
    const casualItems = shuffleArray(pool.filter((it) => it.question.official !== true));
    if (officialOnly || casualItems.length === 0) {
      picked = mvsItems.slice(0, desiredCount);
    } else {
      const mvsTarget = Math.min(mvsItems.length, Math.round(desiredCount * 0.7));
      const casualTarget = Math.min(casualItems.length, desiredCount - mvsTarget);
      picked = [
        ...mvsItems.slice(0, mvsTarget),
        ...casualItems.slice(0, casualTarget)
      ];
      if (picked.length < desiredCount) {
        const leftMvs = mvsItems.slice(mvsTarget);
        const leftCas = casualItems.slice(casualTarget);
        picked.push(...[...leftMvs, ...leftCas].slice(0, desiredCount - picked.length));
      }
    }
  }

  const label =
    mode === 'mvs_exam'
      ? 'Іспит МВС (20 питань)'
      : mode === 'srs'
      ? 'Слабкі місця · Повторення'
      : 'Мікс пройдених розділів';

  return {
    lesson: {
      key: null,
      type: 'review_check',
      mode,
      label,
      sectionCount: selectedIds.size,
      examPassMaxMistakes: mode === 'mvs_exam' ? 2 : null
    },
    theoryCards: [],
    singlePass: true,
    isExam: mode === 'mvs_exam',
    isCustomReview: true,
    queue: separateConsecutiveMatching(
      picked.map((item) => ({
        question: item.question,
        isReview: mode !== 'mvs_exam',
        isRetry: false,
        sourceModuleTitle: item.sourceModuleTitle
      }))
    )
  };
}

export function buildMistakeRetrySession(missedQuestions, label = 'Повтор помилок') {
  const unique = [];
  const seen = new Set();
  for (const q of missedQuestions || []) {
    if (!q || !q.id || seen.has(q.id)) continue;
    seen.add(q.id);
    unique.push({
      question: q,
      isReview: false,
      isRetry: true,
      sourceModuleTitle: q.moduleTitle || ''
    });
  }
  return {
    lesson: {
      key: null,
      type: 'review_check',
      mode: 'mistakes',
      label,
      sectionCount: 0,
      examPassMaxMistakes: null
    },
    theoryCards: [],
    singlePass: true,
    isExam: false,
    isCustomReview: true,
    queue: separateConsecutiveMatching(unique)
  };
}
