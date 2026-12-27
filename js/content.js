let pdrIndexCache = null;
const pdrSectionCache = new Map();

export async function loadPdrIndex() {
  if (pdrIndexCache) return pdrIndexCache;
  const res = await fetch('data/pdr/index.json', { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Не вдалося завантажити data/pdr/index.json (HTTP ${res.status})`);
  }
  pdrIndexCache = await res.json();
  return pdrIndexCache;
}

export async function loadPdrSection(sectionNumber) {
  const num = Number(sectionNumber);
  if (pdrSectionCache.has(num)) return pdrSectionCache.get(num);
  const padded = String(num).padStart(2, '0');
  const url = `data/pdr/sec-${padded}.json`;
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Не вдалося завантажити ${url} (HTTP ${res.status})`);
  }
  const data = await res.json();
  pdrSectionCache.set(num, data);
  return data;
}

export function preloadSessionImages(queue) {
  if (!Array.isArray(queue)) return;
  const urls = new Set();
  for (const item of queue) {
    const q = item?.question || item;
    if (!q) continue;
    if (q.image) urls.add(q.image);
    if (Array.isArray(q.options)) {
      for (const opt of q.options) {
        if (opt && typeof opt === 'object' && opt.image) urls.add(opt.image);
      }
    }
    if (Array.isArray(q.pairs)) {
      for (const pair of q.pairs) {
        if (pair && pair.leftImage) urls.add(pair.leftImage);
      }
    }
  }
  for (const url of urls) {
    const img = new Image();
    img.src = url;
  }
}

function buildVisualsIndex(visualsData) {
  const byKey = new Map();
  const groups = Array.isArray(visualsData?.groups) ? visualsData.groups : [];
  const clauseDemos =
    visualsData?.clauseDemos && typeof visualsData.clauseDemos === 'object'
      ? visualsData.clauseDemos
      : {};

  for (const group of groups) {
    for (const item of group.items || []) {
      if (item.id) byKey.set(item.id, item);
      if (item.kind === 'sign' && item.code) {
        byKey.set(`sign:${item.code}`, item);
      } else if (item.kind === 'marking' && item.code) {
        byKey.set(`marking:${item.code}`, item);
      }
    }
  }

  const aliases = visualsData?.specialAliases || {};
  for (const [aliasKey, entry] of Object.entries(aliases)) {
    byKey.set(`special:${aliasKey}`, entry);
    if (entry?.id) byKey.set(entry.id, entry);
  }

  return { groups, clauseDemos, byKey };
}

export async function loadCourse() {
  const [indexRes, visualsRes] = await Promise.all([
    fetch('data/course.json', { cache: 'no-cache' }),
    fetch('data/visuals.json', { cache: 'no-cache' })
  ]);

  if (!indexRes.ok) {
    throw new Error(`Не вдалося завантажити data/course.json (HTTP ${indexRes.status})`);
  }
  const index = await indexRes.json();

  let visualsData = { groups: [], clauseDemos: {}, specialAliases: {} };
  if (visualsRes.ok) {
    visualsData = await visualsRes.json();
  }
  const visuals = buildVisualsIndex(visualsData);

  const hydratedSections = await Promise.all(
    index.sections.map(async (secMeta) => {
      const res = await fetch(secMeta.file, { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`Не вдалося завантажити ${secMeta.file} (HTTP ${res.status})`);
      }
      const secData = await res.json();
      return {
        ...secMeta,
        rules: secData.rules && typeof secData.rules === 'object' ? secData.rules : {},
        modules: Array.isArray(secData.modules) ? secData.modules : []
      };
    })
  );

  const allModules = [];
  const allLessons = [];
  const modulesById = new Map();
  const questionsById = new Map();
  const rulesByRef = new Map();
  const sectionsOut = [];

  for (const section of hydratedSections) {
    for (const [ref, ruleObj] of Object.entries(section.rules || {})) {
      if (ruleObj && typeof ruleObj === 'object') {
        rulesByRef.set(ref, { ref, ...ruleObj });
      }
    }

    const sectionModules = [];
    let sectionModulesLessonCount = 0;
    let sectionMvsCount = 0;
    let sectionTotalQuestions = 0;

    for (const mod of section.modules) {
      const questions = Array.isArray(mod.questions) ? mod.questions : [];
      const hasOfficial = questions.some((q) => q.official === true);
      const defaultLessons = hasOfficial ? 4 : 3;
      const lessonsCount = Math.max(1, mod.lessonsCount || defaultLessons);

      const enrichedModule = {
        ...mod,
        sectionId: section.id,
        sectionCode: section.code,
        sectionTitle: section.title,
        accent: section.accent || '#16A34A',
        lessonsCount,
        hasOfficial,
        theory: Array.isArray(mod.theory) ? mod.theory : [],
        questions
      };

      sectionModules.push(enrichedModule);
      allModules.push(enrichedModule);
      modulesById.set(enrichedModule.id, enrichedModule);

      for (const q of enrichedModule.questions) {
        sectionTotalQuestions += 1;
        if (q.official === true) sectionMvsCount += 1;
        questionsById.set(q.id, {
          ...q,
          moduleId: enrichedModule.id,
          moduleTitle: enrichedModule.title,
          sectionId: section.id,
          sectionCode: section.code
        });
      }

      for (let i = 0; i < enrichedModule.lessonsCount; i++) {
        const isBase = i === 0;
        const type = isBase ? 'base' : 'practice';
        const label = isBase ? 'Базовий тест' : `Тренування ${i}`;

        allLessons.push({
          key: `${enrichedModule.id}:${i}`,
          moduleId: enrichedModule.id,
          sectionId: section.id,
          lessonIndex: i,
          type,
          label,
          module: enrichedModule,
          section
        });
        sectionModulesLessonCount += 1;
      }
    }

    const examLessonKey = `${section.id}:exam`;
    const enrichedSection = {
      ...section,
      modules: sectionModules,
      examLessonKey,
      mvsCount: sectionMvsCount,
      totalQuestions: sectionTotalQuestions
    };
    sectionsOut.push(enrichedSection);

    if (sectionMvsCount > 0) {
      allLessons.push({
        key: examLessonKey,
        moduleId: null,
        sectionId: section.id,
        lessonIndex: sectionModulesLessonCount,
        type: 'section_exam',
        label: 'Суцільний тест МВС',
        module: null,
        section: enrichedSection
      });
    }
  }

  // Ensure lesson.section references enrichedSection with examLessonKey & mvsCount
  const secById = new Map(sectionsOut.map((s) => [s.id, s]));
  for (const lesson of allLessons) {
    lesson.section = secById.get(lesson.sectionId) || lesson.section;
  }

  return {
    version: index.version || 1,
    title: index.title || 'ПДР України',
    subtitle: index.subtitle || '',
    sections: sectionsOut,
    allModules,
    allLessons,
    modulesById,
    questionsById,
    rulesByRef,
    visuals
  };
}
