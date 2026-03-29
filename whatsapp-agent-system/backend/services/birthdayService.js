// services/birthdayService.js
const cron   = require('node-cron');
const { db } = require('../models/database');
const { getBirthdaysFromSheets } = require('./sheetsService');

let currentCronJob = null;

// ─── PARSER DE FECHAS ROBUSTO ─────────────────────────────────────────────────
// Acepta: DD/MM/YYYY, DD/MM/YY, YYYY-MM-DD, MM/DD/YYYY, DD-MM-YYYY
// Retorna: { day, month } o null si no se puede parsear

function parseBirthday(dateStr) {
  if (!dateStr) return null;
  const b = String(dateStr).trim();

  // Formato YYYY-MM-DD (ej: 1990-03-15)
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(b)) {
    const parts = b.split('-');
    return { day: parseInt(parts[2]), month: parseInt(parts[1]) };
  }

  // Formato DD/MM/YYYY o DD/MM/YY (el más común en México)
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(b)) {
    const parts = b.split('/');
    const day   = parseInt(parts[0]);
    const month = parseInt(parts[1]);
    // Validar que día <= 31 y mes <= 12 para confirmar es DD/MM
    if (day <= 31 && month <= 12) {
      return { day, month };
    }
    // Si no, intentar como MM/DD/YYYY
    return { day: parseInt(parts[1]), month: parseInt(parts[0]) };
  }

  // Formato DD-MM-YYYY
  if (/^\d{1,2}-\d{1,2}-\d{2,4}$/.test(b)) {
    const parts = b.split('-');
    return { day: parseInt(parts[0]), month: parseInt(parts[1]) };
  }

  // Formato DD/MM (sin año)
  if (/^\d{1,2}\/\d{1,2}$/.test(b)) {
    const parts = b.split('/');
    return { day: parseInt(parts[0]), month: parseInt(parts[1]) };
  }

  return null;
}

function nowHermosillo() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Hermosillo' }));
}

function isBirthdayToday(dateStr) {
  const today   = nowHermosillo();
  const parsed  = parseBirthday(dateStr);
  if (!parsed) return false;
  return parsed.day === today.getDate() && parsed.month === (today.getMonth() + 1);
}

function isBirthdayThisMonth(dateStr) {
  const today  = nowHermosillo();
  const parsed = parseBirthday(dateStr);
  if (!parsed) return false;
  return parsed.month === (today.getMonth() + 1);
}

// ─── CONTACTOS ────────────────────────────────────────────────────────────────

function getAllContacts() {
  return db.prepare(`
    SELECT * FROM birthday_contacts WHERE active = 1 ORDER BY name ASC
  `).all();
}

function getContactById(id) {
  return db.prepare('SELECT * FROM birthday_contacts WHERE id = ?').get(id);
}

function normalizePhone(phone) {
  // Guardar exactamente como viene, solo quitar caracteres no numéricos
  // El usuario decide el formato (10, 12 o 13 dígitos)
  return String(phone).replace(/[^0-9]/g, '');
}

