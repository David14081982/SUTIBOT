// services/accountStateService.js
const { db }                              = require('../models/database');
const { getLoanDataFromSheets,
        normalizePhone }                  = require('./loanNotificationService');

// ─── Keywords por defecto ─────────────────────────────────────────────────────
const DEFAULT_KEYWORDS = [
  'estado de cuenta', 'estado cuenta', 'esto de cuenta',
  'ésto de cuenta', 'estdo de cuenta', 'como voy',
  'cómo voy', 'cuanto debo', 'cuánto debo', 'mis pagos',
  'ver mis pagos', 'mis abonos', 'saldo pendiente',
  'cuotas pendientes', 'historial de pagos',
  'estado del prestamo', 'estado del préstamo',
  'mis adeudos', 'ver mis adeudos', 'estadito',
  'cuanto me falta', 'cuánto me falta',
];

const CONFIG_KEY = 'account_state_keywords';

// ─── Keywords activas en memoria ──────────────────────────────────────────────
let _activeKeywords = [];

function loadKeywords() {
  try {
    const row = db.prepare('SELECT value FROM system_config WHERE key=?').get(CONFIG_KEY);
    if (row && row.value) {
      _activeKeywords = JSON.parse(row.value);
    } else {
      db.prepare('INSERT INTO system_config (key, value) VALUES (?, ?)').run(
        CONFIG_KEY,
        JSON.stringify(DEFAULT_KEYWORDS)
      );
      _activeKeywords = DEFAULT_KEYWORDS.slice();
    }
  } catch (e) {
    console.warn('[accountState] No se pudieron cargar keywords, usando defaults:', e.message);
    _activeKeywords = DEFAULT_KEYWORDS.slice();
  }
}

// Cargar al inicializar el módulo
loadKeywords();

function reloadKeywords() {
  loadKeywords();
}

// ─── Normalización de texto ───────────────────────────────────────────────────
function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// ─── Levenshtein inline ───────────────────────────────────────────────────────
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = [];
  for (let i = 0; i <= m; i++) {
    dp[i] = [];
    for (let j = 0; j <= n; j++) {
      dp[i][j] = i === 0 ? j : j === 0 ? i : 0;
    }
  }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }
  return dp[m][n];
}

// ─── isAccountStateRequest ────────────────────────────────────────────────────
function isAccountStateRequest(text) {
  const normalized = normalizeText(text);

  // Capa 1 — Keywords exactas (contains)
  const normalizedKeywords = _activeKeywords.map(normalizeText);
  if (normalizedKeywords.some(kw => normalized.includes(kw))) return true;

  // Capa 2 — Fuzzy fallback con ventana deslizante
  const targets = ['estado de cuenta', 'estado cuenta'];
  const tokens  = normalized.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    for (const target of targets) {
      const windowSize = target.split(/\s+/).length;
      const window     = tokens.slice(i, i + windowSize).join(' ');
      if (levenshtein(window, target) <= 2) return true;
    }
  }

  return false;
}

// ─── getLoansByPhone ──────────────────────────────────────────────────────────
const ESTATUS_ACTIVOS = ['AL CORRIENTE', 'SALDO ATRASADO'];

async function getLoansByPhone(phone) {
  try {
    const loans           = await getLoanDataFromSheets();
    const normalizedPhone = normalizePhone(phone);
    return loans.filter(
      loan =>
        loan.whatsapp !== 'SIN_TELEFONO' &&
        normalizePhone(loan.whatsapp) === normalizedPhone &&
        ESTATUS_ACTIVOS.includes((loan.estatus || '').toUpperCase().trim())
    );
  } catch (e) {
    console.error('[accountState] Error obteniendo préstamos por teléfono:', e.message);
    return [];
  }
}

// ─── Helpers de fecha ─────────────────────────────────────────────────────────
function parseDate(dateStr) {
  if (!dateStr) return null;
  const m = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]));
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

