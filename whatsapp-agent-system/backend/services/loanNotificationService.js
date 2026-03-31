// services/loanNotificationService.js
const { db }     = require('../models/database');
const { google } = require('googleapis');

// ─── ÍNDICES DE COLUMNA (0-based) ────────────────────────────────────────────
// A=0 B=1 C=2 D=3 E=4 F=5 G=6 H=7 I=8 J=9 K=10 ... AH=33 AI=34
const C = {
  FECHA_PAGO:         0,   // A
  CUOTA:              1,   // B
  ID_PRESTAMO:        2,   // C
  FOLIO:              3,   // D
  NOMBRE:             4,   // E
  PROCESO:            5,   // F
  FONDO:              6,   // G
  TASA:               7,   // H
  PLAZO:              8,   // I
  CANTIDAD:           9,   // J
  TOTAL_A_PAGAR:      10,  // K
  INICIO_DESCUENTO:   11,  // L
  COL_M:              12,  // M — total intereses/comisiones del préstamo
  COL_N:              13,  // N — valor parcial por fila (ej. interés por cuota)
  COL_O:              14,  // O — acumulado de pagos por fila
  COL_Q:              16,  // Q — contador declarado de pagos
  WHATSAPP:           33,  // AH
  FECHA_AUTORIZACION: 34,  // AI
  ESTATUS:            23,  // X
};

let sheetsClient       = null;
let _historialSheetId  = null;   // sheetId numérico de "HISTORIAL P V2"

async function getHistorialSheetId() {
  if (_historialSheetId !== null) return _historialSheetId;
  const sheets = await getSheetsClient();
  const res    = await sheets.spreadsheets.get({
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID_LOANS,
    fields: 'sheets.properties',
  });
  const sheet = res.data.sheets.find(s => s.properties.title === 'HISTORIAL P V2');
  if (!sheet) throw new Error('No se encontró la hoja "HISTORIAL P V2"');
  _historialSheetId = sheet.properties.sheetId;
  return _historialSheetId;
}

// ─── CACHÉ EN MEMORIA ─────────────────────────────────────────────────────────
let _loansCache     = null;
let _loansCacheTime = 0;
const LOANS_CACHE_TTL = 5 * 60 * 1000; // 5 minutos

function invalidateLoansCache() {
  _loansCache     = null;
  _loansCacheTime = 0;
}

