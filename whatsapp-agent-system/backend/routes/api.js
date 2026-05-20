// routes/api.js
const express = require('express');
const bcrypt  = require('bcryptjs');
const path    = require('path');
const fs      = require('fs');
const router  = express.Router();

const { db }                                       = require('../models/database');
const { getAllConfig, setConfig, updateMultipleConfig, saveIcon, getConfig } = require('../services/configService');
const { generateToken, authMiddleware, adminOnly } = require('../middleware/auth');
const upload                                       = require('../middleware/upload');
const { invalidateFAQCache }                       = require('../services/whatsappClient');
const { getLoanConfigText, setLoanConfigText }     = require('../services/flowService');
const { reloadKeywords, handleAccountState }        = require('../services/accountStateService');
const multer = require('multer');

// Multer para íconos de plataforma
const iconUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png','image/jpeg','image/jpg','image/svg+xml','image/webp'];
    cb(null, allowed.includes(file.mimetype));
  },
  limits: { fileSize: 2 * 1024 * 1024 },
});

// Multer para documentos RAG (PDF, TXT, DOCX — máx 10MB)
const documentUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const docsDir = './data/documents';
      if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
      cb(null, docsDir);
    },
    filename: (_req, file, cb) => {
      const clean = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${clean}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/pdf',
      'text/plain',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Solo se permiten PDF, TXT y DOCX'), false);
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

// RAG: import seguro — si ragService no existe el sistema sigue funcionando
let ragService = null;
try {
  ragService = require('../services/ragService');
} catch(e) {
  console.warn('[RAG] ragService no disponible:', e.message);
}

const {
  getOrCreateConversation, getConversationById, getAllConversations,
  getConversationsByStatus, saveMessage, getConversationMessages,
  assignToAgent, returnToBot, resolveConversation, escalateToAgent,
  canAccessConversation,
} = require('../services/conversationService');
const {
  createAgent, updateAgent, deleteAgent, getAllAgents, getAgentStats,
  getAllDepartments, createDepartment, updateDepartment, deleteDepartment,
} = require('../services/agentService');
const {
  getAllFAQ, createFAQ, updateFAQ, deleteFAQ, getFAQTopics, removeMedia,
} = require('../services/faqService');
const { getDashboardMetrics, getConversationsReport } = require('../services/analyticsService');
const { getStatus, sendMessage: waSend, disconnect: waDisconnect, connectWhatsApp } = require('../services/whatsappClient');
const { syncFAQFromSheets, pushFAQToSheets }       = require('../services/sheetsService');
const {
  sendBirthdayMessages, getAllContacts, getTemplate, updateTemplate,
  getBirthdayLog, getBirthdaysThisMonth, syncFromSheets, restartCron,
} = require('../services/birthdayService');

// ─── AUTH ─────────────────────────────────────────────────────────────────────
router.post('/auth/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) return res.status(400).json({ error: 'Email y contraseña requeridos' });
  if (typeof email !== 'string' || typeof password !== 'string')
    return res.status(400).json({ error: 'Formato inválido' });
  if (email.length > 100 || password.length > 100)
    return res.status(400).json({ error: 'Datos demasiado largos' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return res.status(400).json({ error: 'Email inválido' });

  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase().trim());

  if (!user) return res.status(401).json({ error: 'Credenciales incorrectas' });
  if (!user.active) return res.status(401).json({ error: 'Usuario desactivado. Contacta al administrador.' });
  if (!bcrypt.compareSync(password, user.password)) return res.status(401).json({ error: 'Credenciales incorrectas' });

  db.prepare("UPDATE users SET last_login=datetime('now') WHERE id=?").run(user.id);
  const token = generateToken(user);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role, department_id: user.department_id, see_all_conversations: !!user.see_all_conversations } });
});

router.get('/auth/me', authMiddleware, (req, res) => res.json({ user: req.user }));

// ─── DIAGNÓSTICO (solo en desarrollo) ────────────────────────────────────────
if (process.env.NODE_ENV !== 'production') {
  router.get('/debug/users', authMiddleware, adminOnly, (_req, res) => {
    const users = db.prepare('SELECT id, email, name, role, active, last_login FROM users ORDER BY id').all();
    res.json(users);
  });
}

// ─── WHATSAPP ─────────────────────────────────────────────────────────────────
router.get('/whatsapp/status', authMiddleware, (_req, res) => res.json(getStatus()));

router.post('/whatsapp/request-qr', authMiddleware, async (_req, res) => {
  try {
    waDisconnect();
    res.json({ ok: true });
    setTimeout(() => connectWhatsApp(), 500);
  } catch (e) {
    res.status(500).json({ error: 'Error al solicitar nuevo QR' });
  }
});

router.post('/whatsapp/logout', authMiddleware, adminOnly, async (_req, res) => {
  try {
    waDisconnect();
    const AUTH = './data/whatsapp-auth';
    if (fs.existsSync(AUTH)) fs.rmSync(AUTH, { recursive: true, force: true });
    fs.mkdirSync(AUTH, { recursive: true });
    res.json({ ok: true });
    setTimeout(() => connectWhatsApp(), 500);
  } catch(e) {
    res.status(500).json({ error: 'Error al cerrar sesión' });
  }
});

// ─── ARCHIVOS ESTÁTICOS (servir uploads) ─────────────────────────────────────
// Acepta token como query param (?token=xxx) para que <img src="..."> funcione
// sin necesidad de blob URLs en el frontend.
router.get('/uploads/:filename', (req, res, next) => {
  if (req.query.token && !req.headers['authorization']) {
    req.headers['authorization'] = `Bearer ${req.query.token}`;
  }
  next();
}, authMiddleware, (req, res) => {
  const filename = path.basename(req.params.filename);
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).json({ error: 'Nombre de archivo inválido' });
  }
  const allowedExt = ['.jpg','.jpeg','.png','.gif','.webp','.mp4','.pdf','.ogg','.mp3'];
  const ext = path.extname(filename).toLowerCase();
  if (!allowedExt.includes(ext)) return res.status(400).json({ error: 'Tipo de archivo no permitido' });
  const filePath   = path.resolve('./data/uploads', filename);
  const uploadsDir = path.resolve('./data/uploads');
  if (!filePath.startsWith(uploadsDir)) return res.status(403).json({ error: 'Acceso denegado' });
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Archivo no encontrado' });
  res.sendFile(filePath);
});

