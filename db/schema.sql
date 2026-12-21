-- База данных №1: TalentBridge (Сатьянов К.Д., гр. 481)
-- Предметная область: Подбор кандидатов на вакантные должности (ПР 1-3, ПЗ 4-5, ПЗ 6-7)

CREATE SCHEMA IF NOT EXISTS talentbridge_satyanov;
SET search_path TO talentbridge_satyanov, public;

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(60) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('admin', 'recruiter', 'viewer')),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  head_name VARCHAR(120) NOT NULL,
  location VARCHAR(100) NOT NULL,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS vacancies (
  id SERIAL PRIMARY KEY,
  title VARCHAR(150) NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  min_age INTEGER NOT NULL DEFAULT 18 CHECK (min_age >= 16 AND min_age <= 75),
  max_age INTEGER NOT NULL DEFAULT 60 CHECK (max_age >= min_age AND max_age <= 80),
  preferred_gender VARCHAR(20) NOT NULL DEFAULT 'Любой' CHECK (preferred_gender IN ('Любой', 'Мужской', 'Женский')),
  min_experience INTEGER NOT NULL DEFAULT 0 CHECK (min_experience >= 0 AND min_experience <= 50),
  education_level VARCHAR(60) NOT NULL DEFAULT 'Любое',
  salary_from INTEGER NOT NULL DEFAULT 60000 CHECK (salary_from >= 0),
  salary_to INTEGER NOT NULL DEFAULT 150000 CHECK (salary_to >= salary_from),
  city VARCHAR(80) NOT NULL DEFAULT 'Москва',
  required_skills TEXT NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'Открыта' CHECK (status IN ('Открыта', 'В работе', 'Приостановлена', 'Закрыта')),
  description TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  age INTEGER NOT NULL CHECK (age >= 16 AND age <= 80),
  gender VARCHAR(20) NOT NULL CHECK (gender IN ('Мужской', 'Женский')),
  experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years >= 0 AND experience_years <= 60),
  education_level VARCHAR(60) NOT NULL,
  specialization VARCHAR(120) NOT NULL,
  expected_salary INTEGER NOT NULL CHECK (expected_salary >= 0),
  city VARCHAR(80) NOT NULL,
  skills TEXT NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'Активен' CHECK (status IN ('Активен', 'На собеседовании', 'Оффер', 'Трудоустроен', 'В резерве')),
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  telegram VARCHAR(60) DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS selections (
  id SERIAL PRIMARY KEY,
  vacancy_id INTEGER NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  match_score INTEGER NOT NULL DEFAULT 0 CHECK (match_score >= 0 AND match_score <= 100),
  stage VARCHAR(40) NOT NULL DEFAULT 'Отобран' CHECK (stage IN ('Отобран', 'Интервью', 'Тестовое', 'Оффер', 'Принят', 'Отклонён')),
  comment TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (vacancy_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  category VARCHAR(40) NOT NULL,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('INFO', 'WARN', 'ERROR', 'SUCCESS')),
  module_name VARCHAR(80) NOT NULL,
  message TEXT NOT NULL,
  variables_json TEXT DEFAULT '{}',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vacancies_dept ON vacancies(department_id);
CREATE INDEX IF NOT EXISTS idx_vacancies_status ON vacancies(status);
CREATE INDEX IF NOT EXISTS idx_candidates_age ON candidates(age);
CREATE INDEX IF NOT EXISTS idx_candidates_city_gender ON candidates(city, gender);
CREATE INDEX IF NOT EXISTS idx_candidates_salary ON candidates(expected_salary);
CREATE INDEX IF NOT EXISTS idx_selections_vacancy ON selections(vacancy_id);
CREATE INDEX IF NOT EXISTS idx_selections_candidate ON selections(candidate_id);