async function getSheetsClient() {
  if (sheetsClient) return sheetsClient;
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key:   (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  sheetsClient = google.sheets({ version: 'v4', auth });
  return sheetsClient;
}

function normalizePhone(phone) {
  let clean = String(phone).replace(/[^0-9]/g, '');
  // 10 dígitos sin código de país: agregar 521
  // Ej: 6623519178 → 5216623519178
  if (clean.length === 10) {
    clean = '521' + clean;
  }
  // 12 dígitos (52 + 10 sin prefijo móvil): agregar el 1
  // Ej: 526623519178 → 5216623519178
  else if (clean.length === 12 && clean.startsWith('52') && !clean.startsWith('521')) {
    clean = '521' + clean.slice(2);
  }
  return clean;
}

// ─── LEER GOOGLE SHEETS ───────────────────────────────────────────────────────

async function getLoanDataFromSheets() {
  // Devolver caché si está vigente
  if (_loansCache && (Date.now() - _loansCacheTime) < LOANS_CACHE_TTL) {
    return _loansCache;
  }

  try {
    const sheets        = await getSheetsClient();
    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID_LOANS;

    const res  = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'HISTORIAL P V2!A2:AI200000',
    });
    const rows = res.data.values || [];

    // Agrupar filas por ID préstamo (columna C = índice 2)
    // groupRowNums guarda el número de fila real en la hoja (base 1, +1 por encabezado)
    const groups = {};
    const groupRowNums = {};
    for (let i = 0; i < rows.length; i++) {
      const row    = rows[i];
      const loanId = String(row[C.ID_PRESTAMO] || '').trim();
      if (!loanId) continue;
      if (!groups[loanId]) { groups[loanId] = []; groupRowNums[loanId] = []; }
      groups[loanId].push(row);
      groupRowNums[loanId].push(i + 2); // fila real en la hoja (1-based + encabezado)
    }

    // Construir objetos de préstamo
    const loans = [];
    for (const [loanId, groupRows] of Object.entries(groups)) {
      const first          = groupRows[0];
      const nombre         = String(first[C.NOMBRE]        || '').trim();
      const folio          = String(first[C.FOLIO]          || '').trim(); // columna D
      const fondo       = String(first[C.FONDO]         || '').trim();
      const plazo       = String(first[C.PLAZO]         || '').trim();
      const cantidad    = String(first[C.CANTIDAD]      || '').trim();
      const totalAPagar = String(first[C.TOTAL_A_PAGAR] || '').trim();
      const rawWhatsapp       = String(first[C.WHATSAPP]           || '').trim();
      const whatsapp          = rawWhatsapp ? normalizePhone(rawWhatsapp) : 'SIN_TELEFONO';
      const fechaAutorizacion = String(first[C.FECHA_AUTORIZACION] || '').trim();
      const inicioDescuento   = String(first[C.INICIO_DESCUENTO]   || '').trim();

      if (!nombre) continue;

      const colM = String(first[C.COL_M] || '').trim();
      const colQ = String(first[C.COL_Q] || '').trim();

      // Totales pre-calculados para validaciones en la vista de lista (sin cargar amortización completa)
      const rowCount = groupRows.length;
      const sumColN  = groupRows.reduce((acc, r) => {
        const n = parseFloat(String(r[C.COL_N] || '').replace(/[^0-9.]/g, ''));
        return acc + (isNaN(n) ? 0 : n);
      }, 0);
      const sumColO  = groupRows.reduce((acc, r) => {
        const n = parseFloat(String(r[C.COL_O] || '').replace(/[^0-9.]/g, ''));
        return acc + (isNaN(n) ? 0 : n);
      }, 0);
      const sumColB  = groupRows.reduce((acc, r) => {
        const n = parseFloat(String(r[C.CUOTA] || '').replace(/[^0-9.]/g, ''));
        return acc + (isNaN(n) ? 0 : n);
      }, 0);

      const rowNums = groupRowNums[loanId];
      const amortizacion = groupRows
        .map((r, idx) => ({
          fecha:      String(r[C.FECHA_PAGO] || '').trim(),
          cuota:      String(r[C.CUOTA]      || '').trim(),
          col_n:      String(r[C.COL_N]      || '').trim(),
          col_o:      String(r[C.COL_O]      || '').trim(),
          _sheet_row: rowNums[idx],
        }))
        .filter(r => r.fecha && r.cuota);

      const estatus = String(first[C.ESTATUS] || '').trim();

      loans.push({ loan_id: loanId, numero_control, nombre, fondo, plazo, cantidad, total_a_pagar: totalAPagar, col_m: colM, col_q: colQ, row_count: rowCount, sum_col_n: sumColN, sum_col_o: sumColO, sum_col_b: sumColB, whatsapp, fecha_autorizacion: fechaAutorizacion, inicio_descuento: inicioDescuento, estatus, amortizacion });
    }

    _loansCache     = loans;
    _loansCacheTime = Date.now();
    return loans;
  } catch (err) {
    console.error('❌ Error leyendo HISTORIAL P V2:', err.message);
    return _loansCache || []; // Si falla, devolver caché anterior si existe
  }
}

// ─── HELPERS DE FECHA ────────────────────────────────────────────────────────

// Devuelve true si la cadena representa la fecha de hoy (zona America/Hermosillo).
// Acepta: DD/MM/YYYY, YYYY-MM-DD, DD/MM/YY
function isToday(dateStr) {
  if (!dateStr) return false;
  // Obtener día/mes/año en zona horaria de México, no en UTC del servidor
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Hermosillo',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()).split('-');
  const todayY = Number(parts[0]);
  const todayM = Number(parts[1]);
  const todayD = Number(parts[2]);

  let d, m, y;

  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    // YYYY-MM-DD
    [y, m, d] = dateStr.split('-').map(Number);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
    // DD/MM/YYYY
    [d, m, y] = dateStr.split('/').map(Number);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{2}$/.test(dateStr)) {
    // DD/MM/YY
    [d, m, y] = dateStr.split('/').map(Number);
    y += y >= 0 && y <= 99 ? 2000 : 0;
  } else {
    return false;
  }

  return d === todayD && m === todayM && y === todayY;
}