// ─── CONVERSACIONES ───────────────────────────────────────────────────────────

// FIX: pasar userId para que el filtro use assigned_to correctamente
router.get('/conversations', authMiddleware, (req, res) => {
  const { status } = req.query;
  const { id: userId, role, department_id, see_all_conversations } = req.user;
  const seeAll = !!see_all_conversations;
  const convs = status
    ? getConversationsByStatus(status, role, department_id, seeAll, userId)
    : getAllConversations(role, department_id, seeAll, userId);
  res.json(convs);
});

// FIX: verificar acceso antes de devolver conversación individual
router.get('/conversations/:id', authMiddleware, (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  res.json(conv);
});

// FIX: verificar acceso antes de devolver mensajes
router.get('/conversations/:id/messages', authMiddleware, (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  res.json(getConversationMessages(req.params.id));
});

// FIX: verificar acceso antes de tomar conversación
router.post('/conversations/:id/take', authMiddleware, (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  const updated = assignToAgent(req.params.id, req.user.id);
  req.io?.emit('conversation:updated', { conversationId: updated.id, conversation: updated });
  res.json(updated);
});

// FIX: verificar acceso antes de enviar mensaje
router.post('/conversations/:id/messages', authMiddleware, async (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Mensaje vacío' });
  if (typeof content !== 'string') return res.status(400).json({ error: 'Formato inválido' });
  if (content.length > 5000) return res.status(400).json({ error: 'Mensaje demasiado largo (máx 5000 caracteres)' });
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  await waSend(conv.phone, content, true); // skipSave=true: la API guarda como 'agent' abajo
  const msg = saveMessage({ conversationId: conv.id, senderType: 'agent', senderId: req.user.id, content });
  req.io?.emit('message:new', { conversationId: conv.id, message: msg });
  res.json(msg);
});

// FIX: verificar acceso antes de devolver al bot
router.post('/conversations/:id/return-to-bot', authMiddleware, (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  const updated = returnToBot(req.params.id);
  req.io?.emit('conversation:updated', { conversationId: updated.id, conversation: updated });
  res.json(updated);
});

// FIX: verificar acceso antes de resolver
router.post('/conversations/:id/resolve', authMiddleware, (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  const updated = resolveConversation(req.params.id);
  req.io?.emit('conversation:updated', { conversationId: updated.id, conversation: updated });
  res.json(updated);
});

// Enviar tabla de amortización manualmente desde el panel de conversaciones
router.post('/conversations/:id/send-amortization', authMiddleware, async (req, res) => {
  const conv = getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'No encontrada' });
  if (!canAccessConversation(conv, req.user))
    return res.status(403).json({ error: 'Sin acceso a esta conversación' });
  try {
    await handleAccountState(
      conv,
      conv.phone,
      conv.phone,
      (jid, msg)  => waSend(jid, msg, true),
      (data)      => saveMessage(data),
      (evt, data) => req.io?.emit(evt, data),
      (convId)    => escalateToAgent(convId)
    );
    res.json({ ok: true });
  } catch (e) {
    console.error('[send-amortization]', e.message);
    res.status(500).json({ error: 'Error al enviar amortización' });
  }
});

router.post('/conversations/:id/escalate', authMiddleware, (req, res) => {
  const conv = escalateToAgent(req.params.id);
  req.io?.emit('conversation:escalated', { conversationId: conv.id, conversation: conv });
  res.json(conv);
});

// ─── BORRAR CONVERSACIÓN (solo admin) ────────────────────────────────────────
router.delete('/conversations/:id', authMiddleware, adminOnly, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID de conversación inválido' });

  const conv = db.prepare('SELECT id FROM conversations WHERE id=?').get(id);
  if (!conv) return res.status(404).json({ error: 'Conversación no encontrada' });

  try {
    db.prepare('DELETE FROM messages WHERE conversation_id=?').run(id);
    db.prepare('DELETE FROM conversation_state WHERE conversation_id=?').run(id);
    db.prepare('DELETE FROM pay_stub_requests WHERE conversation_id=?').run(id);
    db.prepare('DELETE FROM conversations WHERE id=?').run(id);
    req.io?.emit('conversation:deleted', { conversationId: id });
    res.json({ ok: true, deleted: id });
  } catch(e) {
    console.error('Error al borrar conversación:', e.message);
    res.status(500).json({ error: 'Error al borrar la conversación' });
  }
});

// ─── DEPARTAMENTOS ────────────────────────────────────────────────────────────
router.get('/departments',        authMiddleware,            (_req, res) => res.json(getAllDepartments()));
router.post('/departments',       authMiddleware, adminOnly, (req, res)  => {
  try { res.status(201).json(createDepartment(req.body)); } catch(e) { res.status(400).json({ error: e.message }); }
});
router.put('/departments/:id',    authMiddleware, adminOnly, (req, res)  => {
  try { res.json(updateDepartment(req.params.id, req.body)); } catch(e) { res.status(400).json({ error: e.message }); }
});
router.delete('/departments/:id', authMiddleware, adminOnly, (req, res)  => {
  deleteDepartment(req.params.id); res.json({ ok: true });
});

