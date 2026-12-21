const state = {
  token: localStorage.getItem('tb_token') || '',
  user: null,
  dbLabel: '',
  view: 'dashboard',
  departments: [],
  vacancies: [],
  candidates: [],
  selections: [],
  vacCursor: 0,
  candCursor: 0,
  lastMatch: null,
  lastBenchmark: null,
  lastDiagSuite: null,
  lastTxResult: null
};

const ROLE_LABELS = {
  admin: 'Администратор',
  recruiter: 'Рекрутер',
  viewer: 'Наблюдатель'
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(val) {
  return Number(val || 0).toLocaleString('ru-RU') + ' ₽';
}

function toast(msg, isError = false) {
  const root = document.getElementById('toast-layer');
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' err' : '');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

async function api(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Ошибка запроса');
    err.payload = data;
    err.status = res.status;
    throw err;
  }
  return data;
}

function canWrite() {
  return state.user && state.user.role !== 'viewer';
}

function statusBadge(status) {
  const map = {
    'Открыта': 'badge-green',
    'В работе': 'badge-cyan',
    'Приостановлена': 'badge-amber',
    'Закрыта': 'badge-slate',
    'Активен': 'badge-green',
    'На собеседовании': 'badge-cyan',
    'Оффер': 'badge-amber',
    'Трудоустроен': 'badge-green',
    'В резерве': 'badge-slate',
    'Отобран': 'badge-cyan',
    'Интервью': 'badge-amber',
    'Тестовое': 'badge-cyan',
    'Принят': 'badge-green',
    'Отклонён': 'badge-rose'
  };
  return '<span class="badge ' + (map[status] || 'badge-slate') + '">' + esc(status) + '</span>';
}

function openModal(title, bodyHtml) {
  const layer = document.getElementById('modal-layer');
  layer.innerHTML = `
    <div class="modal-box">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="modal-close" type="button" id="modal-close-btn">&times;</button>
      </div>
      <div>${bodyHtml}</div>
    </div>
  `;
  layer.hidden = false;
  document.getElementById('modal-close-btn').onclick = closeModal;
  layer.onclick = (e) => { if (e.target === layer) closeModal(); };
}

function closeModal() {
  const layer = document.getElementById('modal-layer');
  layer.hidden = true;
  layer.innerHTML = '';
}

// Auth UI
document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-auth-tab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const mode = btn.dataset.authTab;
    document.getElementById('login-form').hidden = mode !== 'login';
    document.getElementById('register-form').hidden = mode !== 'register';
  });
});

document.querySelectorAll('.demo-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('login-user').value = btn.dataset.demoU;
    document.getElementById('login-pass').value = btn.dataset.demoP;
    document.getElementById('login-form').requestSubmit();
  });
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.hidden = true;
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('login-user').value,
        password: document.getElementById('login-pass').value
      })
    });
    state.token = res.token;
    localStorage.setItem('tb_token', res.token);
    await bootApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('reg-error');
  errEl.hidden = true;
  try {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        full_name: document.getElementById('reg-fullname').value,
        username: document.getElementById('reg-user').value,
        password: document.getElementById('reg-pass').value,
        role: document.getElementById('reg-role').value
      })
    });
    state.token = res.token;
    localStorage.setItem('tb_token', res.token);
    toast('Аккаунт создан и выполнен вход');
    await bootApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  state.token = '';
  state.user = null;
  localStorage.removeItem('tb_token');
  document.getElementById('app-shell').hidden = true;
  document.getElementById('auth-screen').hidden = false;
});

document.querySelectorAll('#main-nav .nav-link').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

async function refreshCoreData() {
  const [departments, vacancies, candidates, selections] = await Promise.all([
    api('/api/departments'),
    api('/api/vacancies'),
    api('/api/candidates'),
    api('/api/selections')
  ]);
  state.departments = departments;
  state.vacancies = vacancies;
  state.candidates = candidates;
  state.selections = selections;
  state.vacCursor = Math.min(state.vacCursor, Math.max(0, vacancies.length - 1));
  state.candCursor = Math.min(state.candCursor, Math.max(0, candidates.length - 1));
}

async function bootApp() {
  if (!state.token) return;
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    state.dbLabel = me.dbLabel;
    document.getElementById('auth-screen').hidden = true;
    document.getElementById('app-shell').hidden = false;
    document.getElementById('current-user-name').textContent = state.user.full_name;
    document.getElementById('current-user-role').textContent = ROLE_LABELS[state.user.role] || state.user.role;
    document.getElementById('db-badge').textContent = me.dbLabel;
    document.getElementById('footer-db-info').textContent = 'Активная БД: ' + me.dbLabel;
    document.getElementById('nav-users-btn').hidden = state.user.role !== 'admin';
    await refreshCoreData();
    await switchView('dashboard');
  } catch (_) {
    state.token = '';
    localStorage.removeItem('tb_token');
  }
}

async function switchView(view) {
  state.view = view;
  document.querySelectorAll('#main-nav .nav-link').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  const actions = document.getElementById('page-actions');
  actions.innerHTML = '';

  if (view === 'dashboard') await renderDashboard();
  else if (view === 'matcher') await renderMatcher();
  else if (view === 'vacancies') renderVacancies();
  else if (view === 'candidates') renderCandidates();
  else if (view === 'selections') await renderSelections();
  else if (view === 'diagnostics') await renderDiagnostics();
  else if (view === 'optimization') await renderOptimization();
  else if (view === 'departments') renderDepartments();
  else if (view === 'users') await renderUsers();
}