// ─── PRÉSTAMOS PENDIENTES ────────────────────────────────────────────────────

async function getPendingLoans() {
  const loans    = await getLoanDataFromSheets();
  const sentRows = db.prepare("SELECT DISTINCT loan_id FROM loan_notification_log WHERE status='sent'").all();
  const sentIds  = new Set(sentRows.map(r => String(r.loan_id)));

  return loans.filter(l =>
    isToday(l.fecha_autorizacion) &&
    !sentIds.has(String(l.loan_id))
  );
}

// ─── PLANTILLA DE MENSAJE ─────────────────────────────────────────────────────

const DEFAULT_LOAN_TEMPLATE =
  'Hola {NOMBRE},\n' +
  'Te informamos que tu solicitud de {Fondo} con *ID {ID}* ha sido autorizada y procesada correctamente.\n' +
  '_(Puede tardar unas horas en verse reflejado)._\n\n' +
  '*Monto autorizado*: {monto}\n' +
  '*Total a pagar*: {total}\n' +
  '*Plazo*: {pagos}\n\n' +
  '*Amortización de pagos*:\n' +
  '{tabla}';

function getLoanTemplate() {
  try {
    const row = db.prepare("SELECT value FROM system_config WHERE key='loan_notification_template'").get();
    return (row && row.value) ? row.value : DEFAULT_LOAN_TEMPLATE;
  } catch(e) {
    return DEFAULT_LOAN_TEMPLATE;
  }
}

function saveLoanTemplate(template) {
  const exists = db.prepare("SELECT id FROM system_config WHERE key='loan_notification_template'").get();
  if (exists) {
    db.prepare("UPDATE system_config SET value=?, updated_at=datetime('now') WHERE key='loan_notification_template'").run(template);
  } else {
    db.prepare("INSERT INTO system_config (key, value) VALUES ('loan_notification_template', ?)").run(template);
  }
  return { ok: true };
}

// ─── MENSAJE ──────────────────────────────────────────────────────────────────

function buildLoanMessage(loan) {
  const amortLines = loan.amortizacion
    .map(r => `${r.fecha}    ${r.cuota}`)
    .join('\n');

  const template = getLoanTemplate();

  return template
    .replace(/\{NOMBRE\}/g, loan.nombre        || '')
    .replace(/\{Fondo\}/g,  loan.fondo         || '')
    .replace(/\{ID\}/g,     loan.loan_id       || '')
    .replace(/\{monto\}/g,  loan.cantidad      || '')
    .replace(/\{total\}/g,  loan.total_a_pagar || '')
    .replace(/\{pagos\}/g,  loan.plazo         || '')
    .replace(/\{tabla\}/g,  amortLines);
}

// ─── ENVÍO ────────────────────────────────────────────────────────────────────

