// services/whatsappClient.js
const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  downloadMediaMessage,
} = require('@whiskeysockets/baileys');
const pino   = require('pino');
const fs     = require('fs');
const path   = require('path');
const qrcode = require('qrcode');

const { getAllFAQ }                                           = require('./faqService');
const { getConfig, getBotName }                              = require('./configService');
const { searchFAQWithAI, transcribeAudio, analyzePayStub, analyzeImage } = require('./aiService');
const { getOrCreateConversation, saveMessage, escalateToAgent, getConversationMessages } = require('./conversationService');
const { handleFlow, clearState }                             = require('./flowService');
const { db }                                                 = require('../models/database');
const { isAccountStateRequest, handleAccountState }          = require('./accountStateService');

// ─── RAG — import seguro ──────────────────────────────────────────────────────
let _ragService = null;
try {
  _ragService = require('./ragService');
  console.log('✅ RAG: Base de conocimiento cargada');
} catch(e) {
  console.warn('⚠️  RAG no disponible:', e.message);
}

const AUTH_FOLDER = './data/whatsapp-auth';
if (!fs.existsSync(AUTH_FOLDER)) fs.mkdirSync(AUTH_FOLDER, { recursive: true });

const BAILEYS_VERSION_FALLBACK = [2, 3000, 1015901307];

let sock             = null;
let currentQR        = null;
let connectionStatus = 'disconnected';
let connectedPhone   = null;
let ioInstance       = null;
let reconnectTimer   = null;

const _connectedCallbacks = [];
function onConnected(cb) { _connectedCallbacks.push(cb); }

const processedMsgIds = new Set();
function markProcessed(id) {
  processedMsgIds.add(id);
  setTimeout(() => processedMsgIds.delete(id), 5 * 60 * 1000);
}

// ─── IDs de mensajes enviados por el bot (para filtrar el eco de fromMe) ──────
// Cuando sock.sendMessage() confirma el envío, Baileys reemite ese mensaje
// con fromMe=true. Guardamos el ID aquí para ignorar ese eco y no duplicarlo.
const _botSentMsgIds = new Set();

// ─── Huellas de contenido enviado por el bot/agente (dedup secundario) ───────
// Defensa contra el race en que el eco fromMe llega antes de que se registre
// el ID en _botSentMsgIds. Si vemos un mensaje fromMe con contenido idéntico
// a uno enviado por nosotros en los últimos 30 s, lo descartamos.
// Map<jid:contentHash, timestamp>
const _botSentContentHashes = new Map();
const CONTENT_DEDUP_TTL_MS  = 30 * 1000;
function _hashContent(jid, text) {
  return `${jid || ''}::${String(text || '').slice(0, 200)}`;
}
function _markBotContent(jid, text) {
  if (!text) return;
  const key = _hashContent(jid, text);
  _botSentContentHashes.set(key, Date.now());
  setTimeout(() => _botSentContentHashes.delete(key), CONTENT_DEDUP_TTL_MS);
}
function _isRecentlyBotSent(jid, text) {
  if (!text) return false;
  const key = _hashContent(jid, text);
  const ts  = _botSentContentHashes.get(key);
  if (!ts) return false;
  if (Date.now() - ts > CONTENT_DEDUP_TTL_MS) {
    _botSentContentHashes.delete(key);
    return false;
  }
  return true;
}

// ─── Mapa en memoria: JID @lid completo → teléfono real ──────────────────────
const _lidPhoneMap = new Map();

// ─── Enriquecer nombre de contacto desde la sincronización de WhatsApp ───────
// Baileys entrega en contacts.upsert/contacts.update varios nombres posibles:
//   c.notify       = pushName (el nombre que la persona se puso a sí misma)
//   c.name         = nombre de TU agenda (sincronizado del teléfono vinculado)
//   c.verifiedName = nombre verificado de cuentas de negocio
// El bot solo usaba pushName (vía msg.pushName), por eso los contactos sin
// nombre público se quedaban con el número aunque sí estuvieran en la agenda.
//
// Esta función rellena el nombre SOLO cuando el contacto ya existe y su nombre
// actual es un "fallback" (vacío o el propio teléfono). Nunca pisa un nombre
// real ya establecido y nunca crea contactos nuevos (no contamina la lista con
// toda la agenda).
function _applyContactNameFromSync(phone, candidateName) {
  if (!phone || !candidateName) return;
  candidateName = String(candidateName).trim();
  if (!candidateName) return;
  try {
    const existing = db.prepare('SELECT id, name FROM contacts WHERE phone=?').get(phone);
    if (!existing) return;                       // solo enriquecemos contactos ya existentes
    const cur = (existing.name || '').trim();
    const isFallback = !cur || cur === phone;    // sin nombre o mostrando el número
    if (isFallback && candidateName !== cur) {
      db.prepare("UPDATE contacts SET name=?, updated_at=datetime('now') WHERE id=?")
        .run(candidateName, existing.id);
      console.log(`📇 Nombre de agenda/sync aplicado a ${phone}: "${candidateName}"`);
    }
  } catch (e) { /* tabla/columna ausente — ignorar silenciosamente */ }
}

// ─── Cola de mensajes pendientes por LID no resuelto ─────────────────────────
// { lidJid → [ { msg, ts } ] }  — expiran tras 10 min
const _lidPendingQueue = new Map();
const LID_QUEUE_TTL_MS  = 10 * 60 * 1000;
const LID_QUEUE_FILE    = './data/lid_pending_queue.json';

// Persiste la cola en disco para sobrevivir reinicios del servidor
function _persistLidQueue() {
  try {
    const serializable = {};
    for (const [lid, items] of _lidPendingQueue.entries()) {
      serializable[lid] = items.map(({ msg, ts }) => ({ msg: JSON.stringify(msg), ts }));
    }
    fs.writeFileSync(LID_QUEUE_FILE, JSON.stringify(serializable));
  } catch(e) { console.warn('[lid-queue] No se pudo persistir:', e.message); }
}