// ─── AGENTES ──────────────────────────────────────────────────────────────────
router.get('/agents',          authMiddleware,            (_req, res) => res.json(getAllAgents()));
router.get('/agents/stats',    authMiddleware,            (_req, res) => res.json(getAgentStats()));
router.post('/agents',         authMiddleware, adminOnly, (req, res)  => {
  try { res.status(201).json(createAgent(req.body)); } catch(e) { res.status(400).json({ error: e.message }); }
});
router.put('/agents/:id',      authMiddleware, adminOnly, (req, res)  => {
  try { res.json(updateAgent(req.params.id, req.body)); } catch(e) { res.status(400).json({ error: e.message }); }
});
router.delete('/agents/:id',   authMiddleware, adminOnly, (req, res)  => {
  if (parseInt(req.params.id) === req.user.id) return res.status(400).json({ error: 'No puedes eliminarte a ti mismo' });
  deleteAgent(req.params.id); res.json({ ok: true });
});

// ─── FAQ ──────────────────────────────────────────────────────────────────────
router.get('/faq',        authMiddleware, (_req, res) => res.json(getAllFAQ()));
router.get('/faq/topics', authMiddleware, (_req, res) => res.json(getFAQTopics()));

router.post('/faq', authMiddleware, adminOnly, upload.single('media'), (req, res) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      data.media_url     = `/api/uploads/${req.file.filename}`;
      data.media_type    = getMediaType(req.file.mimetype);
      data.media_caption = req.body.media_caption || req.file.originalname;
    }
    const faq = createFAQ(data);
    invalidateFAQCache();
    res.status(201).json(faq);
  } catch(e) { res.status(400).json({ error: e.message }); }
});

router.put('/faq/:id', authMiddleware, adminOnly, upload.single('media'), (req, res) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      const current = require('../services/faqService').getAllFAQ().find(f => f.id == req.params.id);
      if (current?.media_url) {
        const oldPath = path.join('./data/uploads', path.basename(current.media_url));
        try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch(e) {}
      }
      data.media_url     = `/api/uploads/${req.file.filename}`;
      data.media_type    = getMediaType(req.file.mimetype);
      data.media_caption = req.body.media_caption || req.file.originalname;
    }
    const faq = updateFAQ(req.params.id, data);
    invalidateFAQCache();
    res.json(faq);
  } catch(e) { res.status(400).json({ error: e.message }); }
});

router.delete('/faq/:id', authMiddleware, adminOnly, (req, res) => {
  deleteFAQ(req.params.id);
  invalidateFAQCache();
  res.json({ ok: true });
});

router.delete('/faq/:id/media', authMiddleware, adminOnly, (req, res) => {
  res.json(removeMedia(req.params.id));
});

// ─── IMPORTACIÓN MASIVA DE FAQ ────────────────────────────────────────────────
router.post('/faq/import', authMiddleware, adminOnly, (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0)
    return res.status(400).json({ error: 'Se requiere un arreglo "items" con al menos un elemento' });

  const results = { created: 0, errors: [] };

  for (const item of items) {
    try {
      if (!item.topic?.trim() || !item.question?.trim() || !item.answer?.trim()) {
        results.errors.push({ item, reason: 'topic, question y answer son requeridos' });
        continue;
      }
      createFAQ({
        topic:         item.topic.trim(),
        question:      item.question.trim(),
        answer:        item.answer.trim(),
        department_id: item.department_id || null,
      });
      results.created++;
    } catch(e) {
      results.errors.push({ item, reason: e.message });
    }
  }

  invalidateFAQCache();
  res.json({ ok: true, created: results.created, errors: results.errors });
});

router.post('/faq/sync', authMiddleware, adminOnly, async (req, res) => {
  await syncFAQFromSheets();
  invalidateFAQCache();
  res.json({ ok: true, faq: getAllFAQ() });
});

router.post('/faq/push', authMiddleware, adminOnly, async (req, res) => {
  await pushFAQToSheets(); res.json({ ok: true });
});

// ─── MÉTRICAS ─────────────────────────────────────────────────────────────────
router.get('/metrics', authMiddleware, (_req, res) => res.json(getDashboardMetrics()));

