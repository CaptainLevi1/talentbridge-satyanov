// Модуль защитного программирования и локализации ошибок ввода/обработки (ПЗ 4-5)
const ALLOWED_GENDERS = ['Мужской', 'Женский'];
const ALLOWED_VACANCY_GENDERS = ['Любой', 'Мужской', 'Женский'];
const ALLOWED_VACANCY_STATUSES = ['Открыта', 'В работе', 'Приостановлена', 'Закрыта'];
const ALLOWED_CANDIDATE_STATUSES = ['Активен', 'На собеседовании', 'Оффер', 'Трудоустроен', 'В резерве'];
const ALLOWED_STAGES = ['Отобран', 'Интервью', 'Тестовое', 'Оффер', 'Принят', 'Отклонён'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[+0-9()\-\s]{7,25}$/;
const DANGEROUS_PATTERN = /<script|javascript:|onerror=|onload=|--\s|;\s*DROP\s+TABLE/i;

function sanitizeText(value, maxLen = 300) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

function parseIntegerStrict(raw, fieldName, errors, trace, { required = false, min = null, max = null } = {}) {
  const isEmpty = raw === '' || raw === null || raw === undefined;
  trace[fieldName] = raw;
  if (isEmpty) {
    if (required) {
      errors.push({ field: fieldName, code: 'ERR_REQUIRED', message: `Поле «${fieldName}» обязательно для заполнения.` });
    }
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    errors.push({ field: fieldName, code: 'ERR_TYPE_INT', message: `Поле «${fieldName}» должно быть целым числом (получено: ${String(raw)}).` });
    return null;
  }
  if (min !== null && num < min) {
    errors.push({ field: fieldName, code: 'ERR_RANGE_MIN', message: `Значение поля «${fieldName}» (${num}) меньше допустимого минимума (${min}).` });
  }
  if (max !== null && num > max) {
    errors.push({ field: fieldName, code: 'ERR_RANGE_MAX', message: `Значение поля «${fieldName}» (${num}) превышает допустимый максимум (${max}).` });
  }
  return num;
}

function checkSecurityPatterns(text, fieldName, errors) {
  if (DANGEROUS_PATTERN.test(text)) {
    errors.push({
      field: fieldName,
      code: 'ERR_SECURITY_INPUT',
      message: `Локализована потенциально опасная конструкция (XSS/SQL) в поле «${fieldName}».`
    });
  }
}

function validateCandidateInput(body) {
  const errors = [];
  const trace = {};

  const full_name = sanitizeText(body.full_name, 150);
  trace.full_name = full_name;
  if (full_name.length < 3) {
    errors.push({ field: 'full_name', code: 'ERR_MIN_LEN', message: 'ФИО кандидата должно содержать не менее 3 символов.' });
  }
  checkSecurityPatterns(full_name, 'full_name', errors);

  const age = parseIntegerStrict(body.age, 'age', errors, trace, { required: true, min: 16, max: 80 });
  const experience_years = parseIntegerStrict(body.experience_years, 'experience_years', errors, trace, { required: true, min: 0, max: 60 });
  if (age !== null && experience_years !== null && experience_years > age - 14) {
    errors.push({
      field: 'experience_years',
      code: 'ERR_INVARIANT_EXP_AGE',
      message: `Нарушение инварианта данных: стаж (${experience_years} лет) не может превышать возраст минус 14 лет (${age - 14}).`
    });
  }

  const gender = sanitizeText(body.gender, 20);
  trace.gender = gender;
  if (!ALLOWED_GENDERS.includes(gender)) {
    errors.push({ field: 'gender', code: 'ERR_ENUM', message: `Недопустимое значение пола: «${gender}». Допустимо: ${ALLOWED_GENDERS.join(', ')}.` });
  }

  const education_level = sanitizeText(body.education_level, 60);
  trace.education_level = education_level;
  if (!education_level) {
    errors.push({ field: 'education_level', code: 'ERR_REQUIRED', message: 'Укажите уровень образования.' });
  }

  const specialization = sanitizeText(body.specialization, 120);
  trace.specialization = specialization;
  if (specialization.length < 2) {
    errors.push({ field: 'specialization', code: 'ERR_REQUIRED', message: 'Укажите специализацию кандидата.' });
  }
  checkSecurityPatterns(specialization, 'specialization', errors);

  const expected_salary = parseIntegerStrict(body.expected_salary, 'expected_salary', errors, trace, { required: true, min: 15000, max: 2000000 });

  const city = sanitizeText(body.city, 80);
  trace.city = city;
  if (city.length < 2) {
    errors.push({ field: 'city', code: 'ERR_REQUIRED', message: 'Укажите город кандидата.' });
  }

  const skills = sanitizeText(body.skills, 500);
  checkSecurityPatterns(skills, 'skills', errors);

  const status = sanitizeText(body.status || 'Активен', 30);
  trace.status = status;
  if (!ALLOWED_CANDIDATE_STATUSES.includes(status)) {
    errors.push({ field: 'status', code: 'ERR_ENUM', message: `Некорректный статус кандидата: «${status}».` });
  }

  const phone = sanitizeText(body.phone, 40);
  trace.phone = phone;
  if (!PHONE_REGEX.test(phone)) {
    errors.push({ field: 'phone', code: 'ERR_FORMAT_PHONE', message: 'Некорректный формат телефона (допустимы цифры, +, пробелы, скобки, дефисы).' });
  }

  const email = sanitizeText(body.email, 120).toLowerCase();
  trace.email = email;
  if (!EMAIL_REGEX.test(email)) {
    errors.push({ field: 'email', code: 'ERR_FORMAT_EMAIL', message: `Некорректный формат e-mail: «${email}».` });
  }

  const telegram = sanitizeText(body.telegram, 60);
  const notes = sanitizeText(body.notes, 1000);
  checkSecurityPatterns(notes, 'notes', errors);

  return {
    ok: errors.length === 0,
    errors,
    trace,
    data: {
      full_name, age, gender, experience_years, education_level, specialization,
      expected_salary, city, skills, status, phone, email, telegram, notes
    }
  };
}

function validateVacancyInput(body) {
  const errors = [];
  const trace = {};

  const title = sanitizeText(body.title, 150);
  trace.title = title;
  if (title.length < 3) {
    errors.push({ field: 'title', code: 'ERR_MIN_LEN', message: 'Название вакансии должно содержать минимум 3 символа.' });
  }
  checkSecurityPatterns(title, 'title', errors);

  const department_id = parseIntegerStrict(body.department_id, 'department_id', errors, trace, { required: true, min: 1 });
  const min_age = parseIntegerStrict(body.min_age ?? 18, 'min_age', errors, trace, { required: true, min: 16, max: 75 });
  const max_age = parseIntegerStrict(body.max_age ?? 60, 'max_age', errors, trace, { required: true, min: 16, max: 80 });
  if (min_age !== null && max_age !== null && min_age > max_age) {
    errors.push({ field: 'min_age', code: 'ERR_RANGE_ORDER', message: `Минимальный возраст (${min_age}) больше максимального (${max_age}).` });
  }

  const preferred_gender = sanitizeText(body.preferred_gender || 'Любой', 20);
  trace.preferred_gender = preferred_gender;
  if (!ALLOWED_VACANCY_GENDERS.includes(preferred_gender)) {
    errors.push({ field: 'preferred_gender', code: 'ERR_ENUM', message: `Недопустимое значение пола для вакансии: «${preferred_gender}».` });
  }

  const min_experience = parseIntegerStrict(body.min_experience ?? 0, 'min_experience', errors, trace, { required: true, min: 0, max: 50 });
  const education_level = sanitizeText(body.education_level || 'Любое', 60);
  const salary_from = parseIntegerStrict(body.salary_from ?? 50000, 'salary_from', errors, trace, { required: true, min: 0, max: 2000000 });
  const salary_to = parseIntegerStrict(body.salary_to ?? 150000, 'salary_to', errors, trace, { required: true, min: 0, max: 3000000 });
  if (salary_from !== null && salary_to !== null && salary_from > salary_to) {
    errors.push({ field: 'salary_from', code: 'ERR_SALARY_ORDER', message: `Нижняя граница зарплаты (${salary_from}) превышает верхнюю (${salary_to}).` });
  }

  const city = sanitizeText(body.city || 'Москва', 80);
  const required_skills = sanitizeText(body.required_skills, 500);
  checkSecurityPatterns(required_skills, 'required_skills', errors);

  const status = sanitizeText(body.status || 'Открыта', 30);
  if (!ALLOWED_VACANCY_STATUSES.includes(status)) {
    errors.push({ field: 'status', code: 'ERR_ENUM', message: `Некорректный статус вакансии: «${status}».` });
  }

  const description = sanitizeText(body.description, 1000);
  checkSecurityPatterns(description, 'description', errors);

  return {
    ok: errors.length === 0,
    errors,
    trace,
    data: {
      title, department_id, min_age, max_age, preferred_gender, min_experience,
      education_level, salary_from, salary_to, city, required_skills, status, description
    }
  };
}

function validateSearchCriteria(body) {
  const errors = [];
  const trace = {};

  const minAge = parseIntegerStrict(body.minAge, 'minAge', errors, trace, { required: false, min: 16, max: 80 });
  const maxAge = parseIntegerStrict(body.maxAge, 'maxAge', errors, trace, { required: false, min: 16, max: 80 });
  if (minAge !== null && maxAge !== null && minAge > maxAge) {
    errors.push({ field: 'minAge', code: 'ERR_RANGE_ORDER', message: `Возраст «от» (${minAge}) не может быть больше возраста «до» (${maxAge}).` });
  }

  const minExperience = parseIntegerStrict(body.minExperience, 'minExperience', errors, trace, { required: false, min: 0, max: 60 });
  const maxSalary = parseIntegerStrict(body.maxSalary, 'maxSalary', errors, trace, { required: false, min: 10000, max: 5000000 });

  const gender = sanitizeText(body.gender || '', 20);
  trace.gender = gender;
  if (gender && !ALLOWED_VACANCY_GENDERS.includes(gender)) {
    errors.push({ field: 'gender', code: 'ERR_ENUM', message: `Неизвестный фильтр пола: «${gender}».` });
  }

  const city = sanitizeText(body.city || '', 80);
  const education = sanitizeText(body.education || '', 60);
  const keyword = sanitizeText(body.keyword || '', 120);
  const skillsText = sanitizeText(body.skills || '', 300);
  const status = sanitizeText(body.status || '', 30);
  const algorithm = body.algorithm === 'naive' ? 'naive' : 'optimized';

  checkSecurityPatterns(keyword, 'keyword', errors);
  checkSecurityPatterns(skillsText, 'skills', errors);

  trace.city = city;
  trace.education = education;
  trace.keyword = keyword;
  trace.skills = skillsText;
  trace.algorithm = algorithm;

  return {
    ok: errors.length === 0,
    errors,
    trace,
    data: { minAge, maxAge, minExperience, maxSalary, gender, city, education, keyword, skillsText, status, algorithm }
  };
}

function validateOutputResults(results) {
  const issues = [];
  if (!Array.isArray(results)) {
    issues.push('Выходной набор результатов не является массивом.');
    return { ok: false, issues };
  }
  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    if (typeof item.matchScore !== 'number' || item.matchScore < 0 || item.matchScore > 100) {
      issues.push(`Нарушение выходного инварианта matchScore у записи #${item.id}: ${item.matchScore}`);
    }
    if (i > 0 && results[i - 1].matchScore < item.matchScore) {
      issues.push(`Нарушен порядок убывания релевантности на позиции ${i}.`);
    }
  }
  return { ok: issues.length === 0, issues };
}