function isFutureDate(dateStr) {
  const date = parseDate(dateStr);
  if (!date) return false;
  const nowMx   = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Hermosillo' }));
  const nowDate = new Date(nowMx.getFullYear(), nowMx.getMonth(), nowMx.getDate());
  const entDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return entDate > nowDate;
}

// ─── buildAccountStatement ────────────────────────────────────────────────────
function buildAccountStatement(loans) {
  return loans.map(loan => {
    const { loan_id, nombre, fondo, plazo, cantidad, total_a_pagar, amortizacion } = loan;

    // Monto base: mínimo de cuotas > 0
    const positivos = amortizacion
      .map(a => parseFloat(String(a.cuota).replace(/[^0-9.]/g, '')) || 0)
      .filter(v => v > 0);
    const montoBase = positivos.length > 0 ? Math.min(...positivos) : 0;

    const estatusUpper  = (loan.estatus || '').toUpperCase().trim();
    const estatusDisplay = estatusUpper === 'AL CORRIENTE'
      ? '📗 Estatus: Al corriente'
      : '📕 Estatus: Saldo atrasado';

    const lines = [
      '━━━━━━━━━━━━━━━━━━━━━━━',
      `📋 *${fondo} — ID ${loan_id}*`,
      '━━━━━━━━━━━━━━━━━━━━━━━',
      `👤 ${nombre}`,
      `💰 Monto autorizado: ${cantidad}`,
      `💳 Total a pagar:    ${total_a_pagar}`,
      `📅 Plazo:            ${plazo} pagos`,
      estatusDisplay,
      '',
      '*Detalle de pagos:*',
    ];

    for (const { fecha, cuota } of amortizacion) {
      const cuotaNum = parseFloat(String(cuota).replace(/[^0-9.]/g, '')) || 0;
      const future   = isFutureDate(fecha);
      let   icon     = '';
      let   extra    = '';

      if (future) {
        icon = '⏳';
        if (montoBase > 0 && cuotaNum > montoBase * 1.5) {
          extra = ' ⚠️ incluye saldo pendiente';
        }
      } else {
        icon = cuotaNum > 0 ? '✅' : '❌';
      }

      const cuotaDisplay = cuotaNum > 0 ? `${cuota}` : '0';
      lines.push(`${fecha}   ${cuotaDisplay}   ${icon}${extra}`);
    }

    return lines.join('\n');
  });
}

// ─── handleAccountState ───────────────────────────────────────────────────────
async function handleAccountState(conv, remoteJid, phone, sendFn, saveFn, emitFn, escalateFn) {
  let loans = [];
  try {
    loans = await getLoansByPhone(phone);
  } catch (e) {
    console.error('[accountState] Error consultando Sheets:', e.message);
    const errMsg = 'Lo siento, hubo un error al consultar tu estado de cuenta. Por favor intenta más tarde.';
    await sendFn(remoteJid, errMsg);
    saveFn({ conversationId: conv.id, senderType: 'bot', content: errMsg });
    emitFn('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: errMsg } });
    return;
  }

  if (!loans || loans.length === 0) {
    console.log(`[accountState] Sin registro — phone ${phone} → escalando`);
    await escalateFn(conv.id);
    let transferMsg = 'Para darte una mejor atención te conectamos con un asesor.';
    try {
      const row = db.prepare("SELECT value FROM system_config WHERE key='transfer_message'").get();
      if (row && row.value) transferMsg = row.value;
    } catch (_) {}
    await sendFn(remoteJid, transferMsg);
    saveFn({ conversationId: conv.id, senderType: 'bot', content: transferMsg });
    emitFn('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: transferMsg } });
    return;
  }

  const messages = buildAccountStatement(loans);
  console.log(`[accountState] Estado enviado — ${loans.length} préstamos — conv #${conv.id}`);

  for (const msg of messages) {
    await sendFn(remoteJid, msg);
    saveFn({ conversationId: conv.id, senderType: 'bot', content: msg });
    emitFn('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: msg } });
  }
}

module.exports = { isAccountStateRequest, handleAccountState, reloadKeywords };
