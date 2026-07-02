const Database = require("better-sqlite3");
const path = require("path");

let db;

function initDB() {
  db = new Database(path.join(__dirname, "admin.db"));
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY,
      full_name TEXT NOT NULL,
      birth_date TEXT,
      class_name TEXT,
      school TEXT,
      school_year TEXT
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      request_body TEXT,
      response_body TEXT,
      status TEXT DEFAULT 'PROCESSING',
      endpoint TEXT,
      error_message TEXT DEFAULT '',
      processing_time REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_user_id ON jobs(user_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
  `);
  return db;
}

function getDB() {
  return db;
}

module.exports = { initDB, getDB };
