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

const ROLE_LABELS = { admin: 'Администратор', recruiter: 'Рекрутер', viewer: 'Наблюдатель' };
const DONUT_COLORS = ['#1d4ed8', '#e11d48', '#0d9488', '#d97706', '#7c3aed', '#475569'];

function esc(v) { return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function money(v) { return Number(v || 0).toLocaleString('ru-RU') + ' ₽'; }
function canWrite() { return state.user && state.user.role !== 'viewer'; }

function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  document.getElementById('toast-layer').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(url, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}

function badge(status) {
  const map = {
    'Открыта': 'b-green', 'В работе': 'b-blue', 'Приостановлена': 'b-amber', 'Закрыта': 'b-gray',
    'Активен': 'b-green', 'На собеседовании': 'b-blue', 'Оффер': 'b-amber', 'Трудоустроен': 'b-green', 'В резерве': 'b-gray',
    'Отобран': 'b-blue', 'Интервью': 'b-amber', 'Тестовое': 'b-blue', 'Принят': 'b-green', 'Отклонён': 'b-red'
  };
  return '<span class="badge ' + (map[status] || 'b-gray') + '">' + esc(status) + '</span>';
}

function openModal(title, html) {
  const l = document.getElementById('modal-layer');
  l.innerHTML = '<div class="modal-dialog"><div class="modal-head"><h3>' + esc(title) + '</h3><button class="modal-close" id="mc-x">&times;</button></div>' + html + '</div>';
  l.hidden = false;
  document.getElementById('mc-x').onclick = closeModal;
  l.onclick = (e) => { if (e.target === l) closeModal(); };
}
function closeModal() { const l = document.getElementById('modal-layer'); l.hidden = true; l.innerHTML = ''; }

// Auth
document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-auth-tab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('login-form').hidden = btn.dataset.authTab !== 'login';
    document.getElementById('register-form').hidden = btn.dataset.authTab !== 'register';
  });
});

document.querySelectorAll('.demo-row-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('login-user').value = btn.dataset.demoU;
    document.getElementById('login-pass').value = btn.dataset.demoP;
    document.getElementById('login-form').requestSubmit();
  });
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error'); errEl.hidden = true;
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: document.getElementById('login-user').value, password: document.getElementById('login-pass').value })
    });
    state.token = res.token;
    localStorage.setItem('tb_token', res.token);
    await bootApp();
  } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('reg-error'); errEl.hidden = true;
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
    toast('Аккаунт создан');
    await bootApp();
  } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  state.token = ''; localStorage.removeItem('tb_token');
  document.getElementById('app-shell').hidden = true;
  document.getElementById('auth-screen').hidden = false;
});

