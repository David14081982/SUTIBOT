// models/database.js
require('dotenv').config();
const initSqlJs = require('sql.js');
const fs        = require('fs');
const bcrypt    = require('bcryptjs');

const DB_PATH = process.env.DB_PATH || './data/database.db';
const dir = DB_PATH.replace(/[^/\\]+$/, '');
if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

let _raw = null;
let _db  = null;

function persist() {
  if (!_raw) return;
  const data = _raw.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function makeWrapper(raw) {
  _raw = raw;
  return {
    _raw: raw,
    exec(sql) { raw.run(sql); persist(); },
    pragma(s)  { try { raw.run(`PRAGMA ${s}`); } catch(e) {} },
    prepare(sql) {
      return {
        run(...p) {
          const params = p.map(v => v === undefined ? null : v);
          raw.run(sql, params);
          persist();
          const r = raw.exec('SELECT last_insert_rowid() as id');
          return { lastInsertRowid: r[0]?.values[0]?.[0] || 0 };
        },
        get(...p) {
          const params = p.map(v => v === undefined ? null : v);
          const st = raw.prepare(sql); st.bind(params);
          let result;
          if (st.step()) {
            const cols = st.getColumnNames(), vals = st.get();
            result = {}; cols.forEach((c,i) => result[c] = vals[i]);
          }
          st.free(); return result;
        },
        all(...p) {
          const params = p.map(v => v === undefined ? null : v);
          const rows = [], st = raw.prepare(sql); st.bind(params);
          while (st.step()) {
            const cols = st.getColumnNames(), vals = st.get();
            const o = {}; cols.forEach((c,i) => o[c] = vals[i]); rows.push(o);
          }
          st.free(); return rows;
        },
      };
    },
    transaction(fn) {
      return (...args) => {
        raw.run('BEGIN');
        try { fn(...args); raw.run('COMMIT'); persist(); }
        catch(e) { raw.run('ROLLBACK'); throw e; }
      };
    },
  };
}

async function initializeDatabase() {
  const SQL = await initSqlJs();
  const raw = fs.existsSync(DB_PATH)
    ? new SQL.Database(fs.readFileSync(DB_PATH))
    : new SQL.Database();
  _db = makeWrapper(raw);

  _db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT UNIQUE NOT NULL,
      description TEXT,
      color      TEXT NOT NULL DEFAULT '#3b82f6',
      active     INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT UNIQUE NOT NULL,
      password      TEXT NOT NULL,
      name          TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'agente',
      department_id INTEGER REFERENCES departments(id),
      active        INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      last_login    TEXT
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      phone      TEXT UNIQUE NOT NULL,
      name       TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id      INTEGER NOT NULL,
      status          TEXT NOT NULL DEFAULT 'bot',
      assigned_to     INTEGER,
      department_id   INTEGER,
      summary         TEXT,
      disconform      INTEGER NOT NULL DEFAULT 0,
      bot_messages    INTEGER NOT NULL DEFAULT 0,
      agent_messages  INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at     TEXT
    );

    CREATE TABLE IF NOT EXISTS messages (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      sender_type     TEXT NOT NULL,
      sender_id       INTEGER,
      content         TEXT NOT NULL,
      timestamp       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS faq (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      topic         TEXT NOT NULL,
      question      TEXT NOT NULL,
      answer        TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id),
      media_url     TEXT,
      media_type    TEXT,
      media_caption TEXT,
      source        TEXT NOT NULL DEFAULT 'dashboard',
      active        INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_metrics (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      date                TEXT UNIQUE NOT NULL,
      total_conversations INTEGER NOT NULL DEFAULT 0,
      bot_resolved        INTEGER NOT NULL DEFAULT 0,
      agent_escalated     INTEGER NOT NULL DEFAULT 0,
      avg_response_ms     INTEGER NOT NULL DEFAULT 0,
      birthday_sent       INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS birthday_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
      city TEXT, position TEXT, birthday TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS birthday_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL DEFAULT 'Plantilla principal',
      message TEXT NOT NULL, media_url TEXT, media_type TEXT, media_caption TEXT,
      send_hour INTEGER NOT NULL DEFAULT 9, send_minute INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS birthday_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, contact_id INTEGER NOT NULL, template_id INTEGER,
      sent_at TEXT NOT NULL DEFAULT (datetime('now')), status TEXT NOT NULL DEFAULT 'sent',
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS pay_stub_requests (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      stubs_received  INTEGER NOT NULL DEFAULT 0,
      status          TEXT NOT NULL DEFAULT 'pending',
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Departamentos por defecto si no existen
  const deptCount = _db.prepare('SELECT COUNT(*) as c FROM departments').get();
  if (!deptCount || deptCount.c === 0) {
    const depts = [
      ['Ventas',      'Consultas de ventas y cotizaciones',   '#22c55e'],
      ['Soporte',     'Soporte técnico y problemas',          '#3b82f6'],
      ['Facturación', 'Pagos, facturas y cobros',             '#f59e0b'],
      ['Envíos',      'Rastreo y estado de envíos',           '#a855f7'],
    ];
    for (const [name, description, color] of depts) {
      _db.prepare('INSERT INTO departments (name, description, color) VALUES (?, ?, ?)').run(name, description, color);
    }
    console.log('✅ Departamentos por defecto creados');
  }

  // Admin por defecto
  const admin = _db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!admin) {
    const email    = process.env.ADMIN_EMAIL    || 'admin@empresa.com';
    const password = process.env.ADMIN_PASSWORD || 'Admin1234!';
    const hash     = bcrypt.hashSync(password, 10);
    _db.prepare(`INSERT INTO users (email,password,name,role) VALUES (?,?,'Administrador','admin')`).run(email, hash);
    console.log(`✅ Admin creado: ${email} (contraseña configurada en .env)`);
  } else {
    console.log('✅ Admin ya existe');
  }

  // Migraciones de columnas existentes
  try { _db.exec(`ALTER TABLE contacts ADD COLUMN jid TEXT`); } catch(e) {}
  try { _db.exec(`ALTER TABLE contacts ADD COLUMN lid TEXT`); } catch(e) {}
  try { _db.exec(`ALTER TABLE users ADD COLUMN department_id INTEGER`); } catch(e) {}
  try { _db.exec(`ALTER TABLE conversations ADD COLUMN department_id INTEGER`); } catch(e) {}
  try { _db.exec(`ALTER TABLE faq ADD COLUMN department_id INTEGER`); } catch(e) {}
  try { _db.exec(`ALTER TABLE faq ADD COLUMN media_url TEXT`);     } catch(e) {}
  try { _db.exec(`ALTER TABLE faq ADD COLUMN media_type TEXT`);    } catch(e) {}
  try { _db.exec(`ALTER TABLE faq ADD COLUMN media_caption TEXT`); } catch(e) {}
  try { _db.exec(`ALTER TABLE birthday_contacts ADD COLUMN city TEXT`);     } catch(e) {}
  try { _db.exec(`CREATE TABLE IF NOT EXISTS system_config (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`); } catch(e) {}
  try { _db.exec(`ALTER TABLE birthday_contacts ADD COLUMN position TEXT`); } catch(e) {}
  try { _db.exec(`ALTER TABLE users ADD COLUMN see_all_conversations INTEGER NOT NULL DEFAULT 0`); } catch(e) {}
  try { _db.exec(`ALTER TABLE messages ADD COLUMN media_url  TEXT`); } catch(e) {}
  try { _db.exec(`ALTER TABLE messages ADD COLUMN media_type TEXT`); } catch(e) {}

  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS pay_stub_requests (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        stubs_received  INTEGER NOT NULL DEFAULT 0,
        status          TEXT NOT NULL DEFAULT 'pending',
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        created_at      TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  } catch(e) {}

  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS conversation_state (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL UNIQUE,
        flow            TEXT NOT NULL,
        step            TEXT NOT NULL,
        data            TEXT NOT NULL DEFAULT '{}',
        updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  } catch(e) {}

  try {
    _db.exec(`CREATE TABLE IF NOT EXISTS loan_config (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    const existing = _db.prepare("SELECT id FROM loan_config LIMIT 1").get();
    if (!existing) _db.prepare("INSERT INTO loan_config (content) VALUES (?)").run("");
  } catch(e) {}

  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS agent_screen_permissions (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL,
        screen_key TEXT    NOT NULL,
        allowed    INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
        UNIQUE(user_id, screen_key)
      )
    `);
  } catch(e) {}

  // ─── NUEVAS TABLAS RAG ────────────────────────────────────────────────────
  // Estas migraciones son seguras: usan CREATE TABLE IF NOT EXISTS,
  // no tocan ninguna tabla existente, y se agregan dentro de try/catch.

  // programs: catálogo dinámico de programas (nombres 100% desde la DB)
  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS programs (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        name          TEXT NOT NULL,
        description   TEXT,
        status        TEXT NOT NULL DEFAULT 'active',
        custom_prompt TEXT,
        created_at    TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  } catch(e) {}

  // documents: uno o más documentos por programa (PDF, TXT, DOCX)
  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        program_id  INTEGER NOT NULL,
        title       TEXT NOT NULL,
        file_url    TEXT,
        full_text   TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  } catch(e) {}

  // document_chunks: fragmentos del documento con embedding vectorial
  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS document_chunks (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id INTEGER NOT NULL,
        program_id  INTEGER NOT NULL,
        content     TEXT NOT NULL,
        embedding   TEXT,
        chunk_order INTEGER NOT NULL DEFAULT 0
      )
    `);
  } catch(e) {}

  // Carpeta física para documentos subidos
  try {
    const docsDir = './data/documents';
    if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
  } catch(e) {}

  // Migración: agregar custom_prompt si no existe (para DBs existentes)
  try {
    _db.exec(`ALTER TABLE programs ADD COLUMN custom_prompt TEXT`);
    console.log('✅ Migración: custom_prompt agregado a programs');
  } catch(e) {} // Si ya existe, ignorar el error

  // ─── TABLA: loan_notification_log ────────────────────────────────────────
  try {
    _db.exec(`
      CREATE TABLE IF NOT EXISTS loan_notification_log (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        loan_id       TEXT    NOT NULL,
        nombre        TEXT    NOT NULL,
        telefono      TEXT    NOT NULL,
        status        TEXT    NOT NULL DEFAULT 'sent',
        error_message TEXT,
        sent_at       TEXT    NOT NULL DEFAULT (datetime('now'))
      )
    `);
    console.log('✅ Tabla loan_notification_log lista');
  } catch(e) {}

  console.log('✅ Tablas RAG listas (programs, documents, document_chunks)');
  // ─── FIN TABLAS RAG ───────────────────────────────────────────────────────

  persist();

  // Configuración del sistema por defecto
  const configKeys = [
    ['platform_name',    'SUTIBOT WHATSAPP'],
    ['platform_logo',    ''],
    ['bot_name',         'Centro de Ayuda'],
    ['transfer_message', 'Para darte una mejor solución, te voy a conectar con un asesor especializado.'],
  ];
  for (const [key, value] of configKeys) {
    const exists = _db.prepare('SELECT id FROM system_config WHERE key=?').get(key);
    if (!exists) _db.prepare('INSERT INTO system_config (key,value) VALUES (?,?)').run(key, value);
  }
  console.log('✅ Configuración del sistema inicializada');

  const tplExists = _db.prepare('SELECT id FROM birthday_templates LIMIT 1').get();
  if (!tplExists) {
    _db.prepare(`INSERT INTO birthday_templates (name, message, send_hour, send_minute) VALUES (?, ?, 9, 0)`).run(
      'Plantilla principal',
      '🎉 *¡Feliz cumpleaños {nombre}!*\n\nEn tu día especial queremos desearte lo mejor. Que este nuevo año de vida esté lleno de éxitos, salud y alegría.\n\n¡Muchas felicidades! 🎂✨'
    );
    console.log('✅ Plantilla de cumpleaños creada');
  }

  const configDefaults = [
    ['platform_name',     'WA Agent'],
    ['platform_icon',     ''],
    ['bot_name',          'Centro de Ayuda'],
    ['browser_title',     'SUTIBOT WHATSAPP'],
    ['transfer_message',  'Para darte una mejor solución, te voy a conectar con un asesor especializado.'],
  ];
  for (const [key, value] of configDefaults) {
    const exists = _db.prepare('SELECT id FROM system_config WHERE key=?').get(key);
    if (!exists) _db.prepare('INSERT INTO system_config (key,value) VALUES (?,?)').run(key, value);
  }
  console.log('✅ Configuración del sistema inicializada');

  // Plantilla de notificación de préstamos por defecto
  try {
    const tplKey = 'loan_notification_template';
    const tplExists = _db.prepare('SELECT id FROM system_config WHERE key=?').get(tplKey);
    if (!tplExists) {
      const defaultTpl =
        'Hola {NOMBRE},\n' +
        'Te informamos que tu solicitud de {Fondo} con *ID {ID}* ha sido autorizada y procesada correctamente.\n' +
        '_(Puede tardar unas horas en verse reflejado)._\n\n' +
        '*Monto autorizado*: {monto}\n' +
        '*Total a pagar*: {total}\n' +
        '*Plazo*: {pagos}\n\n' +
        '*Amortización de pagos*:\n' +
        '{tabla}';
      _db.prepare('INSERT INTO system_config (key,value) VALUES (?,?)').run(tplKey, defaultTpl);
      console.log('✅ Plantilla de notificación de préstamos creada');
    }
  } catch(e) {}

  console.log('✅ Base de datos inicializada');
  return _db;
}

const db = new Proxy({}, {
  get(_, prop) {
    if (!_db) throw new Error(`[DB] No inicializada. Propiedad: ${prop}`);
    return _db[prop];
  }
});

module.exports = { db, initializeDatabase };
