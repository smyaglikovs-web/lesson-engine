import {ensureLessonBookingTables} from '../api/lessonBooking.js';
import {ensureTelegramBridgeTables} from '../api/telegramBridge.js';
import {ensureTelegramVocabTables} from '../api/telegramVocab.js';
let tablesInitialized = false;

export async function ensureTables(env) {
  if (!env || !env.DB || tablesInitialized) return;

  try {
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL CHECK(role IN ('teacher', 'student', 'admin')),
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at INTEGER DEFAULT (unixepoch())
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS lessons (
        id TEXT PRIMARY KEY,
        title TEXT,
        level TEXT,
        topic TEXT,
        description TEXT,
        data TEXT,
        folder_name TEXT DEFAULT '',
        author_id TEXT DEFAULT 'teacher',
        teacher_id TEXT DEFAULT 'master_owner',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS book_lessons (
        id TEXT PRIMARY KEY, book TEXT NOT NULL, level TEXT NOT NULL,
        unit INTEGER NOT NULL, section TEXT NOT NULL, pos INTEGER NOT NULL,
        title TEXT NOT NULL, data TEXT NOT NULL
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        name TEXT UNIQUE,
        author_id TEXT DEFAULT 'teacher',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS room_states (
        room_id TEXT PRIMARY KEY,
        lesson_id TEXT,
        page_idx INTEGER DEFAULT 0,
        state_data TEXT,
        updated_at INTEGER DEFAULT (unixepoch())
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS room_shared_answers (
        room_id TEXT NOT NULL,
        block_id TEXT NOT NULL,
        answer_json TEXT NOT NULL,
        updated_at INTEGER DEFAULT (unixepoch()),
        PRIMARY KEY (room_id, block_id)
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS homework_submissions (
        id TEXT PRIMARY KEY,
        lesson_id TEXT,
        student_id TEXT DEFAULT '',
        student_name TEXT,
        score INTEGER,
        total_questions INTEGER,
        answers TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS dictionary (
        id TEXT PRIMARY KEY,
        student_id TEXT NOT NULL,
        word TEXT NOT NULL,
        translation TEXT,
        example TEXT,
        next_review_date INTEGER,
        created_at INTEGER DEFAULT (unixepoch())
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS audio_clips (
        id TEXT NOT NULL,
        chunk_idx INTEGER NOT NULL,
        mime_type TEXT NOT NULL,
        data_b64 TEXT NOT NULL,
        created_at INTEGER DEFAULT (unixepoch()),
        PRIMARY KEY (id, chunk_idx)
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS long_audio_uploads (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        total_bytes INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        header_b64 TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','complete')),
        expires_at INTEGER NOT NULL
      );
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS room_participants (
        room_id TEXT NOT NULL,
        student_id TEXT NOT NULL,
        student_name TEXT DEFAULT 'Student',
        last_seen INTEGER DEFAULT 0,
        answers_json TEXT DEFAULT '{}',
        PRIMARY KEY (room_id, student_id)
      );
    `).run();

    // Passwordless learner cards and explicit assignments are additive. Do not
    // rewrite legacy users, guest work, dictionaries or lesson/book records.
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS managed_students (
        id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, name TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        archived_at INTEGER, activated_at INTEGER,
        session_version INTEGER NOT NULL DEFAULT 0,
        invite_hash TEXT, invite_expires_at INTEGER
      )
    `).run();
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS student_assignments (
        id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, student_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL, title TEXT NOT NULL, level TEXT,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        submission_id TEXT, submitted_at INTEGER
      )
    `).run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_managed_students_owner ON managed_students(teacher_id,archived_at)').run();
    await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_managed_students_invite ON managed_students(invite_hash)').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_student_assignments_student ON student_assignments(student_id,created_at)').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_student_assignments_lesson ON student_assignments(lesson_id)').run();
    // Prevent an assignment/submission from being orphaned by the existing
    // lesson deletion transaction, including concurrent assignment creation
    // or a rollback to a Worker whose delete function has no precheck.
    await env.DB.prepare(`
      CREATE TRIGGER IF NOT EXISTS protect_managed_assignment_lesson
      BEFORE DELETE ON lessons
      WHEN EXISTS (SELECT 1 FROM student_assignments WHERE lesson_id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'managed_assignment_retention'); END
    `).run();

    await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_student_assignment_pending ON student_assignments(student_id,lesson_id) WHERE submission_id IS NULL').run();

    const migrations = [
      `ALTER TABLE lessons ADD COLUMN book_ref TEXT`,
      `ALTER TABLE lessons ADD COLUMN folder_name TEXT DEFAULT ''`,
      `ALTER TABLE lessons ADD COLUMN author_id TEXT DEFAULT 'teacher'`,
      `ALTER TABLE lessons ADD COLUMN teacher_id TEXT DEFAULT 'master_owner'`,
      `ALTER TABLE room_states ADD COLUMN lesson_id TEXT`,
      `ALTER TABLE room_states ADD COLUMN state_data TEXT`,
      `ALTER TABLE homework_submissions ADD COLUMN student_id TEXT DEFAULT ''`
    ];
    for (const sql of migrations) {
      try { await env.DB.prepare(sql).run(); } catch {}
    }

    const indexes = [
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_book_copy ON lessons(teacher_id,book_ref)`,
      `CREATE INDEX IF NOT EXISTS idx_long_audio_owner_state ON long_audio_uploads(owner_id,state,expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_lessons_level ON lessons(level)`,
      `CREATE INDEX IF NOT EXISTS idx_lessons_folder ON lessons(folder_name)`,
      `CREATE INDEX IF NOT EXISTS idx_lessons_teacher ON lessons(teacher_id)`,
      `CREATE INDEX IF NOT EXISTS idx_submissions_lesson ON homework_submissions(lesson_id)`,
      `CREATE INDEX IF NOT EXISTS idx_submissions_student ON homework_submissions(student_name)`,
      `CREATE INDEX IF NOT EXISTS idx_submissions_student_id ON homework_submissions(student_id)`,
      `CREATE INDEX IF NOT EXISTS idx_dictionary_student ON dictionary(student_id)`
    ];
    for (const sql of indexes) {
      try { await env.DB.prepare(sql).run(); } catch {}
    }

    await ensureTelegramBridgeTables(env);
    await ensureTelegramVocabTables(env);
    await ensureLessonBookingTables(env);

    tablesInitialized = true;
  } catch (e) {
    console.error('DB Schema Init Error:', e);
  }
}