// GET /metrics/export/csv?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/metrics/export/csv', authMiddleware, adminOnly, (req, res) => {
  const { from, to } = req.query;
  const rows = getConversationsReport({ from, to });

  const headers = [
    'ID Conversación','Fecha Inicio','Fecha Resolución','Contacto','Teléfono',
    'Estado','Agente','Área','Mensajes Bot','Mensajes Agente','Mensajes Usuario',
    'Escalada','Inconforme','Resumen IA',
  ];

  const escape = v => {
    const s = v == null ? '' : String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [
    headers.join(','),
    ...rows.map(r => [
      r.id_conversacion, r.fecha_inicio, r.fecha_resolucion, r.contacto,
      r.telefono, r.estado, r.agente, r.area,
      r.mensajes_bot, r.mensajes_agente, r.mensajes_usuario,
      r.escalada, r.inconforme, r.resumen_ia,
    ].map(escape).join(',')),
  ];

  const filename = `historial_conversaciones_${(from || 'inicio')}_${(to || 'hoy')}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('\uFEFF' + lines.join('\r\n')); // BOM para Excel en español
});

// ─── HERRAMIENTAS ─────────────────────────────────────────────────────────────
router.post('/tools/birthdays/send', authMiddleware, adminOnly, async (_req, res) => {
  await sendBirthdayMessages(); res.json({ ok: true });
});

// ─── Helper ───────────────────────────────────────────────────────────────────
function getMediaType(mimetype) {
  if (mimetype.startsWith('image/'))  return 'image';
  if (mimetype.startsWith('video/'))  return 'video';
  if (mimetype === 'application/pdf') return 'document';
  return 'document';
}

// ─── CUMPLEAÑOS ───────────────────────────────────────────────────────────────
router.get('/birthdays/contacts',   authMiddleware, (_req, res) => res.json(getAllContacts()));
router.get('/birthdays/this-month', authMiddleware, (_req, res) => res.json(getBirthdaysThisMonth()));
router.get('/birthdays/log',        authMiddleware, (_req, res) => res.json(getBirthdayLog(100)));

router.post('/birthdays/sync', authMiddleware, adminOnly, async (_req, res) => {
  const result = await syncFromSheets();
  res.json(result);
});

router.get('/birthdays/template', authMiddleware, (_req, res) => res.json(getTemplate()));

router.put('/birthdays/template', authMiddleware, adminOnly, upload.single('media'), (req, res) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      const current = getTemplate();
      if (current?.media_url) {
        const oldPath = path.join('./data/uploads', path.basename(current.media_url));
        try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch(e) {}
      }
      data.media_url     = `/api/uploads/${req.file.filename}`;
      data.media_type    = req.file.mimetype.startsWith('image/') ? 'image' : req.file.mimetype.startsWith('video/') ? 'video' : 'document';
      data.media_caption = req.body.media_caption || req.file.originalname;
    }
    if (req.body.remove_media === '1') {
      data.media_url = null; data.media_type = null; data.media_caption = null;
    }
    const tpl = updateTemplate(data);
    restartCron();
    res.json(tpl);
  } catch(e) { res.status(400).json({ error: e.message }); }
});

router.delete('/birthdays/template/media', authMiddleware, adminOnly, (req, res) => {
  res.json(updateTemplate({ media_url: null, media_type: null, media_caption: null }));
});

router.post('/birthdays/test',       authMiddleware, adminOnly, async (_req, res) => res.json(await sendBirthdayMessages(true)));
router.post('/birthdays/send-today', authMiddleware, adminOnly, async (_req, res) => { const r = await sendBirthdayMessages(false); await res.json(r); });

// ─── CONFIGURACIÓN DEL SISTEMA ───────────────────────────────────────────────
router.get('/config', authMiddleware, (_req, res) => res.json(getAllConfig()));

router.put('/config', authMiddleware, adminOnly, upload.single('logo'), (req, res) => {
  try {
    const updates = { ...req.body };
    if (req.file) updates.platform_logo = `/api/uploads/${req.file.filename}`;
    if (req.body.remove_logo === '1') updates.platform_logo = '';
    const config = updateMultipleConfig(updates);
    req.io?.emit('config:updated', config);
    res.json(config);
  } catch(e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/config/icon', authMiddleware, adminOnly, iconUpload.single('icon'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' });
  try {
    const iconUrl = saveIcon(req.file.buffer, req.file.mimetype, req.file.originalname);
    res.json({ icon_url: iconUrl });
  } catch(e) { res.status(400).json({ error: e.message }); }
});

router.get('/config/icon/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filePath = path.resolve('./data/icons', filename);
  const iconsDir = path.resolve('./data/icons');
  if (!filePath.startsWith(iconsDir)) return res.status(403).json({ error: 'Acceso denegado' });
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Icono no encontrado' });
  res.sendFile(filePath);
});

router.delete('/config/icon', authMiddleware, adminOnly, (_req, res) => {
  setConfig('platform_icon', '');
  res.json({ ok: true });
});

// ─── CONFIGURACIÓN DE PRÉSTAMOS ─────────────────────────────────────────────
router.get('/loan-config', authMiddleware, adminOnly, (_req, res) => {
  res.json({ content: getLoanConfigText() });
});

router.put('/loan-config', authMiddleware, adminOnly, (req, res) => {
  const { content } = req.body;
  if (typeof content !== 'string') return res.status(400).json({ error: 'content debe ser texto' });
  const ok = setLoanConfigText(content);
  if (ok) res.json({ ok: true });
  else res.status(500).json({ error: 'Error al guardar' });
});

// ─── TALONES DE PAGO ──────────────────────────────────────────────────────────
router.get('/pay-stubs/:conversationId', authMiddleware, (req, res) => {
  const request = db.prepare('SELECT * FROM pay_stub_requests WHERE conversation_id=?').get(req.params.conversationId);
  res.json(request || null);
});

// ─── BASE DE CONOCIMIENTO — PROGRAMAS (RAG) ───────────────────────────────────

// GET /programs — lista todos los programas
router.get('/programs', authMiddleware, adminOnly, (_req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  try { res.json(ragService.getAllPrograms()); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// POST /programs — crear programa
router.post('/programs', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const { name, description, status } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'El nombre es requerido' });
  if (name.length > 200) return res.status(400).json({ error: 'Nombre demasiado largo (máx 200 caracteres)' });
  if (status && !['active','inactive'].includes(status))
    return res.status(400).json({ error: 'status debe ser "active" o "inactive"' });
  try { res.status(201).json(ragService.createProgram({ name, description, status })); }
  catch(e) { res.status(400).json({ error: e.message }); }
});

// PUT /programs/:id — editar programa
router.put('/programs/:id', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  const { name, description, status } = req.body;
  if (status && !['active','inactive'].includes(status))
    return res.status(400).json({ error: 'status debe ser "active" o "inactive"' });
  try { res.json(ragService.updateProgram(id, { name, description, status })); }
  catch(e) { res.status(400).json({ error: e.message }); }
});

// DELETE /programs/:id — eliminar programa y sus documentos
router.delete('/programs/:id', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  try { res.json(ragService.deleteProgram(id)); }
  catch(e) { res.status(400).json({ error: e.message }); }
});

// GET /programs/:id/documents — listar documentos del programa
router.get('/programs/:id/documents', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  try { res.json(ragService.getDocumentsByProgram(id)); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// GET /programs/:id/audit — auditoría de un programa
router.get('/programs/:id/audit', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  try { res.json(ragService.auditProgram(id)); }
  catch(e) { res.status(400).json({ error: e.message }); }
});

// GET /knowledge-base/audit — auditoría global
router.get('/knowledge-base/audit', authMiddleware, adminOnly, (_req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  try { res.json(ragService.auditKnowledgeBase()); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// POST /programs/:id/documents — subir documento y procesar automáticamente
router.post('/programs/:id/documents', authMiddleware, adminOnly,
  documentUpload.single('file'),
  async (req, res) => {
    if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
    const programId = parseInt(req.params.id, 10);
    if (!programId || isNaN(programId)) return res.status(400).json({ error: 'ID inválido' });

    const program = ragService.getProgramById(programId);
    if (!program) return res.status(404).json({ error: 'Programa no encontrado' });
    if (!req.file) return res.status(400).json({ error: 'Se requiere un archivo (PDF, TXT o DOCX)' });

    const title = (req.body.title || req.file.originalname).slice(0, 300);
    const fileUrl = `/data/documents/${req.file.filename}`;
    const replaceExisting = req.body.replaceExisting === '1' || req.body.replaceExisting === 'true';

    try {
      let replaced = [];
      if (replaceExisting) {
        const existingDocs = ragService.getDocumentsByProgram(programId);
        for (const doc of existingDocs) {
          replaced.push(ragService.deleteDocument(doc.id));
        }
      }

      const doc = ragService.createDocumentRecord({ programId, title, fileUrl });

      ragService.processDocument(doc.id, programId, req.file.path, req.file.mimetype)
        .then(r => console.log(`[RAG] ✅ Doc #${doc.id}: ${r.chunks} chunks procesados`))
        .catch(e => console.error(`[RAG] ❌ Error procesando doc #${doc.id}:`, e.message));

      res.status(201).json({
        ...doc,
        processing: true,
        replaceExisting,
        replacedDocuments: replaced,
        message: replaceExisting
          ? 'Documento reemplazado y procesamiento en curso.'
          : 'Documento subido. Procesamiento en curso (puede tardar unos segundos).',
      });
    } catch(e) { res.status(500).json({ error: e.message }); }
  }
);