function upsertContactFromSheets({ name, phone, city, position, birthday }) {
  const clean = normalizePhone(phone);
  const existing = db.prepare('SELECT * FROM birthday_contacts WHERE phone = ?').get(clean);
  if (existing) {
    // FIX: incluir active=1 para reactivar contactos que fueron desactivados
    db.prepare(`
      UPDATE birthday_contacts 
      SET name=?, city=?, position=?, birthday=?, active=1, updated_at=datetime('now')
      WHERE phone=?
    `).run(name, city||null, position||null, birthday, clean);
    return db.prepare('SELECT * FROM birthday_contacts WHERE phone=?').get(clean);
  }
  db.prepare(`
    INSERT INTO birthday_contacts (name, phone, city, position, birthday, active)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(name, clean, city||null, position||null, birthday);
  return db.prepare('SELECT * FROM birthday_contacts WHERE phone=?').get(clean);
}

// ─── PLANTILLA ────────────────────────────────────────────────────────────────

function getTemplate() {
  return db.prepare('SELECT * FROM birthday_templates WHERE active=1 ORDER BY id DESC LIMIT 1').get();
}

function updateTemplate({ name, message, send_hour, send_minute, media_url, media_type, media_caption }) {
  const current = getTemplate();
  if (current) {
    db.prepare(`
      UPDATE birthday_templates SET
        name=?, message=?, send_hour=?, send_minute=?,
        media_url=?, media_type=?, media_caption=?,
        updated_at=datetime('now')
      WHERE id=?
    `).run(
      name          ?? current.name,
      message       ?? current.message,
      send_hour     !== undefined ? parseInt(send_hour)   : current.send_hour,
      send_minute   !== undefined ? parseInt(send_minute) : current.send_minute,
      media_url     !== undefined ? (media_url || null)     : current.media_url,
      media_type    !== undefined ? (media_type || null)    : current.media_type,
      media_caption !== undefined ? (media_caption || null) : current.media_caption,
      current.id
    );
    return getTemplate();
  }
  return null;
}

// ─── ENVÍO ────────────────────────────────────────────────────────────────────

function buildMessage(template, contact) {
  return template.message
    .replace(/\{nombre\}/gi,  contact.name     || '')
    .replace(/\{cargo\}/gi,   contact.position || '')
    .replace(/\{ciudad\}/gi,  contact.city     || '');
}

async function sendBirthdayMessages(testMode = false) {
  const wa = require('./whatsappClient');

  console.log(`🎂 ${testMode ? '[PRUEBA] ' : ''}Verificando cumpleaños del día...`);

  const template = getTemplate();
  if (!template) {
    console.log('⚠️ No hay plantilla configurada');
    return { sent: 0, errors: 0 };
  }

  console.log(`📋 Plantilla: "${template.message.substring(0, 50)}..."`);

  // Obtener contactos
  let contacts;
  if (testMode) {
    contacts = db.prepare('SELECT * FROM birthday_contacts WHERE active=1 ORDER BY id LIMIT 1').all();
    console.log(`🧪 Modo prueba: ${contacts.length} contacto(s) encontrado(s)`);
  } else {
    const allContacts = db.prepare('SELECT * FROM birthday_contacts WHERE active=1').all();
    contacts = allContacts.filter(c => isBirthdayToday(c.birthday));
    console.log(`📅 Cumpleaños hoy: ${contacts.length} contacto(s)`);
  }

  if (!contacts.length) {
    console.log(testMode ? '⚠️ No hay contactos para prueba' : '📅 Sin cumpleaños hoy');
    return { sent: 0, errors: 0 };
  }

  let sent = 0, errors = 0;

  for (const contact of contacts) {
    try {
      const message = buildMessage(template, contact);
      console.log(`📤 Enviando a ${contact.name} (${contact.phone})...`);
      console.log(`💬 Mensaje: "${message.substring(0, 60)}..."`);

      // Enviar usando sendMessage de whatsappClient
      const ok = await wa.sendMessage(contact.phone, message);

      if (!ok) throw new Error('sendMessage retornó false - WhatsApp puede estar desconectado');

      // Enviar media si existe
      if (template.media_url && template.media_type) {
        const pathLib = require('path');
        const fs      = require('fs');
        const filePath = pathLib.join('/app/data/uploads', pathLib.basename(template.media_url));
        if (fs.existsSync(filePath)) {
          // Construir JID correcto igual que sendMessage (agrega prefijo 521 a números de 10 dígitos)
          const clean = String(contact.phone).replace(/[^0-9]/g, '');
          let mediaJid;
          try {
            const c = db.prepare('SELECT jid FROM contacts WHERE phone=?').get(clean);
            mediaJid = c?.jid || null;
          } catch(e) {}
          if (!mediaJid) {
            if (clean.length === 12 && clean.startsWith('52')) mediaJid = `${clean}@s.whatsapp.net`;
            else if (clean.length === 10)                      mediaJid = `521${clean}@s.whatsapp.net`;
            else                                               mediaJid = `${clean}@s.whatsapp.net`;
          }
          await sendBirthdayMedia(mediaJid, filePath, template.media_type, template.media_caption);
        } else {
          console.warn(`⚠️ Archivo de media no encontrado: ${filePath}`);
        }
      }

      // Registrar en log
      db.prepare(`INSERT INTO birthday_log (contact_id, template_id, status) VALUES (?, ?, 'sent')`).run(contact.id, template.id);
      console.log(`✅ Felicitación enviada a ${contact.name} (${contact.phone})`);
      sent++;
    } catch(err) {
      db.prepare(`INSERT INTO birthday_log (contact_id, template_id, status, error_message) VALUES (?, ?, 'error', ?)`).run(contact.id, template?.id || null, err.message);
      console.error(`❌ Error enviando a ${contact.name}: ${err.message}`);
      errors++;
    }
  }

  // Actualizar métricas
  if (!testMode && sent > 0) {
    const today = nowHermosillo();
    const dateStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    db.prepare(`
      INSERT INTO daily_metrics (date, birthday_sent) VALUES (?, ?)
      ON CONFLICT DO UPDATE SET birthday_sent = birthday_sent + excluded.birthday_sent
    `).run(dateStr, sent);
  }

  console.log(`✅ Enviados: ${sent} | Errores: ${errors}`);
  return { sent, errors, total: contacts.length };
}

async function sendBirthdayMedia(jid, filePath, mediaType, caption) {
  const wa   = require('./whatsappClient');
  const fs   = require('fs');
  const path = require('path');
  const sock = wa._getSock?.();
  if (!sock) {
    console.error('❌ No se puede enviar media: WhatsApp no está conectado');
    return false;
  }
  const buf = fs.readFileSync(filePath);
  try {
    if (mediaType === 'image')
      await sock.sendMessage(jid, { image: buf, caption: caption || '' });
    else if (mediaType === 'video')
      await sock.sendMessage(jid, { video: buf, caption: caption || '' });
    else if (mediaType === 'document')
      await sock.sendMessage(jid, { document: buf, mimetype: 'application/pdf', fileName: path.basename(filePath), caption: caption || '' });
    console.log('✅ Media de cumpleaños enviada');
    return true;
  } catch(err) {
    console.error('❌ Error enviando media de cumpleaños:', err.message);
    return false;
  }
}

// ─── LOG ─────────────────────────────────────────────────────────────────────

function getBirthdayLog(limit = 50) {
  return db.prepare(`
    SELECT l.*, c.name as contact_name, c.phone, c.city, c.position
    FROM birthday_log l
    JOIN birthday_contacts c ON c.id = l.contact_id
    ORDER BY l.sent_at DESC
    LIMIT ?
  `).all(limit);
}

function getBirthdaysThisMonth() {
  const allContacts = db.prepare('SELECT * FROM birthday_contacts WHERE active=1').all();
  return allContacts
    .filter(c => isBirthdayThisMonth(c.birthday))
    .map(c => {
      const parsed = parseBirthday(c.birthday);
      return { ...c, day: parsed?.day || 0 };
    })
    .sort((a, b) => a.day - b.day);
}

// ─── CRON ────────────────────────────────────────────────────────────────────

function _runCatchupIfNeeded() {
  const template = getTemplate();
  if (!template) return;

  const hour   = template.send_hour   ?? 9;
  const minute = template.send_minute ?? 0;

  const now = nowHermosillo();
  const sendMinuteOfDay    = hour * 60 + minute;
  const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes();

  if (currentMinuteOfDay < sendMinuteOfDay) return; // todavía no toca

  // Verificar si todos los contactos de HOY ya recibieron su mensaje
  const allContacts = db.prepare('SELECT * FROM birthday_contacts WHERE active=1').all();
  const todayContacts = allContacts.filter(c => isBirthdayToday(c.birthday));

  if (todayContacts.length === 0) {
    console.log('📅 Catch-up: sin cumpleaños hoy, omitiendo');
    return;
  }

  // Revisar individualmente cuáles ya fueron enviados hoy
  const pendientes = todayContacts.filter(c => {
    const ya = db.prepare(`
      SELECT COUNT(*) as count FROM birthday_log
      WHERE contact_id = ?
        AND status = 'sent'
        AND DATE(sent_at) = DATE('now', '-7 hours')
    `).get(c.id);
    return ya.count === 0;
  });

  if (pendientes.length > 0) {
    console.log(`⚡ Catch-up: ${pendientes.length} contacto(s) sin mensaje hoy — sincronizando y enviando...`);
    syncFromSheets()
      .then(() => sendBirthdayMessages(false))
      .catch(err => console.error('❌ Error en catch-up de cumpleaños:', err.message));
  } else {
    console.log(`✅ Catch-up: todos los contactos de hoy (${todayContacts.length}) ya recibieron su mensaje`);
  }
}

function startBirthdayCron() {
  scheduleCron();
  console.log('⏰ Cron de cumpleaños activo');

  // Registrar catch-up para cuando WhatsApp se conecte (no antes)
  const wa = require('./whatsappClient');
  wa.onConnected(_runCatchupIfNeeded);
}

function scheduleCron() {
  // Cancelar cron anterior si existe
  if (currentCronJob) { currentCronJob.stop(); currentCronJob = null; }

  const template = getTemplate();
  const hour   = template?.send_hour   ?? 9;
  const minute = template?.send_minute ?? 0;

  currentCronJob = cron.schedule(`${minute} ${hour} * * *`, async () => {
    console.log('🔄 Sincronizando contactos desde Sheets antes de enviar cumpleaños...');
    await syncFromSheets();
    await sendBirthdayMessages(false);
  }, { timezone: 'America/Hermosillo' });

  console.log(`⏰ Cumpleaños programados para ${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')} (hora Hermosillo)`);
  return { hour, minute };
}

function restartCron() {
  return scheduleCron();
}

// Sync desde Google Sheets
async function syncFromSheets() {
  try {
    const contacts = await getBirthdaysFromSheets();
    if (!contacts || contacts.length === 0) {
      console.log('⚠️ No se recibieron contactos desde Sheets');
      return { synced: 0, removed: 0 };
    }

    // FIX: Primero sincronizar (upsert activa con active=1)
    // luego eliminar los que no están en Sheets
    let synced = 0;
    for (const c of contacts) {
      upsertContactFromSheets(c);
      synced++;
    }

    // Obtener teléfonos normalizados del Sheets
    const sheetsPhones = contacts.map(c => normalizePhone(c.phone));

    // Desactivar contactos que ya no están en Sheets
    const allLocal = db.prepare('SELECT * FROM birthday_contacts WHERE active=1').all();
    let removed = 0;
    for (const local of allLocal) {
      const localNorm = normalizePhone(local.phone);
      if (!sheetsPhones.includes(localNorm)) {
        db.prepare('UPDATE birthday_contacts SET active=0 WHERE id=?').run(local.id);
        removed++;
        console.log(`🗑️ Contacto eliminado: ${local.name} (ya no está en Sheets)`);
      }
    }

    console.log(`✅ ${synced} contactos sincronizados, ${removed} eliminados`);
    return { synced, removed };
  } catch(err) {
    console.error('❌ Error sincronizando cumpleaños:', err.message);
    return { synced: 0, error: err.message };
  }
}

function startFAQSyncCron() {
  const { syncFAQFromSheets } = require('./sheetsService');
  cron.schedule('0 * * * *', async () => {
    console.log('🔄 Sincronizando FAQ...');
    await syncFAQFromSheets();
  });
  console.log('⏰ Cron FAQ activo (cada hora)');
}

module.exports = {
  getAllContacts, getContactById, upsertContactFromSheets,
  getTemplate, updateTemplate,
  sendBirthdayMessages, getBirthdayLog, getBirthdaysThisMonth,
  startBirthdayCron, restartCron, syncFromSheets,
  startFAQSyncCron,
};