async function syncAndSendLoanNotifications(options = {}) {
  const wa = require('./whatsappClient');

  // Verificar si está pausado
  const pausedCfg = db.prepare("SELECT value FROM system_config WHERE key='loan_notifications_paused'").get();
  if (pausedCfg?.value === '1') {
    console.log('⏸️  Notificaciones de préstamos en pausa');
    return { sent: 0, errors: 0, paused: true };
  }

  console.log('🔄 Leyendo préstamos desde Google Sheets...');
  const loans = await getLoanDataFromSheets();
  console.log(`📋 ${loans.length} grupos de préstamos encontrados`);

  // IDs ya enviados exitosamente — nunca reenviar
  const sentRows = db.prepare("SELECT DISTINCT loan_id FROM loan_notification_log WHERE status='sent'").all();
  const sentIds  = new Set(sentRows.map(r => String(r.loan_id)));

  let toSend = [];

  if (options.specificIds && options.specificIds.length > 0) {
    const specificSet = new Set(options.specificIds.map(String));
    toSend = loans.filter(l => specificSet.has(String(l.loan_id)) && !sentIds.has(String(l.loan_id)));
  } else if (options.sendToAll) {
    // Solo los autorizados HOY (zona México) y aún no enviados
    toSend = loans.filter(l => isToday(l.fecha_autorizacion) && !sentIds.has(String(l.loan_id)));
  } else {
    // Sin opción: retornar pendientes de hoy sin enviar
    return { sent: 0, errors: 0, pending: loans.filter(l => isToday(l.fecha_autorizacion) && !sentIds.has(String(l.loan_id))) };
  }

  console.log(`📤 Enviando a ${toSend.length} préstamo(s)...`);

  let sent = 0, errors = 0;

  for (const loan of toSend) {
    // Préstamos sin teléfono se registran como 'no_phone' y se omiten del envío WA
    if (loan.whatsapp === 'SIN_TELEFONO') {
      db.prepare(`
        INSERT OR IGNORE INTO loan_notification_log (loan_id, nombre, telefono, status, error_message, sent_at)
        VALUES (?, ?, 'SIN_TELEFONO', 'no_phone', 'Sin número WhatsApp en la hoja', datetime('now'))
      `).run(String(loan.loan_id), loan.nombre);
      console.log(`⚠️  Sin teléfono: ${loan.nombre} — préstamo ${loan.loan_id} (registrado, no enviado)`);
      errors++;
      continue;
    }

    try {
      const message = buildLoanMessage(loan);
      console.log(`📤 Enviando a ${loan.nombre} (${loan.whatsapp}) — préstamo ${loan.loan_id}...`);

      const ok = await wa.sendMessage(loan.whatsapp, message);
      if (!ok) throw new Error('sendMessage retornó false - WhatsApp puede estar desconectado');

      db.prepare(`
        INSERT INTO loan_notification_log (loan_id, nombre, telefono, status, sent_at)
        VALUES (?, ?, ?, 'sent', datetime('now'))
      `).run(String(loan.loan_id), loan.nombre, loan.whatsapp);

      console.log(`✅ Notificación enviada a ${loan.nombre} — préstamo ${loan.loan_id}`);
      sent++;
    } catch (err) {
      db.prepare(`
        INSERT INTO loan_notification_log (loan_id, nombre, telefono, status, error_message, sent_at)
        VALUES (?, ?, ?, 'error', ?, datetime('now'))
      `).run(String(loan.loan_id), loan.nombre, loan.whatsapp, err.message);

      console.error(`❌ Error enviando a ${loan.nombre} (${loan.loan_id}): ${err.message}`);
      errors++;
    }
  }

  console.log(`✅ Enviados: ${sent} | Errores: ${errors}`);
  return { sent, errors, total: toSend.length };
}

// ─── LOG Y ESTADÍSTICAS ───────────────────────────────────────────────────────

function getLoanNotificationLog(limit = 100) {
  return db.prepare(`
    SELECT * FROM loan_notification_log ORDER BY sent_at DESC LIMIT ?
  `).all(limit);
}

function getLoanNotificationStats() {
  const total  = db.prepare('SELECT COUNT(*) as t FROM loan_notification_log').get();
  const sent   = db.prepare("SELECT COUNT(*) as t FROM loan_notification_log WHERE status='sent'").get();
  const errors = db.prepare("SELECT COUNT(*) as t FROM loan_notification_log WHERE status='error'").get();
  const today  = db.prepare("SELECT COUNT(*) as t FROM loan_notification_log WHERE DATE(sent_at)=DATE('now')").get();
  return {
    total:  total?.t  || 0,
    sent:   sent?.t   || 0,
    errors: errors?.t || 0,
    today:  today?.t  || 0,
  };
}

// ─── PAUSA / REANUDA ─────────────────────────────────────────────────────────

function pauseLoanNotifications() {
  const exists = db.prepare("SELECT id FROM system_config WHERE key='loan_notifications_paused'").get();
  if (exists) {
    db.prepare("UPDATE system_config SET value='1', updated_at=datetime('now') WHERE key='loan_notifications_paused'").run();
  } else {
    db.prepare("INSERT INTO system_config (key, value) VALUES ('loan_notifications_paused', '1')").run();
  }
  console.log('⏸️  Notificaciones de préstamos pausadas');
  return { paused: true };
}

function resumeLoanNotifications() {
  const exists = db.prepare("SELECT id FROM system_config WHERE key='loan_notifications_paused'").get();
  if (exists) {
    db.prepare("UPDATE system_config SET value='0', updated_at=datetime('now') WHERE key='loan_notifications_paused'").run();
  } else {
    db.prepare("INSERT INTO system_config (key, value) VALUES ('loan_notifications_paused', '0')").run();
  }
  console.log('▶️  Notificaciones de préstamos reanudadas');
  return { paused: false };
}