// DELETE /documents/:id — eliminar documento y sus chunks
router.delete('/documents/:id', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  try { res.json(ragService.deleteDocument(id)); }
  catch(e) { res.status(400).json({ error: e.message }); }
});

// GET /knowledge-base/stats — estadísticas generales
router.get('/knowledge-base/stats', authMiddleware, adminOnly, (_req, res) => {
  try {
    const programs  = db.prepare("SELECT COUNT(*) as t FROM programs").get();
    const active    = db.prepare("SELECT COUNT(*) as t FROM programs WHERE status='active'").get();
    const docs      = db.prepare("SELECT COUNT(*) as t FROM documents").get();
    const chunks    = db.prepare("SELECT COUNT(*) as t FROM document_chunks").get();
    const embedded  = db.prepare("SELECT COUNT(*) as t FROM document_chunks WHERE embedding IS NOT NULL").get();
    res.json({
      programs:       programs.t,
      activePrograms: active.t,
      documents:      docs.t,
      chunks:         chunks.t,
      embeddedChunks: embedded.t,
      embeddingReady: embedded.t === chunks.t && chunks.t > 0,
    });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// POST /documents/:id/reprocess
router.post('/documents/:id/reprocess', authMiddleware, adminOnly, async (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });

  const doc = ragService.getDocumentById(id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });

  if (!doc.file_url) return res.status(400).json({ error: 'El documento no tiene archivo asociado' });

  const filePath = path.join('./data/documents', path.basename(doc.file_url));

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({
      error: 'Archivo físico no encontrado. Por favor elimina el documento y vuélvelo a subir.',
    });
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.pdf':  'application/pdf',
    '.txt':  'text/plain',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  const mimeType = mimeMap[ext] || 'text/plain';

  res.json({ ok: true, message: 'Reprocesamiento iniciado. Puede tardar unos segundos.' });

  ragService.processDocument(doc.id, doc.program_id, filePath, mimeType)
    .then(r => console.log(`[RAG] ✅ Reprocesado doc #${doc.id}: ${r.chunks} chunks`))
    .catch(e => console.error(`[RAG] ❌ Error reprocesando doc #${doc.id}:`, e.message));
});

// ─── FIN BASE DE CONOCIMIENTO ─────────────────────────────────────────────────

// ─── NOTIFICACIONES DE PRÉSTAMOS ──────────────────────────────────────────────
const {
  syncAndSendLoanNotifications,
  getPendingLoans,
  getLoanNotificationLog,
  getLoanNotificationStats,
  pauseLoanNotifications,
  resumeLoanNotifications,
  isPaused: isLoansPaused,
  getLoanTemplate,
  saveLoanTemplate,
  getLoanDataFromSheets,
  invalidateLoansCache,
  updateLoanAmortization,
} = require('../services/loanNotificationService');

// GET /api/loans/pending — lista de préstamos pendientes de notificar
router.get('/loans/pending', authMiddleware, adminOnly, async (_req, res) => {
  try {
    const pending = await getPendingLoans();
    const paused  = isLoansPaused();
    res.json({ pending, paused });
  } catch(e) {
    console.error('[loans/pending]', e.message || e);
    res.status(500).json({ error: e.message || 'Error interno al cargar préstamos pendientes' });
  }
});

// POST /api/loans/sync-and-send — enviar todos los pendientes
router.post('/loans/sync-and-send', authMiddleware, adminOnly, async (_req, res) => {
  try {
    invalidateLoansCache();
    const result = await syncAndSendLoanNotifications({ sendToAll: true });
    res.json(result);
  } catch(e) {
    console.error('[loans/sync-and-send]', e.message || e);
    res.status(500).json({ error: e.message || 'Error interno al enviar notificaciones' });
  }
});