// Restaura la cola desde disco al iniciar; descarta entradas expiradas
function _restoreLidQueue() {
  try {
    if (!fs.existsSync(LID_QUEUE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(LID_QUEUE_FILE, 'utf8'));
    const now = Date.now();
    let restored = 0;
    for (const [lid, items] of Object.entries(raw)) {
      const valid = items
        .filter(({ ts }) => (now - ts) < LID_QUEUE_TTL_MS)
        .map(({ msg, ts }) => ({ msg: JSON.parse(msg), ts }));
      if (valid.length > 0) { _lidPendingQueue.set(lid, valid); restored += valid.length; }
    }
    if (restored > 0) console.log(`♻️  Cola @lid restaurada: ${restored} mensaje(s) pendientes`);
    fs.unlinkSync(LID_QUEUE_FILE);
  } catch(e) { console.warn('[lid-queue] No se pudo restaurar:', e.message); }
}

function _enqueueLidMessage(lidJid, msg) {
  if (!_lidPendingQueue.has(lidJid)) _lidPendingQueue.set(lidJid, []);
  _lidPendingQueue.get(lidJid).push({ msg, ts: Date.now() });
  _persistLidQueue();
  console.log(`🕐 @lid pendiente encolado: ${lidJid} (${_lidPendingQueue.get(lidJid).length} en cola)`);
}

// ─── Reparar contacto lid_ ya creado una vez que se resuelve el teléfono real ─
// Busca el contacto placeholder "lid_XXXX" en la BD y lo fusiona con el contacto
// real. Idempotente: si ya fue reparado (broken=null) retorna sin hacer nada.
function _repairLidContact(lidJid, realPhone) {
  try {
    const lidNumeric = lidJid.replace('@lid', '').replace(/[^0-9]/g, '');
    const broken = db.prepare(
      "SELECT id FROM contacts WHERE phone=?"
    ).get(`lid_${lidNumeric}`);

    if (!broken) return;

    const collision = db.prepare("SELECT id FROM contacts WHERE phone=?").get(realPhone);
    if (!collision) {
      // El contacto real no existe aún → convertir el placeholder al contacto real
      db.prepare("UPDATE contacts SET phone=?, jid=?, lid=? WHERE id=?")
        .run(realPhone, `${realPhone}@s.whatsapp.net`, lidJid, broken.id);
      console.log(`✅ [lid-repair] Contacto reparado: lid_${lidNumeric} → ${realPhone}`);
    } else {
      // El contacto real ya existe → migrar conversaciones y eliminar el placeholder
      db.prepare("UPDATE conversations SET contact_id=? WHERE contact_id=?")
        .run(collision.id, broken.id);
      db.prepare("DELETE FROM contacts WHERE id=?").run(broken.id);
      console.log(`✅ [lid-repair] Contacto LID fusionado: lid_${lidNumeric} → ${realPhone}`);
    }
  } catch(e) {
    console.warn('[lid-repair-active]', e.message);
  }
}

// ─── Resolución activa de @lid via consulta a servidores WA ──────────────────
// Se lanza en background cuando llega un mensaje con @lid no resuelto.
// Llama a sock.onWhatsApp() que pregunta a WA por el JID real del LID.
// Si lo obtiene, actualiza el mapa, la BD y vacía la cola pendiente.
// Incluye debounce: si ya hay una resolución en curso para este lid, no duplica.
const _lidResolvingSet = new Set();

async function _resolveLidActive(lidJid) {
  if (!sock || _lidResolvingSet.has(lidJid)) return;
  _lidResolvingSet.add(lidJid);
  try {
    const results = await sock.onWhatsApp(lidJid);
    const resolved = Array.isArray(results) ? results[0] : results;
    if (resolved?.jid && resolved.jid.endsWith('@s.whatsapp.net')) {
      const realPhone = resolved.jid.replace('@s.whatsapp.net', '').replace(/[^0-9]/g, '');
      if (!realPhone || realPhone.length > 15) return;
      _lidPhoneMap.set(lidJid, realPhone);
      try { db.prepare("UPDATE contacts SET lid=? WHERE phone=?").run(lidJid, realPhone); } catch(_) {}
      console.log(`✅ @lid resuelto activamente: ${lidJid} → ${realPhone}`);
      _repairLidContact(lidJid, realPhone);
      if (_lidPendingQueue.has(lidJid)) await _flushLidQueue(lidJid, realPhone);
    } else {
      console.warn(`⚠️  onWhatsApp() no resolvió ${lidJid} — la cola esperará contacts.upsert`);
    }
  } catch (e) {
    console.warn(`⚠️  _resolveLidActive(${lidJid}) falló: ${e.message}`);
  } finally {
    _lidResolvingSet.delete(lidJid);
  }
}

async function _flushLidQueue(lidJid, phone) {
  const queue = _lidPendingQueue.get(lidJid);
  if (!queue || queue.length === 0) return;
  _lidPendingQueue.delete(lidJid);
  _persistLidQueue();  // actualizar archivo tras eliminar entrada
  const now = Date.now();
  const valid   = queue.filter(({ ts }) => (now - ts) < LID_QUEUE_TTL_MS);
  const expired = queue.length - valid.length;
  if (expired > 0) {
    console.warn(`⚠️  ${expired} mensaje(s) de @lid ${lidJid} expirado(s) sin resolución de teléfono — descartado(s)`);
  }
  if (valid.length === 0) return;
  console.log(`▶️  Procesando ${valid.length} mensaje(s) encolado(s) de @lid ${lidJid} → ${phone}`);
  for (const { msg } of valid) {
    try { await handleIncomingMessage(msg); } catch(e) { console.error('❌ Error flush lid queue:', e.message); }
  }
}

// ─── Guardar mensaje enviado manualmente desde el teléfono ───────────────────
// Se llama cuando llega fromMe=true y el ID NO está en _botSentMsgIds,
// es decir, fue escrito a mano en el celular (no generado por el bot).
// Se registra como senderType='agent' para que aparezca en el panel.
async function _saveOutboundManualMessage(msg) {
  const remoteJid = msg.key.remoteJid || '';
  if (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') return;

  const msgId = msg.key.id;
  if (msgId && processedMsgIds.has(msgId)) return;
  if (msgId) markProcessed(msgId);

  const rawPhone = remoteJid.replace('@s.whatsapp.net', '').replace('@lid', '').replace(/[^0-9]/g, '');
  if (!rawPhone) return;

  // Si el destino tiene LID >15 dígitos, marcarlo como temporal en vez de descartar
  let phone = rawPhone;
  let isUnresolvedLid = false;
  if (remoteJid.endsWith('@lid')) {
    const mapped = _lidPhoneMap.get(remoteJid);
    if (mapped) {
      phone = mapped;
    } else {
      const existing = db.prepare('SELECT phone FROM contacts WHERE lid=?').get(remoteJid);
      if (existing?.phone) phone = existing.phone;
      else { phone = `lid_${rawPhone}`; isUnresolvedLid = true; }
    }
  } else if (rawPhone.length > 15) {
    phone = `lid_${rawPhone}`;
    isUnresolvedLid = true;
  }

  const msgType = Object.keys(msg.message || {})[0];
  let text = '';
  let mediaMime = '';
  let isImage = false, isVideo = false, isAudio = false, isDocument = false, isSticker = false;
  let docFilename = '';

  if (msgType === 'conversation' || msgType === 'extendedTextMessage') {
    text = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
  } else if (msgType === 'imageMessage') {
    isImage   = true;
    mediaMime = msg.message?.imageMessage?.mimetype || 'image/jpeg';
    text      = msg.message?.imageMessage?.caption || '';
  } else if (msgType === 'videoMessage') {
    isVideo   = true;
    mediaMime = msg.message?.videoMessage?.mimetype || 'video/mp4';
    text      = msg.message?.videoMessage?.caption || '';
  } else if (msgType === 'audioMessage' || msgType === 'pttMessage') {
    isAudio   = true;
    mediaMime = msg.message?.[msgType]?.mimetype || 'audio/ogg; codecs=opus';
    text      = '🎤 [Audio]';
  } else if (msgType === 'documentMessage' || msgType === 'documentWithCaptionMessage') {
    isDocument = true;
    const docNode = msgType === 'documentWithCaptionMessage'
      ? msg.message?.documentWithCaptionMessage?.message?.documentMessage
      : msg.message?.documentMessage;
    mediaMime   = docNode?.mimetype || 'application/octet-stream';
    docFilename = docNode?.fileName || 'documento';
    text        = docNode?.caption || '';
  } else if (msgType === 'stickerMessage') {
    isSticker = true;
    mediaMime = msg.message?.stickerMessage?.mimetype || 'image/webp';
  } else if (msgType === 'protocolMessage' || msgType === 'senderKeyDistributionMessage') {
    return;
  } else {
    // Otros tipos: registrar texto representativo
    text = `📎 [${msgType || 'mensaje'}]`;
  }

  // Descargar media si aplica
  let mediaBuffer = null;
  if (isImage || isVideo || isAudio || isDocument || isSticker) {
    try {
      mediaBuffer = await downloadMediaMessage(msg, 'buffer', {}, {
        logger: pino({ level: 'silent' }),
        reuploadRequest: sock?.updateMediaMessage,
      });
    } catch(err) { console.warn('⚠️  No se pudo descargar media manual:', err.message); }
  }

  let _mediaUrl = null, _mediaType = null;
  if (mediaBuffer) {
    try {
      const _ext = isImage    ? (mediaMime.includes('png') ? 'png' : mediaMime.includes('webp') ? 'webp' : mediaMime.includes('gif') ? 'gif' : 'jpg')
                : isVideo    ? (mediaMime.includes('webm') ? 'webm' : 'mp4')
                : isSticker  ? 'webp'
                : isDocument ? (path.extname(docFilename).replace('.', '') || (mediaMime.includes('pdf') ? 'pdf' : 'bin'))
                : isAudio    ? (mediaMime.includes('mp3') ? 'mp3' : mediaMime.includes('mpeg') ? 'mp3' : 'ogg')
                : 'bin';
      const _filename = `wa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${_ext}`;
      fs.writeFileSync(path.join('./data/uploads', _filename), mediaBuffer);
      _mediaUrl  = `/api/uploads/${_filename}`;
      _mediaType = isImage ? 'image' : isVideo ? 'video' : isSticker ? 'image' : isAudio ? 'audio' : 'document';
    } catch(_e) { console.warn('⚠️  No se pudo guardar media manual:', _e.message); }
  }

  const displayContent = isImage    ? (text || '🖼️ Imagen')
                       : isVideo    ? (text || '🎬 Video')
                       : isSticker  ? '🩹 Sticker'
                       : isDocument ? (text || `📄 ${docFilename}`)
                       : isAudio    ? text
                       : text;
  if (!displayContent.trim() && !_mediaUrl) return;

  // Dedup secundario: si este contenido fue enviado por el bot/agente vía la API,
  // descartar el eco para evitar duplicados (race con _botSentMsgIds).
  // Comparamos sobre el texto/caption — coincidencia exacta dentro de 30s.
  const dedupText = text || displayContent;
  if (_isRecentlyBotSent(remoteJid, dedupText)) {
    console.log(`🔁 Eco fromMe deduplicado por contenido: "${dedupText.slice(0, 40)}"`);
    return;
  }

  // OJO: en mensajes salientes (fromMe), msg.pushName es el nombre de la PROPIA
  // cuenta del bot (p.ej. "Finanzas Sutisssteson"), NO el del contacto destinatario.
  // Por eso NO lo usamos como nombre: pasamos null para no pisar el nombre real del
  // contacto. El nombre real se establece desde los mensajes entrantes del usuario.
  const conv = getOrCreateConversation(phone, null);
  try { db.prepare('UPDATE contacts SET jid=? WHERE phone=?').run(remoteJid, phone); } catch(_) {}

  const savedMsg = saveMessage({
    conversationId: conv.id,
    senderType:     'agent',
    content:        displayContent,
    media_url:      _mediaUrl,
    media_type:     _mediaType,
  });
  emit('message:new', { conversationId: conv.id, message: savedMsg, conversation: conv });
  console.log(`📲 Mensaje manual desde teléfono — conv #${conv.id}${isUnresolvedLid ? ' (LID temporal)' : ''}: "${displayContent.slice(0, 60)}"`);
}

function setIO(io) {
  ioInstance = io;
  io.on('connection', (socket) => {
    if (currentQR && connectionStatus === 'qr') socket.emit('whatsapp:qr', { qr: currentQR });
  });
}

function emit(event, data) { if (ioInstance) ioInstance.emit(event, data); }
function _getSock()        { return sock; }

let _faqCache   = null;
let _faqCacheTs = 0;
const FAQ_CACHE_TTL_MS = 5 * 60 * 1000;

function getCachedFAQ() {
  const now = Date.now();
  if (_faqCache && (now - _faqCacheTs) < FAQ_CACHE_TTL_MS) return _faqCache;
  _faqCache   = getAllFAQ();
  _faqCacheTs = now;
  console.log(`🔄 Caché FAQ: ${_faqCache.length} entradas`);
  return _faqCache;
}

function invalidateFAQCache() {
  _faqCache = null; _faqCacheTs = 0;
  console.log('🗑️  Caché FAQ invalidado');
}

function getProgramMatch(userText) {
  if (!_ragService || typeof _ragService.matchProgramByName !== 'function') return null;
  try {
    const activePrograms = db.prepare(`
      SELECT DISTINCT p.id, p.name
      FROM programs p
      JOIN documents d ON d.program_id = p.id
      WHERE p.status = 'active'
        AND d.full_text IS NOT NULL AND d.full_text != ''
    `).all();
    return _ragService.matchProgramByName(userText, activePrograms);
  } catch (e) {
    console.warn('[route] No se pudo resolver programa:', e.message);
    return null;
  }
}


// ─── Obtener historial reciente de la conversación ───────────────────────────
// Retorna los últimos N mensajes como array [{role, content}] para pasar a OpenAI
function getRecentHistory(conversationId, maxMessages = 6) {
  try {
    const msgs = getConversationMessages(conversationId);
    return msgs
      .slice(-maxMessages)
      .map(m => ({
        role:    m.sender_type === 'user' ? 'user' : 'assistant',
        content: m.content,
      }));
  } catch(e) {
    return [];
  }
}

// ─── Obtener el último mensaje del bot en esta conversación ──────────────────
function getLastBotMessage(conversationId) {
  try {
    const row = db.prepare(
      `SELECT content FROM messages WHERE conversation_id=? AND sender_type='bot'
       ORDER BY id DESC LIMIT 1`
    ).get(conversationId);
    return row?.content || null;
  } catch(e) { return null; }
}

// ─── Keywords: mensajes de cierre/confirmación ───────────────────────────────
const CLOSING_KEYWORDS = [
  'ok','okay','okey','okie',
  'gracias','muchas gracias','mil gracias','grax','grac',
  'de acuerdo','entendido','entendí','comprendido','comprendí',
  'perfecto','perfecto gracias','listo','ya entendí','ya entiendo',
  'claro','claro que sí','claro gracias',
  'excelente','excelente gracias',
  'bien','muy bien','qué bien','está bien',
  'sí','si','sip','síp',
  'no','nop','no gracias',
  'bye','adios','adiós','hasta luego','nos vemos','hasta pronto',
  '👍','👌','✅','🙏',
];
function isClosingMessage(text) {
  const t = text.toLowerCase().trim();
  return CLOSING_KEYWORDS.some(kw => {
    if (t === kw) return true;
    if (t.length > 40) return false;
    const regex = new RegExp(`(^|\\s)${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
    return regex.test(t);
  });
}

// ─── Keywords: saludos ───────────────────────────────────────────────────────
const GREETING_PATTERNS = [
  /^(hola|holi|holis|ola|hi|hey|hello)\b/,
  /^buenas?\s*(días?|dias?|tardes?|noches?|noche)?\b/,
  /^(muy\s+)?buenas\b/,
  /^buen\s*(día|dia)\b/,
  /^(saludos|saludo)\b/,
  /^(buenos\s+días?|buenos\s+dias?)\b/,
  /^(buenas\s+tardes?)\b/,
  /^(buenas\s+noches?)\b/,
];
function isGreeting(text) {
  // Solo mensajes cortos (≤ 50 chars) que sean básicamente un saludo
  const t = text.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // quitar tildes
    .replace(/[!¡?¿.,😊👋🙋]+/g, '')                   // quitar puntuación/emojis comunes
    .trim();
  if (t.length > 50) return false;
  return GREETING_PATTERNS.some(re => re.test(t));
}
function getGreetingReply(text) {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/tardes?/.test(t))  return `¡Buenas tardes! ¿En qué puedo ayudarte? 😊`;
  if (/noches?/.test(t))  return `¡Buenas noches! ¿En qué puedo ayudarte? 😊`;
  if (/d[ií]as?/.test(t)) return `¡Buenos días! ¿En qué puedo ayudarte? 😊`;
  return `¡Hola! ¿En qué puedo ayudarte? 😊`;
}

// ─── Keywords: doble descuento ───────────────────────────────────────────────
const DOUBLE_DISCOUNT_KEYWORDS = [
  'doble descuento','doble cobro','me descontaron dos veces',
  'descuento duplicado','cobro doble','dos descuentos',
  'me cobraron dos veces','descuento repetido','dos cobros',
  'me descontaron','me han descontado','me cobran de mas',
  'me estan descontando','descuento incorrecto','cobro incorrecto',
  'descuento equivocado','me quitaron','me siguen descontando',
  'descuento extra','cobro extra','cargo extra','cargo incorrecto',
  'descuento de mas','me descontaron mal','error en mi descuento',
  'error en mi cobro','problema con mi descuento','problema con mi cobro',
];
function isDoubleDiscountCase(text) {
  const t = text.toLowerCase();
  if (DOUBLE_DISCOUNT_KEYWORDS.some(kw => t.includes(kw))) return true;
  if (/me (han |han vuelto a |volvieron a )?descontado/.test(t)) return true;
  if (/(descuento|cobro|descuentos|cobros).{0,30}(veces|vez|ocasiones)/.test(t)) return true;
  if (/\d+\s*(veces|vez|ocasiones).{0,30}(descuento|cobro|descontado|cobrado)/.test(t)) return true;
  if (/(descuento|cobro|descontado|cobrado).{0,30}\d+\s*(veces|vez|ocasiones)/.test(t)) return true;
  return false;
}

// ─── Talones de pago ─────────────────────────────────────────────────────────
function getPayStubRequest(cid)    {
  return db.prepare('SELECT * FROM pay_stub_requests WHERE conversation_id=? AND status="pending"').get(cid);
}
function createPayStubRequest(cid) {
  if (getPayStubRequest(cid)) return getPayStubRequest(cid);
  db.prepare('INSERT INTO pay_stub_requests (conversation_id,stubs_received,status) VALUES (?,0,"pending")').run(cid);
  return getPayStubRequest(cid);
}
function incrementPayStub(cid) {
  db.prepare(`UPDATE pay_stub_requests SET stubs_received=stubs_received+1,updated_at=datetime('now') WHERE conversation_id=? AND status="pending"`).run(cid);
  return getPayStubRequest(cid);
}
function completePayStubRequest(cid) {
  db.prepare(`UPDATE pay_stub_requests SET status="complete",updated_at=datetime('now') WHERE conversation_id=? AND status="pending"`).run(cid);
}

// ─── disconnect ──────────────────────────────────────────────────────────────
function disconnect() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (sock) { try { sock.end(); } catch(e) {} sock = null; }
  currentQR = null; connectionStatus = 'disconnected'; connectedPhone = null;
  console.log('🔌 WhatsApp desconectado');
}

// ─── connectWhatsApp ─────────────────────────────────────────────────────────
async function connectWhatsApp() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  _restoreLidQueue();  // recuperar mensajes @lid pendientes de sesión anterior

  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);

    let version = BAILEYS_VERSION_FALLBACK;
    try {
      ({ version } = await fetchLatestBaileysVersion());
      console.log(`📦 Baileys: ${version.join('.')}`);
    } catch(verErr) {
      console.warn(`⚠️  Baileys fallback (${verErr.message})`);
    }

    sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys:  makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
      },
      printQRInTerminal: false,
      logger: pino({ level: 'silent' }),
      browser: ['WhatsApp Agent Bot', 'Chrome', '1.0.0'],
    });

    sock.ev.on('creds.update', saveCreds);

    // ── Mapear @lid → teléfono real ─────────────────────────────────────────
    // Baileys emite este evento al sincronizar contactos (conexión inicial y
    // cuando llegan nuevos contactos). Cada objeto puede tener:
    //   c.id  = "5216xxxxxxxxx@s.whatsapp.net"  (teléfono real)
    //   c.lid = "xxxxxxxxxxx@lid"                (ID interno de WhatsApp)
    const _mapLidContact = (c) => {
      if (
        c.id  && c.id.endsWith('@s.whatsapp.net') &&
        c.lid && c.lid.endsWith('@lid')
      ) {
        const realPhone = c.id.replace('@s.whatsapp.net', '').replace(/[^0-9]/g, '');
        if (!realPhone) return;
        _lidPhoneMap.set(c.lid, realPhone);
        // Persistir en BD para sobrevivir reinicios
        try {
          db.prepare("UPDATE contacts SET lid=? WHERE phone=?").run(c.lid, realPhone);
        } catch(e) { /* columna puede no existir aún en BD vieja */ }

        // ── Reparar contactos rotos que guardaron el LID como phone ──
        // Dos formatos posibles según versión del código:
        //   (a) phone = dígitos puros del lid (legado): "259197082071060"
        //   (b) phone = "lid_<dígitos>" (nuevo manejo de no resueltos)
        try {
          const lidNumeric = c.lid.replace('@lid', '').replace(/[^0-9]/g, '');
          const lidPhones  = [lidNumeric, `lid_${lidNumeric}`];
          const broken = db.prepare(
            `SELECT id FROM contacts WHERE phone IN (${lidPhones.map(() => '?').join(',')}) AND jid LIKE '%@lid%' AND (lid IS NULL OR lid='')`
          ).get(...lidPhones);
          if (broken) {
            const collision = db.prepare("SELECT id FROM contacts WHERE phone=?").get(realPhone);
            if (!collision) {
              db.prepare("UPDATE contacts SET phone=?, jid=?, lid=? WHERE id=?")
                .run(realPhone, c.id, c.lid, broken.id);
              console.log(`✅ Contacto reparado: ${lidNumeric} → ${realPhone}`);
            } else {
              // Ya existe contacto real: migrar mensajes del roto al real para no perder historial
              try {
                db.prepare("UPDATE conversations SET contact_id=? WHERE contact_id=?")
                  .run(collision.id, broken.id);
                db.prepare("DELETE FROM contacts WHERE id=?").run(broken.id);
                console.log(`✅ Contacto LID fusionado al real: ${lidNumeric} → ${realPhone}`);
              } catch(mergeErr) {
                console.warn('[lid-repair] No se pudo fusionar contacto:', mergeErr.message);
              }
            }
          }
        } catch(e) { console.warn('[lid-repair]', e.message); }

        // Procesar mensajes que llegaron antes de resolver el LID
        if (_lidPendingQueue.has(c.lid)) _flushLidQueue(c.lid, realPhone);
      }
    };

    // Aplica nombre de agenda/perfil a un contacto sincronizado.
    // Prioridad: pushName (notify) → nombre de agenda (name) → verificado.
    const _syncContactName = (c) => {
      if (!c.id || !c.id.endsWith('@s.whatsapp.net')) return; // solo con teléfono real
      const phone = c.id.replace('@s.whatsapp.net', '').replace(/[^0-9]/g, '');
      const candidate = (c.notify || c.name || c.verifiedName || '').trim();
      if (phone && candidate) _applyContactNameFromSync(phone, candidate);
    };

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts) { _mapLidContact(c); _syncContactName(c); }
    });

    sock.ev.on('contacts.update', (contacts) => {
      for (const c of contacts) { _mapLidContact(c); _syncContactName(c); }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        currentQR = await qrcode.toDataURL(qr);
        connectionStatus = 'qr';
        emit('whatsapp:qr', { qr: currentQR });
        console.log('📱 QR generado');
      }

      if (connection === 'open') {
        try {
          const phoneRaw = sock?.authState?.creds?.me?.id || '';
          connectedPhone = phoneRaw.split(':')[0].replace(/[^0-9]/g, '') || null;
        } catch(_) { connectedPhone = null; }
        currentQR = null; connectionStatus = 'connected';
        emit('whatsapp:connected', { status: 'connected', phone: connectedPhone });
        console.log(`✅ WhatsApp conectado${connectedPhone ? ` (${connectedPhone})` : ''}`);
        _connectedCallbacks.forEach(fn => { try { fn(); } catch(e) {} });
      }

      if (connection === 'close') {
        currentQR = null; connectionStatus = 'disconnected'; connectedPhone = null;
        emit('whatsapp:disconnected', { status: 'disconnected' });
        const reason = lastDisconnect?.error?.output?.statusCode;
        console.log(`❌ Desconectado. Razón: ${reason}`);

        if (reason === DisconnectReason.loggedOut) {
          try {
            if (fs.existsSync(AUTH_FOLDER)) fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
            fs.mkdirSync(AUTH_FOLDER, { recursive: true });
          } catch(e) { console.error('⚠️  No se pudo limpiar auth:', e.message); }
          reconnectTimer = setTimeout(connectWhatsApp, 3000);
        } else {
          reconnectTimer = setTimeout(connectWhatsApp, 5000);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      // 'notify'  = mensaje nuevo en tiempo real
      // 'append'  = sincronización histórica al reconectar (mensajes viejos)
      // 'prepend' = mensajes anteriores al cursor (sync de historial)
      if (type !== 'notify' && type !== 'append' && type !== 'prepend') return;
      for (const msg of messages) {
        // En sync ('append'/'prepend'), solo procesamos fromMe=true
        // (mensajes manuales del teléfono que nunca capturamos en vivo).
        // Los mensajes de usuarios (fromMe=false) en sync ya están en BD
        // porque se guardaron cuando llegaron como 'notify' en tiempo real.
        if (type !== 'notify' && !msg.key.fromMe) continue;
        try { await handleIncomingMessage(msg); }
        catch(err) { console.error('❌ Error procesando mensaje:', err.message); }
      }
    });

  } catch(err) {
    console.error('❌ Error iniciando WhatsApp:', err.message);
    reconnectTimer = setTimeout(connectWhatsApp, 5000);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MANEJADOR PRINCIPAL DE MENSAJES
// ─────────────────────────────────────────────────────────────────────────────
async function handleIncomingMessage(msg) {
  if (msg.key.fromMe) {
    // Si el ID ya fue marcado como enviado por el bot → ignorar el eco de Baileys
    const echoId = msg.key.id;
    if (!echoId || _botSentMsgIds.has(echoId)) return;
    // Mensaje escrito manualmente en el teléfono → registrar en el panel sin activar el bot
    await _saveOutboundManualMessage(msg);
    return;
  }

  const msgId = msg.key.id;
  if (msgId && processedMsgIds.has(msgId)) return;
  if (msgId) markProcessed(msgId);

  const remoteJid = msg.key.remoteJid || '';
  if (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') return;

  const rawPhone = remoteJid.replace('@s.whatsapp.net','').replace('@lid','').replace(/[^0-9]/g,'');
  let phone = rawPhone;
  if (!phone) return;

  // Bandera: el contacto está identificado solo por @lid (sin teléfono real aún)
  let isUnresolvedLid = false;
  if (remoteJid.endsWith('@lid')) {
    // 1. Consultar primero el mapa en memoria (contacts.upsert lo llena)
    const mapped = _lidPhoneMap.get(remoteJid);
    if (mapped) {
      phone = mapped;
    } else {
      // 2. Fallback: buscar en BD por columna lid (jid almacena @s.whatsapp.net, no @lid)
      const existing = db.prepare('SELECT phone FROM contacts WHERE lid=?').get(remoteJid);
      if (existing?.phone) {
        phone = existing.phone;
      } else {
        // 3. LID no resuelto: NO descartar — guardar con phone temporal basado en lid
        //    numérico. Se mostrará en el panel marcado como "Sin identificar".
        //    Cuando _mapLidContact resuelva el teléfono real, se reparará el contacto.
        //    Mantenemos también la cola para reprocesar la lógica del bot cuando se
        //    resuelva (FAQ/RAG no responden bien con un phone falso).
        isUnresolvedLid = true;
        phone = `lid_${remoteJid.replace('@lid', '').replace(/[^0-9]/g, '')}`;
        _enqueueLidMessage(remoteJid, msg);
        _resolveLidActive(remoteJid);
      }
    }
  }

  // Validación E.164: un número real no supera 15 dígitos (ITU-T).
  // Si es un LID temporal (prefijo lid_) lo dejamos pasar — es un placeholder válido.
  if (!isUnresolvedLid && phone.replace(/[^0-9]/g, '').length > 15) {
    console.warn(`⚠️  Número inválido (probable LID numérico no detectado): "${phone}" — guardando como LID temporal`);
    isUnresolvedLid = true;
    phone = `lid_${phone}`;
  }
  const pushName = msg.pushName || phone;
  // Guardar JID original para poder responder correctamente
  const originalJid = remoteJid;

  const msgType   = Object.keys(msg.message || {})[0];
  let text        = '';
  let isAudio     = false;
  let isImage     = false;
  let isVideo     = false;
  let isSticker   = false;
  let isDocument  = false;
  let isUnsupported = false;   // tipos que registramos en panel pero no procesa el bot
  let mediaBuffer = null;
  let mediaMime   = '';
  let mediaExt    = '';
  let docFilename = '';

  if (msgType === 'conversation' || msgType === 'extendedTextMessage') {
    text = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
  } else if (msgType === 'audioMessage' || msgType === 'pttMessage') {
    isAudio   = true;
    mediaMime = msg.message?.[msgType]?.mimetype || 'audio/ogg; codecs=opus';
  } else if (msgType === 'imageMessage') {
    isImage   = true;
    mediaMime = msg.message?.imageMessage?.mimetype || 'image/jpeg';
    text      = msg.message?.imageMessage?.caption || '';
  } else if (msgType === 'videoMessage') {
    isVideo   = true;
    mediaMime = msg.message?.videoMessage?.mimetype || 'video/mp4';
    text      = msg.message?.videoMessage?.caption || '';
  } else if (msgType === 'stickerMessage') {
    isSticker = true;
    mediaMime = msg.message?.stickerMessage?.mimetype || 'image/webp';
  } else if (msgType === 'documentMessage' || msgType === 'documentWithCaptionMessage') {
    isDocument = true;
    const docNode = msgType === 'documentWithCaptionMessage'
      ? msg.message?.documentWithCaptionMessage?.message?.documentMessage
      : msg.message?.documentMessage;
    mediaMime   = docNode?.mimetype || 'application/octet-stream';
    docFilename = docNode?.fileName || 'documento';
    text        = docNode?.caption || '';
  } else if (msgType === 'locationMessage' || msgType === 'liveLocationMessage') {
    isUnsupported = true;
    const loc = msg.message?.[msgType] || {};
    text = `📍 Ubicación${loc.name ? `: ${loc.name}` : ''}${loc.degreesLatitude && loc.degreesLongitude ? ` (${loc.degreesLatitude}, ${loc.degreesLongitude})` : ''}`;
  } else if (msgType === 'contactMessage' || msgType === 'contactsArrayMessage') {
    isUnsupported = true;
    text = '👤 Contacto compartido';
  } else if (msgType === 'pollCreationMessage' || msgType === 'pollCreationMessageV3') {
    isUnsupported = true;
    text = `📊 Encuesta: ${msg.message?.[msgType]?.name || 'sin título'}`;
  } else if (msgType === 'reactionMessage') {
    // Reacciones se registran como "mensaje" pequeño con el emoji
    isUnsupported = true;
    text = `↩️ Reacción: ${msg.message?.reactionMessage?.text || ''}`;
  } else if (msgType === 'protocolMessage' || msgType === 'senderKeyDistributionMessage') {
    // Mensajes de protocolo internos de WhatsApp — descartar silenciosamente
    return;
  } else if (msgType) {
    // Tipo desconocido — registrar para visibilidad pero no ejecutar bot
    isUnsupported = true;
    text = `📎 Mensaje no soportado (${msgType})`;
    console.warn(`⚠️  Tipo de mensaje no manejado: ${msgType}`);
  }

  if (isAudio || isImage || isVideo || isSticker || isDocument) {
    try {
      mediaBuffer = await downloadMediaMessage(msg, 'buffer', {}, {
        logger: pino({ level: 'silent' }),
        reuploadRequest: sock.updateMediaMessage,
      });
    } catch(err) { console.error('❌ Error descargando media:', err.message); }
  }

  if (isAudio && mediaBuffer) {
    console.log(`🎤 Audio de ${pushName}, transcribiendo...`);
    const transcript = await transcribeAudio(mediaBuffer, mediaMime);
    if (transcript) {
      text = transcript;
      console.log(`📝 Transcripción: "${text}"`);
    } else {
      // Sin transcripción: aún así registrar el audio en el panel
      text = '🎤 [Audio sin transcripción]';
      if (!isUnresolvedLid) {
        await sendMessageToJid(remoteJid,
          `🎤 Hola, soy ${getBotName()}. Recibí tu audio pero no pude entenderlo. ¿Podrías escribir tu pregunta?`);
      }
    }
  }

  // Asegurar que siempre haya un displayContent para guardar en BD (no descartar)
  if (!text.trim() && !isImage && !isVideo && !isSticker && !isDocument) {
    // No hubo texto ni media reconocible → solo abortar si tampoco hubo msgType útil
    if (!msgType) return;
    text = '📎 [Mensaje vacío]';
  }
  console.log(`📩 ${pushName}: ${isImage ? `[Imagen]${text ? ` "${text}"` : ''}`
                                : isVideo ? `[Video]${text ? ` "${text}"` : ''}`
                                : isSticker ? '[Sticker]'
                                : isDocument ? `[Doc:${docFilename}]${text ? ` "${text}"` : ''}`
                                : text}`);

  // Para el nombre del contacto pasamos msg.pushName (no `pushName`, que cae al
  // teléfono): si el mensaje no trae pushName, pasamos null para NO degradar un
  // nombre ya guardado (p.ej. el de tu agenda) sobrescribiéndolo con el número.
  const conv = getOrCreateConversation(phone, msg.pushName || null);
  // Actualizar JID real del contacto
  try { db.prepare("UPDATE contacts SET jid=? WHERE phone=?").run(originalJid, phone); } catch(e) {}

  // ── Persistir media recibida en disco ──────────────────────────────────────
  let _mediaUrl  = null;
  let _mediaType = null;
  if (mediaBuffer && (isImage || isVideo || isSticker || isDocument || isAudio)) {
    try {
      const _ext = isImage    ? (mediaMime.includes('png') ? 'png' : mediaMime.includes('webp') ? 'webp' : mediaMime.includes('gif') ? 'gif' : 'jpg')
                : isVideo    ? (mediaMime.includes('webm') ? 'webm' : 'mp4')
                : isSticker  ? 'webp'
                : isDocument ? (path.extname(docFilename).replace('.', '') || (mediaMime.includes('pdf') ? 'pdf' : 'bin'))
                : isAudio    ? (mediaMime.includes('mp3') ? 'mp3' : mediaMime.includes('mpeg') ? 'mp3' : 'ogg')
                : 'bin';
      const _filename = `wa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${_ext}`;
      fs.writeFileSync(path.join('./data/uploads', _filename), mediaBuffer);
      _mediaUrl  = `/api/uploads/${_filename}`;
      _mediaType = isImage    ? 'image'
                 : isVideo    ? 'video'
                 : isSticker  ? 'image'
                 : isAudio    ? 'audio'
                 : 'document';
      console.log(`💾 Media guardada: ${_filename} (${_mediaType})`);
    } catch(_e) { console.warn('⚠️  No se pudo guardar media recibida:', _e.message); }
  }

  const displayContent = isAudio    ? (text.startsWith('🎤') ? text : `🎤 [Audio]: ${text}`)
                       : isImage    ? (text || '🖼️ Imagen')
                       : isVideo    ? (text || '🎬 Video')
                       : isSticker  ? '🩹 Sticker'
                       : isDocument ? (text || `📄 ${docFilename}`)
                       : text;
  const savedMsg = saveMessage({
    conversationId: conv.id,
    senderType:     'user',
    content:        displayContent,
    media_url:      _mediaUrl,
    media_type:     _mediaType,
  });
  emit('message:new', { conversationId: conv.id, message: savedMsg, conversation: conv });

  // Si el LID no está resuelto, no ejecutamos el bot (no podemos buscar el contacto
  // por phone real, los flujos lo necesitan). Cuando el LID se resuelva, el contacto
  // se reparará/fusionará y los siguientes mensajes funcionarán normalmente.
  if (isUnresolvedLid) {
    console.log(`⏸️  Bot pausado: LID no resuelto (${originalJid}) — mensaje registrado en panel`);
    return;
  }

  // Tipos no procesables por el bot (ubicación, contacto, encuesta, reacción…)
  if (isUnsupported) {
    emit('conversation:updated', { conversationId: conv.id });
    return;
  }

  // Sticker o video sin caption: solo registrar, sin procesar texto vacío en bot
  if ((isSticker || (isVideo && !text.trim())) && conv.status !== 'active') {
    emit('conversation:updated', { conversationId: conv.id });
    return;
  }

  // Agente tiene la conversación activa — bot no interfiere
  if (conv.status === 'active') {
    emit('conversation:updated', { conversationId: conv.id });
    return;
  }

  // ── Imagen recibida ───────────────────────────────────────────────────────
  if (isImage && mediaBuffer) {
    await handleImageMessage(conv, remoteJid, mediaBuffer, mediaMime, text);
    return;
  }

  // ── Doble descuento ───────────────────────────────────────────────────────
  if (isDoubleDiscountCase(text)) {
    await handleDoubleDiscountCase(conv, remoteJid);
    return;
  }

  // ── Estado de cuenta ──────────────────────────────────────────────────────
  if (isAccountStateRequest(text)) {
    await handleAccountState(
      conv,
      remoteJid,
      phone,
      (jid, msg)  => sendMessageToJid(jid, msg),
      (data)      => saveMessage(data),
      (evt, data) => emit(evt, data),
      (convId)    => escalateToAgent(convId)
    );
    return;
  }
  // ─────────────────────────────────────────────────────────────────────────

  // ── Flujo de préstamos multi-turno ────────────────────────────────────────
  const flowResult = await handleFlow(conv, text);
  if (flowResult.handled) {
    await sendMessageToJid(remoteJid, flowResult.reply);
    const flowMsg = saveMessage({ conversationId: conv.id, senderType: 'bot', content: flowResult.reply });
    emit('message:new', { conversationId: conv.id, message: flowMsg });
    console.log(`🔀 Flujo préstamos activo #${conv.id}`);
    return;
  }

  // ── Saludo ────────────────────────────────────────────────────────────────
  if (isGreeting(text)) {
    const reply = getGreetingReply(text);
    await sendMessageToJid(remoteJid, reply);
    const greetMsg = saveMessage({ conversationId: conv.id, senderType: 'bot', content: reply });
    emit('message:new', { conversationId: conv.id, message: greetMsg });
    console.log(`👋 Saludo detectado — conv #${conv.id}`);
    return;
  }

  // ── Mensaje de cierre ─────────────────────────────────────────────────────
  if (isClosingMessage(text)) {
    const reply = `¡Con gusto! Si tienes alguna otra pregunta, estoy aquí para ayudarte. 😊`;
    await sendMessageToJid(remoteJid, reply);
    const closeMsg = saveMessage({ conversationId: conv.id, senderType: 'bot', content: reply });
    emit('message:new', { conversationId: conv.id, message: closeMsg });
    return;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // MOTOR DE RESPUESTAS: FAQ → RAG → Escalar
  // Se ejecuta tanto en status=bot como en status=waiting.
  // Si el RAG puede responder cuando está en waiting, responde sin re-escalar.
  // ─────────────────────────────────────────────────────────────────────────
  const botResponse = await findBestResponse(conv.id, text);

  if (botResponse) {
    await sendMessageToJid(remoteJid, botResponse.text);
    const botMsg = saveMessage({ conversationId: conv.id, senderType: 'bot', content: botResponse.text });
    emit('message:new', { conversationId: conv.id, message: botMsg });

    // Enviar media adjunta del FAQ si existe — y registrarla en el panel
    if (botResponse.media_url && botResponse.media_type) {
      const filePath = path.join('./data/uploads', path.basename(botResponse.media_url));
      if (fs.existsSync(filePath)) {
        await sendFAQMedia(remoteJid, filePath, botResponse.media_type, botResponse.media_caption);
        // Guardar el mensaje de media del bot para que se vea en el panel
        const mediaMsg = saveMessage({
          conversationId: conv.id,
          senderType:     'bot',
          content:        botResponse.media_caption || (botResponse.media_type === 'image' ? '🖼️ Imagen' : botResponse.media_type === 'video' ? '🎬 Video' : '📄 Documento'),
          media_url:      botResponse.media_url,
          media_type:     botResponse.media_type,
        });
        emit('message:new', { conversationId: conv.id, message: mediaMsg });
      }
    }
    console.log(`✅ Respondido vía ${botResponse.source} — conv #${conv.id}`);
  } else {
    // Ninguna fuente encontró respuesta
    if (conv.status === 'waiting') {
      // Ya está escalado — no re-escalar ni re-enviar el mensaje de transferencia
      emit('conversation:updated', { conversationId: conv.id });
      console.log(`ℹ️  Conv #${conv.id} ya en espera — sin re-escalar`);
    } else {
      // Primera vez sin respuesta — escalar con asignación automática
      const updatedConv = escalateToAgent(conv.id, text);
      const transferMsg = getConfig('transfer_message') ||
        'Para darte una mejor solución, te voy a conectar con un asesor especializado.';
      await sendMessageToJid(remoteJid, transferMsg);
      saveMessage({ conversationId: conv.id, senderType: 'bot', content: transferMsg });
      emit('conversation:escalated', { conversationId: conv.id, conversation: updatedConv });
      if (updatedConv.assigned_to) {
        emit('conversation:assigned', { conversationId: conv.id, conversation: updatedConv, agentId: updatedConv.assigned_to });
        console.log(`🔔 Conv #${conv.id} escalada y asignada a: ${updatedConv.agent_name}`);
      } else {
        console.log(`🔔 Conv #${conv.id} escalada → en espera (sin agentes disponibles)`);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// findBestResponse — busca respuesta en FAQ y luego en RAG con historial
// Retorna: { text, source, media_url?, media_type?, media_caption? } | null
// ─────────────────────────────────────────────────────────────────────────────
async function findBestResponse(conversationId, userText) {
  const history = getRecentHistory(conversationId, 6);
  const matchedProgram = getProgramMatch(userText);

  // 1. Si hay programa explícito, intentar primero RAG y saltarse FAQ
  if (_ragService && matchedProgram) {
    try {
      const ragAnswer = await _ragService.searchRAG(userText, getBotName(), history);
      if (ragAnswer) {
        console.log(`[route] programa detectado: ${matchedProgram.name} → RAG prioritario`);
        return { text: ragAnswer, source: 'rag_program' };
      }
      console.log(`[route] programa detectado: ${matchedProgram.name} → sin respuesta RAG`);
      return null;
    } catch(err) {
      console.error('[RAG] Error:', err.message);
      return null;
    }
  }

  // 2. FAQ para preguntas no ancladas a un programa específico
  const faqs      = getCachedFAQ();
  const faqResult = await searchFAQWithAI(userText, faqs);
  if (faqResult) {
    return {
      text:          faqResult.answer,
      source:        'faq',
      media_url:     faqResult.media_url     || null,
      media_type:    faqResult.media_type    || null,
      media_caption: faqResult.media_caption || null,
    };
  }

  // 3. RAG general
  if (_ragService) {
    try {
      const ragAnswer = await _ragService.searchRAG(userText, getBotName(), history);
      if (ragAnswer) {
        return { text: ragAnswer, source: 'rag' };
      }
    } catch(err) {
      console.error('[RAG] Error:', err.message);
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// MANEJADOR DE IMÁGENES — con contexto de conversación
// ─────────────────────────────────────────────────────────────────────────────
async function handleImageMessage(conv, remoteJid, buffer, mimeType, caption) {
  // ── Flujo de talones de pago activo ─────────────────────────────────────
  const request = getPayStubRequest(conv.id);
  if (request) {
    await sendMessageToJid(remoteJid, '🔍 Analizando el documento...');
    const analysis = await analyzePayStub(buffer, mimeType);

    if (analysis.es_nomina && analysis.confianza !== 'baja') {
      const updated = incrementPayStub(conv.id);
      if (updated.stubs_received === 1) {
        const msg = `✅ *Primer talón recibido.*\n\nEnvía ahora el *segundo talón de pago*.`;
        await sendMessageToJid(remoteJid, msg);
        saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
      } else if (updated.stubs_received >= 2) {
        completePayStubRequest(conv.id);
        const msg = `✅ *Documentos recibidos.*\n\nUn agente los revisará y te contactará.\n⏳ Tiempo estimado: 24-48 horas hábiles.`;
        await sendMessageToJid(remoteJid, msg);
        saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
        const updatedConv = escalateToAgent(conv.id, 'Doble descuento: 2 talones validados.');
        emit('conversation:escalated', { conversationId: conv.id, conversation: updatedConv });
      }
    } else {
      const msg = `⚠️ La imagen no parece ser un talón de pago.\n\nEnvía una foto clara de tu *recibo de nómina* que muestre:\n• Tu nombre\n• Período de pago\n• Descuentos aplicados`;
      await sendMessageToJid(remoteJid, msg);
      saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
    }
    return;
  }

  // ── Si hay caption, usarlo como texto para FAQ/RAG ───────────────────────
  if (caption && caption.trim()) {
    console.log(`🖼️ Imagen con caption: "${caption}" — buscando en FAQ/RAG`);
    const botResponse = await findBestResponse(conv.id, caption.trim());
    if (botResponse) {
      await sendMessageToJid(remoteJid, botResponse.text);
      saveMessage({ conversationId: conv.id, senderType: 'bot', content: botResponse.text });
      emit('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: botResponse.text } });
      return;
    }
  }

  // ── Verificar el último mensaje del bot para dar respuesta contextual ────
  // Si el bot acaba de hacer una pregunta y el usuario manda imagen sin texto,
  // en lugar de responder "recibí tu imagen", contextualizamos la respuesta.
  const lastBotMsg = getLastBotMessage(conv.id);
  if (lastBotMsg) {
    // El bot tenía contexto — analizar la imagen con ese contexto
    const contextPrompt = `El bot acaba de decir: "${lastBotMsg.slice(0, 200)}"\n` +
      `El usuario respondió enviando una imagen. ¿Qué información útil contiene esta imagen ` +
      `en relación a la pregunta del bot? Responde de forma breve y útil.`;

    const imageAnalysis = await analyzeImage(buffer, mimeType, contextPrompt);
    if (imageAnalysis) {
      const reply = imageAnalysis;
      await sendMessageToJid(remoteJid, reply);
      saveMessage({ conversationId: conv.id, senderType: 'bot', content: reply });
      emit('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: reply } });
      return;
    }
  }

  // ── Fallback: imagen sin contexto suficiente ─────────────────────────────
  const msg = `🖼️ Recibí tu imagen. ¿En qué puedo ayudarte? Puedes escribir tu pregunta y con gusto te respondo.`;
  await sendMessageToJid(remoteJid, msg);
  saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
  emit('message:new', { conversationId: conv.id, message: { sender_type: 'bot', content: msg } });
}

// ─── MANEJADOR: DOBLE DESCUENTO ──────────────────────────────────────────────
async function handleDoubleDiscountCase(conv, remoteJid) {
  const request = getPayStubRequest(conv.id);
  if (!request) {
    createPayStubRequest(conv.id);
    const msg = `📋 *Reporte de doble descuento*\n\nEntendemos tu situación. Necesitamos tus *dos últimos talones de pago*.\n\nPor favor envía el *primer talón* como imagen.`;
    await sendMessageToJid(remoteJid, msg);
    saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
  } else {
    const remaining = 2 - request.stubs_received;
    const msg = `📎 Aún necesitamos ${remaining} talón${remaining > 1 ? 'es' : ''} de pago. Por favor envíalo como imagen.`;
    await sendMessageToJid(remoteJid, msg);
    saveMessage({ conversationId: conv.id, senderType: 'bot', content: msg });
  }
}

// ─── ENVÍO ────────────────────────────────────────────────────────────────────
async function sendMessageToJid(jid, text) {
  if (!sock || connectionStatus !== 'connected') {
    console.error(`❌ No se puede enviar — estado: ${connectionStatus}`);
    return false;
  }
  try {
    // Pre-registrar el contenido por si el eco llega antes de que await retorne
    _markBotContent(jid, text);
    const sent = await sock.sendMessage(jid, { text });
    // Marcar el ID del mensaje enviado para ignorar su eco (fromMe=true) en messages.upsert
    if (sent?.key?.id) {
      _botSentMsgIds.add(sent.key.id);
      // 5 min: cubre redes lentas, retransmisiones y syncs de Baileys
      setTimeout(() => _botSentMsgIds.delete(sent.key.id), 5 * 60 * 1000);
    }
    console.log(`✅ Enviado a: ${jid}`);
    return true;
  } catch(err) {
    console.error(`❌ Error enviando a ${jid}: ${err.message}`);
    return false;
  }
}

async function sendFAQMedia(jid, filePath, mediaType, caption) {
  if (!sock || connectionStatus !== 'connected') return false;
  try {
    // Pre-registrar el caption (o nombre de archivo) para dedup secundario
    _markBotContent(jid, caption || path.basename(filePath));
    const buf = fs.readFileSync(filePath);
    let sent;
    if (mediaType === 'image') {
      sent = await sock.sendMessage(jid, { image: buf, caption: caption || '' });
    } else if (mediaType === 'video') {
      sent = await sock.sendMessage(jid, { video: buf, caption: caption || '' });
    } else {
      sent = await sock.sendMessage(jid, {
        document: buf,
        mimetype: 'application/pdf',
        fileName: path.basename(filePath),
        caption:  caption || '',
      });
    }
    if (sent?.key?.id) {
      _botSentMsgIds.add(sent.key.id);
      setTimeout(() => _botSentMsgIds.delete(sent.key.id), 5 * 60 * 1000);
    }
    return true;
  } catch(err) {
    console.error(`❌ Error enviando media: ${err.message}`);
    return false;
  }
}

// skipSave=true cuando el llamador (ej. API de agente) ya persiste el mensaje por su cuenta
async function sendMessage(phone, text, skipSave = false) {
  if (!phone) return false;
  const clean = String(phone).replace(/[^0-9]/g, '');
  let sent = false;
  // Buscar el JID real guardado cuando el usuario escribió
  try {
    const contact = db.prepare('SELECT jid FROM contacts WHERE phone=?').get(clean);
    if (contact && contact.jid) {
      sent = await sendMessageToJid(contact.jid, text);
    }
  } catch(e) {}
  // Fallback: construir JID por formato
  if (!sent) {
    let preferredJid;
    if      (clean.length === 13 && clean.startsWith('521')) preferredJid = `${clean}@s.whatsapp.net`;
    else if (clean.length === 12 && clean.startsWith('52'))  preferredJid = `${clean}@s.whatsapp.net`;
    else if (clean.length === 10)                            preferredJid = `521${clean}@s.whatsapp.net`;
    else                                                     preferredJid = `${clean}@s.whatsapp.net`;
    sent = await sendMessageToJid(preferredJid, text);
  }
  if (!sent) {
    console.error(`❌ Todos los formatos fallaron: ${clean}`);
    return false;
  }
  // Persistir solo si el llamador no lo hace por su cuenta (ej. cumpleaños, notificaciones)
  if (!skipSave) {
    try {
      const conv = getOrCreateConversation(clean, clean);
      const savedMsg = saveMessage({ conversationId: conv.id, senderType: 'bot', content: text });
      emit('message:new', { conversationId: conv.id, message: savedMsg, conversation: conv });
    } catch(e) {
      console.warn('⚠️  No se pudo guardar mensaje saliente en BD:', e.message);
    }
  }
  return true;
}

function getStatus() {
  return { status: connectionStatus, qr: currentQR, phone: connectedPhone };
}

module.exports = {
  connectWhatsApp, sendMessage, getStatus, onConnected,
  disconnect, setIO, _getSock, invalidateFAQCache,
};
