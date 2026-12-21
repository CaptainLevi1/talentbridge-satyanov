require('dotenv').config();
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const { db, hashPassword, verifyPassword } = require('./db');
const {
  ALLOWED_STAGES,
  sanitizeText,
  validateCandidateInput,
  validateVacancyInput,
  validateSearchCriteria,
  validateOutputResults,
  runDefensiveTestSuite
} = require('./validator');
const {
  searchNaive,
  CandidateSearchIndex,
  runOptimizationBenchmark
} = require('./searchEngine');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const SESSION_SECRET = process.env.SESSION_SECRET || 'talentbridge-satyanov-481-secret-key';

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

function createToken(user) {
  const payload = Buffer.from(JSON.stringify({
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (_) {
    return null;
  }
}

async function logAudit(category, severity, moduleName, message, variables = {}) {
  try {
    await db.query(
      'INSERT INTO audit_logs (category, severity, module_name, message, variables_json) VALUES ($1,$2,$3,$4,$5)',
      [category, severity, moduleName, message, JSON.stringify(variables)]
    );
  } catch (err) {
    console.error('[AUDIT]', err.message);
  }
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const user = verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Требуется авторизация в системе.' });
  req.user = user;
  next();
}

function requireWriteRole(req, res, next) {
  if (req.user.role === 'viewer') {
    return res.status(403).json({ error: 'Роль «Наблюдатель» имеет права только на чтение.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора.' });
  }
  next();
}

app.get('/api/health', async (_req, res) => {
  try {
    const v = await db.query('SELECT COUNT(*) AS cnt FROM vacancies');
    const c = await db.query('SELECT COUNT(*) AS cnt FROM candidates');
    res.json({
      status: 'ok',
      app: 'TalentBridge (Сатьянов К.Д.)',
      engine: db.engine,
      dbLabel: db.dbLabel,
      schema: db.schema,
      counts: { vacancies: Number(v.rows[0].cnt), candidates: Number(c.rows[0].cnt) }
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = sanitizeText(req.body.username, 60);
    const password = String(req.body.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Введите логин и пароль.' });
    }
    const found = await db.query('SELECT * FROM users WHERE username = $1', [username]);
    const user = found.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      await logAudit('AUTH', 'WARN', 'AuthController', `Неудачная попытка входа для логина «${username}».`, { username });
      return res.status(401).json({ error: 'Неверный логин или пароль.' });
    }
    const token = createToken(user);
    res.json({
      token,
      user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const full_name = sanitizeText(req.body.full_name, 150);
    const username = sanitizeText(req.body.username, 60).toLowerCase();
    const password = String(req.body.password || '');
    const role = ['recruiter', 'viewer'].includes(req.body.role) ? req.body.role : 'viewer';

    if (full_name.length < 3) return res.status(400).json({ error: 'ФИО должно быть не короче 3 символов.' });
    if (!/^[a-z0-9_.-]{3,40}$/i.test(username)) return res.status(400).json({ error: 'Логин: от 3 символов (латиница, цифры, _).' });
    if (password.length < 6) return res.status(400).json({ error: 'Пароль должен содержать минимум 6 символов.' });

    const exists = await db.query('SELECT id FROM users WHERE username = $1', [username]);
    if (exists.rows.length > 0) return res.status(409).json({ error: 'Пользователь с таким логином уже существует.' });

    const created = await db.query(
      'INSERT INTO users (username, password_hash, full_name, role) VALUES ($1,$2,$3,$4) RETURNING id, username, full_name, role',
      [username, hashPassword(password), full_name, role]
    );
    const user = created.rows[0];
    await logAudit('AUTH', 'SUCCESS', 'AuthController', `Зарегистрирован новый пользователь «${username}».`, { username, role });
    res.status(201).json({ token: createToken(user), user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json({ user: req.user, dbEngine: db.engine, dbLabel: db.dbLabel });
});

app.get('/api/dashboard', authMiddleware, async (_req, res) => {
  try {
    const [vacRes, candRes, selRes, deptRes, logsRes] = await Promise.all([
      db.query('SELECT * FROM vacancies ORDER BY id DESC'),
      db.query('SELECT * FROM candidates ORDER BY id DESC'),
      db.query(`
        SELECT s.*, v.title AS vacancy_title, c.full_name AS candidate_name, c.specialization
        FROM selections s
        JOIN vacancies v ON v.id = s.vacancy_id
        JOIN candidates c ON c.id = s.candidate_id
        ORDER BY s.id DESC
      `),
      db.query('SELECT * FROM departments ORDER BY id ASC'),
      db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8')
    ]);

    const vacancies = vacRes.rows;
    const candidates = candRes.rows;
    const selections = selRes.rows;
    const departments = deptRes.rows;

    const openVacancies = vacancies.filter((v) => v.status === 'Открыта' || v.status === 'В работе').length;
    const activeCandidates = candidates.filter((c) => c.status === 'Активен' || c.status === 'На собеседовании').length;
    const avgSalary = candidates.length
      ? Math.round(candidates.reduce((sum, c) => sum + Number(c.expected_salary), 0) / candidates.length)
      : 0;

    const byDepartment = departments.map((dept) => ({
      id: dept.id,
      name: dept.name,
      vacanciesCount: vacancies.filter((v) => Number(v.department_id) === Number(dept.id)).length
    }));

    const byCityMap = {};
    for (const c of candidates) {
      byCityMap[c.city] = (byCityMap[c.city] || 0) + 1;
    }

    res.json({
      dbEngine: db.engine,
      dbLabel: db.dbLabel,
      schema: db.schema,
      kpi: {
        totalVacancies: vacancies.length,
        openVacancies,
        totalCandidates: candidates.length,
        activeCandidates,
        totalSelections: selections.length,
        totalDepartments: departments.length,
        avgSalary
      },
      byDepartment,
      byCity: Object.entries(byCityMap).map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count),
      recentSelections: selections.slice(0, 6),
      recentLogs: logsRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/departments', authMiddleware, async (_req, res) => {
  const result = await db.query(`
    SELECT d.*,
      (SELECT COUNT(*) FROM vacancies v WHERE v.department_id = d.id) AS vacancy_count
    FROM departments d
    ORDER BY d.id ASC
  `);
  res.json(result.rows);
});

app.post('/api/departments', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const name = sanitizeText(req.body.name, 120);
    const head_name = sanitizeText(req.body.head_name, 120);
    const location = sanitizeText(req.body.location, 100);
    const description = sanitizeText(req.body.description, 500);
    if (name.length < 2 || head_name.length < 2 || location.length < 2) {
      return res.status(400).json({ error: 'Заполните название, руководителя и локацию отдела.' });
    }
    const created = await db.query(
      'INSERT INTO departments (name, head_name, location, description) VALUES ($1,$2,$3,$4) RETURNING *',
      [name, head_name, location, description]
    );
    res.status(201).json(created.rows[0]);
  } catch (err) {
    res.status(400).json({ error: 'Не удалось добавить отдел (возможно, название уже существует).' });
  }
});

app.delete('/api/departments/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const used = await db.query('SELECT COUNT(*) AS cnt FROM vacancies WHERE department_id = $1', [id]);
    if (Number(used.rows[0].cnt) > 0) {
      return res.status(409).json({ error: 'Нельзя удалить отдел, к которому привязаны вакансии (ссылочная целостность FK).' });
    }
    await db.query('DELETE FROM departments WHERE id = $1', [id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/vacancies', authMiddleware, async (_req, res) => {
  const result = await db.query(`
    SELECT v.*, d.name AS department_name
    FROM vacancies v
    LEFT JOIN departments d ON d.id = v.department_id
    ORDER BY v.id ASC
  `);
  res.json(result.rows);
});

app.post('/api/vacancies', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const check = validateVacancyInput(req.body);
    if (!check.ok) {
      await logAudit('VALIDATION', 'ERROR', 'VacanciesController.create', check.errors.map((e) => e.message).join(' | '), check.trace);
      return res.status(400).json({ error: check.errors[0].message, errors: check.errors, trace: check.trace });
    }
    const d = check.data;
    const deptCheck = await db.query('SELECT id FROM departments WHERE id = $1', [d.department_id]);
    if (deptCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Выбранный отдел не найден в базе данных.' });
    }
    const created = await db.query(
      `INSERT INTO vacancies (
        title, department_id, min_age, max_age, preferred_gender, min_experience,
        education_level, salary_from, salary_to, city, required_skills, status, description
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [d.title, d.department_id, d.min_age, d.max_age, d.preferred_gender, d.min_experience, d.education_level, d.salary_from, d.salary_to, d.city, d.required_skills, d.status, d.description]
    );
    await logAudit('CRUD', 'SUCCESS', 'VacanciesController.create', `Создана вакансия «${d.title}».`, { id: created.rows[0].id });
    res.status(201).json(created.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/vacancies/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const check = validateVacancyInput(req.body);
    if (!check.ok) {
      await logAudit('VALIDATION', 'ERROR', 'VacanciesController.update', check.errors.map((e) => e.message).join(' | '), check.trace);
      return res.status(400).json({ error: check.errors[0].message, errors: check.errors, trace: check.trace });
    }
    const d = check.data;
    const updated = await db.query(
      `UPDATE vacancies SET
        title=$1, department_id=$2, min_age=$3, max_age=$4, preferred_gender=$5, min_experience=$6,
        education_level=$7, salary_from=$8, salary_to=$9, city=$10, required_skills=$11, status=$12, description=$13
      WHERE id=$14 RETURNING *`,
      [d.title, d.department_id, d.min_age, d.max_age, d.preferred_gender, d.min_experience, d.education_level, d.salary_from, d.salary_to, d.city, d.required_skills, d.status, d.description, id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Вакансия не найдена.' });
    await logAudit('CRUD', 'INFO', 'VacanciesController.update', `Обновлена вакансия #${id} «${d.title}».`, { id });
    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/vacancies/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM vacancies WHERE id = $1', [id]);
    await logAudit('CRUD', 'WARN', 'VacanciesController.delete', `Удалена вакансия #${id}.`, { id });
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/candidates', authMiddleware, async (_req, res) => {
  const result = await db.query('SELECT * FROM candidates ORDER BY id ASC');
  res.json(result.rows);
});

app.post('/api/candidates', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const check = validateCandidateInput(req.body);
    if (!check.ok) {
      await logAudit('VALIDATION', 'ERROR', 'CandidatesController.create', check.errors.map((e) => e.message).join(' | '), check.trace);
      return res.status(400).json({ error: check.errors[0].message, errors: check.errors, trace: check.trace });
    }
    const d = check.data;
    const dup = await db.query('SELECT id FROM candidates WHERE LOWER(email) = LOWER($1)', [d.email]);
    if (dup.rows.length > 0) {
      await logAudit('VALIDATION', 'WARN', 'CandidatesController.create', `Локализован дубликат e-mail: ${d.email}`, { email: d.email });
      return res.status(409).json({ error: `Кандидат с e-mail «${d.email}» уже зарегистрирован в банке данных.` });
    }
    const created = await db.query(
      `INSERT INTO candidates (
        full_name, age, gender, experience_years, education_level, specialization,
        expected_salary, city, skills, status, phone, email, telegram, notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [d.full_name, d.age, d.gender, d.experience_years, d.education_level, d.specialization, d.expected_salary, d.city, d.skills, d.status, d.phone, d.email, d.telegram, d.notes]
    );
    await logAudit('CRUD', 'SUCCESS', 'CandidatesController.create', `Добавлен кандидат «${d.full_name}».`, { id: created.rows[0].id });
    res.status(201).json(created.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/candidates/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const check = validateCandidateInput(req.body);
    if (!check.ok) {
      await logAudit('VALIDATION', 'ERROR', 'CandidatesController.update', check.errors.map((e) => e.message).join(' | '), check.trace);
      return res.status(400).json({ error: check.errors[0].message, errors: check.errors, trace: check.trace });
    }
    const d = check.data;
    const dup = await db.query('SELECT id FROM candidates WHERE LOWER(email) = LOWER($1) AND id <> $2', [d.email, id]);
    if (dup.rows.length > 0) {
      return res.status(409).json({ error: `E-mail «${d.email}» уже занят другим кандидатом.` });
    }
    const updated = await db.query(
      `UPDATE candidates SET
        full_name=$1, age=$2, gender=$3, experience_years=$4, education_level=$5, specialization=$6,
        expected_salary=$7, city=$8, skills=$9, status=$10, phone=$11, email=$12, telegram=$13, notes=$14
      WHERE id=$15 RETURNING *`,
      [d.full_name, d.age, d.gender, d.experience_years, d.education_level, d.specialization, d.expected_salary, d.city, d.skills, d.status, d.phone, d.email, d.telegram, d.notes, id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Кандидат не найден.' });
    await logAudit('CRUD', 'INFO', 'CandidatesController.update', `Обновлена анкета кандидата #${id} «${d.full_name}».`, { id });
    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/candidates/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM candidates WHERE id = $1', [id]);
    await logAudit('CRUD', 'WARN', 'CandidatesController.delete', `Удалён кандидат #${id}.`, { id });
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/matching/search', authMiddleware, async (req, res) => {
  try {
    const validation = validateSearchCriteria(req.body || {});
    if (!validation.ok) {
      await logAudit('VALIDATION', 'ERROR', 'MatchingEngine.validateInput', validation.errors.map((e) => e.message).join(' | '), validation.trace);
      return res.status(400).json({
        error: validation.errors[0].message,
        errors: validation.errors,
        trace: validation.trace
      });
    }

    const candRes = await db.query('SELECT * FROM candidates ORDER BY id ASC');
    const candidates = candRes.rows;
    const criteria = validation.data;

    let searchOutput;
    if (criteria.algorithm === 'naive') {
      searchOutput = searchNaive(candidates, criteria);
    } else {
      const index = new CandidateSearchIndex(candidates);
      searchOutput = index.search(criteria);
    }

    const outputCheck = validateOutputResults(searchOutput.results);
    if (!outputCheck.ok) {
      await logAudit('VALIDATION', 'ERROR', 'MatchingEngine.validateOutput', outputCheck.issues.join(' | '), searchOutput.metrics);
      return res.status(500).json({ error: 'Сработала защитная проверка выходных данных.', issues: outputCheck.issues });
    }

    res.json({
      ...searchOutput,
      validationTrace: validation.trace,
      outputInvariantOk: outputCheck.ok
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/selections', authMiddleware, async (_req, res) => {
  const result = await db.query(`
    SELECT s.*, v.title AS vacancy_title, v.city AS vacancy_city,
           c.full_name AS candidate_name, c.specialization, c.phone, c.email, c.status AS candidate_status
    FROM selections s
    JOIN vacancies v ON v.id = s.vacancy_id
    JOIN candidates c ON c.id = s.candidate_id
    ORDER BY s.id DESC
  `);
  res.json(result.rows);
});

app.post('/api/selections', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const vacancyId = Number(req.body.vacancy_id);
    const candidateId = Number(req.body.candidate_id);
    const matchScore = Math.max(0, Math.min(100, Number(req.body.match_score) || 80));
    const stage = ALLOWED_STAGES.includes(req.body.stage) ? req.body.stage : 'Отобран';
    const comment = sanitizeText(req.body.comment, 400);

    if (!Number.isInteger(vacancyId) || !Number.isInteger(candidateId)) {
      return res.status(400).json({ error: 'Укажите корректные ID вакансии и кандидата.' });
    }

    const created = await db.transaction(async (tx) => {
      const existing = await tx.query(
        'SELECT id FROM selections WHERE vacancy_id = $1 AND candidate_id = $2',
        [vacancyId, candidateId]
      );
      if (existing.rows.length > 0) {
        const err = new Error('Этот кандидат уже направлен на выбранную вакансию.');
        err.statusCode = 409;
        throw err;
      }
      const inserted = await tx.query(
        'INSERT INTO selections (vacancy_id, candidate_id, match_score, stage, comment) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [vacancyId, candidateId, matchScore, stage, comment]
      );
      if (stage === 'Интервью' || stage === 'Тестовое') {
        await tx.query("UPDATE candidates SET status = 'На собеседовании' WHERE id = $1", [candidateId]);
      } else if (stage === 'Принят') {
        await tx.query("UPDATE candidates SET status = 'Трудоустроен' WHERE id = $1", [candidateId]);
      }
      return inserted.rows[0];
    });

    await logAudit('TRANSACTION', 'SUCCESS', 'SelectionsController.create', `Транзакция COMMIT: кандидат #${candidateId} направлен на вакансию #${vacancyId}.`, { vacancyId, candidateId, matchScore, stage });
    res.status(201).json(created);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.put('/api/selections/:id', authMiddleware, requireWriteRole, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const stage = ALLOWED_STAGES.includes(req.body.stage) ? req.body.stage : 'Отобран';
    const comment = sanitizeText(req.body.comment, 400);
    const updated = await db.transaction(async (tx) => {
      const resUp = await tx.query(
        'UPDATE selections SET stage = $1, comment = $2 WHERE id = $3 RETURNING *',
        [stage, comment, id]
      );
      if (resUp.rows.length === 0) return null;
      const row = resUp.rows[0];
      if (stage === 'Принят') {
        await tx.query("UPDATE candidates SET status = 'Трудоустроен' WHERE id = $1", [row.candidate_id]);
      } else if (stage === 'Оффер') {
        await tx.query("UPDATE candidates SET status = 'Оффер' WHERE id = $1", [row.candidate_id]);
      }
      return row;
    });
    if (!updated) return res.status(404).json({ error: 'Запись отбора не найдена.' });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/selections/:id', authMiddleware, requireWriteRole, async (req, res) => {
  await db.query('DELETE FROM selections WHERE id = $1', [Number(req.params.id)]);
  res.json({ deleted: true });
});

app.post('/api/transactions/demo', authMiddleware, requireWriteRole, async (req, res) => {
  const mode = req.body.mode === 'rollback' ? 'rollback' : 'commit';
  const beforeRes = await db.query('SELECT COUNT(*) AS cnt FROM audit_logs');
  const beforeCount = Number(beforeRes.rows[0].cnt);
  const steps = ['1. BEGIN TRANSACTION — открытие атомарного блока изменений в БД'];

  if (mode === 'rollback') {
    let rolledBack = false;
    try {
      await db.transaction(async (tx) => {
        steps.push('2. INSERT временной тестовой записи в audit_logs внутри транзакции');
        await tx.query(
          "INSERT INTO audit_logs (category, severity, module_name, message, variables_json) VALUES ('TX_TEST','INFO','TransactionLab','Временная запись до сбоя','{}')"
        );
        steps.push('3. Имитация сбоя (нарушение бизнес-инварианта / исключение в середине операции)');
        throw new Error('Искусственный сбой для демонстрации ROLLBACK');
      });
    } catch (_) {
      rolledBack = true;
      steps.push('4. ROLLBACK — откат всех незафиксированных изменений к исходному состоянию БД');
    }
    const afterRes = await db.query('SELECT COUNT(*) AS cnt FROM audit_logs');
    const afterCount = Number(afterRes.rows[0].cnt);
    return res.json({
      mode: 'rollback',
      rolledBack,
      beforeCount,
      afterCount,
      integrityPreserved: beforeCount === afterCount,
      steps
    });
  }

  await db.transaction(async (tx) => {
    steps.push('2. INSERT новой записи о проверке целостности в audit_logs');
    await tx.query(
      "INSERT INTO audit_logs (category, severity, module_name, message, variables_json) VALUES ('TRANSACTION','SUCCESS','TransactionLab','Успешная демонстрационная транзакция COMMIT (ПР 1-3)',$1)",
      [JSON.stringify({ mode: 'commit', user: req.user.username })]
    );
    steps.push('3. COMMIT — окончательная фиксация изменений в базе данных');
  });
  const afterRes = await db.query('SELECT COUNT(*) AS cnt FROM audit_logs');
  const afterCount = Number(afterRes.rows[0].cnt);
  return res.json({
    mode: 'commit',
    committed: true,
    beforeCount,
    afterCount,
    steps
  });
});

app.get('/api/diagnostics/logs', authMiddleware, async (_req, res) => {
  const result = await db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 60');
  res.json(result.rows);
});

app.post('/api/diagnostics/run-suite', authMiddleware, async (_req, res) => {
  const results = runDefensiveTestSuite();
  const passedCount = results.filter((r) => r.passed).length;
  await logAudit(
    'VALIDATION_SUITE',
    passedCount === results.length ? 'SUCCESS' : 'WARN',
    'DefensiveValidator.runSuite',
    `Прогон набора проверок ПЗ 4-5: успешно ${passedCount} из ${results.length}.`,
    { passedCount, total: results.length }
  );
  res.json({ passedCount, total: results.length, cases: results });
});

app.post('/api/benchmark/run', authMiddleware, async (_req, res) => {
  try {
    const candRes = await db.query('SELECT * FROM candidates ORDER BY id ASC');
    const report = runOptimizationBenchmark(candRes.rows);
    await logAudit(
      'OPTIMIZATION',
      'SUCCESS',
      'CandidateSearchIndex.benchmark',
      `Выполнен бенчмарк ПЗ 6-7: ускорение по времени до ×${report.summary.maxSpeedupTime}, по операциям до ×${report.summary.maxSpeedupOps}.`,
      report.summary
    );
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users', authMiddleware, requireAdmin, async (_req, res) => {
  const result = await db.query('SELECT id, username, full_name, role, created_at FROM users ORDER BY id ASC');
  res.json(result.rows);
});

app.delete('/api/users/:id', authMiddleware, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Нельзя удалить текущую учётную запись.' });
  await db.query('DELETE FROM users WHERE id = $1', [id]);
  res.json({ deleted: true });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

db.init()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[TalentBridge — Сатьянов К.Д.] Сервер запущен на http://localhost:${PORT}`);
      console.log(`[TalentBridge — БД] Активный драйвер: ${db.dbLabel}`);
    });
  })
  .catch((err) => {
    console.error('[FATAL] Ошибка запуска сервера:', err);
    process.exit(1);
  });