// POST /api/loans/send-selected — enviar IDs específicos
router.post('/loans/send-selected', authMiddleware, adminOnly, async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0)
    return res.status(400).json({ error: 'ids debe ser un array no vacío' });
  try {
    invalidateLoansCache();
    const result = await syncAndSendLoanNotifications({ specificIds: ids });
    res.json(result);
  } catch(e) {
    console.error('[loans/send-selected]', e.message || e);
    res.status(500).json({ error: e.message || 'Error interno al enviar notificaciones' });
  }
});

// POST /api/loans/pause
router.post('/loans/pause', authMiddleware, adminOnly, (_req, res) => {
  try {
    res.json(pauseLoanNotifications());
  } catch(e) {
    console.error('[loans/pause]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al pausar notificaciones' });
  }
});

// POST /api/loans/resume
router.post('/loans/resume', authMiddleware, adminOnly, (_req, res) => {
  try {
    res.json(resumeLoanNotifications());
  } catch(e) {
    console.error('[loans/resume]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al reanudar notificaciones' });
  }
});

// POST /api/loans/send-amortization-by-folio — envío manual desde Historial de Préstamos
router.post('/loans/send-amortization-by-folio', authMiddleware, async (req, res) => {
  const { folio } = req.body;
  if (!folio) return res.status(400).json({ error: 'folio es requerido' });
  try {
    const loans = await getLoanDataFromSheets();
    const userLoans = loans.filter(l => (l.folio || l.nombre) === folio);
    const phone = userLoans.find(l => l.whatsapp && l.whatsapp !== 'SIN_TELEFONO')?.whatsapp;
    if (!phone) return res.status(404).json({ error: 'No se encontró número de WhatsApp para este usuario' });
    const conv = getOrCreateConversation(phone, phone);
    await handleAccountState(
      conv,
      phone,
      phone,
      (jid, msg)  => waSend(jid, msg, true),
      (data)      => saveMessage(data),
      (evt, data) => req.io?.emit(evt, data),
      (convId)    => escalateToAgent(convId)
    );
    res.json({ ok: true });
  } catch (e) {
    console.error('[send-amortization-by-folio]', e.message);
    res.status(500).json({ error: 'Error al enviar amortización' });
  }
});

// ─── CATÁLOGO DE PRÉSTAMOS (Historial desde Sheets) ──────────────────────────

// GET /api/loans/catalog/users — lista de usuarios únicos (col E) desde Sheets
router.get('/loans/catalog/users', authMiddleware, adminOnly, async (_req, res) => {
  try {
    const loans = await getLoanDataFromSheets();
    const userMap = new Map();
    for (const loan of loans) {
      const key = loan.folio || loan.nombre;
      if (!userMap.has(key)) {
        userMap.set(key, { nombre: loan.nombre, folio: key, total_prestamos: 0 });
      }
      userMap.get(key).total_prestamos++;
    }
    const users = Array.from(userMap.values())
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    res.json(users);
  } catch(e) {
    console.error('[loans/catalog/users]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar usuarios' });
  }
});

// GET /api/loans/catalog/by-user?folio=X — préstamos de un usuario (sin amortización)
router.get('/loans/catalog/by-user', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { folio } = req.query;
    if (!folio) return res.status(400).json({ error: 'folio es requerido' });
    const loans = await getLoanDataFromSheets();
    const userLoans = loans
      .filter(l => (l.folio || l.nombre) === folio)
      .map(({ amortizacion, ...rest }) => rest)
      .sort((a, b) => {
        // Ordenar por fecha_autorizacion descendente
        const da = a.fecha_autorizacion || '';
        const db2 = b.fecha_autorizacion || '';
        return db2.localeCompare(da);
      });
    res.json(userLoans);
  } catch(e) {
    console.error('[loans/catalog/by-user]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar préstamos del usuario' });
  }
});

// PUT /api/loans/catalog/:loanId/amortization — editar tabla de amortización en Sheets
router.put('/loans/catalog/:loanId/amortization', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { updates = [], additions = [], lastSheetRow = null } = req.body;
    const loanId = req.params.loanId;

    // Validar updates
    for (const u of updates) {
      if (!u._sheet_row || typeof u._sheet_row !== 'number')
        return res.status(400).json({ error: `update inválido: _sheet_row requerido (número)` });
      if (!u.fecha || !u.cuota)
        return res.status(400).json({ error: `update inválido: fecha y cuota requeridos` });
    }
    // Validar additions
    for (const a of additions) {
      if (!a.fecha || !a.cuota)
        return res.status(400).json({ error: `addition inválida: fecha y cuota requeridos` });
    }
    // Validar lastSheetRow
    if (additions.length > 0 && lastSheetRow !== null && typeof lastSheetRow !== 'number')
      return res.status(400).json({ error: 'lastSheetRow debe ser un número' });

    const result = await updateLoanAmortization(loanId, updates, additions, lastSheetRow);
    res.json(result);
  } catch(e) {
    console.error('[loans/catalog/:loanId/amortization PUT]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al guardar cambios en la hoja' });
  }
});

// GET /api/loans/catalog/:loanId — amortización completa de un préstamo
router.get('/loans/catalog/:loanId', authMiddleware, adminOnly, async (req, res) => {
  try {
    const loans = await getLoanDataFromSheets();
    const loan  = loans.find(l => String(l.loan_id) === String(req.params.loanId));
    if (!loan) return res.status(404).json({ error: 'Préstamo no encontrado' });
    res.json(loan);
  } catch(e) {
    console.error('[loans/catalog/:loanId]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar préstamo' });
  }
});

