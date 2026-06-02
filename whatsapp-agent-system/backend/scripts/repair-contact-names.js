// scripts/repair-contact-names.js
// ─────────────────────────────────────────────────────────────────────────────
// Limpieza única: revierte los contactos cuyo nombre quedó pisado con el nombre
// de la PROPIA cuenta del bot ("Finanzas Sutisssteson") por el bug de mensajes
// salientes manuales (whatsappClient.js _saveOutboundManualMessage).
//
// Pone name = NULL para esos contactos, de modo que el panel muestre el teléfono
// como identificador (frontend: conv.contact_name || conv.phone). El nombre real
// se restablece solo en el próximo mensaje entrante del usuario.
//
// IMPORTANTE: ejecutar con el backend DETENIDO. La app usa sql.js y persiste el
// DB completo desde memoria en cada mutación, por lo que una edición con la app
// viva sería sobrescrita.
//
// Uso:  node scripts/repair-contact-names.js
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const initSqlJs = require('sql.js');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './data/database.db';
const BOT_NAME = 'Finanzas Sutisssteson';

initSqlJs().then((SQL) => {
  const buf = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buf);

  const before = db.exec(`SELECT COUNT(*) FROM contacts WHERE name = '${BOT_NAME}'`);
  const n = before[0]?.values?.[0]?.[0] || 0;
  console.log(`Contactos con nombre del bot a reparar: ${n}`);

  if (n > 0) {
    db.run(`UPDATE contacts SET name = NULL, updated_at = datetime('now') WHERE name = ?`, [BOT_NAME]);
    fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
    console.log(`✅ Reparados ${n} contacto(s). Ahora muestran su teléfono hasta que el usuario escriba de nuevo.`);
  } else {
    console.log('Nada que reparar.');
  }
  db.close();
}).catch((e) => { console.error('❌ Error:', e.message); process.exit(1); });