function runDefensiveTestSuite() {
  const cases = [
    {
      name: '1. Нарушение диапазона возрастов (minAge > maxAge)',
      type: 'Ошибка ввода',
      input: { minAge: 45, maxAge: 25 },
      run: (inp) => validateSearchCriteria(inp)
    },
    {
      name: '2. Логический инвариант: стаж больше (возраст - 14)',
      type: 'Ошибка обработки / инварианта',
      input: { full_name: 'Тестов Иван', age: 22, gender: 'Мужской', experience_years: 12, education_level: 'Высшее', specialization: 'QA', expected_salary: 90000, city: 'Москва', phone: '+79161234567', email: 'test@mail.ru' },
      run: (inp) => validateCandidateInput(inp)
    },
    {
      name: '3. Некорректный тип числа (текст вместо зарплаты)',
      type: 'Ошибка типа данных',
      input: { minAge: 20, maxAge: 40, maxSalary: 'сто тысяч' },
      run: (inp) => validateSearchCriteria(inp)
    },
    {
      name: '4. Некорректный e-mail и телефон кандидата',
      type: 'Ошибка формата',
      input: { full_name: 'Петров Пётр', age: 28, gender: 'Мужской', experience_years: 4, education_level: 'Высшее', specialization: 'Dev', expected_salary: 120000, city: 'Казань', phone: 'abc', email: 'not-an-email' },
      run: (inp) => validateCandidateInput(inp)
    },
    {
      name: '5. Инвертированная вилка зарплат вакансии (salary_from > salary_to)',
      type: 'Ошибка логики границ',
      input: { title: 'Разработчик', department_id: 1, min_age: 20, max_age: 40, salary_from: 250000, salary_to: 120000 },
      run: (inp) => validateVacancyInput(inp)
    },
    {
      name: '6. Попытка XSS / SQL-инъекции в поисковой строке',
      type: 'Защита от небезопасного ввода',
      input: { keyword: '<script>alert(1)</script>; DROP TABLE candidates' },
      run: (inp) => validateSearchCriteria(inp)
    },
    {
      name: '7. Недопустимое значение справочника (пол = "Неизвестно")',
      type: 'Ошибка домена значений',
      input: { full_name: 'Сидорова Анна', age: 25, gender: 'Неизвестно', experience_years: 2, education_level: 'Высшее', specialization: 'UX', expected_salary: 110000, city: 'Москва', phone: '+79991112233', email: 'anna@example.ru' },
      run: (inp) => validateCandidateInput(inp)
    },
    {
      name: '8. Корректный многокритериальный запрос (эталонный проход)',
      type: 'Позитивная проверка',
      input: { minAge: 22, maxAge: 40, gender: 'Любой', minExperience: 2, maxSalary: 220000, skills: 'PostgreSQL, SQL' },
      run: (inp) => validateSearchCriteria(inp)
    }
  ];

  return cases.map((testCase) => {
    const res = testCase.run(testCase.input);
    const expectedInvalid = !testCase.name.startsWith('8.');
    const passed = expectedInvalid ? !res.ok : res.ok;
    return {
      name: testCase.name,
      type: testCase.type,
      passed,
      localizedErrors: res.errors,
      variablesSnapshot: res.trace
    };
  });
}

module.exports = {
  ALLOWED_STAGES,
  sanitizeText,
  validateCandidateInput,
  validateVacancyInput,
  validateSearchCriteria,
  validateOutputResults,
  runDefensiveTestSuite
};