// GET /api/loans/validate/all — todos los préstamos con inconsistencias detectadas
router.get('/loans/validate/all', authMiddleware, adminOnly, async (_req, res) => {
  try {
    const loans = await getLoanDataFromSheets();
    const MARGIN = 1;

    function parseNum(str) {
      const n = parseFloat(String(str || '').replace(/[^0-9.]/g, ''));
      return isNaN(n) ? 0 : n;
    }

    const results = [];
    for (const loan of loans) {
      const alerts = [];
      const rowCount  = loan.row_count ?? 0;
      const plazoNum  = parseFloat(loan.plazo) || 0;
      const totalAPagar = parseNum(loan.total_a_pagar);
      const cantidad    = parseNum(loan.cantidad);
      const colM        = parseNum(loan.col_m);
      const colQ        = parseFloat(loan.col_q) || 0;
      const sumN        = loan.sum_col_n ?? 0;
      const sumO        = loan.sum_col_o ?? 0;
      const sumB        = loan.sum_col_b ?? 0;

      if (plazoNum > 0 && plazoNum !== rowCount)
        alerts.push({ regla: 1, msg: `Plazo ${plazoNum} ≠ filas ${rowCount}` });

      if (totalAPagar > 0 && sumO > 0 && Math.abs(sumO - totalAPagar) > MARGIN)
        alerts.push({ regla: 2, msg: `Suma col O ${sumO.toFixed(2)} ≠ total a pagar ${totalAPagar.toFixed(2)}` });

      if (colM > 0 && sumN > 0 && Math.abs(sumN - colM) > MARGIN)
        alerts.push({ regla: 3, msg: `Suma col N ${sumN.toFixed(2)} ≠ col M ${colM.toFixed(2)}` });

      if (colM > 0 && cantidad > 0 && totalAPagar > 0 && Math.abs(colM + cantidad - totalAPagar) > MARGIN)
        alerts.push({ regla: 4, msg: `Col M ${colM.toFixed(2)} + monto ${cantidad.toFixed(2)} = ${(colM+cantidad).toFixed(2)} ≠ total ${totalAPagar.toFixed(2)}` });

      if (colQ > 0 && colQ !== rowCount)
        alerts.push({ regla: 5, msg: `Col Q ${colQ} ≠ filas ${rowCount}` });

      if (sumB > 0 && totalAPagar > 0 && Math.abs(sumB - totalAPagar) > MARGIN)
        alerts.push({ regla: 6, msg: `Suma col B ${sumB.toFixed(2)} ≠ total a pagar ${totalAPagar.toFixed(2)}` });

      if (alerts.length > 0) {
        results.push({
          loan_id:       loan.loan_id,
          nombre:        loan.nombre,
          fondo:         loan.fondo,
          estatus:       loan.estatus,
          plazo:         loan.plazo,
          cantidad:      loan.cantidad,
          total_a_pagar: loan.total_a_pagar,
          col_m:         loan.col_m,
          col_q:         loan.col_q,
          row_count:     loan.row_count,
          alerts,
        });
      }
    }

    res.json({ total: results.length, items: results });
  } catch(e) {
    console.error('[loans/validate/all]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al validar préstamos' });
  }
});

// POST /api/loans/sync — fuerza relecura de "HISTORIAL P V2" limpiando el caché
router.post('/loans/sync', authMiddleware, adminOnly, async (_req, res) => {
  try {
    invalidateLoansCache();
    const loans = await getLoanDataFromSheets();
    res.json({
      ok: true,
      synced_at: new Date().toISOString(),
      total_prestamos: loans.length,
    });
  } catch(e) {
    console.error('[loans/sync]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al sincronizar con Google Sheets' });
  }
});

