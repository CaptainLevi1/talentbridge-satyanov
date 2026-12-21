const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const DB_SCHEMA = (process.env.DB_SCHEMA || 'talentbridge_satyanov').replace(/[^a-zA-Z0-9_]/g, '') || 'talentbridge_satyanov';
const SQLITE_PATH = path.join(__dirname, '..', 'data', 'talentbridge_satyanov.db');

function hashPassword(password) {
  const salt = 'tb_satyanov_481_salt';
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

function verifyPassword(password, storedHash) {
  return hashPassword(password) === storedHash;
}

class UnifiedDatabase {
  constructor() {
    this.engine = 'uninitialized';
    this.dbLabel = '';
    this.schema = DB_SCHEMA;
    this.pool = null;
    this.sqlite = null;
  }

  async init() {
    const databaseUrl = process.env.DATABASE_URL;
    if (databaseUrl) {
      try {
        const parsedHost = (() => { try { return new URL(databaseUrl).hostname; } catch (_) { return ''; } })();
        const isLocal = parsedHost === 'localhost' || parsedHost === '127.0.0.1';
        const isRenderInternal = parsedHost.startsWith('dpg-') && !parsedHost.includes('.');
        const sslModes = (isLocal || isRenderInternal)
          ? [false, { rejectUnauthorized: false }]
          : [{ rejectUnauthorized: false }, false];
        let pool = null;
        let client = null;
        let lastErr = null;
        for (const sslOption of sslModes) {
          const candidatePool = new Pool({
            connectionString: databaseUrl,
            ssl: sslOption,
            connectionTimeoutMillis: 8000
          });
          try {
            client = await candidatePool.connect();
            pool = candidatePool;
            break;
          } catch (connectErr) {
            lastErr = connectErr;
            await candidatePool.end().catch(() => {});
          }
        }
        if (!client || !pool) throw lastErr || new Error('PostgreSQL connection failed');
        try {
          await client.query(`CREATE SCHEMA IF NOT EXISTS "${this.schema}"`);
          await client.query(`SET search_path TO "${this.schema}", public`);
        } finally {
          client.release();
        }
        this.pool = pool;
        this.engine = 'postgresql';
        this.dbLabel = isLocal
          ? `PostgreSQL 18 (локальная БД, схема ${this.schema})`
          : `PostgreSQL (Render Cloud, схема ${this.schema})`;
        await this.createTablesPostgres();
        await this.seedIfEmpty();
        await this.ensureAdminFullName();
        return;
      } catch (err) {
        console.warn('[DB] PostgreSQL недоступен, переключение на локальную SQLite:', err.message);
      }
    }

    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
    this.sqlite = new DatabaseSync(SQLITE_PATH);
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    this.engine = 'sqlite';
    this.dbLabel = `SQLite (${path.basename(SQLITE_PATH)})`;
    await this.createTablesSqlite();
    await this.seedIfEmpty();
    await this.ensureAdminFullName();
  }

  async ensureAdminFullName() {
    await this.query("UPDATE users SET full_name = $1 WHERE username = $2", ['Сатьянов Константин Денисович', 'admin']);
  }

  translateToSqlite(sql, params) {
    const expanded = [];
    const translated = sql.replace(/\$(\d+)/g, (_, idxStr) => {
      const idx = Number(idxStr) - 1;
      expanded.push(params[idx] === undefined ? null : params[idx]);
      return '?';
    });
    return { sql: translated, params: expanded };
  }

  async query(sql, params = []) {
    if (this.engine === 'postgresql') {
      const client = await this.pool.connect();
      try {
        await client.query(`SET search_path TO "${this.schema}", public`);
        const res = await client.query(sql, params);
        return { rows: res.rows, rowCount: res.rowCount };
      } finally {
        client.release();
      }
    }

    const { sql: sqliteSql, params: sqliteParams } = this.translateToSqlite(sql, params);
    const trimmed = sqliteSql.trim().toUpperCase();
    const returnsRows = trimmed.startsWith('SELECT') || trimmed.includes('RETURNING');
    const stmt = this.sqlite.prepare(sqliteSql);
    if (returnsRows) {
      const rows = stmt.all(...sqliteParams);
      return { rows, rowCount: rows.length };
    }
    const info = stmt.run(...sqliteParams);
    return { rows: [], rowCount: info.changes || 0, lastInsertRowid: info.lastInsertRowid };
  }

  async transaction(callback) {
    if (this.engine === 'postgresql') {
      const client = await this.pool.connect();
      try {
        await client.query(`SET search_path TO "${this.schema}", public`);
        await client.query('BEGIN');
        const tx = {
          query: async (sql, params = []) => {
            const res = await client.query(sql, params);
            return { rows: res.rows, rowCount: res.rowCount };
          }
        };
        const result = await callback(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
        throw err;
      } finally {
        client.release();
      }
    }

    this.sqlite.exec('BEGIN TRANSACTION');
    try {
      const tx = {
        query: async (sql, params = []) => {
          const { sql: sqliteSql, params: sqliteParams } = this.translateToSqlite(sql, params);
          const trimmed = sqliteSql.trim().toUpperCase();
          const returnsRows = trimmed.startsWith('SELECT') || trimmed.includes('RETURNING');
          const stmt = this.sqlite.prepare(sqliteSql);
          if (returnsRows) {
            const rows = stmt.all(...sqliteParams);
            return { rows, rowCount: rows.length };
          }
          const info = stmt.run(...sqliteParams);
          return { rows: [], rowCount: info.changes || 0 };
        }
      };
      const result = await callback(tx);
      this.sqlite.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch (_) {}
      throw err;
    }
  }

  async createTablesPostgres() {
    const schemaFile = path.join(__dirname, '..', 'db', 'schema.sql');
    let sql = fs.readFileSync(schemaFile, 'utf8');
    sql = sql.replace(/talentbridge_satyanov/g, this.schema);
    const client = await this.pool.connect();
    try {
      await client.query(sql);
    } finally {
      client.release();
    }
  }

  async createTablesSqlite() {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'recruiter', 'viewer')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS departments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        head_name TEXT NOT NULL,
        location TEXT NOT NULL,
        description TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS vacancies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
        min_age INTEGER NOT NULL DEFAULT 18 CHECK (min_age >= 16 AND min_age <= 75),
        max_age INTEGER NOT NULL DEFAULT 60 CHECK (max_age >= min_age AND max_age <= 80),
        preferred_gender TEXT NOT NULL DEFAULT 'Любой' CHECK (preferred_gender IN ('Любой', 'Мужской', 'Женский')),
        min_experience INTEGER NOT NULL DEFAULT 0 CHECK (min_experience >= 0 AND min_experience <= 50),
        education_level TEXT NOT NULL DEFAULT 'Любое',
        salary_from INTEGER NOT NULL DEFAULT 60000 CHECK (salary_from >= 0),
        salary_to INTEGER NOT NULL DEFAULT 150000 CHECK (salary_to >= salary_from),
        city TEXT NOT NULL DEFAULT 'Москва',
        required_skills TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Открыта' CHECK (status IN ('Открыта', 'В работе', 'Приостановлена', 'Закрыта')),
        description TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS candidates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        age INTEGER NOT NULL CHECK (age >= 16 AND age <= 80),
        gender TEXT NOT NULL CHECK (gender IN ('Мужской', 'Женский')),
        experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years >= 0 AND experience_years <= 60),
        education_level TEXT NOT NULL,
        specialization TEXT NOT NULL,
        expected_salary INTEGER NOT NULL CHECK (expected_salary >= 0),
        city TEXT NOT NULL,
        skills TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Активен' CHECK (status IN ('Активен', 'На собеседовании', 'Оффер', 'Трудоустроен', 'В резерве')),
        phone TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        telegram TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS selections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vacancy_id INTEGER NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        match_score INTEGER NOT NULL DEFAULT 0 CHECK (match_score >= 0 AND match_score <= 100),
        stage TEXT NOT NULL DEFAULT 'Отобран' CHECK (stage IN ('Отобран', 'Интервью', 'Тестовое', 'Оффер', 'Принят', 'Отклонён')),
        comment TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (vacancy_id, candidate_id)
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'ERROR', 'SUCCESS')),
        module_name TEXT NOT NULL,
        message TEXT NOT NULL,
        variables_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_vacancies_dept ON vacancies(department_id);
      CREATE INDEX IF NOT EXISTS idx_candidates_age ON candidates(age);
      CREATE INDEX IF NOT EXISTS idx_candidates_city_gender ON candidates(city, gender);
    `);
  }

  async seedIfEmpty() {
    const userCountRes = await this.query('SELECT COUNT(*) AS cnt FROM users');
    if (Number(userCountRes.rows[0].cnt) > 0) return;

    await this.transaction(async (tx) => {
      const users = [
        ['admin', hashPassword('admin123'), 'Сатьянов Константин Денисович', 'admin'],
        ['hr_kostya', hashPassword('kostya123'), 'Миронова Екатерина Олеговна', 'recruiter'],
        ['viewer', hashPassword('viewer123'), 'Громов Алексей Сергеевич', 'viewer']
      ];
      for (const user of users) {
        await tx.query(
          'INSERT INTO users (username, password_hash, full_name, role) VALUES ($1, $2, $3, $4)',
          user
        );
      }

      const departments = [
        ['Разработка ПО', 'Савицкий Д.А.', 'Москва', 'Бэкенд, веб-платформы и высоконагруженные микросервисы'],
        ['Инфраструктура и DevOps', 'Корнеев В.М.', 'Санкт-Петербург', 'Облачные кластеры, CI/CD, мониторинг и отказоустойчивость'],
        ['Аналитика и Data Science', 'Белоусова М.И.', 'Москва', 'BI-отчётность, прогнозирование, SQL и машинное обучение'],
        ['Информационная безопасность', 'Тарасов Р.П.', 'Екатеринбург', 'Аудит защищённости, SIEM, защита персональных данных'],
        ['Обеспечение качества (QA)', 'Жукова Н.С.', 'Казань', 'Автоматизация тестирования, нагрузочные проверки и релизы'],
        ['Проектный и продуктовый офис', 'Лазарев И.В.', 'Новосибирск', 'Управление разработкой, системный анализ и UX-проектирование']
      ];
      const deptIds = [];
      for (const dept of departments) {
        const res = await tx.query(
          'INSERT INTO departments (name, head_name, location, description) VALUES ($1, $2, $3, $4) RETURNING id',
          dept
        );
        deptIds.push(res.rows[0].id);
      }

      const vacancies = [
        ['Senior Backend-разработчик (Node.js / PostgreSQL)', deptIds[0], 23, 45, 'Любой', 3, 'Высшее', 160000, 240000, 'Москва', 'Node.js, PostgreSQL, TypeScript, Docker, REST API', 'Открыта', 'Разработка ядра корпоративной платформы и оптимизация SQL-запросов.'],
        ['Frontend-разработчик (TypeScript / React)', deptIds[0], 21, 38, 'Любой', 2, 'Высшее', 120000, 190000, 'Санкт-Петербург', 'TypeScript, React, HTML, CSS, Git', 'Открыта', 'Создание SPA-интерфейсов, дизайн-системы и личных кабинетов.'],
        ['DevOps-инженер (Linux / Kubernetes)', deptIds[1], 24, 48, 'Мужской', 3, 'Высшее', 170000, 260000, 'Санкт-Петербург', 'Linux, Docker, Kubernetes, CI/CD, PostgreSQL', 'В работе', 'Поддержка production-кластеров, автоматизация деплоя и резервного копирования.'],
        ['Аналитик данных (SQL / Python / BI)', deptIds[2], 22, 42, 'Любой', 2, 'Высшее', 110000, 175000, 'Москва', 'SQL, Python, Power BI, PostgreSQL, Статистика', 'Открыта', 'Построение дашбордов, A/B-тестирование и проверка качества данных.'],
        ['Инженер по информационной безопасности', deptIds[3], 25, 50, 'Любой', 4, 'Высшее', 150000, 230000, 'Екатеринбург', 'Linux, Сети, SIEM, Аудит ИБ, Python', 'Открыта', 'Контроль защищённости инфраструктуры, расследование инцидентов и комплаенс.'],
        ['Инженер по автоматизации тестирования (QA Auto)', deptIds[4], 21, 40, 'Любой', 2, 'Среднее специальное', 100000, 165000, 'Казань', 'Playwright, TypeScript, SQL, Git, API Testing', 'Открыта', 'Покрытие критичных пользовательских сценариев e2e- и API-тестами.'],
        ['Системный аналитик (Enterprise)', deptIds[5], 23, 45, 'Женский', 2, 'Высшее', 130000, 195000, 'Москва', 'UML, BPMN, SQL, REST API, Документирование', 'В работе', 'Проектирование интеграций, постановка задач разработке и ведение ТЗ.'],
        ['Младший разработчик C# / .NET', deptIds[0], 19, 30, 'Любой', 1, 'Неполное высшее', 75000, 120000, 'Екатеринбург', 'C#, .NET, SQL, Git, WinForms', 'Открыта', 'Поддержка внутренних корпоративных приложений и десктопных утилит.'],
        ['Администратор баз данных PostgreSQL (DBA)', deptIds[1], 26, 55, 'Любой', 4, 'Высшее', 165000, 250000, 'Москва', 'PostgreSQL, SQL, Linux, Репликация, Бэкапы', 'Открыта', 'Настройка производительности кластеров БД, партиционирование и аудит транзакций.'],
        ['UI/UX-дизайнер цифровых продуктов', deptIds[5], 20, 38, 'Любой', 2, 'Среднее специальное', 95000, 155000, 'Новосибирск', 'Figma, UX-исследования, Дизайн-системы, HTML, CSS', 'Открыта', 'Прототипирование интерфейсов, юзабилити-тестирование и адаптивные макеты.']
      ];
      const vacIds = [];
      for (const vac of vacancies) {
        const res = await tx.query(
          `INSERT INTO vacancies (
            title, department_id, min_age, max_age, preferred_gender, min_experience,
            education_level, salary_from, salary_to, city, required_skills, status, description
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          vac
        );
        vacIds.push(res.rows[0].id);
      }

      const candidates = [
        ['Астахов Максим Игоревич', 29, 'Мужской', 6, 'Высшее', 'Backend-разработчик', 210000, 'Москва', 'Node.js, PostgreSQL, TypeScript, Docker, REST API, Redis', 'Активен', '+7 (916) 412-88-10', 'm.astakhov@tb-mail.ru', '@mastakhov_dev', 'Опыт проектирования высоконагруженных API и оптимизации индексов PostgreSQL.'],
        ['Соколова Дарья Андреевна', 26, 'Женский', 4, 'Высшее', 'Frontend-разработчик', 165000, 'Санкт-Петербург', 'TypeScript, React, HTML, CSS, Git, Figma', 'Активен', '+7 (921) 504-33-19', 'd.sokolova@tb-mail.ru', '@dsokolova_ui', 'Создавала дизайн-системы для финтех-приложений, уверенное знание WCAG.'],
        ['Куликов Артём Вячеславович', 34, 'Мужской', 9, 'Высшее', 'DevOps-инженер', 235000, 'Санкт-Петербург', 'Linux, Docker, Kubernetes, CI/CD, PostgreSQL, Terraform', 'На собеседовании', '+7 (911) 778-20-45', 'a.kulikov@tb-mail.ru', '@akulikov_ops', 'Переводил монолитные сервисы в Kubernetes, настраивал Prometheus и Grafana.'],
        ['Полякова Ирина Викторовна', 27, 'Женский', 4, 'Высшее', 'Аналитик данных', 150000, 'Москва', 'SQL, Python, Power BI, PostgreSQL, Статистика', 'Активен', '+7 (903) 615-91-02', 'i.polyakova@tb-mail.ru', '@ipolyakova_bi', 'Сильная математическая база, опыт построения витрин данных и ETL.'],
        ['Дорохов Павел Николаевич', 38, 'Мужской', 12, 'Высшее', 'Инженер ИБ', 215000, 'Екатеринбург', 'Linux, Сети, SIEM, Аудит ИБ, Python, Криптография', 'Активен', '+7 (912) 294-11-67', 'p.dorokhov@tb-mail.ru', '@pdorokhov_sec', 'Сертификаты по ИБ, опыт проведения внутренних пентестов и аудита 152-ФЗ.'],
        ['Назарова Алина Руслановна', 25, 'Женский', 3, 'Высшее', 'QA Automation Engineer', 140000, 'Казань', 'Playwright, TypeScript, SQL, Git, API Testing, Postman', 'Активен', '+7 (917) 830-44-21', 'a.nazarova@tb-mail.ru', '@anazarova_qa', 'Построила с нуля регрессионный прогон 400+ автотестов в CI.'],
        ['Ершова Ксения Дмитриевна', 31, 'Женский', 6, 'Высшее', 'Системный аналитик', 180000, 'Москва', 'UML, BPMN, SQL, REST API, Документирование, Jira', 'На собеседовании', '+7 (926) 710-55-84', 'k.ershova@tb-mail.ru', '@kershova_sa', 'Успешно вела интеграцию банковского процессинга и CRM-модулей.'],
        ['Тихонов Владислав Олегович', 22, 'Мужской', 2, 'Неполное высшее', 'Разработчик C# / .NET', 105000, 'Екатеринбург', 'C#, .NET, SQL, Git, WinForms, ASP.NET', 'Активен', '+7 (950) 619-73-08', 'v.tikhonov@tb-mail.ru', '@vtikhonov_cs', 'Выпускной курс ПИ, пет-проекты на WinForms и Web API с PostgreSQL.'],
        ['Шестаков Олег Владимирович', 43, 'Мужской', 16, 'Высшее', 'Администратор БД (DBA)', 240000, 'Москва', 'PostgreSQL, SQL, Linux, Репликация, Бэкапы, Patroni', 'Активен', '+7 (915) 308-99-14', 'o.shestakov@tb-mail.ru', '@oshestakov_dba', 'Администрирование баз объёмом свыше 18 ТБ, отказоустойчивые кластеры.'],
        ['Волкова Полина Евгеньевна', 24, 'Женский', 3, 'Высшее', 'UI/UX-дизайнер', 135000, 'Новосибирск', 'Figma, UX-исследования, Дизайн-системы, HTML, CSS', 'Активен', '+7 (913) 442-18-60', 'p.volkova@tb-mail.ru', '@pvolkova_ux', 'Портфолио из 9 SaaS-продуктов, проведение коридорных тестов.'],
        ['Мельников Никита Сергеевич', 30, 'Мужской', 5, 'Высшее', 'Fullstack-разработчик', 195000, 'Москва', 'Node.js, TypeScript, React, PostgreSQL, Docker, REST API', 'Активен', '+7 (909) 184-62-33', 'n.melnikov@tb-mail.ru', '@nmelnikov_fs', 'Универсальный разработчик, быстро разбирается в чужой кодовой базе.'],
        ['Зайцева Валерия Павловна', 28, 'Женский', 5, 'Высшее', 'Бизнес- и системный аналитик', 168000, 'Санкт-Петербург', 'BPMN, UML, SQL, REST API, Power BI, Документирование', 'Активен', '+7 (921) 890-14-72', 'v.zaitseva@tb-mail.ru', '@vzaitseva_ba', 'Опыт согласования архитектуры с заказчиками и командой разработки.'],
        ['Романов Егор Алексеевич', 23, 'Мужской', 2, 'Высшее', 'Frontend-разработчик', 130000, 'Казань', 'TypeScript, React, HTML, CSS, Git, Playwright', 'Активен', '+7 (917) 349-07-56', 'e.romanov@tb-mail.ru', '@eromanov_fe', 'Ответственный middle- разработчик, хорошо пишет компонентные тесты.'],
        ['Фомин Сергей Анатольевич', 36, 'Мужской', 11, 'Высшее', 'Ведущий Backend-инженер', 245000, 'Санкт-Петербург', 'Node.js, PostgreSQL, Docker, Kubernetes, Linux, REST API', 'Оффер', '+7 (911) 602-81-93', 's.fomin@tb-mail.ru', '@sfomin_arch', 'Опыт техлида команды из 6 человек, профилирование и оптимизация нагрузки.'],
        ['Григорьева Ольга Максимовна', 33, 'Женский', 7, 'Высшее', 'Руководитель группы QA', 175000, 'Москва', 'Playwright, API Testing, SQL, Git, CI/CD, Документирование', 'Активен', '+7 (916) 530-26-49', 'o.grigoreva@tb-mail.ru', '@ogrigoreva_qa', 'Выстраивала процессы тестирования и матрицу покрытия требований.'],
        ['Денисов Кирилл Романович', 21, 'Мужской', 1, 'Среднее специальное', 'Junior QA / .NET', 85000, 'Екатеринбург', 'C#, .NET, SQL, API Testing, Git, WinForms', 'Активен', '+7 (904) 177-52-38', 'k.denisov@tb-mail.ru', '@kdenisov_jr', 'Прошёл стажировку по разработке настольных приложений и модульному тестированию.'],
        ['Калинина Светлана Игоревна', 41, 'Женский', 14, 'Высшее', 'Архитектор БД', 225000, 'Москва', 'PostgreSQL, SQL, Бэкапы, Репликация, Python, Статистика', 'В резерве', '+7 (903) 741-68-15', 's.kalinina@tb-mail.ru', '@skalinina_db', 'Специализируется на нормализации хранилищ и аналитических витринах.'],
        ['Яковлев Денис Юрьевич', 27, 'Мужской', 4, 'Высшее', 'Инженер DevOps / SecOps', 188000, 'Екатеринбург', 'Linux, Docker, CI/CD, Сети, SIEM, Python', 'Активен', '+7 (912) 865-39-04', 'd.yakovlev@tb-mail.ru', '@dyakovlev_secops', 'Автоматизировал сканирование контейнеров и секретов в пайплайнах.'],
        ['Матвеева Анна Владимировна', 29, 'Женский', 5, 'Высшее', 'Data Analyst / Python', 162000, 'Новосибирск', 'Python, SQL, Power BI, Статистика, PostgreSQL', 'Активен', '+7 (913) 701-95-27', 'a.matveeva@tb-mail.ru', '@amatveeva_da', 'Разрабатывала модели оттока клиентов и дашборды для руководства.'],
        ['Комаров Илья Денисович', 32, 'Мужской', 7, 'Высшее', 'Backend-инженер (.NET / Node)', 205000, 'Москва', 'C#, .NET, Node.js, PostgreSQL, Docker, REST API', 'Активен', '+7 (925) 488-12-63', 'i.komarov@tb-mail.ru', '@ikomarov_be', 'Равно уверенно пишет сервисы на .NET и Node.js, опыт наставничества.'],
        ['Тимофеева Мария Львовна', 25, 'Женский', 3, 'Высшее', 'Продуктовый дизайнер', 142000, 'Санкт-Петербург', 'Figma, Дизайн-системы, UX-исследования, HTML, CSS', 'Активен', '+7 (921) 311-47-89', 'm.timofeeva@tb-mail.ru', '@mtimofeeva_des', 'Работала над B2B-кабинетами, умеет верстать интерактивные прототипы.'],
        ['Белов Антон Геннадьевич', 47, 'Мужской', 20, 'Высшее', 'Ведущий специалист по ИБ', 230000, 'Москва', 'Аудит ИБ, SIEM, Сети, Linux, Документирование', 'Активен', '+7 (916) 920-64-11', 'a.belov@tb-mail.ru', '@abelov_infosec', 'Построение SOC, аттестация ИСПДн и обучение сотрудников ИБ.'],
        ['Орлова Вероника Станиславовна', 23, 'Женский', 2, 'Среднее специальное', 'Тестировщик ПО', 108000, 'Казань', 'Playwright, API Testing, SQL, Git, TypeScript', 'Активен', '+7 (917) 605-83-42', 'v.orlova@tb-mail.ru', '@vorlova_test', 'Внимательна к граничным случаям и валидации пользовательского ввода.'],
        ['Гусев Роман Александрович', 35, 'Мужской', 10, 'Высшее', 'Системный инженер Linux', 198000, 'Новосибирск', 'Linux, PostgreSQL, Docker, Kubernetes, Бэкапы, Сети', 'Активен', '+7 (913) 224-59-71', 'r.gusev@tb-mail.ru', '@rgusev_sys', 'Эксплуатация распределённых серверных ферм и автоматизация Ansible.']
      ];
      const candIds = [];
      for (const cand of candidates) {
        const res = await tx.query(
          `INSERT INTO candidates (
            full_name, age, gender, experience_years, education_level, specialization,
            expected_salary, city, skills, status, phone, email, telegram, notes
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          cand
        );
        candIds.push(res.rows[0].id);
      }

      const selections = [
        [vacIds[0], candIds[0], 96, 'Интервью', 'Полное совпадение по стеку Node.js + PostgreSQL и опыту оптимизации'],
        [vacIds[0], candIds[10], 89, 'Отобран', 'Сильный fullstack-профиль, подходит по зарплатной вилке'],
        [vacIds[1], candIds[1], 95, 'Тестовое', 'Отличное портфолио на React/TypeScript, город Санкт-Петербург'],
        [vacIds[2], candIds[2], 97, 'Интервью', 'Опыт Kubernetes и PostgreSQL, назначено техническое интервью'],
        [vacIds[3], candIds[3], 94, 'Отобран', 'Уверенный SQL/Python/BI, релевантный опыт'],
        [vacIds[4], candIds[4], 98, 'Интервью', 'Сильный специалист ИБ в Екатеринбурге, профильный опыт 12 лет'],
        [vacIds[5], candIds[5], 95, 'Отобран', 'Совпадение всех ключевых навыков Playwright/TypeScript/SQL'],
        [vacIds[6], candIds[6], 93, 'Интервью', 'Опыт BPMN/UML и системного анализа корпоративных систем']
      ];
      for (const sel of selections) {
        await tx.query(
          'INSERT INTO selections (vacancy_id, candidate_id, match_score, stage, comment) VALUES ($1,$2,$3,$4,$5)',
          sel
        );
      }

      const initialLogs = [
        ['INIT', 'SUCCESS', 'DatabaseInitializer', 'Инициализация структуры БД TalentBridge и начальное заполнение транзакцией COMMIT завершены.', JSON.stringify({ departments: 6, vacancies: 10, candidates: 24, selections: 8 })],
        ['VALIDATION', 'INFO', 'DefensiveValidator', 'Включён модуль защитного программирования (ПЗ 4-5): проверка диапазонов, типов, форматов и инвариантов БД.', JSON.stringify({ rulesActive: 14, mode: 'strict' })],
        ['OPTIMIZATION', 'INFO', 'CandidateSearchIndex', 'Построены вспомогательные структуры данных для ПЗ 6-7: инвертированный индекс навыков и отсортированный индекс возрастов.', JSON.stringify({ indexType: 'HashMap+SortedAgeArray', sortAlgorithm: 'TimSort O(k log k)' })]
      ];
      for (const log of initialLogs) {
        await tx.query(
          'INSERT INTO audit_logs (category, severity, module_name, message, variables_json) VALUES ($1,$2,$3,$4,$5)',
          log
        );
      }
    });
  }
}

module.exports = {
  db: new UnifiedDatabase(),
  hashPassword,
  verifyPassword
};
