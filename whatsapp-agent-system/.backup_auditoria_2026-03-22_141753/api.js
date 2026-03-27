// routes/api.js
const express = require('express');
const bcrypt  = require('bcryptjs');
const path    = require('path');
const fs      = require('fs');
const router  = express.Router();

const { db }                                       = require('../models/database');
const { getAllConfig, setConfig, updateMultipleConfig, saveIcon, getConfig } = require('../services/configService');
const { getAgentDisplayName }                      = require('../services/conversationService');
const { generateToken, authMiddleware, adminOnly } = require('../middleware/auth');
const upload                                       = require('../middleware/upload');
const { invalidateFAQCache }                       = require('../services/whatsappClient');
const { getLoanConfigText, setLoanConfigText }     = require('../services/flowService');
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
const { getDashboardMetrics }                      = require('../services/analyticsService');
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
router.get('/uploads/:filename', authMiddleware, (req, res) => {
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
  await waSend(conv.phone, content);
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

// POST /programs/:id/documents — subir documento y procesar automáticamente
router.post('/programs/:id/documents', authMiddleware, adminOnly,
  (req, res, next) => {
    documentUpload.single('file')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message });
      next();
    });
  },
  async (req, res) => {
    if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
    const programId = parseInt(req.params.id, 10);
    if (!programId || isNaN(programId)) return res.status(400).json({ error: 'ID de programa inválido' });
    const program = ragService.getProgramById(programId);
    if (!program) return res.status(404).json({ error: 'Programa no encontrado' });
    if (!req.file) return res.status(400).json({ error: 'Se requiere un archivo (PDF, TXT o DOCX)' });

    const title   = (req.body.title || req.file.originalname).slice(0, 300);
    const fileUrl = `/data/documents/${req.file.filename}`;

    try {
      const doc = ragService.createDocumentRecord({ programId, title, fileUrl });

      // Procesar en segundo plano — no bloquear la respuesta HTTP
      ragService.processDocument(doc.id, programId, req.file.path, req.file.mimetype)
        .then(r => console.log(`[RAG] ✅ Doc #${doc.id}: ${r.chunks} chunks procesados`))
        .catch(e => console.error(`[RAG] ❌ Error procesando doc #${doc.id}:`, e.message));

      res.status(201).json({
        ...doc,
        processing: true,
        message: 'Documento subido. Procesamiento en curso (puede tardar unos segundos).',
      });
    } catch(e) { res.status(500).json({ error: e.message }); }
  }
);

// GET /programs/:id/prompt — obtener prompt del programa
router.get('/programs/:id/prompt', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  try {
    const program = ragService.getProgramById(id);
    if (!program) return res.status(404).json({ error: 'Programa no encontrado' });
    res.json({ id: program.id, name: program.name, custom_prompt: program.custom_prompt || '' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// PUT /programs/:id/prompt — guardar prompt del programa
router.put('/programs/:id/prompt', authMiddleware, adminOnly, (req, res) => {
  if (!ragService) return res.status(503).json({ error: 'Servicio RAG no disponible' });
  const id = parseInt(req.params.id, 10);
  if (!id || isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
  const { custom_prompt } = req.body;
  if (typeof custom_prompt !== 'string') return res.status(400).json({ error: 'custom_prompt debe ser texto' });
  try {
    const { db } = require('../models/database');
    db.prepare(`UPDATE programs SET custom_prompt=?, updated_at=datetime('now') WHERE id=?`).run(custom_prompt.trim() || null, id);
    const program = ragService.getProgramById(id);
    res.json({ ok: true, id: program.id, name: program.name, custom_prompt: program.custom_prompt || '' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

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

module.exports = router;