// GET /api/loans/history — historial con filtros y paginación
router.get('/loans/history', authMiddleware, adminOnly, (req, res) => {
  try {
    const page      = Math.max(1, parseInt(req.query.page)  || 1);
    const limit     = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset    = (page - 1) * limit;
    const status    = req.query.status    || null;
    const search    = req.query.search    || null;
    const date_from = req.query.date_from || null;
    const date_to   = req.query.date_to   || null;

    const conditions = [];
    const params     = [];

    if (status) { conditions.push('status = ?'); params.push(status); }
    if (search) {
      conditions.push('(nombre LIKE ? OR loan_id LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (date_from) { conditions.push("DATE(sent_at) >= DATE(?)"); params.push(date_from); }
    if (date_to)   { conditions.push("DATE(sent_at) <= DATE(?)"); params.push(date_to); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = db.prepare(`SELECT COUNT(*) as t FROM loan_notification_log ${where}`).get(...params);
    const rows     = db.prepare(`SELECT * FROM loan_notification_log ${where} ORDER BY sent_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);

    res.json({
      data:       rows,
      total:      countRow ? countRow.t : 0,
      page,
      limit,
      totalPages: Math.ceil((countRow ? countRow.t : 0) / limit),
    });
  } catch(e) {
    console.error('[loans/history]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar historial' });
  }
});

// GET /api/loans/log
router.get('/loans/log', authMiddleware, adminOnly, (_req, res) => {
  try {
    res.json(getLoanNotificationLog(100));
  } catch(e) {
    console.error('[loans/log]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar historial' });
  }
});

// GET /api/loans/stats
router.get('/loans/stats', authMiddleware, adminOnly, (_req, res) => {
  try {
    res.json(getLoanNotificationStats());
  } catch(e) {
    console.error('[loans/stats]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar estadísticas' });
  }
});

// GET /api/loans/template — obtener plantilla de mensaje
router.get('/loans/template', authMiddleware, adminOnly, (_req, res) => {
  try {
    res.json({ template: getLoanTemplate() });
  } catch(e) {
    console.error('[loans/template GET]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al cargar plantilla' });
  }
});

// PUT /api/loans/template — guardar plantilla de mensaje
router.put('/loans/template', authMiddleware, adminOnly, (req, res) => {
  const { template } = req.body;
  if (typeof template !== 'string' || !template.trim())
    return res.status(400).json({ error: 'El campo template es requerido' });
  try {
    res.json(saveLoanTemplate(template));
  } catch(e) {
    console.error('[loans/template PUT]', e.message || e);
    res.status(500).json({ error: e.message || 'Error al guardar plantilla' });
  }
});

// ─── ESTADO DE CUENTA — KEYWORDS ──────────────────────────────────────────────

const DEFAULT_ACCOUNT_STATE_KEYWORDS = [
  'estado de cuenta', 'estado cuenta', 'esto de cuenta',
  'ésto de cuenta', 'estdo de cuenta', 'como voy',
  'cómo voy', 'cuanto debo', 'cuánto debo', 'mis pagos',
  'ver mis pagos', 'mis abonos', 'saldo pendiente',
  'cuotas pendientes', 'historial de pagos',
  'estado del prestamo', 'estado del préstamo',
  'mis adeudos', 'ver mis adeudos', 'estadito',
  'cuanto me falta', 'cuánto me falta',
];

// GET /api/account-state/keywords
router.get('/account-state/keywords', authMiddleware, (req, res) => {
  try {
    const row = db.prepare("SELECT value FROM system_config WHERE key='account_state_keywords'").get();
    const keywords = row && row.value
      ? JSON.parse(row.value)
      : DEFAULT_ACCOUNT_STATE_KEYWORDS;
    res.json({ keywords });
  } catch(e) {
    console.error('[account-state/keywords GET]', e.message || e);
    res.status(500).json({ error: 'Error al cargar keywords' });
  }
});

// PUT /api/account-state/keywords
router.put('/account-state/keywords', authMiddleware, (req, res) => {
  const { keywords } = req.body;
  if (!Array.isArray(keywords))
    return res.status(400).json({ error: 'keywords debe ser un array' });
  if (keywords.length > 200)
    return res.status(400).json({ error: 'Máximo 200 keywords permitidas' });
  for (const kw of keywords) {
    if (typeof kw !== 'string' || !kw.trim())
      return res.status(400).json({ error: 'Cada keyword debe ser un string no vacío' });
    if (kw.length > 100)
      return res.status(400).json({ error: `Keyword demasiado larga (máx 100 chars): "${kw.slice(0, 30)}..."` });
  }
  try {
    const exists = db.prepare("SELECT id FROM system_config WHERE key='account_state_keywords'").get();
    if (exists) {
      db.prepare("UPDATE system_config SET value=?, updated_at=datetime('now') WHERE key='account_state_keywords'").run(JSON.stringify(keywords));
    } else {
      db.prepare("INSERT INTO system_config (key, value) VALUES ('account_state_keywords', ?)").run(JSON.stringify(keywords));
    }
    reloadKeywords();
    res.json({ ok: true, keywords });
  } catch(e) {
    console.error('[account-state/keywords PUT]', e.message || e);
    res.status(500).json({ error: 'Error al guardar keywords' });
  }
});

// ─── PERMISOS DE PANTALLAS ────────────────────────────────────────────────────
const SYSTEM_SCREENS = [
  { key: 'conversations',     label: 'Conversaciones'      },
  { key: 'metrics',           label: 'Métricas'            },
  { key: 'agents',            label: 'Agentes'             },
  { key: 'faq',               label: 'FAQ'                 },
  { key: 'prestamos',         label: '$ Préstamos'         },
  { key: 'loan-notifications',label: 'Notif. Préstamos'    },
  { key: 'account-state',     label: 'Estado de Cuenta'   },
  { key: 'birthdays',         label: 'Cumpleaños'          },
  { key: 'whatsapp',          label: 'WhatsApp'            },
  { key: 'knowledge-base',    label: 'Base de Conocimiento'},
  { key: 'prompt-ia',         label: 'Prompt IA'           },
  { key: 'settings',          label: 'Configuración'       },
];

function getScreensForUser(userId) {
  const rows = db.prepare(
    'SELECT screen_key, allowed FROM agent_screen_permissions WHERE user_id = ?'
  ).all(userId);
  const map = {};
  rows.forEach(r => { map[r.screen_key] = r.allowed === 1; });
  return SYSTEM_SCREENS.map(s => ({
    key:     s.key,
    label:   s.label,
    allowed: map[s.key] !== undefined ? map[s.key] : true,
  }));
}

// GET /api/screen-permissions/my — permisos del usuario autenticado
router.get('/screen-permissions/my', authMiddleware, (req, res) => {
  try {
    const screens = getScreensForUser(req.user.id);
    res.json({ screens });
  } catch(e) {
    console.error('[screen-permissions/my]', e.message || e);
    res.status(500).json({ error: 'Error al cargar permisos' });
  }
});

// GET /api/screen-permissions/:userId — permisos de un agente (solo admin)
router.get('/screen-permissions/:userId', authMiddleware, adminOnly, (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!userId) return res.status(400).json({ error: 'userId inválido' });
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId);
    if (!user) return res.status(404).json({ error: 'Agente no encontrado' });
    const screens = getScreensForUser(userId);
    res.json({ screens });
  } catch(e) {
    console.error('[screen-permissions GET]', e.message || e);
    res.status(500).json({ error: 'Error al cargar permisos' });
  }
});

// PUT /api/screen-permissions/:userId — guardar permisos de un agente (solo admin)
router.put('/screen-permissions/:userId', authMiddleware, adminOnly, (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!userId) return res.status(400).json({ error: 'userId inválido' });
    const { screens } = req.body;
    if (!Array.isArray(screens)) return res.status(400).json({ error: 'screens debe ser un array' });
    const upsert = db.prepare(
      `INSERT INTO agent_screen_permissions (user_id, screen_key, allowed, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, screen_key) DO UPDATE SET allowed = excluded.allowed, updated_at = excluded.updated_at`
    );
    for (const s of screens) {
      if (s.key) upsert.run(userId, s.key, s.allowed ? 1 : 0);
    }
    res.json({ ok: true });
  } catch(e) {
    console.error('[screen-permissions PUT]', e.message || e);
    res.status(500).json({ error: 'Error al guardar permisos' });
  }
});

module.exports = router;
