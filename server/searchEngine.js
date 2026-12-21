// Модуль поиска и оптимизации алгоритмов (ПЗ 6-7: сравнение O(n^2) и O(k log k) с индексацией)
const { performance } = require('perf_hooks');

function normalizeToken(str) {
  return String(str || '').trim().toLowerCase();
}

function parseSkills(skillsText) {
  return String(skillsText || '')
    .split(/[,;]+/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

const EDUCATION_RANK = {
  'любое': 0,
  'среднее': 1,
  'среднее специальное': 2,
  'неполное высшее': 3,
  'высшее': 4,
  'магистратура / к.н.': 5
};

function getEducationRank(level) {
  return EDUCATION_RANK[normalizeToken(level)] ?? 0;
}

function evaluateCandidateMatch(candidate, criteria, requiredSkills, counters) {
  let score = 0;
  let weightTotal = 0;
  const matched = [];
  const missed = [];

  if (criteria.minAge !== null || criteria.maxAge !== null) {
    weightTotal += 15;
    counters.comparisons += 2;
    const okMin = criteria.minAge === null || candidate.age >= criteria.minAge;
    const okMax = criteria.maxAge === null || candidate.age <= criteria.maxAge;
    if (okMin && okMax) {
      score += 15;
      matched.push(`Возраст ${candidate.age} лет`);
    } else {
      return null;
    }
  }

  if (criteria.gender && criteria.gender !== 'Любой') {
    weightTotal += 10;
    counters.comparisons += 1;
    if (candidate.gender === criteria.gender) {
      score += 10;
      matched.push(`Пол: ${candidate.gender}`);
    } else {
      return null;
    }
  }

  if (criteria.minExperience !== null) {
    weightTotal += 20;
    counters.comparisons += 1;
    if (candidate.experience_years >= criteria.minExperience) {
      score += 20;
      matched.push(`Стаж ${candidate.experience_years} лет`);
    } else {
      return null;
    }
  }

  if (criteria.maxSalary !== null) {
    weightTotal += 15;
    counters.comparisons += 1;
    if (candidate.expected_salary <= criteria.maxSalary) {
      score += 15;
      matched.push(`ЗП ${Number(candidate.expected_salary).toLocaleString('ru-RU')} ₽`);
    } else {
      return null;
    }
  }

  if (criteria.city) {
    weightTotal += 15;
    counters.comparisons += 1;
    if (normalizeToken(candidate.city).includes(normalizeToken(criteria.city))) {
      score += 15;
      matched.push(`Город: ${candidate.city}`);
    } else {
      return null;
    }
  }

  if (criteria.education && normalizeToken(criteria.education) !== 'любое') {
    weightTotal += 10;
    counters.comparisons += 1;
    if (getEducationRank(candidate.education_level) >= getEducationRank(criteria.education)) {
      score += 10;
      matched.push(candidate.education_level);
    } else {
      return null;
    }
  }

  if (criteria.status) {
    weightTotal += 5;
    counters.comparisons += 1;
    if (candidate.status === criteria.status) {
      score += 5;
      matched.push(`Статус: ${candidate.status}`);
    } else {
      return null;
    }
  }

  if (criteria.keyword) {
    weightTotal += 15;
    const kw = normalizeToken(criteria.keyword);
    counters.comparisons += 3;
    const haystack = `${candidate.full_name} ${candidate.specialization} ${candidate.skills} ${candidate.notes}`.toLowerCase();
    if (haystack.includes(kw)) {
      score += 15;
      matched.push(`Ключевое слово: ${criteria.keyword}`);
    } else {
      return null;
    }
  }

  if (requiredSkills.length > 0) {
    weightTotal += 35;
    const candSkillSet = candidate._skillSet || new Set(parseSkills(candidate.skills));
    let hitCount = 0;
    for (const req of requiredSkills) {
      counters.comparisons += 1;
      let found = candSkillSet.has(req);
      if (!found) {
        for (const cs of candSkillSet) {
          counters.comparisons += 1;
          if (cs.includes(req)) {
            found = true;
            break;
          }
        }
      }
      if (found) {
        hitCount += 1;
        matched.push(req);
      } else {
        missed.push(req);
      }
    }
    if (hitCount === 0) return null;
    score += Math.round((hitCount / requiredSkills.length) * 35);
  }

  const finalScore = weightTotal === 0
    ? Math.min(100, 65 + Math.min(25, Number(candidate.experience_years) * 2))
    : Math.min(100, Math.round((score / weightTotal) * 100));

  return {
    ...candidate,
    _skillSet: undefined,
    matchScore: finalScore,
    matchedCriteria: matched,
    missedSkills: missed
  };
}

// 1. БАЗОВЫЙ АЛГОРИТМ (до оптимизации): полный линейный перебор + повторный парсинг строк + Bubble Sort O(n^2)
function searchNaive(candidates, criteria) {
  const started = performance.now();
  const counters = { comparisons: 0, scanned: 0, swaps: 0 };
  const requiredSkills = parseSkills(criteria.skillsText);
  const filtered = [];

  for (let i = 0; i < candidates.length; i++) {
    counters.scanned += 1;
    const rawCandidate = { ...candidates[i], _skillSet: undefined };
    const evaluated = evaluateCandidateMatch(rawCandidate, criteria, requiredSkills, counters);
    if (evaluated) {
      filtered.push(evaluated);
    }
  }

  for (let i = 0; i < filtered.length - 1; i++) {
    for (let j = 0; j < filtered.length - 1 - i; j++) {
      counters.comparisons += 1;
      const left = filtered[j];
      const right = filtered[j + 1];
      const shouldSwap =
        left.matchScore < right.matchScore ||
        (left.matchScore === right.matchScore && left.experience_years < right.experience_years) ||
        (left.matchScore === right.matchScore && left.experience_years === right.experience_years && left.id > right.id);
      if (shouldSwap) {
        filtered[j] = right;
        filtered[j + 1] = left;
        counters.swaps += 1;
      }
    }
  }

  const durationMs = Number((performance.now() - started).toFixed(3));
  return {
    algorithm: 'naive',
    algorithmTitle: 'Базовый алгоритм (полный перебор + пузырьковая сортировка O(n²))',
    results: filtered,
    metrics: {
      totalRecords: candidates.length,
      scannedRecords: counters.scanned,
      matchedRecords: filtered.length,
      comparisons: counters.comparisons,
      swaps: counters.swaps,
      durationMs
    }
  };
}

// 2. ВСПОМОГАТЕЛЬНЫЙ КЛАСС ИНДЕКСАЦИИ (ПЗ 6-7: выбор эффективных структур данных)
class CandidateSearchIndex {
  constructor(candidates) {
    this.byId = new Map();
    this.byCity = new Map();
    this.byGender = new Map();
    this.bySkill = new Map();
    this.sortedByAge = [];

    for (const candidate of candidates) {
      const prepared = {
        ...candidate,
        _skillSet: new Set(parseSkills(candidate.skills))
      };
      this.byId.set(prepared.id, prepared);

      const cityKey = normalizeToken(prepared.city);
      if (!this.byCity.has(cityKey)) this.byCity.set(cityKey, new Set());
      this.byCity.get(cityKey).add(prepared.id);

      const genderKey = prepared.gender;
      if (!this.byGender.has(genderKey)) this.byGender.set(genderKey, new Set());
      this.byGender.get(genderKey).add(prepared.id);

      for (const skill of prepared._skillSet) {
        if (!this.bySkill.has(skill)) this.bySkill.set(skill, new Set());
        this.bySkill.get(skill).add(prepared.id);
      }

      this.sortedByAge.push({ age: Number(prepared.age), id: prepared.id });
    }

    this.sortedByAge.sort((a, b) => a.age - b.age);
  }

  binarySearchLower(targetAge) {
    let low = 0;
    let high = this.sortedByAge.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.sortedByAge[mid].age < targetAge) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  binarySearchUpper(targetAge) {
    let low = 0;
    let high = this.sortedByAge.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.sortedByAge[mid].age <= targetAge) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  getAgeRangeIds(minAge, maxAge, counters) {
    const startIdx = minAge !== null ? this.binarySearchLower(minAge) : 0;
    const endIdx = maxAge !== null ? this.binarySearchUpper(maxAge) : this.sortedByAge.length;
    counters.comparisons += Math.ceil(Math.log2(Math.max(2, this.sortedByAge.length))) * 2;
    const result = new Set();
    for (let i = startIdx; i < endIdx; i++) {
      result.add(this.sortedByAge[i].id);
    }
    return result;
  }

  search(criteria) {
    const started = performance.now();
    const counters = { comparisons: 0, scanned: 0, swaps: 0 };
    const requiredSkills = parseSkills(criteria.skillsText);
    const candidateSets = [];

    if (criteria.city) {
      const cityQuery = normalizeToken(criteria.city);
      const exact = this.byCity.get(cityQuery);
      if (exact) {
        candidateSets.push(exact);
      } else {
        const union = new Set();
        for (const [key, ids] of this.byCity.entries()) {
          counters.comparisons += 1;
          if (key.includes(cityQuery)) {
            for (const id of ids) union.add(id);
          }
        }
        candidateSets.push(union);
      }
    }

    if (criteria.gender && criteria.gender !== 'Любой') {
      candidateSets.push(this.byGender.get(criteria.gender) || new Set());
    }

    if (criteria.minAge !== null || criteria.maxAge !== null) {
      candidateSets.push(this.getAgeRangeIds(criteria.minAge, criteria.maxAge, counters));
    }

    if (requiredSkills.length > 0) {
      const unionSkills = new Set();
      for (const req of requiredSkills) {
        const exactIds = this.bySkill.get(req);
        if (exactIds) {
          for (const id of exactIds) unionSkills.add(id);
        } else {
          for (const [skillKey, ids] of this.bySkill.entries()) {
            counters.comparisons += 1;
            if (skillKey.includes(req)) {
              for (const id of ids) unionSkills.add(id);
            }
          }
        }
      }
      candidateSets.push(unionSkills);
    }

    let poolIds;
    if (candidateSets.length === 0) {
      poolIds = Array.from(this.byId.keys());
    } else {
      candidateSets.sort((a, b) => a.size - b.size);
      poolIds = [];
      const smallest = candidateSets[0];
      for (const id of smallest) {
        let inAll = true;
        for (let s = 1; s < candidateSets.length; s++) {
          counters.comparisons += 1;
          if (!candidateSets[s].has(id)) {
            inAll = false;
            break;
          }
        }
        if (inAll) poolIds.push(id);
      }
    }

    const filtered = [];
    for (const id of poolIds) {
      counters.scanned += 1;
      const cand = this.byId.get(id);
      const evaluated = evaluateCandidateMatch(cand, criteria, requiredSkills, counters);
      if (evaluated) filtered.push(evaluated);
    }

    filtered.sort((a, b) => {
      counters.comparisons += 1;
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (b.experience_years !== a.experience_years) return b.experience_years - a.experience_years;
      return a.id - b.id;
    });

    const durationMs = Number((performance.now() - started).toFixed(3));
    return {
      algorithm: 'optimized',
      algorithmTitle: 'Оптимизированный алгоритм (Хеш-индексы + Бинарный поиск + TimSort O(k log k))',
      results: filtered,
      metrics: {
        totalRecords: this.byId.size,
        scannedRecords: counters.scanned,
        matchedRecords: filtered.length,
        comparisons: counters.comparisons,
        swaps: 0,
        durationMs
      }
    };
  }
}

function generateSyntheticDataset(baseCandidates, targetSize) {
  const cities = ['Москва', 'Санкт-Петербург', 'Екатеринбург', 'Казань', 'Новосибирск', 'Нижний Новгород'];
  const skillPool = ['Node.js', 'PostgreSQL', 'TypeScript', 'React', 'Docker', 'Kubernetes', 'Python', 'SQL', 'Linux', 'C#', '.NET', 'Playwright', 'Figma', 'SIEM', 'CI/CD'];
  const eduPool = ['Среднее специальное', 'Неполное высшее', 'Высшее'];
  const dataset = baseCandidates.map((c) => ({ ...c }));

  let nextId = 10000;
  while (dataset.length < targetSize) {
    const idx = dataset.length;
    const age = 20 + (idx * 7) % 35;
    const exp = Math.min(age - 18, (idx * 3) % 15);
    const s1 = skillPool[idx % skillPool.length];
    const s2 = skillPool[(idx * 3 + 2) % skillPool.length];
    const s3 = skillPool[(idx * 5 + 4) % skillPool.length];
    const s4 = skillPool[(idx * 7 + 1) % skillPool.length];
    dataset.push({
      id: nextId++,
      full_name: `Специалист #${idx + 1}`,
      age,
      gender: idx % 2 === 0 ? 'Мужской' : 'Женский',
      experience_years: exp,
      education_level: eduPool[idx % eduPool.length],
      specialization: idx % 3 === 0 ? 'Backend-разработчик' : idx % 3 === 1 ? 'Аналитик данных' : 'Инженер QA',
      expected_salary: 80000 + (idx % 18) * 10000,
      city: cities[idx % cities.length],
      skills: `${s1}, ${s2}, ${s3}, ${s4}`,
      status: 'Активен',
      phone: '+7 (900) 000-00-00',
      email: `bench_${idx}@tb.local`,
      telegram: '',
      notes: 'Синтетическая запись бенчмарка'
    });
  }
  return dataset.slice(0, targetSize);
}

function runOptimizationBenchmark(baseCandidates) {
  const sizes = [200, 1000, 2500, 5000];
  const criteria = {
    minAge: 24,
    maxAge: 38,
    minExperience: 2,
    maxSalary: 210000,
    gender: 'Мужской',
    city: 'Москва',
    education: 'Высшее',
    keyword: '',
    skillsText: 'PostgreSQL, Node.js',
    status: ''
  };

  const rows = sizes.map((size) => {
    const dataset = generateSyntheticDataset(baseCandidates, size);
    const index = new CandidateSearchIndex(dataset);
    const naive = searchNaive(dataset, criteria);
    const optimized = index.search(criteria);
    const identical =
      naive.results.length === optimized.results.length &&
      naive.results.every((item, i) => item.id === optimized.results[i].id && item.matchScore === optimized.results[i].matchScore);

    const safeOptMs = Math.max(optimized.metrics.durationMs, 0.01);
    const speedupTime = Number((naive.metrics.durationMs / safeOptMs).toFixed(2));
    const speedupOps = optimized.metrics.comparisons > 0
      ? Number((naive.metrics.comparisons / optimized.metrics.comparisons).toFixed(2))
      : 1;

    return {
      datasetSize: size,
      matchedCount: optimized.metrics.matchedRecords,
      identicalResults: identical,
      naive: naive.metrics,
      optimized: optimized.metrics,
      speedupTime,
      speedupOps
    };
  });

  return {
    criteria,
    rows,
    summary: {
      maxSpeedupTime: Math.max(...rows.map((r) => r.speedupTime)),
      maxSpeedupOps: Math.max(...rows.map((r) => r.speedupOps)),
      allIdentical: rows.every((r) => r.identicalResults)
    }
  };
}

module.exports = {
  searchNaive,
  CandidateSearchIndex,
  runOptimizationBenchmark
};