document.querySelectorAll('#main-nav .tab-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

async function refreshCoreData() {
  const [departments, vacancies, candidates, selections] = await Promise.all([
    api('/api/departments'), api('/api/vacancies'), api('/api/candidates'), api('/api/selections')
  ]);
  state.departments = departments; state.vacancies = vacancies; state.candidates = candidates; state.selections = selections;
  state.vacCursor = Math.min(state.vacCursor, Math.max(0, vacancies.length - 1));
  state.candCursor = Math.min(state.candCursor, Math.max(0, candidates.length - 1));
}

async function bootApp() {
  if (!state.token) return;
  try {
    const me = await api('/api/auth/me');
    state.user = me.user; state.dbLabel = me.dbLabel;
    document.getElementById('auth-screen').hidden = true;
    document.getElementById('app-shell').hidden = false;
    document.getElementById('current-user-name').textContent = state.user.full_name;
    document.getElementById('current-user-role').textContent = ROLE_LABELS[state.user.role] || state.user.role;
    document.getElementById('db-badge').textContent = me.dbLabel;
    document.getElementById('footer-db-info').textContent = me.dbLabel;
    document.getElementById('nav-users-btn').hidden = state.user.role !== 'admin';
    await refreshCoreData();
    await switchView('dashboard');
  } catch (_) { state.token = ''; localStorage.removeItem('tb_token'); }
}

async function switchView(view) {
  state.view = view;
  document.querySelectorAll('#main-nav .tab-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.getElementById('page-actions').innerHTML = '';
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

function buildDonutSvg(items) {
  const total = items.reduce((s, i) => s + i.count, 0) || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const circles = items.map((item, idx) => {
    const seg = (item.count / total) * c;
    const stroke = DONUT_COLORS[idx % DONUT_COLORS.length];
    const el = `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${stroke}" stroke-width="20" stroke-dasharray="${seg.toFixed(2)} ${(c - seg).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)"/>`;
    offset += seg;
    return el;
  }).join('');
  return `<svg width="140" height="140" viewBox="0 0 140 140">${circles}<text x="70" y="67" text-anchor="middle" font-size="22" font-weight="800" fill="#0f172a">${total}</text><text x="70" y="84" text-anchor="middle" font-size="11" fill="#64748b">кандид.</text></svg>`;
}

// 1. ГЛАВНАЯ СВОДКА (Светлый Editorial HR-портал: лента метрик + асимметрия 65/35 + столбчатая диаграмма + SVG бублик + таймлайн)
async function renderDashboard() {
  document.getElementById('page-title').textContent = 'Главная сводка TalentBridge';
  document.getElementById('page-subtitle').textContent = 'Актуальное состояние кадрового банка данных • ПР 1–7';
  const data = await api('/api/dashboard');
  const maxDept = Math.max(1, ...data.byDepartment.map((d) => d.vacanciesCount));

  document.getElementById('page-actions').innerHTML = `
    <button class="btn btn-primary" onclick="switchView('matcher')">Открыть подбор резюме</button>
    <button class="btn btn-outline" onclick="switchView('optimization')">Замер ПЗ 6–7</button>
  `;

  document.getElementById('view-root').innerHTML = `
    <div class="metric-ribbon">
      <div class="metric-cell"><div class="metric-k">Вакансий в базе</div><div class="metric-v">${data.kpi.totalVacancies}</div><div class="metric-s">Открыто: ${data.kpi.openVacancies}</div></div>
      <div class="metric-cell"><div class="metric-k">Специалистов</div><div class="metric-v">${data.kpi.totalCandidates}</div><div class="metric-s">В поиске: ${data.kpi.activeCandidates}</div></div>
      <div class="metric-cell"><div class="metric-k">Направлений</div><div class="metric-v">${data.kpi.totalSelections}</div><div class="metric-s">Отделов: ${data.kpi.totalDepartments}</div></div>
      <div class="metric-cell"><div class="metric-k">Средние ожидания ЗП</div><div class="metric-v">${money(data.kpi.avgSalary)}</div><div class="metric-s mono">${esc(data.dbEngine.toUpperCase())}</div></div>
    </div>

    <div class="asym-grid">
      <div style="display:flex;flex-direction:column;gap:18px;">
        <div class="box">
          <div class="box-head">
            <div class="box-title">Быстрый переход к подбору по открытым вакансиям</div>
            <button class="btn btn-soft btn-sm" onclick="switchView('vacancies')">Все вакансии →</button>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Вакансия</th><th>Город</th><th>Вилка ЗП</th><th>Статус</th><th></th></tr></thead>
              <tbody>
                ${state.vacancies.slice(0, 6).map((v) => `
                  <tr>
                    <td><strong>${esc(v.title)}</strong><div class="muted" style="font-size:11px">${esc(v.department_name || '')}</div></td>
                    <td>${esc(v.city)}</td>
                    <td class="mono" style="font-size:12px">${money(v.salary_from)} – ${money(v.salary_to)}</td>
                    <td>${badge(v.status)}</td>
                    <td><button class="btn btn-soft btn-sm" onclick="matchByVacancy(${v.id})">Подобрать</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="box">
          <div class="box-head"><div class="box-title">Распределение вакансий по отделам (столбчатая диаграмма)</div></div>
          <div class="col-chart">
            ${data.byDepartment.map((d) => `
              <div class="col-item">
                <div class="col-num">${d.vacanciesCount}</div>
                <div class="col-bar" style="height:${Math.max(16, Math.round((d.vacanciesCount / maxDept) * 115))}px;"></div>
                <div class="col-label" title="${esc(d.name)}">${esc(d.name)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:18px;">
        <div class="box">
          <div class="box-head"><div class="box-title">География кандидатов</div></div>
          <div class="donut-wrap">
            ${buildDonutSvg(data.byCity)}
            <div class="donut-legend">
              ${data.byCity.map((c, idx) => `
                <div class="leg-item">
                  <span class="leg-left"><span class="leg-dot" style="background:${DONUT_COLORS[idx % DONUT_COLORS.length]}"></span>${esc(c.city)}</span>
                  <strong class="mono">${c.count}</strong>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="box">
          <div class="box-head">
            <div class="box-title">Лента активности и проверок</div>
            <button class="btn btn-outline btn-sm" onclick="switchView('diagnostics')">Журнал ПЗ 4–5</button>
          </div>
          <div class="timeline">
            ${data.recentSelections.slice(0, 3).map((s) => `
              <div class="tl-item ok">
                <div><strong>${esc(s.candidate_name)}</strong> → ${esc(s.vacancy_title)}</div>
                <div class="muted" style="font-size:12px;">Совпадение ${s.match_score}% • ${esc(s.stage)}</div>
              </div>
            `).join('')}
            ${data.recentLogs.slice(0, 3).map((l) => `
              <div class="tl-item ${l.severity === 'ERROR' ? 'err' : l.severity === 'SUCCESS' ? 'ok' : ''}">
                <div><span class="mono" style="font-size:11px;color:var(--blue)">[${esc(l.category)}]</span> ${esc(l.message)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

// 2. ПОДБОР РЕЗЮМЕ (hh.ru / Хабр Карьера: левая панель фильтров + вертикальная лента резюме справа)
async function renderMatcher(prefillVacancyId = null) {
  document.getElementById('page-title').textContent = 'Подбор резюме по параметрам';
  document.getElementById('page-subtitle').textContent = 'Заполните только интересующие критерии (любое поле можно оставить пустым)';
  const cities = [...new Set(state.candidates.map((c) => c.city))].sort();

  document.getElementById('view-root').innerHTML = `
    <div class="matcher-layout">
      <aside class="box">
        <div class="box-head" style="margin-bottom:10px;">
          <div class="box-title">Параметры поиска</div>
          <button class="btn btn-outline btn-sm" id="m-reset-btn" type="button">Сбросить</button>
        </div>

        <form id="matcher-form" class="v-stack">
          <label class="f-row">
            <span>Подставить из вакансии</span>
            <select id="m-vacancy-preset">
              <option value="">— Свободный запрос —</option>
              ${state.vacancies.map((v) => `<option value="${v.id}">${esc(v.title)}</option>`).join('')}
            </select>
          </label>
          <label class="f-row"><span>Профиль / должность</span><input id="m-keyword" placeholder="Backend, QA, DBA..."></label>
          <div class="grid-2" style="gap:8px;">
            <label class="f-row"><span>Возраст от</span><input id="m-min-age" type="number" placeholder="18"></label>
            <label class="f-row"><span>Возраст до</span><input id="m-max-age" type="number" placeholder="60"></label>
          </div>
          <div class="grid-2" style="gap:8px;">
            <label class="f-row"><span>Пол</span>
              <select id="m-gender"><option value="">Любой</option><option>Мужской</option><option>Женский</option></select>
            </label>
            <label class="f-row"><span>Стаж от (лет)</span><input id="m-exp" type="number" placeholder="0"></label>
          </div>
          <label class="f-row"><span>Ожидания ЗП до (₽)</span><input id="m-salary" type="number" placeholder="220000"></label>
          <label class="f-row"><span>Образование (не ниже)</span>
            <select id="m-edu">
              <option value="">Любое</option>
              <option>Среднее специальное</option>
              <option>Неполное высшее</option>
              <option>Высшее</option>
            </select>
          </label>
          <label class="f-row"><span>Город</span>
            <input id="m-city" list="city-dl" placeholder="Любой город">
            <datalist id="city-dl">${cities.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          </label>
          <label class="f-row"><span>Навыки (через запятую)</span><input id="m-skills" placeholder="PostgreSQL, Node.js, Docker"></label>
          <label class="f-row"><span>Алгоритм (ПЗ 6–7)</span>
            <select id="m-algo">
              <option value="optimized">Оптимизированный (Индексы + Binary + TimSort)</option>
              <option value="naive">Базовый (Перебор + Bubble Sort O(n²))</option>
            </select>
          </label>
          <div id="m-error" class="err-banner" hidden></div>
          <button class="btn btn-primary btn-block" type="submit">Найти кандидатов</button>
        </form>
      </aside>

      <section id="matcher-output"></section>
    </div>
  `;

  const applyPreset = (id) => {
    const v = state.vacancies.find((x) => String(x.id) === String(id));
    if (!v) return;
    document.getElementById('m-keyword').value = '';
    document.getElementById('m-min-age').value = v.min_age;
    document.getElementById('m-max-age').value = v.max_age;
    document.getElementById('m-gender').value = v.preferred_gender === 'Любой' ? '' : v.preferred_gender;
    document.getElementById('m-exp').value = v.min_experience;
    document.getElementById('m-salary').value = v.salary_to;
    document.getElementById('m-edu').value = v.education_level === 'Любое' ? '' : v.education_level;
    document.getElementById('m-city').value = v.city;
    document.getElementById('m-skills').value = v.required_skills;
  };

  document.getElementById('m-vacancy-preset').addEventListener('change', (e) => { applyPreset(e.target.value); if (e.target.value) runMatcherSearch(); });
  document.getElementById('m-reset-btn').addEventListener('click', () => { document.getElementById('matcher-form').reset(); runMatcherSearch(); });
  document.getElementById('matcher-form').addEventListener('submit', (e) => { e.preventDefault(); runMatcherSearch(); });

  if (prefillVacancyId) { document.getElementById('m-vacancy-preset').value = prefillVacancyId; applyPreset(prefillVacancyId); }
  await runMatcherSearch();
}

async function runMatcherSearch() {
  const errEl = document.getElementById('m-error'); errEl.hidden = true;
  try {
    const res = await api('/api/matching/search', {
      method: 'POST',
      body: JSON.stringify({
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
      })
    });
    state.lastMatch = res;
    renderMatcherResults(res);
  } catch (err) { errEl.innerHTML = '<strong>ПЗ 4–5 (ошибка локализована):</strong> ' + esc(err.message); errEl.hidden = false; }
}

function renderMatcherResults(res) {
  const vacId = document.getElementById('m-vacancy-preset')?.value || '';
  const m = res.metrics;
  const out = document.getElementById('matcher-output');
  out.innerHTML = `
    <div class="box" style="padding:12px 16px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
      <div>
        <span class="badge ${res.algorithm === 'optimized' ? 'b-green' : 'b-amber'}">${esc(res.algorithmTitle)}</span>
        <span class="badge b-blue" style="margin-left:5px;">Инварианты ПЗ 4–5: OK</span>
      </div>
      <div class="mono" style="font-size:12px;color:var(--ink-2);">Найдено <strong>${m.matchedRecords}</strong>/${m.totalRecords} • Просмотрено ${m.scannedRecords} • Сравнений ${m.comparisons} • <strong>${m.durationMs} мс</strong></div>
    </div>

    ${res.results.length === 0
      ? '<div class="box" style="text-align:center;padding:40px;"><h3>Резюме не найдены</h3><p class="muted">Смягчите часть параметров фильтра в панели слева.</p></div>'
      : `<div class="resume-list">
          ${res.results.map((c) => `
            <article class="resume-card">
              <div class="resume-top">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <h3 style="font-size:17px;">${esc(c.full_name)}</h3>
                    <span class="badge b-green mono">Совпадение ${c.matchScore}%</span>
                    ${badge(c.status)}
                  </div>
                  <div style="color:var(--blue);font-weight:600;font-size:14px;margin-top:2px;">${esc(c.specialization)}</div>
                </div>
                <div class="resume-salary">${money(c.expected_salary)}</div>
              </div>

              <div class="resume-meta">
                <span><strong>Город:</strong> ${esc(c.city)}</span>
                <span><strong>Возраст:</strong> ${c.age} лет (${esc(c.gender)})</span>
                <span><strong>Опыт:</strong> ${c.experience_years} г.</span>
                <span><strong>Образование:</strong> ${esc(c.education_level)}</span>
              </div>

              <p style="margin:6px 0;font-size:13px;color:var(--ink-2);">${esc(c.notes || '—')}</p>
              <div class="tags">${String(c.skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="tag-chip">${esc(s)}</span>`).join('')}</div>

              <div class="resume-contacts">
                <div class="mono" style="color:var(--ink-2);">
                  Тел: <strong>${esc(c.phone)}</strong> &nbsp;•&nbsp; E-mail: <strong>${esc(c.email)}</strong> ${c.telegram ? '&nbsp;•&nbsp; TG: <strong>' + esc(c.telegram) + '</strong>' : ''}
                </div>
                ${canWrite() ? `<button class="btn btn-primary btn-sm" onclick="openAssignModal(${c.id}, ${c.matchScore}, '${esc(vacId)}')">Пригласить на вакансию (COMMIT)</button>` : ''}
              </div>
            </article>
          `).join('')}
        </div>`
    }
  `;
}

window.openAssignModal = (candidateId, matchScore, presetVacId) => {
  const cand = state.candidates.find((c) => c.id === candidateId);
  openModal('Направление на вакансию (SQL COMMIT)', `
    <form id="assign-form" class="v-stack">
      <div class="muted">Кандидат: <strong style="color:var(--ink)">${esc(cand?.full_name)}</strong> (совпадение ${matchScore}%)</div>
      <label class="f-row"><span>Вакансия</span>
        <select id="as-vac">${state.vacancies.map((v) => `<option value="${v.id}" ${String(v.id) === String(presetVacId) ? 'selected' : ''}>${esc(v.title)} (${esc(v.city)})</option>`).join('')}</select>
      </label>
      <label class="f-row"><span>Этап</span><select id="as-stage"><option>Отобран</option><option>Интервью</option><option>Тестовое</option><option>Оффер</option></select></label>
      <label class="f-row"><span>Комментарий</span><textarea id="as-comment" placeholder="Рекомендован по результатам подбора"></textarea></label>
      <button class="btn btn-primary" type="submit">Подтвердить направление (COMMIT)</button>
    </form>
  `);
  document.getElementById('assign-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/selections', {
        method: 'POST',
        body: JSON.stringify({
          vacancy_id: Number(document.getElementById('as-vac').value),
          candidate_id: candidateId, match_score: matchScore,
          stage: document.getElementById('as-stage').value,
          comment: document.getElementById('as-comment').value
        })
      });
      await refreshCoreData(); closeModal(); toast('Направление сохранено в БД (COMMIT)');
    } catch (err) { toast(err.message, true); }
  };
};

// 3. ВАКАНСИИ (CRUD + Навигатор записей БД)
function renderVacancies() {
  document.getElementById('page-title').textContent = 'Реестр вакансий';
  document.getElementById('page-subtitle').textContent = 'Управление вакансиями и навигация по записям таблицы vacancies';
  if (canWrite()) document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openVacancyModal()">+ Новая вакансия</button>';

  const list = state.vacancies;
  const cur = list[state.vacCursor] || null;

  document.getElementById('view-root').innerHTML = `
    <div class="nav-toolbar">
      <div class="nav-group">
        <button class="btn btn-outline btn-sm" onclick="moveVacCursor('first')">|&lt; Первая</button>
        <button class="btn btn-outline btn-sm" onclick="moveVacCursor('prev')">&lt; Пред.</button>
        <span class="nav-pos mono">Запись ${list.length ? state.vacCursor + 1 : 0} из ${list.length}</span>
        <button class="btn btn-outline btn-sm" onclick="moveVacCursor('next')">След. &gt;</button>
        <button class="btn btn-outline btn-sm" onclick="moveVacCursor('last')">Последняя &gt;|</button>
      </div>
      ${cur ? `<div class="nav-group">
        <button class="btn btn-soft btn-sm" onclick="matchByVacancy(${cur.id})">Подобрать резюме</button>
        ${canWrite() ? `<button class="btn btn-outline btn-sm" onclick="openVacancyModal(${cur.id})">Редактировать</button><button class="btn btn-danger btn-sm" onclick="deleteVacancy(${cur.id})">Удалить</button>` : ''}
      </div>` : ''}
    </div>

    ${cur ? `
      <div class="inspector-strip">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px;">
          <div><h3>#${cur.id} — ${esc(cur.title)}</h3><div class="muted" style="font-size:13px;">${esc(cur.department_name || '—')} • ${esc(cur.city)}</div></div>
          ${badge(cur.status)}
        </div>
        <div style="font-size:13px;color:var(--ink-2);margin-bottom:6px;">Возраст: <strong>${cur.min_age}–${cur.max_age}</strong> • Пол: <strong>${esc(cur.preferred_gender)}</strong> • Стаж ≥ <strong>${cur.min_experience} г.</strong> • ЗП: <strong>${money(cur.salary_from)} – ${money(cur.salary_to)}</strong></div>
        <div class="muted" style="font-size:13px;">${esc(cur.description)}</div>
        <div class="tags">${String(cur.required_skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="tag-chip">${esc(s)}</span>`).join('')}</div>
      </div>
    ` : ''}

    <div class="tbl-wrap">
      <table>
        <thead><tr><th>ID</th><th>Вакансия</th><th>Отдел</th><th>Требования</th><th>Вилка ЗП</th><th>Статус</th><th></th></tr></thead>
        <tbody>
          ${list.map((v, i) => `
            <tr class="${i === state.vacCursor ? 'row-selected' : ''}" onclick="selectVacRow(${i})" style="cursor:pointer;">
              <td class="mono">#${v.id}</td>
              <td><strong>${esc(v.title)}</strong><div class="muted" style="font-size:11px">${esc(v.city)}</div></td>
              <td>${esc(v.department_name || '—')}</td>
              <td style="font-size:12px">${v.min_age}–${v.max_age} л., стаж ≥ ${v.min_experience} г., ${esc(v.preferred_gender)}</td>
              <td class="mono" style="font-size:12px">${money(v.salary_from)} – ${money(v.salary_to)}</td>
              <td>${badge(v.status)}</td>
              <td onclick="event.stopPropagation();"><button class="btn btn-soft btn-sm" onclick="matchByVacancy(${v.id})">Подбор</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

window.selectVacRow = (i) => { state.vacCursor = i; renderVacancies(); };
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
  document.querySelectorAll('#main-nav .tab-item').forEach((b) => b.classList.toggle('active', b.dataset.view === 'matcher'));
  await renderMatcher(vacId);
};

window.openVacancyModal = (editId = null) => {
  const v = editId ? state.vacancies.find((x) => x.id === editId) : null;
  openModal(v ? 'Редактирование вакансии #' + v.id : 'Новая вакансия', `
    <form id="vac-form" class="v-stack">
      <label class="f-row"><span>Название *</span><input id="vf-title" value="${esc(v?.title || '')}" required></label>
      <div class="grid-2">
        <label class="f-row"><span>Отдел *</span><select id="vf-dept">${state.departments.map((d) => `<option value="${d.id}" ${Number(v?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
        <label class="f-row"><span>Город</span><input id="vf-city" value="${esc(v?.city || 'Москва')}"></label>
      </div>
      <div class="grid-4">
        <label class="f-row"><span>Возраст от</span><input id="vf-min-age" type="number" value="${v?.min_age ?? 20}"></label>
        <label class="f-row"><span>Возраст до</span><input id="vf-max-age" type="number" value="${v?.max_age ?? 45}"></label>
        <label class="f-row"><span>Пол</span><select id="vf-gender">${['Любой', 'Мужской', 'Женский'].map((g) => `<option ${v?.preferred_gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
        <label class="f-row"><span>Стаж от</span><input id="vf-exp" type="number" value="${v?.min_experience ?? 2}"></label>
      </div>
      <div class="grid-3">
        <label class="f-row"><span>ЗП от (₽)</span><input id="vf-sal-from" type="number" value="${v?.salary_from ?? 100000}"></label>
        <label class="f-row"><span>ЗП до (₽)</span><input id="vf-sal-to" type="number" value="${v?.salary_to ?? 180000}"></label>
        <label class="f-row"><span>Статус</span><select id="vf-status">${['Открыта', 'В работе', 'Приостановлена', 'Закрыта'].map((s) => `<option ${v?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      </div>
      <div class="grid-2">
        <label class="f-row"><span>Образование</span><select id="vf-edu">${['Любое', 'Среднее специальное', 'Неполное высшее', 'Высшее'].map((e) => `<option ${v?.education_level === e ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
        <label class="f-row"><span>Навыки</span><input id="vf-skills" value="${esc(v?.required_skills || '')}"></label>
      </div>
      <label class="f-row"><span>Описание</span><textarea id="vf-desc">${esc(v?.description || '')}</textarea></label>
      <div id="vf-err" class="err-banner" hidden></div>
      <button class="btn btn-primary" type="submit">${v ? 'Сохранить' : 'Создать'}</button>
    </form>
  `);
  document.getElementById('vac-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('vf-err'); errEl.hidden = true;
    const body = {
      title: document.getElementById('vf-title').value, department_id: Number(document.getElementById('vf-dept').value),
      city: document.getElementById('vf-city').value, min_age: Number(document.getElementById('vf-min-age').value),
      max_age: Number(document.getElementById('vf-max-age').value), preferred_gender: document.getElementById('vf-gender').value,
      min_experience: Number(document.getElementById('vf-exp').value), salary_from: Number(document.getElementById('vf-sal-from').value),
      salary_to: Number(document.getElementById('vf-sal-to').value), status: document.getElementById('vf-status').value,
      education_level: document.getElementById('vf-edu').value, required_skills: document.getElementById('vf-skills').value,
      description: document.getElementById('vf-desc').value
    };
    try {
      if (v) await api('/api/vacancies/' + v.id, { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/vacancies', { method: 'POST', body: JSON.stringify(body) });
      await refreshCoreData(); closeModal(); renderVacancies(); toast(v ? 'Обновлено' : 'Добавлено');
    } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
  };
};

window.deleteVacancy = async (id) => {
  if (!confirm('Удалить вакансию #' + id + '?')) return;
  await api('/api/vacancies/' + id, { method: 'DELETE' });
  await refreshCoreData(); renderVacancies(); toast('Вакансия удалена');
};

// 4. КАНДИДАТЫ
function renderCandidates() {
  document.getElementById('page-title').textContent = 'База кандидатов';
  document.getElementById('page-subtitle').textContent = 'Анкетирование, редактирование и навигация по таблице candidates';
  if (canWrite()) document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openCandidateModal()">+ Добавить кандидата</button>';

  const list = state.candidates;
  const cur = list[state.candCursor] || null;
  document.getElementById('view-root').innerHTML = `
    <div class="nav-toolbar">
      <div class="nav-group">
        <button class="btn btn-outline btn-sm" onclick="moveCandCursor('first')">|&lt; Первая</button>
        <button class="btn btn-outline btn-sm" onclick="moveCandCursor('prev')">&lt; Пред.</button>
        <span class="nav-pos mono">Запись ${list.length ? state.candCursor + 1 : 0} из ${list.length}</span>
        <button class="btn btn-outline btn-sm" onclick="moveCandCursor('next')">След. &gt;</button>
        <button class="btn btn-outline btn-sm" onclick="moveCandCursor('last')">Последняя &gt;|</button>
      </div>
      ${cur && canWrite() ? `<div class="nav-group">
        <button class="btn btn-soft btn-sm" onclick="openAssignModal(${cur.id}, 85, '')">Направить на вакансию</button>
        <button class="btn btn-outline btn-sm" onclick="openCandidateModal(${cur.id})">Редактировать</button>
        <button class="btn btn-danger btn-sm" onclick="deleteCandidate(${cur.id})">Удалить</button>
      </div>` : ''}
    </div>

    ${cur ? `
      <div class="inspector-strip">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px;">
          <div><h3>#${cur.id} — ${esc(cur.full_name)}</h3><div class="muted" style="font-size:13px;">${esc(cur.specialization)} • ${cur.age} л. (${esc(cur.gender)}) • Стаж ${cur.experience_years} г. • ${esc(cur.city)}</div></div>
          ${badge(cur.status)}
        </div>
        <div style="font-size:13px;color:var(--ink-2);margin-bottom:6px;"><strong>Контакты:</strong> <span class="mono">${esc(cur.phone)}</span> • <span class="mono">${esc(cur.email)}</span> • <strong>Ожидания:</strong> ${money(cur.expected_salary)}</div>
        <div class="muted" style="font-size:13px;">${esc(cur.notes)}</div>
        <div class="tags">${String(cur.skills || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `<span class="tag-chip">${esc(s)}</span>`).join('')}</div>
      </div>
    ` : ''}

    <div class="tbl-wrap">
      <table>
        <thead><tr><th>ID</th><th>ФИО и специализация</th><th>Возраст / Пол</th><th>Стаж</th><th>Город</th><th>Ожидания</th><th>Контакты</th><th>Статус</th></tr></thead>
        <tbody>
          ${list.map((c, i) => `
            <tr class="${i === state.candCursor ? 'row-selected' : ''}" onclick="selectCandRow(${i})" style="cursor:pointer;">
              <td class="mono">#${c.id}</td>
              <td><strong>${esc(c.full_name)}</strong><div class="muted" style="font-size:11px">${esc(c.specialization)}</div></td>
              <td>${c.age} л., ${esc(c.gender)}</td>
              <td>${c.experience_years} г.</td>
              <td>${esc(c.city)}</td>
              <td class="mono">${money(c.expected_salary)}</td>
              <td class="mono" style="font-size:11px">${esc(c.phone)}<br>${esc(c.email)}</td>
              <td>${badge(c.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

window.selectCandRow = (i) => { state.candCursor = i; renderCandidates(); };
window.moveCandCursor = (dir) => {
  const max = Math.max(0, state.candidates.length - 1);
  if (dir === 'first') state.candCursor = 0;
  else if (dir === 'prev') state.candCursor = Math.max(0, state.candCursor - 1);
  else if (dir === 'next') state.candCursor = Math.min(max, state.candCursor + 1);
  else if (dir === 'last') state.candCursor = max;
  renderCandidates();
};

window.openCandidateModal = (editId = null) => {
  const c = editId ? state.candidates.find((x) => x.id === editId) : null;
  openModal(c ? 'Редактирование кандидата #' + c.id : 'Новый кандидат', `
    <form id="cand-form" class="v-stack">
      <div class="grid-2">
        <label class="f-row"><span>ФИО *</span><input id="cf-name" value="${esc(c?.full_name || '')}" required></label>
        <label class="f-row"><span>Специализация *</span><input id="cf-spec" value="${esc(c?.specialization || '')}" required></label>
      </div>
      <div class="grid-4">
        <label class="f-row"><span>Возраст *</span><input id="cf-age" type="number" value="${c?.age ?? 25}" required></label>
        <label class="f-row"><span>Пол *</span><select id="cf-gender"><option ${c?.gender === 'Мужской' ? 'selected' : ''}>Мужской</option><option ${c?.gender === 'Женский' ? 'selected' : ''}>Женский</option></select></label>
        <label class="f-row"><span>Стаж (лет) *</span><input id="cf-exp" type="number" value="${c?.experience_years ?? 2}" required></label>
        <label class="f-row"><span>ЗП (₽) *</span><input id="cf-sal" type="number" value="${c?.expected_salary ?? 120000}" required></label>
      </div>
      <div class="grid-3">
        <label class="f-row"><span>Образование *</span><select id="cf-edu">${['Среднее специальное', 'Неполное высшее', 'Высшее', 'Магистратура / к.н.'].map((e) => `<option ${c?.education_level === e ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
        <label class="f-row"><span>Город *</span><input id="cf-city" value="${esc(c?.city || 'Москва')}" required></label>
        <label class="f-row"><span>Статус</span><select id="cf-status">${['Активен', 'На собеседовании', 'Оффер', 'Трудоустроен', 'В резерве'].map((s) => `<option ${c?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      </div>
      <div class="grid-3">
        <label class="f-row"><span>Телефон *</span><input id="cf-phone" value="${esc(c?.phone || '+7 (916) 000-00-00')}" required></label>
        <label class="f-row"><span>E-mail *</span><input id="cf-email" value="${esc(c?.email || '')}" required></label>
        <label class="f-row"><span>Telegram</span><input id="cf-tg" value="${esc(c?.telegram || '')}"></label>
      </div>
      <label class="f-row"><span>Навыки</span><input id="cf-skills" value="${esc(c?.skills || '')}"></label>
      <label class="f-row"><span>Доп. сведения</span><textarea id="cf-notes">${esc(c?.notes || '')}</textarea></label>
      <div id="cf-err" class="err-banner" hidden></div>
      <button class="btn btn-primary" type="submit">${c ? 'Сохранить' : 'Добавить'}</button>
    </form>
  `);
  document.getElementById('cand-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('cf-err'); errEl.hidden = true;
    const body = {
      full_name: document.getElementById('cf-name').value, specialization: document.getElementById('cf-spec').value,
      age: Number(document.getElementById('cf-age').value), gender: document.getElementById('cf-gender').value,
      experience_years: Number(document.getElementById('cf-exp').value), expected_salary: Number(document.getElementById('cf-sal').value),
      education_level: document.getElementById('cf-edu').value, city: document.getElementById('cf-city').value,
      status: document.getElementById('cf-status').value, phone: document.getElementById('cf-phone').value,
      email: document.getElementById('cf-email').value, telegram: document.getElementById('cf-tg').value,
      skills: document.getElementById('cf-skills').value, notes: document.getElementById('cf-notes').value
    };
    try {
      if (c) await api('/api/candidates/' + c.id, { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/candidates', { method: 'POST', body: JSON.stringify(body) });
      await refreshCoreData(); closeModal(); renderCandidates(); toast(c ? 'Сохранено' : 'Добавлено');
    } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
  };
};

window.deleteCandidate = async (id) => {
  if (!confirm('Удалить кандидата #' + id + '?')) return;
  await api('/api/candidates/' + id, { method: 'DELETE' });
  await refreshCoreData(); renderCandidates(); toast('Удалено');
};

// 5. ОТКЛИКИ И SQL-ТРАНЗАКЦИИ
async function renderSelections() {
  document.getElementById('page-title').textContent = 'Отклики и транзакции PostgreSQL';
  document.getElementById('page-subtitle').textContent = 'Связь vacancies ↔ candidates и практическая демонстрация COMMIT / ROLLBACK (ПР 1–3)';
  await refreshCoreData();
  document.getElementById('view-root').innerHTML = `
    <div class="box" style="margin-bottom:16px;">
      <div class="box-head">
        <div>
          <div class="box-title">Проверка атомарности транзакций БД (п. 5.1 ПР 1–3)</div>
          <div class="muted" style="font-size:12px;">Изменения фиксируются командой COMMIT и полностью откатываются при ROLLBACK</div>
        </div>
        ${canWrite() ? `<div class="nav-group">
          <button class="btn btn-primary btn-sm" onclick="runTxDemo('commit')">Выполнить COMMIT</button>
          <button class="btn btn-crimson btn-sm" onclick="runTxDemo('rollback')">Смоделировать сбой (ROLLBACK)</button>
        </div>` : '<span class="badge b-gray">Режим чтения</span>'}
      </div>
      ${state.lastTxResult ? `<div class="code-box">${esc(state.lastTxResult.steps.join('\n'))}
---
Записей в audit_logs ДО: ${state.lastTxResult.beforeCount} | ПОСЛЕ: ${state.lastTxResult.afterCount}
Итог: ${state.lastTxResult.mode === 'rollback' ? 'ROLLBACK подтверждён — база не изменена.' : 'COMMIT подтверждён — запись сохранена.'}</div>`
        : '<div class="muted" style="font-size:13px;">Нажмите кнопку выше для проверки реальной транзакции на сервере PostgreSQL.</div>'}
    </div>

    <div class="tbl-wrap">
      <table>
        <thead><tr><th>ID</th><th>Вакансия</th><th>Кандидат и контакты</th><th>Совп.</th><th>Этап</th><th>Комментарий</th><th></th></tr></thead>
        <tbody>
          ${state.selections.map((s) => `
            <tr>
              <td class="mono">#${s.id}</td>
              <td><strong>${esc(s.vacancy_title)}</strong><div class="muted" style="font-size:11px">${esc(s.vacancy_city)}</div></td>
              <td><strong>${esc(s.candidate_name)}</strong><div class="mono muted" style="font-size:11px">${esc(s.phone)} • ${esc(s.email)}</div></td>
              <td class="mono" style="color:var(--green);font-weight:700">${s.match_score}%</td>
              <td>${canWrite() ? `<select onchange="updateSelectionStage(${s.id}, this.value)" style="width:auto;padding:5px 8px;font-size:12px;">${['Отобран', 'Интервью', 'Тестовое', 'Оффер', 'Принят', 'Отклонён'].map((st) => `<option ${s.stage === st ? 'selected' : ''}>${st}</option>`).join('')}</select>` : badge(s.stage)}</td>
              <td style="font-size:12px">${esc(s.comment || '—')}</td>
              <td>${canWrite() ? `<button class="btn btn-danger btn-sm" onclick="deleteSelection(${s.id})">Удалить</button>` : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

window.runTxDemo = async (mode) => { state.lastTxResult = await api('/api/transactions/demo', { method: 'POST', body: JSON.stringify({ mode }) }); await renderSelections(); toast('Транзакция ' + mode.toUpperCase() + ' выполнена'); };
window.updateSelectionStage = async (id, stage) => { await api('/api/selections/' + id, { method: 'PUT', body: JSON.stringify({ stage, comment: 'Этап: ' + stage }) }); await refreshCoreData(); toast('Этап обновлён'); };
window.deleteSelection = async (id) => { await api('/api/selections/' + id, { method: 'DELETE' }); await renderSelections(); toast('Удалено'); };

// 6. ПЗ 4-5 ЗАЩИТА
async function renderDiagnostics() {
  document.getElementById('page-title').textContent = 'Защитное программирование и локализация ошибок (ПЗ 4–5)';
  document.getElementById('page-subtitle').textContent = 'Локальные проверки входных/выходных данных и трассировка текущих переменных';
  document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="runDiagSuite()">Запустить 8 проверок локализации ошибок</button>';
  const logs = await api('/api/diagnostics/logs');

  document.getElementById('view-root').innerHTML = `
    ${state.lastDiagSuite ? `
      <div class="box" style="margin-bottom:16px;">
        <div class="box-head"><div class="box-title">Отчёт по набору проверок ПЗ 4–5</div><span class="badge b-green">Пройдено ${state.lastDiagSuite.passedCount} / ${state.lastDiagSuite.total}</span></div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Тест</th><th>Категория</th><th>Статус</th><th>Локализованные ошибки и значения переменных</th></tr></thead>
          <tbody>
            ${state.lastDiagSuite.cases.map((tc) => `
              <tr>
                <td><strong>${esc(tc.name)}</strong></td>
                <td><span class="badge b-blue">${esc(tc.type)}</span></td>
                <td><span class="badge ${tc.passed ? 'b-green' : 'b-red'}">${tc.passed ? 'ПЕРЕХВАЧЕНО / OK' : 'СБОЙ'}</span></td>
                <td style="font-size:12px;">
                  ${tc.localizedErrors.length ? tc.localizedErrors.map((e) => `<div style="color:var(--crimson)">[${esc(e.code)}] <code>${esc(e.field)}</code>: ${esc(e.message)}</div>`).join('') : '<div style="color:var(--green)">Данные корректны.</div>'}
                  <div class="mono muted" style="font-size:11px;margin-top:3px;">Переменные: ${esc(JSON.stringify(tc.variablesSnapshot))}</div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>
    ` : ''}

    <div class="box">
      <div class="box-head"><div class="box-title">Журнал проверок БД (audit_logs)</div></div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>ID</th><th>Категория</th><th>Уровень</th><th>Модуль</th><th>Сообщение</th><th>Снимок переменных</th></tr></thead>
        <tbody>
          ${logs.map((l) => `
            <tr>
              <td class="mono">#${l.id}</td>
              <td>${esc(l.category)}</td>
              <td><span class="badge ${l.severity === 'ERROR' ? 'b-red' : l.severity === 'SUCCESS' ? 'b-green' : l.severity === 'WARN' ? 'b-amber' : 'b-blue'}">${esc(l.severity)}</span></td>
              <td class="mono" style="font-size:12px">${esc(l.module_name)}</td>
              <td style="font-size:12px">${esc(l.message)}</td>
              <td class="mono muted" style="font-size:11px;max-width:250px;word-break:break-all;">${esc(l.variables_json)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>
    </div>
  `;
}

window.runDiagSuite = async () => { state.lastDiagSuite = await api('/api/diagnostics/run-suite', { method: 'POST' }); await renderDiagnostics(); toast('Проверки ПЗ 4–5 выполнены'); };

// 7. ПЗ 6-7 ОПТИМИЗАЦИЯ
async function renderOptimization() {
  document.getElementById('page-title').textContent = 'Оптимизация алгоритма поиска (ПЗ 6–7)';
  document.getElementById('page-subtitle').textContent = 'Сравнение базового алгоритма O(n²) с индексным CandidateSearchIndex + TimSort O(k log k)';
  document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="runOptBenchmark()">Запустить бенчмарк (200 – 5 000 записей)</button>';
  const b = state.lastBenchmark;

  document.getElementById('view-root').innerHTML = `
    <div class="grid-2" style="margin-bottom:16px;">
      <div class="box" style="border-left:4px solid var(--crimson);">
        <div class="box-title" style="margin-bottom:6px;">До оптимизации — Базовый O(n²)</div>
        <div class="muted" style="font-size:13px;">Линейное сканирование всех анкет + повторный парсинг навыков + пузырьковая сортировка Bubble Sort O(M²).</div>
      </div>
      <div class="box" style="border-left:4px solid var(--blue);">
        <div class="box-title" style="margin-bottom:6px;">После оптимизации — CandidateSearchIndex</div>
        <div class="muted" style="font-size:13px;">Инвертированный хеш-индекс навыков, хеш-индексы города/пола, бинарный поиск по возрасту O(log N) и TimSort O(K log K).</div>
      </div>
    </div>

    ${b ? `
      <div class="metric-ribbon">
        <div class="metric-cell"><div class="metric-k">Макс. ускорение (время)</div><div class="metric-v">×${b.summary.maxSpeedupTime}</div><div class="metric-s">На 5 000 записях</div></div>
        <div class="metric-cell"><div class="metric-k">Меньше сравнений</div><div class="metric-v">×${b.summary.maxSpeedupOps}</div><div class="metric-s">Операций фильтрации</div></div>
        <div class="metric-cell"><div class="metric-k">Совпадение выдачи</div><div class="metric-v">${b.summary.allIdentical ? '100%' : 'Нет'}</div><div class="metric-s">Идентичный рейтинг</div></div>
        <div class="metric-cell"><div class="metric-k">Этапов замера</div><div class="metric-v">${b.rows.length}</div><div class="metric-s">200 → 5 000 строк</div></div>
      </div>

      <div class="box" style="margin-bottom:16px;">
        <div class="box-head"><div class="box-title">Сравнение времени выполнения (мс)</div></div>
        ${(() => {
          const maxMs = Math.max(0.1, ...b.rows.map((r) => Math.max(r.naive.durationMs, r.optimized.durationMs)));
          return b.rows.map((r) => `
            <div style="margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;"><strong>N = ${r.datasetSize} записей</strong><span class="mono" style="color:var(--green);font-weight:700">Ускорение ×${r.speedupTime}</span></div>
              <div class="bench-bar-row"><span class="muted">До (O(n²))</span><div class="bench-track"><div class="bench-fill slow" style="width:${Math.max(3, Math.round((r.naive.durationMs / maxMs) * 100))}%"></div></div><span class="mono">${r.naive.durationMs} мс</span></div>
              <div class="bench-bar-row"><span style="color:var(--blue);font-weight:600">После (Индексы)</span><div class="bench-track"><div class="bench-fill" style="width:${Math.max(2, Math.round((r.optimized.durationMs / maxMs) * 100))}%"></div></div><span class="mono">${r.optimized.durationMs} мс</span></div>
            </div>
          `).join('');
        })()}
      </div>

      <div class="tbl-wrap"><table>
        <thead><tr><th>N</th><th>Найдено</th><th>До: скан</th><th>После: скан</th><th>До: сравн.</th><th>После: сравн.</th><th>До (мс)</th><th>После (мс)</th><th>Ускорение</th></tr></thead>
        <tbody>
          ${b.rows.map((r) => `
            <tr>
              <td class="mono"><strong>${r.datasetSize}</strong></td><td class="mono">${r.matchedCount}</td>
              <td class="mono">${r.naive.scannedRecords}</td><td class="mono" style="color:var(--blue);font-weight:700">${r.optimized.scannedRecords}</td>
              <td class="mono">${r.naive.comparisons.toLocaleString('ru-RU')}</td><td class="mono" style="color:var(--blue);font-weight:700">${r.optimized.comparisons.toLocaleString('ru-RU')}</td>
              <td class="mono">${r.naive.durationMs}</td><td class="mono" style="color:var(--green);font-weight:700">${r.optimized.durationMs}</td>
              <td><span class="badge b-green mono">×${r.speedupTime}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>
    ` : '<div class="box" style="text-align:center;padding:34px;">Нажмите «Запустить бенчмарк», чтобы сравнить базовый и оптимизированный алгоритмы на сервере.</div>'}
  `;
}

window.runOptBenchmark = async () => { state.lastBenchmark = await api('/api/benchmark/run', { method: 'POST' }); await renderOptimization(); toast('Бенчмарк завершён'); };

// 8. ОТДЕЛЫ
function renderDepartments() {
  document.getElementById('page-title').textContent = 'Структура отделов';
  document.getElementById('page-subtitle').textContent = 'Справочник подразделений (связь 1:N с таблицей vacancies)';
  if (canWrite()) document.getElementById('page-actions').innerHTML = '<button class="btn btn-primary" onclick="openDeptModal()">+ Новый отдел</button>';
  document.getElementById('view-root').innerHTML = `
    <div class="grid-3">
      ${state.departments.map((d) => `
        <div class="box">
          <div class="box-head" style="margin-bottom:8px;"><strong>${esc(d.name)}</strong><span class="badge b-blue">${d.vacancy_count} вак.</span></div>
          <div class="muted" style="font-size:13px;margin-bottom:8px;">Руководитель: <strong style="color:var(--ink)">${esc(d.head_name)}</strong> • ${esc(d.location)}</div>
          <p class="muted" style="font-size:13px;margin:0 0 12px;">${esc(d.description)}</p>
          ${canWrite() ? `<button class="btn btn-danger btn-sm" onclick="deleteDept(${d.id})">Удалить</button>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

window.openDeptModal = () => {
  openModal('Новый отдел', `
    <form id="dept-form" class="v-stack">
      <label class="f-row"><span>Название *</span><input id="df-name" required></label>
      <label class="f-row"><span>Руководитель *</span><input id="df-head" required></label>
      <label class="f-row"><span>Локация *</span><input id="df-loc" value="Москва" required></label>
      <label class="f-row"><span>Описание</span><textarea id="df-desc"></textarea></label>
      <button class="btn btn-primary" type="submit">Сохранить</button>
    </form>
  `);
  document.getElementById('dept-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/departments', { method: 'POST', body: JSON.stringify({ name: document.getElementById('df-name').value, head_name: document.getElementById('df-head').value, location: document.getElementById('df-loc').value, description: document.getElementById('df-desc').value }) });
      await refreshCoreData(); closeModal(); renderDepartments(); toast('Отдел добавлен');
    } catch (err) { toast(err.message, true); }
  };
};
window.deleteDept = async (id) => { try { await api('/api/departments/' + id, { method: 'DELETE' }); await refreshCoreData(); renderDepartments(); toast('Удалено'); } catch (err) { toast(err.message, true); } };

// 9. ПОЛЬЗОВАТЕЛИ
async function renderUsers() {
  document.getElementById('page-title').textContent = 'Пользователи портала';
  document.getElementById('page-subtitle').textContent = 'Роли доступа к кадровой базе данных';
  const users = await api('/api/users');
  document.getElementById('view-root').innerHTML = `
    <div class="tbl-wrap"><table>
      <thead><tr><th>ID</th><th>Логин</th><th>ФИО</th><th>Роль</th><th></th></tr></thead>
      <tbody>
        ${users.map((u) => `
          <tr>
            <td class="mono">#${u.id}</td><td class="mono"><strong>${esc(u.username)}</strong></td><td>${esc(u.full_name)}</td>
            <td><span class="badge b-blue">${esc(ROLE_LABELS[u.role] || u.role)}</span></td>
            <td>${u.id !== state.user.id ? `<button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id})">Удалить</button>` : '<span class="muted">Текущий</span>'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table></div>
  `;
}
window.deleteUser = async (id) => { await api('/api/users/' + id, { method: 'DELETE' }); await renderUsers(); toast('Удалено'); };

bootApp();