// 1. ДАШБОРД
async function renderDashboard() {
  document.getElementById('page-title').textContent = 'Обзор кадрового банка данных';
  document.getElementById('page-subtitle').textContent = 'Система подбора специалистов TalentBridge — ПР 1–3, ПЗ 4–5, ПЗ 6–7';
  const data = await api('/api/dashboard');
  const maxDept = Math.max(1, ...data.byDepartment.map((d) => d.vacanciesCount));
  const maxCity = Math.max(1, ...data.byCity.map((c) => c.count));

  document.getElementById('page-actions').innerHTML = `
    <button class="btn btn-primary" onclick="switchView('matcher')">Подобрать специалиста</button>
    <button class="btn btn-secondary" onclick="switchView('optimization')">Бенчмарк ПЗ 6–7</button>
  `;

  document.getElementById('view-root').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Вакансии в БД</div>
        <div class="kpi-val">${data.kpi.totalVacancies}</div>
        <div class="kpi-note">Активных: ${data.kpi.openVacancies}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Кандидаты в банке</div>
        <div class="kpi-val">${data.kpi.totalCandidates}</div>
        <div class="kpi-note">В активном поиске: ${data.kpi.activeCandidates}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Направления на вакансии</div>
        <div class="kpi-val">${data.kpi.totalSelections}</div>
        <div class="kpi-note">Отделов в структуре: ${data.kpi.totalDepartments}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Средние ожидания ЗП</div>
        <div class="kpi-val">${money(data.kpi.avgSalary)}</div>
        <div class="kpi-note">Драйвер: ${esc(data.dbEngine.toUpperCase())}</div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom: 18px;">
      <div class="card">
        <div class="card-header"><div class="card-title">Вакансии по отделам</div></div>
        ${data.byDepartment.map((d) => `
          <div class="bar-row">
            <span>${esc(d.name)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((d.vacanciesCount / maxDept) * 100)}%"></div></div>
            <strong class="mono">${d.vacanciesCount} вак.</strong>
          </div>
        `).join('')}
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">География кандидатов</div></div>
        ${data.byCity.map((c) => `
          <div class="bar-row">
            <span>${esc(c.city)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((c.count / maxCity) * 100)}%"></div></div>
            <strong class="mono">${c.count} чел.</strong>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Последние отклики и направления</div>
          <button class="btn btn-ghost btn-sm" onclick="switchView('selections')">Все отклики →</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Кандидат</th><th>Вакансия</th><th>Совпадение</th><th>Этап</th></tr></thead>
            <tbody>
              ${data.recentSelections.map((s) => `
                <tr>
                  <td><strong>${esc(s.candidate_name)}</strong><div class="muted" style="font-size:11px">${esc(s.specialization)}</div></td>
                  <td>${esc(s.vacancy_title)}</td>
                  <td class="mono" style="color:#6ee7b7">${s.match_score}%</td>
                  <td>${statusBadge(s.stage)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Журнал проверок БД и ПЗ 4–5</div>
          <button class="btn btn-ghost btn-sm" onclick="switchView('diagnostics')">Диагностика →</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${data.recentLogs.map((l) => `
            <div style="padding:10px 12px;border-radius:10px;background:rgba(7,13,19,0.72);border:1px solid rgba(148,163,184,0.12);font-size:12px;">
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
                <span class="badge ${l.severity === 'ERROR' ? 'badge-rose' : l.severity === 'SUCCESS' ? 'badge-green' : l.severity === 'WARN' ? 'badge-amber' : 'badge-cyan'}">${esc(l.category)}</span>
                <span class="mono muted">${esc(l.module_name)}</span>
              </div>
              <div>${esc(l.message)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

// 2. АНКЕТА ПОДБОРА СПЕЦИАЛИСТА (ПР 1-3 п. 5.2 + ПЗ 4-5 + ПЗ 6-7)
async function renderMatcher(prefillVacancyId = null) {
  document.getElementById('page-title').textContent = 'Анкета многокритериального подбора';
  document.getElementById('page-subtitle').textContent = 'Заполните только нужные параметры (все поля необязательны) — система отберёт подходящих специалистов с контактами';

  const cities = [...new Set(state.candidates.map((c) => c.city))].sort();
  document.getElementById('view-root').innerHTML = `
    <div class="card" style="margin-bottom:18px;">
      <div class="card-header">
        <div class="card-title">Опросник требований к кандидату</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <select id="m-vacancy-preset" style="width:auto;min-width:290px;">
            <option value="">— Подставить критерии из вакансии —</option>
            ${state.vacancies.map((v) => `<option value="${v.id}">${esc(v.title)} (${esc(v.city)})</option>`).join('')}
          </select>
          <button class="btn btn-ghost btn-sm" id="m-reset-btn" type="button">Сбросить поля</button>
        </div>
      </div>

      <form id="matcher-form">
        <div class="grid-4" style="margin-bottom:12px;">
          <label class="field">
            <span>1. Какая вакансия / профиль интересует?</span>
            <input id="m-keyword" type="text" placeholder="Например: Backend, QA, Аналитик">
          </label>
          <label class="field">
            <span>2. Возраст специалиста (от)</span>
            <input id="m-min-age" type="number" placeholder="Не важно">
          </label>
          <label class="field">
            <span>3. Возраст специалиста (до)</span>
            <input id="m-max-age" type="number" placeholder="Не важно">
          </label>
          <label class="field">
            <span>4. Пол специалиста</span>
            <select id="m-gender">
              <option value="">Любой</option>
              <option value="Мужской">Мужской</option>
              <option value="Женский">Женский</option>
            </select>
          </label>
        </div>

        <div class="grid-4" style="margin-bottom:14px;">
          <label class="field">
            <span>5. Минимальный стаж (лет)</span>
            <input id="m-exp" type="number" placeholder="0">
          </label>
          <label class="field">
            <span>6. Бюджет зарплаты до (₽)</span>
            <input id="m-salary" type="number" placeholder="Например: 200000">
          </label>
          <label class="field">
            <span>7. Образование (не ниже)</span>
            <select id="m-edu">
              <option value="">Любое</option>
              <option value="Среднее специальное">Среднее специальное</option>
              <option value="Неполное высшее">Неполное высшее</option>
              <option value="Высшее">Высшее</option>
            </select>
          </label>
          <label class="field">
            <span>8. Город проживания</span>
            <input id="m-city" list="city-datalist" placeholder="Любой город">
            <datalist id="city-datalist">${cities.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          </label>
        </div>

        <div class="grid-2" style="align-items:end;margin-bottom:12px;">
          <label class="field">
            <span>9. Ключевые навыки через запятую</span>
            <input id="m-skills" type="text" placeholder="PostgreSQL, Node.js, TypeScript, Linux...">
          </label>
          <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap;">
            <label class="field" style="flex:1;min-width:220px;">
              <span>Алгоритм поиска (ПЗ 6–7)</span>
              <select id="m-algo">
                <option value="optimized">Оптимизированный (Индексы + Binary Search + TimSort)</option>
                <option value="naive">Базовый (Линейный перебор + Bubble Sort O(n²))</option>
              </select>
            </label>
            <button class="btn btn-primary" type="submit" style="height:42px;">Найти специалистов</button>
          </div>
        </div>
        <div id="m-error" class="form-error" hidden></div>
      </form>
    </div>

    <div id="matcher-output"></div>
  `;

  const applyVacancyPreset = (vacId) => {
    const vac = state.vacancies.find((v) => String(v.id) === String(vacId));
    if (!vac) return;
    document.getElementById('m-keyword').value = '';
    document.getElementById('m-min-age').value = vac.min_age;
    document.getElementById('m-max-age').value = vac.max_age;
    document.getElementById('m-gender').value = vac.preferred_gender === 'Любой' ? '' : vac.preferred_gender;
    document.getElementById('m-exp').value = vac.min_experience;
    document.getElementById('m-salary').value = vac.salary_to;
    document.getElementById('m-edu').value = vac.education_level === 'Любое' ? '' : vac.education_level;
    document.getElementById('m-city').value = vac.city;
    document.getElementById('m-skills').value = vac.required_skills;
  };

  document.getElementById('m-vacancy-preset').addEventListener('change', (e) => {
    applyVacancyPreset(e.target.value);
    if (e.target.value) runMatcherSearch();
  });

  document.getElementById('m-reset-btn').addEventListener('click', () => {
    document.getElementById('matcher-form').reset();
    document.getElementById('m-vacancy-preset').value = '';
    runMatcherSearch();
  });

  document.getElementById('matcher-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runMatcherSearch();
  });

  if (prefillVacancyId) {
    document.getElementById('m-vacancy-preset').value = prefillVacancyId;
    applyVacancyPreset(prefillVacancyId);
  }
  await runMatcherSearch();
}

async function runMatcherSearch() {
  const errEl = document.getElementById('m-error');
  errEl.hidden = true;
  const payload = {
    keyword: document.getElementById('m-keyword').value,
    minAge: document.getElementById('m-min-age').value,
    maxAge: document.getElementById('m-max-age').value,
    gender: document.getElementById('m-gender').value,
    minExperience: document.getElementById('m-exp').value,
    maxSalary: document.getElementById('m-salary').value,
    education: document.getElementById('m-edu').value,
    city: document.getElementById('m-city').value,
    skills: document.getElementById('m-skills').value,
    algorithm: document.getElementById('m-algo').value
  };

  try {
    const res = await api('/api/matching/search', { method: 'POST', body: JSON.stringify(payload) });
    state.lastMatch = res;
    renderMatcherResults(res);
  } catch (err) {
    errEl.innerHTML = '<strong>Защитная проверка (ПЗ 4–5) локализовала ошибку ввода:</strong> ' + esc(err.message);
    errEl.hidden = false;
  }
}

function renderMatcherResults(res) {
  const selectedVacId = document.getElementById('m-vacancy-preset')?.value || '';
  const m = res.metrics;
  const out = document.getElementById('matcher-output');

  out.innerHTML = `
    <div class="card" style="margin-bottom:14px;padding:14px 18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <span class="badge ${res.algorithm === 'optimized' ? 'badge-green' : 'badge-amber'}">${esc(res.algorithmTitle)}</span>
          <span class="badge badge-cyan" style="margin-left:6px;">Выходные инварианты ПЗ 4–5: OK</span>
        </div>
        <div class="mono" style="font-size:12px;color:#a7f3d0;">
          Найдено: <strong>${m.matchedRecords}</strong> из ${m.totalRecords} • Просмотрено: <strong>${m.scannedRecords}</strong> • Сравнений: <strong>${m.comparisons}</strong> • Время: <strong>${m.durationMs} мс</strong>
        </div>
      </div>
    </div>

    ${res.results.length === 0
      ? '<div class="card" style="text-align:center;padding:36px;"><h3 style="margin-bottom:8px;">Подходящие специалисты не найдены</h3><p class="muted">Попробуйте ослабить часть необязательных фильтров (город, зарплату или возраст).</p></div>'
      : `<div class="match-grid">
          ${res.results.map((c) => `
            <div class="match-card">
              <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
                <div>
                  <h3 style="font-size:16px;">${esc(c.full_name)}</h3>
                  <div class="muted" style="font-size:13px;">${esc(c.specialization)} • ${esc(c.city)}</div>
                </div>
                <span class="badge badge-green mono">${c.matchScore}%</span>
              </div>

              <div class="score-bar-track"><div class="score-bar-fill" style="width:${c.matchScore}%"></div></div>

              <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:12px;">
                <span class="badge badge-slate">${c.age} лет • ${esc(c.gender)}</span>
                <span class="badge badge-slate">Стаж: ${c.experience_years} г.</span>
                <span class="badge badge-cyan">${money(c.expected_salary)}</span>
                ${statusBadge(c.status)}
              </div>

              <div style="font-size:12px;color:var(--muted);">
                <strong>Образование:</strong> ${esc(c.education_level)}<br>
                <strong>Доп. информация:</strong> ${esc(c.notes || '—')}
              </div>

              <div class="skill-tags">
                ${String(c.skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="skill-tag">${esc(s)}</span>`).join('')}
              </div>

              <div class="contact-box">
                <div><strong>Телефон:</strong> <span class="mono">${esc(c.phone)}</span></div>
                <div><strong>E-mail:</strong> <span class="mono">${esc(c.email)}</span></div>
                ${c.telegram ? `<div><strong>Telegram:</strong> <span class="mono" style="color:#67e8f9">${esc(c.telegram)}</span></div>` : ''}
              </div>

              ${canWrite() ? `
                <button class="btn btn-secondary btn-sm" type="button" onclick="openAssignModal(${c.id}, ${c.matchScore}, '${esc(selectedVacId)}')">
                  Направить на вакансию (SQL COMMIT)
                </button>
              ` : ''}
            </div>
          `).join('')}
        </div>`
    }
  `;
}

window.openAssignModal = (candidateId, matchScore, presetVacId) => {
  const cand = state.candidates.find((c) => c.id === candidateId);
  openModal('Направление кандидата на вакансию (Транзакция БД)', `
    <form id="assign-form" class="stack-form">
      <div class="muted">Кандидат: <strong style="color:var(--text)">${esc(cand?.full_name)}</strong> (совпадение ${matchScore}%)</div>
      <label class="field">
        <span>Вакансия</span>
        <select id="as-vac" required>
          ${state.vacancies.map((v) => `<option value="${v.id}" ${String(v.id) === String(presetVacId) ? 'selected' : ''}>${esc(v.title)} — ${esc(v.city)}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span>Этап отбора</span>
        <select id="as-stage">
          <option value="Отобран">Отобран</option>
          <option value="Интервью">Интервью</option>
          <option value="Тестовое">Тестовое</option>
          <option value="Оффер">Оффер</option>
        </select>
      </label>
      <label class="field">
        <span>Комментарий рекрутера</span>
        <textarea id="as-comment" placeholder="Рекомендован по итогам многокритериального подбора..."></textarea>
      </label>
      <button class="btn btn-primary" type="submit">Сохранить направление (COMMIT)</button>
    </form>
  `);
  document.getElementById('assign-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/selections', {
        method: 'POST',
        body: JSON.stringify({
          vacancy_id: Number(document.getElementById('as-vac').value),
          candidate_id: candidateId,
          match_score: matchScore,
          stage: document.getElementById('as-stage').value,
          comment: document.getElementById('as-comment').value
        })
      });
      await refreshCoreData();
      closeModal();
      toast('Кандидат направлен на вакансию (транзакция COMMIT выполнена)');
    } catch (err) {
      toast(err.message, true);
    }
  };
};

// 3. ВАКАНСИИ (CRUD + Навигатор записей БД)
function renderVacancies() {
  document.getElementById('page-title').textContent = 'Банк вакансий';
  document.getElementById('page-subtitle').textContent = 'Управление вакантными должностями с навигацией по записям БД';
  if (canWrite()) {
    document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openVacancyModal()">+ Добавить вакансию</button>';
  }

  const list = state.vacancies;
  const cur = list[state.vacCursor] || null;

  document.getElementById('view-root').innerHTML = `
    <div class="db-nav-bar">
      <div class="db-nav-controls">
        <button class="btn btn-ghost btn-sm" onclick="moveVacCursor('first')" title="Первая запись">|&lt; Первая</button>
        <button class="btn btn-ghost btn-sm" onclick="moveVacCursor('prev')" title="Предыдущая запись">&lt; Пред.</button>
        <span class="db-nav-pos">Запись ${list.length ? state.vacCursor + 1 : 0} из ${list.length}</span>
        <button class="btn btn-ghost btn-sm" onclick="moveVacCursor('next')" title="Следующая запись">След. &gt;</button>
        <button class="btn btn-ghost btn-sm" onclick="moveVacCursor('last')" title="Последняя запись">Последняя &gt;|</button>
      </div>
      ${cur ? `
        <div class="db-nav-controls">
          <button class="btn btn-secondary btn-sm" onclick="matchByVacancy(${cur.id})">Подобрать кандидатов</button>
          ${canWrite() ? `
            <button class="btn btn-ghost btn-sm" onclick="openVacancyModal(${cur.id})">Редактировать</button>
            <button class="btn btn-danger btn-sm" onclick="deleteVacancy(${cur.id})">Удалить</button>
          ` : ''}
        </div>
      ` : ''}
    </div>

    ${cur ? `
      <div class="record-inspector">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <h3 style="font-size:18px;">#${cur.id} — ${esc(cur.title)}</h3>
            <div class="muted" style="font-size:13px;">Отдел: ${esc(cur.department_name || '—')} • Город: ${esc(cur.city)}</div>
          </div>
          ${statusBadge(cur.status)}
        </div>
        <div style="font-size:13px;margin-bottom:8px;">
          Возраст: <strong>${cur.min_age}–${cur.max_age} лет</strong> • Пол: <strong>${esc(cur.preferred_gender)}</strong> • Стаж от: <strong>${cur.min_experience} г.</strong> • Образование: <strong>${esc(cur.education_level)}</strong> • ЗП: <strong>${money(cur.salary_from)} — ${money(cur.salary_to)}</strong>
        </div>
        <div class="muted" style="font-size:13px;">${esc(cur.description)}</div>
        <div class="skill-tags">${String(cur.required_skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="skill-tag">${esc(s)}</span>`).join('')}</div>
      </div>
    ` : ''}

    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Вакансия</th><th>Отдел</th><th>Требования</th><th>Вилка ЗП</th><th>Статус</th><th>Действия</th></tr></thead>
          <tbody>
            ${list.map((v, idx) => `
              <tr class="${idx === state.vacCursor ? 'selected-row' : ''}" onclick="selectVacRow(${idx})" style="cursor:pointer;">
                <td class="mono">#${v.id}</td>
                <td><strong>${esc(v.title)}</strong><div class="muted" style="font-size:11px">${esc(v.city)}</div></td>
                <td>${esc(v.department_name || '—')}</td>
                <td style="font-size:12px;">${v.min_age}–${v.max_age} л., стаж ≥ ${v.min_experience} г., ${esc(v.preferred_gender)}</td>
                <td class="mono" style="font-size:12px;">${money(v.salary_from)} – ${money(v.salary_to)}</td>
                <td>${statusBadge(v.status)}</td>
                <td onclick="event.stopPropagation();">
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-secondary btn-sm" onclick="matchByVacancy(${v.id})">Подбор</button>
                    ${canWrite() ? `<button class="btn btn-ghost btn-sm" onclick="openVacancyModal(${v.id})">Изм.</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.selectVacRow = (idx) => { state.vacCursor = idx; renderVacancies(); };
window.moveVacCursor = (dir) => {
  const max = Math.max(0, state.vacancies.length - 1);
  if (dir === 'first') state.vacCursor = 0;
  else if (dir === 'prev') state.vacCursor = Math.max(0, state.vacCursor - 1);
  else if (dir === 'next') state.vacCursor = Math.min(max, state.vacCursor + 1);
  else if (dir === 'last') state.vacCursor = max;
  renderVacancies();
};
window.matchByVacancy = async (vacId) => {
  state.view = 'matcher';
  document.querySelectorAll('#main-nav .nav-link').forEach((b) => b.classList.toggle('active', b.dataset.view === 'matcher'));
  await renderMatcher(vacId);
};

window.openVacancyModal = (editId = null) => {
  const v = editId ? state.vacancies.find((item) => item.id === editId) : null;
  openModal(v ? 'Редактирование вакансии #' + v.id : 'Новая вакансия', `
    <form id="vac-form" class="stack-form">
      <label class="field"><span>Название должности *</span><input id="vf-title" value="${esc(v?.title || '')}" required></label>
      <div class="grid-2">
        <label class="field"><span>Отдел *</span>
          <select id="vf-dept">
            ${state.departments.map((d) => `<option value="${d.id}" ${Number(v?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Город</span><input id="vf-city" value="${esc(v?.city || 'Москва')}"></label>
      </div>
      <div class="grid-4">
        <label class="field"><span>Возраст от</span><input id="vf-min-age" type="number" value="${v?.min_age ?? 20}"></label>
        <label class="field"><span>Возраст до</span><input id="vf-max-age" type="number" value="${v?.max_age ?? 45}"></label>
        <label class="field"><span>Пол</span>
          <select id="vf-gender">
            ${['Любой', 'Мужской', 'Женский'].map((g) => `<option ${v?.preferred_gender === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Стаж от (лет)</span><input id="vf-exp" type="number" value="${v?.min_experience ?? 2}"></label>
      </div>
      <div class="grid-3">
        <label class="field"><span>ЗП от (₽)</span><input id="vf-sal-from" type="number" value="${v?.salary_from ?? 100000}"></label>
        <label class="field"><span>ЗП до (₽)</span><input id="vf-sal-to" type="number" value="${v?.salary_to ?? 180000}"></label>
        <label class="field"><span>Статус</span>
          <select id="vf-status">
            ${['Открыта', 'В работе', 'Приостановлена', 'Закрыта'].map((s) => `<option ${v?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="grid-2">
        <label class="field"><span>Образование</span>
          <select id="vf-edu">
            ${['Любое', 'Среднее специальное', 'Неполное высшее', 'Высшее'].map((e) => `<option ${v?.education_level === e ? 'selected' : ''}>${e}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Ключевые навыки</span><input id="vf-skills" value="${esc(v?.required_skills || '')}" placeholder="SQL, Node.js, Git"></label>
      </div>
      <label class="field"><span>Описание</span><textarea id="vf-desc">${esc(v?.description || '')}</textarea></label>
      <div id="vf-err" class="form-error" hidden></div>
      <button class="btn btn-primary" type="submit">${v ? 'Сохранить изменения' : 'Создать вакансию'}</button>
    </form>
  `);

  document.getElementById('vac-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('vf-err');
    errEl.hidden = true;
    const payload = {
      title: document.getElementById('vf-title').value,
      department_id: Number(document.getElementById('vf-dept').value),
      city: document.getElementById('vf-city').value,
      min_age: Number(document.getElementById('vf-min-age').value),
      max_age: Number(document.getElementById('vf-max-age').value),
      preferred_gender: document.getElementById('vf-gender').value,
      min_experience: Number(document.getElementById('vf-exp').value),
      salary_from: Number(document.getElementById('vf-sal-from').value),
      salary_to: Number(document.getElementById('vf-sal-to').value),
      status: document.getElementById('vf-status').value,
      education_level: document.getElementById('vf-edu').value,
      required_skills: document.getElementById('vf-skills').value,
      description: document.getElementById('vf-desc').value
    };
    try {
      if (v) await api('/api/vacancies/' + v.id, { method: 'PUT', body: JSON.stringify(payload) });
      else await api('/api/vacancies', { method: 'POST', body: JSON.stringify(payload) });
      await refreshCoreData();
      closeModal();
      renderVacancies();
      toast(v ? 'Вакансия обновлена' : 'Вакансия добавлена в БД');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  };
};

window.deleteVacancy = async (id) => {
  if (!confirm('Удалить вакансию #' + id + ' из базы данных?')) return;
  try {
    await api('/api/vacancies/' + id, { method: 'DELETE' });
    await refreshCoreData();
    renderVacancies();
    toast('Вакансия удалена');
  } catch (err) {
    toast(err.message, true);
  }
};

// 4. КАНДИДАТЫ (CRUD + Навигатор записей БД)
function renderCandidates() {
  document.getElementById('page-title').textContent = 'Банк кандидатов';
  document.getElementById('page-subtitle').textContent = 'Структурированное хранение анкет специалистов, контактов и навыков';
  if (canWrite()) {
    document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openCandidateModal()">+ Добавить кандидата</button>';
  }

  const list = state.candidates;
  const cur = list[state.candCursor] || null;

  document.getElementById('view-root').innerHTML = `
    <div class="db-nav-bar">
      <div class="db-nav-controls">
        <button class="btn btn-ghost btn-sm" onclick="moveCandCursor('first')">|&lt; Первая</button>
        <button class="btn btn-ghost btn-sm" onclick="moveCandCursor('prev')">&lt; Пред.</button>
        <span class="db-nav-pos">Запись ${list.length ? state.candCursor + 1 : 0} из ${list.length}</span>
        <button class="btn btn-ghost btn-sm" onclick="moveCandCursor('next')">След. &gt;</button>
        <button class="btn btn-ghost btn-sm" onclick="moveCandCursor('last')">Последняя &gt;|</button>
      </div>
      ${cur && canWrite() ? `
        <div class="db-nav-controls">
          <button class="btn btn-secondary btn-sm" onclick="openAssignModal(${cur.id}, 85, '')">Направить на вакансию</button>
          <button class="btn btn-ghost btn-sm" onclick="openCandidateModal(${cur.id})">Редактировать</button>
          <button class="btn btn-danger btn-sm" onclick="deleteCandidate(${cur.id})">Удалить</button>
        </div>
      ` : ''}
    </div>

    ${cur ? `
      <div class="record-inspector">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <h3 style="font-size:18px;">#${cur.id} — ${esc(cur.full_name)}</h3>
            <div class="muted" style="font-size:13px;">${esc(cur.specialization)} • ${cur.age} лет (${esc(cur.gender)}) • Стаж: ${cur.experience_years} г. • ${esc(cur.city)}</div>
          </div>
          ${statusBadge(cur.status)}
        </div>
        <div style="font-size:13px;margin-bottom:6px;">
          <strong>Контакты:</strong> <span class="mono">${esc(cur.phone)}</span> • <span class="mono">${esc(cur.email)}</span> ${cur.telegram ? '• <span class="mono" style="color:#67e8f9">' + esc(cur.telegram) + '</span>' : ''} • <strong>Ожидания:</strong> ${money(cur.expected_salary)}
        </div>
        <div class="muted" style="font-size:13px;">${esc(cur.notes)}</div>
        <div class="skill-tags">${String(cur.skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="skill-tag">${esc(s)}</span>`).join('')}</div>
      </div>
    ` : ''}

    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>ФИО / Специализация</th><th>Возраст / Пол</th><th>Стаж</th><th>Город</th><th>Ожидания</th><th>Контакты</th><th>Статус</th></tr></thead>
          <tbody>
            ${list.map((c, idx) => `
              <tr class="${idx === state.candCursor ? 'selected-row' : ''}" onclick="selectCandRow(${idx})" style="cursor:pointer;">
                <td class="mono">#${c.id}</td>
                <td><strong>${esc(c.full_name)}</strong><div class="muted" style="font-size:11px">${esc(c.specialization)}</div></td>
                <td>${c.age} л., ${esc(c.gender)}</td>
                <td>${c.experience_years} г.</td>
                <td>${esc(c.city)}</td>
                <td class="mono">${money(c.expected_salary)}</td>
                <td style="font-size:11px;" class="mono">${esc(c.phone)}<br>${esc(c.email)}</td>
                <td>${statusBadge(c.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.selectCandRow = (idx) => { state.candCursor = idx; renderCandidates(); };
window.moveCandCursor = (dir) => {
  const max = Math.max(0, state.candidates.length - 1);
  if (dir === 'first') state.candCursor = 0;
  else if (dir === 'prev') state.candCursor = Math.max(0, state.candCursor - 1);
  else if (dir === 'next') state.candCursor = Math.min(max, state.candCursor + 1);
  else if (dir === 'last') state.candCursor = max;
  renderCandidates();
};

window.openCandidateModal = (editId = null) => {
  const c = editId ? state.candidates.find((item) => item.id === editId) : null;
  openModal(c ? 'Редактирование кандидата #' + c.id : 'Новый кандидат в БД', `
    <form id="cand-form" class="stack-form">
      <div class="grid-2">
        <label class="field"><span>ФИО *</span><input id="cf-name" value="${esc(c?.full_name || '')}" required></label>
        <label class="field"><span>Специализация *</span><input id="cf-spec" value="${esc(c?.specialization || '')}" required></label>
      </div>
      <div class="grid-4">
        <label class="field"><span>Возраст *</span><input id="cf-age" type="number" value="${c?.age ?? 25}" required></label>
        <label class="field"><span>Пол *</span>
          <select id="cf-gender">
            <option ${c?.gender === 'Мужской' ? 'selected' : ''}>Мужской</option>
            <option ${c?.gender === 'Женский' ? 'selected' : ''}>Женский</option>
          </select>
        </label>
        <label class="field"><span>Стаж (лет) *</span><input id="cf-exp" type="number" value="${c?.experience_years ?? 2}" required></label>
        <label class="field"><span>ЗП (₽) *</span><input id="cf-sal" type="number" value="${c?.expected_salary ?? 120000}" required></label>
      </div>
      <div class="grid-3">
        <label class="field"><span>Образование *</span>
          <select id="cf-edu">
            ${['Среднее специальное', 'Неполное высшее', 'Высшее', 'Магистратура / к.н.'].map((e) => `<option ${c?.education_level === e ? 'selected' : ''}>${e}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Город *</span><input id="cf-city" value="${esc(c?.city || 'Москва')}" required></label>
        <label class="field"><span>Статус</span>
          <select id="cf-status">
            ${['Активен', 'На собеседовании', 'Оффер', 'Трудоустроен', 'В резерве'].map((s) => `<option ${c?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="grid-3">
        <label class="field"><span>Телефон *</span><input id="cf-phone" value="${esc(c?.phone || '+7 (916) 000-00-00')}" required></label>
        <label class="field"><span>E-mail *</span><input id="cf-email" value="${esc(c?.email || '')}" required></label>
        <label class="field"><span>Telegram</span><input id="cf-tg" value="${esc(c?.telegram || '')}" placeholder="@username"></label>
      </div>
      <label class="field"><span>Навыки (через запятую)</span><input id="cf-skills" value="${esc(c?.skills || '')}" placeholder="Node.js, PostgreSQL, Docker"></label>
      <label class="field"><span>Дополнительная информация</span><textarea id="cf-notes">${esc(c?.notes || '')}</textarea></label>
      <div id="cf-err" class="form-error" hidden></div>
      <button class="btn btn-primary" type="submit">${c ? 'Сохранить изменения' : 'Добавить кандидата'}</button>
    </form>
  `);

  document.getElementById('cand-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('cf-err');
    errEl.hidden = true;
    const payload = {
      full_name: document.getElementById('cf-name').value,
      specialization: document.getElementById('cf-spec').value,
      age: Number(document.getElementById('cf-age').value),
      gender: document.getElementById('cf-gender').value,
      experience_years: Number(document.getElementById('cf-exp').value),
      expected_salary: Number(document.getElementById('cf-sal').value),
      education_level: document.getElementById('cf-edu').value,
      city: document.getElementById('cf-city').value,
      status: document.getElementById('cf-status').value,
      phone: document.getElementById('cf-phone').value,
      email: document.getElementById('cf-email').value,
      telegram: document.getElementById('cf-tg').value,
      skills: document.getElementById('cf-skills').value,
      notes: document.getElementById('cf-notes').value
    };
    try {
      if (c) await api('/api/candidates/' + c.id, { method: 'PUT', body: JSON.stringify(payload) });
      else await api('/api/candidates', { method: 'POST', body: JSON.stringify(payload) });
      await refreshCoreData();
      closeModal();
      renderCandidates();
      toast(c ? 'Анкета кандидата обновлена' : 'Кандидат добавлен в БД');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  };
};

window.deleteCandidate = async (id) => {
  if (!confirm('Удалить кандидата #' + id + ' из БД?')) return;
  try {
    await api('/api/candidates/' + id, { method: 'DELETE' });
    await refreshCoreData();
    renderCandidates();
    toast('Кандидат удалён');
  } catch (err) {
    toast(err.message, true);
  }
};

// 5. ОТКЛИКИ И ЛАБОРАТОРИЯ ТРАНЗАКЦИЙ SQL (ПР 1-3 п. 5.1)
async function renderSelections() {
  document.getElementById('page-title').textContent = 'Отклики и транзакции БД (Commit / Rollback)';
  document.getElementById('page-subtitle').textContent = 'Связь таблиц vacancies ↔ candidates и демонстрация атомарности SQL-транзакций (ПР 1–3)';
  await refreshCoreData();

  document.getElementById('view-root').innerHTML = `
    <div class="card" style="margin-bottom:18px;">
      <div class="card-header">
        <div>
          <div class="card-title">Демонстрация транзакций БД: BEGIN → COMMIT / ROLLBACK</div>
          <div class="muted" style="font-size:12px;">Проверка п. 5.1 методички ПР 1–3: изменения не фиксируются до команды Commit и откатываются при Rollback</div>
        </div>
        ${canWrite() ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="runTxDemo('commit')">Выполнить COMMIT</button>
            <button class="btn btn-warn btn-sm" onclick="runTxDemo('rollback')">Смоделировать сбой (ROLLBACK)</button>
          </div>
        ` : '<span class="badge badge-slate">Доступно ролям Рекрутер / Администратор</span>'}
      </div>
      ${state.lastTxResult ? `
        <div class="code-block">${esc(state.lastTxResult.steps.join('\n'))}
---
Записей в audit_logs ДО транзакции: ${state.lastTxResult.beforeCount}
Записей в audit_logs ПОСЛЕ транзакции: ${state.lastTxResult.afterCount}
Итог: ${state.lastTxResult.mode === 'rollback'
  ? (state.lastTxResult.integrityPreserved ? 'ROLLBACK подтверждён — исходное состояние БД полностью сохранено!' : 'Ошибка отката')
  : 'COMMIT подтверждён — новая запись зафиксирована в БД!'}</div>
      ` : '<div class="muted" style="font-size:13px;">Нажмите кнопку выше, чтобы в реальном времени выполнить транзакцию на сервере БД.</div>'}
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title">Таблица назначений (связь многие-ко-многим)</div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Вакансия</th><th>Кандидат и контакты</th><th>Совпадение</th><th>Этап</th><th>Комментарий</th><th>Действия</th></tr></thead>
          <tbody>
            ${state.selections.map((s) => `
              <tr>
                <td class="mono">#${s.id}</td>
                <td><strong>${esc(s.vacancy_title)}</strong><div class="muted" style="font-size:11px">${esc(s.vacancy_city)}</div></td>
                <td><strong>${esc(s.candidate_name)}</strong><div class="mono muted" style="font-size:11px">${esc(s.phone)} • ${esc(s.email)}</div></td>
                <td class="mono" style="color:#6ee7b7">${s.match_score}%</td>
                <td>
                  ${canWrite() ? `
                    <select onchange="updateSelectionStage(${s.id}, this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                      ${['Отобран', 'Интервью', 'Тестовое', 'Оффер', 'Принят', 'Отклонён'].map((st) => `<option ${s.stage === st ? 'selected' : ''}>${st}</option>`).join('')}
                    </select>
                  ` : statusBadge(s.stage)}
                </td>
                <td style="font-size:12px;">${esc(s.comment || '—')}</td>
                <td>${canWrite() ? `<button class="btn btn-danger btn-sm" onclick="deleteSelection(${s.id})">Удалить</button>` : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.runTxDemo = async (mode) => {
  try {
    state.lastTxResult = await api('/api/transactions/demo', { method: 'POST', body: JSON.stringify({ mode }) });
    await renderSelections();
    toast(mode === 'rollback' ? 'Транзакция отменена командой ROLLBACK' : 'Транзакция зафиксирована командой COMMIT');
  } catch (err) {
    toast(err.message, true);
  }
};

window.updateSelectionStage = async (id, stage) => {
  try {
    await api('/api/selections/' + id, { method: 'PUT', body: JSON.stringify({ stage, comment: 'Этап обновлён на «' + stage + '»' }) });
    await refreshCoreData();
    toast('Этап обновлён в транзакции БД');
  } catch (err) {
    toast(err.message, true);
  }
};

window.deleteSelection = async (id) => {
  await api('/api/selections/' + id, { method: 'DELETE' });
  await renderSelections();
  toast('Назначение удалено');
};

// 6. ЗАЩИТНОЕ ПРОГРАММИРОВАНИЕ И ЛОКАЛИЗАЦИЯ ОШИБОК (ПЗ 4-5)
async function renderDiagnostics() {
  document.getElementById('page-title').textContent = 'Защитное программирование и локализация ошибок (ПЗ 4–5)';
  document.getElementById('page-subtitle').textContent = 'Локальные проверки входных/выходных данных, инвариантов и печать значений текущих переменных';
  document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="runDiagSuite()">Запустить 8 проверок локализации ошибок</button>';

  const logs = await api('/api/diagnostics/logs');
  document.getElementById('view-root').innerHTML = `
    ${state.lastDiagSuite ? `
      <div class="card" style="margin-bottom:18px;">
        <div class="card-header">
          <div class="card-title">Результаты прогона набора защитных проверок (ПЗ 4–5)</div>
          <span class="badge badge-green">Пройдено: ${state.lastDiagSuite.passedCount} / ${state.lastDiagSuite.total}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Сценарий проверки</th><th>Категория</th><th>Статус</th><th>Локализованная ошибка и снимок переменных</th></tr></thead>
            <tbody>
              ${state.lastDiagSuite.cases.map((tc) => `
                <tr>
                  <td><strong>${esc(tc.name)}</strong></td>
                  <td><span class="badge badge-cyan">${esc(tc.type)}</span></td>
                  <td><span class="badge ${tc.passed ? 'badge-green' : 'badge-rose'}">${tc.passed ? 'ПЕРЕХВАЧЕНО / OK' : 'СБОЙ'}</span></td>
                  <td style="font-size:12px;">
                    ${tc.localizedErrors.length
                      ? tc.localizedErrors.map((e) => `<div style="color:#fda4af;">[${esc(e.code)}] поле <code>${esc(e.field)}</code>: ${esc(e.message)}</div>`).join('')
                      : '<div style="color:#6ee7b7;">Ошибок нет — входные данные полностью соответствуют спецификации.</div>'}
                    <div class="mono muted" style="font-size:11px;margin-top:4px;">Переменные: ${esc(JSON.stringify(tc.variablesSnapshot))}</div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}

    <div class="card">
      <div class="card-header"><div class="card-title">Журнал аудита и локальных проверок БД (audit_logs)</div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Категория</th><th>Уровень</th><th>Модуль</th><th>Сообщение</th><th>Снимок переменных</th></tr></thead>
          <tbody>
            ${logs.map((l) => `
              <tr>
                <td class="mono">#${l.id}</td>
                <td>${esc(l.category)}</td>
                <td><span class="badge ${l.severity === 'ERROR' ? 'badge-rose' : l.severity === 'SUCCESS' ? 'badge-green' : l.severity === 'WARN' ? 'badge-amber' : 'badge-cyan'}">${esc(l.severity)}</span></td>
                <td class="mono" style="font-size:12px;">${esc(l.module_name)}</td>
                <td style="font-size:12px;">${esc(l.message)}</td>
                <td class="mono muted" style="font-size:11px;max-width:260px;word-break:break-all;">${esc(l.variables_json)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.runDiagSuite = async () => {
  state.lastDiagSuite = await api('/api/diagnostics/run-suite', { method: 'POST' });
  await renderDiagnostics();
  toast('Все 8 проверок защитного программирования выполнены!');
};

// 7. ОПТИМИЗАЦИЯ АЛГОРИТМОВ ПОИСКА (ПЗ 6-7)
async function renderOptimization() {
  document.getElementById('page-title').textContent = 'Оптимизация алгоритма поиска кандидатов (ПЗ 6–7)';
  document.getElementById('page-subtitle').textContent = 'Сравнение базового алгоритма O(n²) с оптимизированным индексным алгоритмом O(k log k)';
  document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="runOptBenchmark()">Запустить серверный бенчмарк (200 – 5 000 записей)</button>';

  const b = state.lastBenchmark;
  document.getElementById('view-root').innerHTML = `
    <div class="grid-2" style="margin-bottom:18px;">
      <div class="card">
        <div class="card-title" style="margin-bottom:8px;color:#fda4af;">До оптимизации — Базовый алгоритм O(n²)</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--muted);">
          <li>Полный линейный обход всей таблицы кандидатов <span class="mono">O(N)</span> на каждый запрос.</li>
          <li>Повторное разбиение строк навыков <span class="mono">split(',')</span> на каждой итерации.</li>
          <li>Ранжирование результатов пузырьковой сортировкой <span class="mono">Bubble Sort O(M²)</span>.</li>
        </ul>
      </div>
      <div class="card">
        <div class="card-title" style="margin-bottom:8px;color:#6ee7b7;">После оптимизации — Вспомогательный класс CandidateSearchIndex</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--muted);">
          <li>Инвертированный хеш-индекс навыков <span class="mono">Map&lt;skill, Set&lt;id&gt;&gt;</span> и индексы по городу/полу <span class="mono">O(1)</span>.</li>
          <li>Бинарный поиск по отсортированному массиву возрастов <span class="mono">O(log N)</span> + пересечение от минимального множества.</li>
          <li>Быстрая сортировка только отобранного подмножества <span class="mono">TimSort O(K log K)</span>.</li>
        </ul>
      </div>
    </div>

    ${b ? `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Макс. ускорение (время)</div>
          <div class="kpi-val">×${b.summary.maxSpeedupTime}</div>
          <div class="kpi-note">На выборке 5 000 записей</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Сокращение операций</div>
          <div class="kpi-val">×${b.summary.maxSpeedupOps}</div>
          <div class="kpi-note">Сравнений и проверок</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Эквивалентность выдачи</div>
          <div class="kpi-val">${b.summary.allIdentical ? '100%' : 'Ошибка'}</div>
          <div class="kpi-note">Идентичный порядок и баллы</div>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <div class="card-header"><div class="card-title">График сравнения времени выполнения (мс — меньше лучше)</div></div>
        ${(() => {
          const maxMs = Math.max(0.1, ...b.rows.map((r) => Math.max(r.naive.durationMs, r.optimized.durationMs)));
          return b.rows.map((r) => `
            <div style="margin-bottom:14px;">
              <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
                <strong>Объём БД: ${r.datasetSize.toLocaleString('ru-RU')} записей</strong>
                <span class="mono" style="color:#6ee7b7;">Ускорение: ×${r.speedupTime} (операций меньше в ×${r.speedupOps})</span>
              </div>
              <div class="bar-row" style="margin-bottom:5px;">
                <span class="muted">До (O(n²))</span>
                <div class="bar-track"><div class="bar-fill naive" style="width:${Math.max(3, Math.round((r.naive.durationMs / maxMs) * 100))}%"></div></div>
                <span class="mono">${r.naive.durationMs} мс</span>
              </div>
              <div class="bar-row" style="margin-bottom:0;">
                <span style="color:#6ee7b7;">После (Индексы)</span>
                <div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.round((r.optimized.durationMs / maxMs) * 100))}%"></div></div>
                <span class="mono">${r.optimized.durationMs} мс</span>
              </div>
            </div>
          `).join('');
        })()}
      </div>

      <div class="card">
        <div class="card-header"><div class="card-title">Сводная таблица замеров для отчёта ПЗ 6–7</div></div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Записей (N)</th>
                <th>Найдено</th>
                <th>До: Просмотрено</th>
                <th>После: Просмотрено</th>
                <th>До: Сравнений</th>
                <th>После: Сравнений</th>
                <th>До: Время</th>
                <th>После: Время</th>
                <th>Ускорение</th>
              </tr>
            </thead>
            <tbody>
              ${b.rows.map((r) => `
                <tr>
                  <td class="mono"><strong>${r.datasetSize}</strong></td>
                  <td class="mono">${r.matchedCount}</td>
                  <td class="mono" style="color:#fda4af">${r.naive.scannedRecords}</td>
                  <td class="mono" style="color:#6ee7b7">${r.optimized.scannedRecords}</td>
                  <td class="mono" style="color:#fda4af">${r.naive.comparisons.toLocaleString('ru-RU')}</td>
                  <td class="mono" style="color:#6ee7b7">${r.optimized.comparisons.toLocaleString('ru-RU')}</td>
                  <td class="mono">${r.naive.durationMs} мс</td>
                  <td class="mono" style="color:#6ee7b7">${r.optimized.durationMs} мс</td>
                  <td><span class="badge badge-green mono">×${r.speedupTime}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : '<div class="card" style="text-align:center;padding:34px;">Нажмите кнопку «Запустить серверный бенчмарк», чтобы измерить реальное ускорение алгоритма поиска на сервере.</div>'}
  `;
}

window.runOptBenchmark = async () => {
  toast('Выполняется бенчмарк на 200 – 5 000 записях...');
  state.lastBenchmark = await api('/api/benchmark/run', { method: 'POST' });
  await renderOptimization();
  toast('Бенчмарк ПЗ 6–7 завершён!');
};

// 8. ОТДЕЛЫ
function renderDepartments() {
  document.getElementById('page-title').textContent = 'Отделы компании';
  document.getElementById('page-subtitle').textContent = 'Справочник подразделений (связь 1:N с таблицей вакансий)';
  if (canWrite()) {
    document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openDeptModal()">+ Добавить отдел</button>';
  }
  document.getElementById('view-root').innerHTML = `
    <div class="grid-3">
      ${state.departments.map((d) => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
            <h3>${esc(d.name)}</h3>
            <span class="badge badge-cyan">${d.vacancy_count} вак.</span>
          </div>
          <div class="muted" style="font-size:13px;margin-bottom:8px;">Руководитель: <strong style="color:var(--text)">${esc(d.head_name)}</strong> • ${esc(d.location)}</div>
          <p class="muted" style="font-size:13px;margin:0 0 12px;">${esc(d.description)}</p>
          ${canWrite() ? `<button class="btn btn-danger btn-sm" onclick="deleteDept(${d.id})">Удалить</button>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

window.openDeptModal = () => {
  openModal('Новый отдел', `
    <form id="dept-form" class="stack-form">
      <label class="field"><span>Название отдела *</span><input id="df-name" required></label>
      <label class="field"><span>Руководитель *</span><input id="df-head" required></label>
      <label class="field"><span>Локация *</span><input id="df-loc" value="Москва" required></label>
      <label class="field"><span>Описание</span><textarea id="df-desc"></textarea></label>
      <button class="btn btn-primary" type="submit">Сохранить отдел</button>
    </form>
  `);
  document.getElementById('dept-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/departments', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('df-name').value,
          head_name: document.getElementById('df-head').value,
          location: document.getElementById('df-loc').value,
          description: document.getElementById('df-desc').value
        })
      });
      await refreshCoreData();
      closeModal();
      renderDepartments();
      toast('Отдел добавлен');
    } catch (err) {
      toast(err.message, true);
    }
  };
};

window.deleteDept = async (id) => {
  try {
    await api('/api/departments/' + id, { method: 'DELETE' });
    await refreshCoreData();
    renderDepartments();
    toast('Отдел удалён');
  } catch (err) {
    toast(err.message, true);
  }
};

// 9. ПОЛЬЗОВАТЕЛИ
async function renderUsers() {
  document.getElementById('page-title').textContent = 'Пользователи системы';
  document.getElementById('page-subtitle').textContent = 'Управление учётными записями и ролями доступа';
  const users = await api('/api/users');
  document.getElementById('view-root').innerHTML = `
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Логин</th><th>ФИО</th><th>Роль</th><th>Действие</th></tr></thead>
          <tbody>
            ${users.map((u) => `
              <tr>
                <td class="mono">#${u.id}</td>
                <td class="mono"><strong>${esc(u.username)}</strong></td>
                <td>${esc(u.full_name)}</td>
                <td><span class="badge badge-cyan">${esc(ROLE_LABELS[u.role] || u.role)}</span></td>
                <td>${u.id !== state.user.id ? `<button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id})">Удалить</button>` : '<span class="muted">Текущий</span>'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.deleteUser = async (id) => {
  await api('/api/users/' + id, { method: 'DELETE' });
  await renderUsers();
  toast('Пользователь удалён');
};

bootApp();