function isPaused() {
  const cfg = db.prepare("SELECT value FROM system_config WHERE key='loan_notifications_paused'").get();
  return cfg?.value === '1';
}

// ─── EDICIÓN DE AMORTIZACIÓN EN SHEETS ───────────────────────────────────────

/**
 * Actualiza filas existentes y/o inserta filas nuevas adyacentes al préstamo en HISTORIAL P V2.
 * @param {string} loanId       - ID del préstamo (columna C)
 * @param {Array}  updates      - [{_sheet_row, fecha, cuota}]  filas existentes a editar
 * @param {Array}  additions    - [{fecha, cuota}]               filas nuevas a insertar
 * @param {number} lastSheetRow - número de fila (1-based) de la última fila del préstamo
 */
async function updateLoanAmortization(loanId, updates = [], additions = [], lastSheetRow = null) {
  const sheets        = await getSheetsClient();
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID_LOANS;

  // ── 1. Actualizar filas existentes (una sola llamada batchUpdate) ──────────
  if (updates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: updates.map(u => ({
          range:  `HISTORIAL P V2!A${u._sheet_row}:B${u._sheet_row}`,
          values: [[u.fecha, u.cuota]],
        })),
      },
    });
  }

  // ── 2. Insertar filas nuevas justo debajo de la última fila del préstamo ───
  if (additions.length > 0) {

    if (lastSheetRow) {
      // Obtener sheetId numérico de la hoja "HISTORIAL P V2"
      const sheetId = await getHistorialSheetId();

      // Leer fila fuente (la última del préstamo) para copiar cols C:AI
      const srcRes = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `HISTORIAL P V2!A${lastSheetRow}:AI${lastSheetRow}`,
      });
      const srcRow = (srcRes.data.values || [[]])[0] || [];
      while (srcRow.length < 35) srcRow.push('');  // garantizar 35 columnas

      // Insertar N filas en blanco después de lastSheetRow (índice 0-based = lastSheetRow)
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [{
            insertDimension: {
              range: {
                sheetId,
                dimension:  'ROWS',
                startIndex: lastSheetRow,                      // 0-based: posición justo después de la última fila del préstamo
                endIndex:   lastSheetRow + additions.length,   // N filas
              },
              inheritFromBefore: true,  // hereda formato de la fila anterior
            },
          }],
        },
      });

      // Escribir los datos en las filas recién insertadas:
      //   A = nueva fecha, B = nueva cuota, C:AI = copiado de la fila fuente
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: additions.map((a, i) => {
            const newRow          = [...srcRow];
            newRow[C.FECHA_PAGO]  = a.fecha;   // col A — nueva fecha
            newRow[C.CUOTA]       = a.cuota;   // col B — nueva cuota
            // cols C (índice 2) hasta AI (índice 34) ya copiadas de srcRow
            return {
              range:  `HISTORIAL P V2!A${lastSheetRow + 1 + i}:AI${lastSheetRow + 1 + i}`,
              values: [newRow],
            };
          }),
        },
      });

    } else {
      // Fallback: sin lastSheetRow conocido → agregar al final con solo A, B y C
      const newRows = additions.map(a => {
        const row          = new Array(35).fill('');
        row[C.FECHA_PAGO]  = a.fecha;
        row[C.CUOTA]       = a.cuota;
        row[C.ID_PRESTAMO] = String(loanId);
        return row;
      });
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range:            'HISTORIAL P V2!A:AI',
        valueInputOption: 'USER_ENTERED',
        requestBody:      { values: newRows },
      });
    }
  }

  invalidateLoansCache();
  return { ok: true, updated: updates.length, added: additions.length };
}

module.exports = {
  syncAndSendLoanNotifications,
  getPendingLoans,
  getLoanNotificationLog,
  getLoanNotificationStats,
  pauseLoanNotifications,
  resumeLoanNotifications,
  isPaused,
  getLoanTemplate,
  saveLoanTemplate,
  normalizePhone,
  getLoanDataFromSheets,
  invalidateLoansCache,
  updateLoanAmortization,
};
