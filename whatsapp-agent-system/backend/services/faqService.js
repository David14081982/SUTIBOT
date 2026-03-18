// services/faqService.js
const Fuse = require('fuse.js');
const { db } = require('../models/database');

const DISCONFORM_KEYWORDS = [
  'queja','mal servicio','no sirve','quiero hablar con alguien',
  'muy mal','pésimo','horrible','reclamo','no funciona',
  'estoy molesto','enojado','decepcionado','no me ayudaron',
  'problema','falla','defectuoso','no resolvieron',
];

function getAllFAQ() {
  return db.prepare(`
    SELECT f.*, d.name as department_name, d.color as department_color
    FROM faq f
    LEFT JOIN departments d ON d.id = f.department_id
    WHERE f.active = 1
    ORDER BY f.topic, f.id
  `).all();
}

function searchFAQ(userMessage) {
  const faqs = getAllFAQ();
  if (!faqs.length) return null;

  const fuse = new Fuse(faqs, {
    keys: ['question','topic'],
    threshold: 0.45,
    includeScore: true,
    minMatchCharLength: 3,
  });

  const results = fuse.search(userMessage);
  if (results.length > 0 && results[0].score < 0.45) return results[0].item;

  const msg = userMessage.toLowerCase();
  for (const faq of faqs) {
    const keywords = faq.question.toLowerCase().split(' ').filter(w => w.length > 3);
    if (keywords.filter(k => msg.includes(k)).length >= 2) return faq;
  }
  return null;
}

function detectDepartmentFromMessage(userMessage) {
  const faqs = getAllFAQ();
  if (!faqs.length) return null;
  const fuse = new Fuse(faqs, { keys: ['question','topic'], threshold: 0.6, includeScore: true });
  const results = fuse.search(userMessage);
  if (results.length > 0 && results[0].item.department_id) return results[0].item.department_id;
  return null;
}

function detectDisconformity(message) {
  return DISCONFORM_KEYWORDS.some(kw => message.toLowerCase().includes(kw));
}

function generateConversationSummary(messages) {
  if (!messages || !messages.length) return 'Sin mensajes previos.';
  const userMsgs = messages.filter(m => m.sender_type === 'user').map(m => m.content);
  const botMsgs  = messages.filter(m => m.sender_type === 'bot');
  const lastMsg  = userMsgs[userMsgs.length - 1] || '';
  if (userMsgs.length === 1) return `El cliente envió: "${lastMsg.substring(0,80)}" y el bot no encontró respuesta.`;
  const topics = [];
  for (const msg of userMsgs) {
    const found = searchFAQ(msg);
    if (found && !topics.includes(found.topic)) topics.push(found.topic);
  }
  const topicStr = topics.length ? `sobre: ${topics.join(', ')}` : 'sin tema identificado';
  return `El cliente realizó ${userMsgs.length} pregunta(s) ${topicStr}. El bot respondió ${botMsgs.length} vez/veces. Última consulta: "${lastMsg.substring(0,60)}..."`;
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

function createFAQ({ topic, question, answer, department_id, media_url, media_type, media_caption }) {
  db.prepare(`
    INSERT INTO faq (topic, question, answer, department_id, media_url, media_type, media_caption, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'dashboard')
  `).run(
    topic.trim(), question.trim(), answer.trim(),
    department_id || null,
    media_url || null, media_type || null, media_caption || null
  );
  return db.prepare(`
    SELECT f.*, d.name as department_name FROM faq f
    LEFT JOIN departments d ON d.id=f.department_id
    WHERE f.topic=? AND f.question=? ORDER BY f.id DESC LIMIT 1
  `).get(topic.trim(), question.trim());
}

function updateFAQ(id, { topic, question, answer, active, department_id, media_url, media_type, media_caption }) {
  const cur = db.prepare('SELECT * FROM faq WHERE id=?').get(id);
  if (!cur) return null;
  db.prepare(`
    UPDATE faq SET
      topic=?, question=?, answer=?, active=?, department_id=?,
      media_url=?, media_type=?, media_caption=?,
      updated_at=datetime('now')
    WHERE id=?
  `).run(
    topic         ?? cur.topic,
    question      ?? cur.question,
    answer        ?? cur.answer,
    active !== undefined ? (active ? 1 : 0) : cur.active,
    department_id !== undefined ? (department_id || null) : cur.department_id,
    media_url     !== undefined ? (media_url || null)     : cur.media_url,
    media_type    !== undefined ? (media_type || null)    : cur.media_type,
    media_caption !== undefined ? (media_caption || null) : cur.media_caption,
    id
  );
  return db.prepare('SELECT * FROM faq WHERE id=?').get(id);
}

function deleteFAQ(id) {
  return db.prepare('UPDATE faq SET active=0 WHERE id=?').run(id);
}

function getFAQTopics() {
  return db.prepare('SELECT DISTINCT topic FROM faq WHERE active=1 ORDER BY topic').all().map(r => r.topic);
}

// Eliminar archivo de media de un FAQ
function removeMedia(id) {
  const faq = db.prepare('SELECT media_url FROM faq WHERE id=?').get(id);
  if (faq?.media_url) {
    const fs   = require('fs');
    const path = require('path');
    const filePath = path.join('./data/uploads', path.basename(faq.media_url));
    try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch(e) {}
  }
  db.prepare('UPDATE faq SET media_url=NULL, media_type=NULL, media_caption=NULL WHERE id=?').run(id);
  return db.prepare('SELECT * FROM faq WHERE id=?').get(id);
}

module.exports = {
  getAllFAQ, searchFAQ, detectDepartmentFromMessage,
  detectDisconformity, generateConversationSummary,
  createFAQ, updateFAQ, deleteFAQ, getFAQTopics, removeMedia,
};
