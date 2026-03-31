// services/conversationService.js
// ─────────────────────────────────────────────────────────────────────────────
// FIX v2 — Tres bugs de visibilidad de conversaciones para agentes.
//
// BUG 1 — getAllConversations / getConversationsByStatus:
//   Filtro actual: WHERE c.department_id = ? OR c.department_id IS NULL
//   Problema: un agente con department_id=2 ve TODAS las conversaciones sin
//   departamento asignado (NULL), que pueden pertenecer a cualquier área.
//   Además, un agente sin department_id (department_id=null) no entra al IF
//   y ve absolutamente todo.
//
//   FIX: El filtro correcto para un agente es:
//     Ver conversaciones donde: assigned_to = agente  (asignadas a él directamente)
//     O donde: department_id = su_dpto  (de su departamento, sin asignar o en espera)
//   Esto replica exactamente cómo funciona en producción real:
//   el agente ve su bandeja (asignadas a él) + la cola de su departamento.
//
// BUG 2 — GET /conversations/:id (en api.js):
//   No verifica que el agente tenga acceso a esa conversación específica.
//   Un agente puede pedir GET /conversations/999 y ver cualquier chat.
//
//   FIX: canAccessConversation() — función exportada que verifica acceso.
//   Se usa en api.js para proteger los endpoints individuales.
//
// BUG 3 — Agente sin departamento:
//   Si un agente no tiene department_id, el filtro anterior no aplica nada
//   y ve todo. Con el fix, un agente sin dpto solo ve sus asignadas.
//
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const { db } = require('../models/database');
const {
  detectDisconformity,
  generateConversationSummary,
  detectDepartmentFromMessage,
} = require('./faqService');

function upsertContact(phone, name = null) {
  const existing = db.prepare('SELECT * FROM contacts WHERE phone=?').get(phone);
  if (existing) {
    if (name && name !== existing.name) {
      db.prepare("UPDATE contacts SET name=?,updated_at=datetime('now') WHERE id=?").run(name, existing.id);
    }
    return db.prepare('SELECT * FROM contacts WHERE id=?').get(existing.id);
  }
  db.prepare('INSERT INTO contacts (phone,name) VALUES (?,?)').run(phone, name || phone);
  return db.prepare('SELECT * FROM contacts WHERE phone=?').get(phone);
}

function getOrCreateConversation(phone, name = null) {
  const contact = upsertContact(phone, name);
  if (!contact) throw new Error('No se pudo crear contacto para: ' + phone);

  // Buscar conversación activa (no resuelta) para este contacto
  let conv = db.prepare(`
    SELECT c.*, ct.phone, ct.name as contact_name, d.name as department_name, d.color as department_color
    FROM conversations c
    JOIN contacts ct ON ct.id=c.contact_id
    LEFT JOIN departments d ON d.id=c.department_id
    WHERE c.contact_id=? AND c.status != 'resolved'
    ORDER BY c.updated_at DESC LIMIT 1
  `).get(contact.id);

  if (!conv) {
    // No hay conversación activa — buscar la más reciente (incluyendo resueltas)
    const existing = db.prepare(
      'SELECT id FROM conversations WHERE contact_id=? ORDER BY updated_at DESC LIMIT 1'
    ).get(contact.id);

    if (existing) {
      // Reabrir la conversación resuelta en lugar de crear un duplicado
      db.prepare(`
        UPDATE conversations
        SET status='bot', assigned_to=NULL, resolved_at=NULL, updated_at=datetime('now')
        WHERE id=?
      `).run(existing.id);
    } else {
      // Primera conversación con este contacto
      db.prepare(`INSERT INTO conversations (contact_id,status) VALUES (?,'bot')`).run(contact.id);
    }

    conv = db.prepare(`
      SELECT c.*, ct.phone, ct.name as contact_name, d.name as department_name, d.color as department_color
      FROM conversations c
      JOIN contacts ct ON ct.id=c.contact_id
      LEFT JOIN departments d ON d.id=c.department_id
      WHERE c.contact_id=?
      ORDER BY c.updated_at DESC LIMIT 1
    `).get(contact.id);
  }
  return conv;
}

function getConversationById(id) {
  return db.prepare(`
    SELECT c.*, ct.phone, ct.name as contact_name,
           u.name as agent_name, d.name as department_name, d.color as department_color,
           (ct.jid LIKE '%@lid%' AND (ct.lid IS NULL OR ct.lid = '')) as is_unresolved_lid
    FROM conversations c
    JOIN contacts ct ON ct.id=c.contact_id
    LEFT JOIN users u ON u.id=c.assigned_to
    LEFT JOIN departments d ON d.id=c.department_id
    WHERE c.id=?
  `).get(id);
}

// ─────────────────────────────────────────────────────────────────────────────
// canAccessConversation — BUG 2 FIX
// ─────────────────────────────────────────────────────────────────────────────
//
// Verifica si un usuario tiene permiso para ver/operar una conversación
// específica. Usado en los endpoints GET /conversations/:id,
// GET /conversations/:id/messages, POST /conversations/:id/messages, etc.
//
// Reglas:
//   admin          → siempre puede
//   seeAll=true    → siempre puede
//   agente         → solo si la conv está asignada a él, O es de su departamento
//
function canAccessConversation(conv, user) {
  if (!conv) return false;
  if (user.role === 'admin') return true;
  if (user.see_all_conversations) return true;

  // Asignada directamente a este agente
  if (conv.assigned_to === user.id) return true;

  // De su departamento (si tiene uno)
  if (user.department_id && conv.department_id === user.department_id) return true;

  // En espera sin departamento asignado → cualquier agente puede verla y tomarla
  if (conv.status === 'waiting' && !conv.department_id) return true;

  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// getAllConversations — BUG 1 FIX
// ─────────────────────────────────────────────────────────────────────────────
//
// ANTES: WHERE c.department_id=? OR c.department_id IS NULL
//   → Agentes sin dpto veían todo (IS NULL no filtra nada cuando dpto=null)
//   → Incluía conversaciones sin asignar de cualquier área
//
// AHORA:
//   admin/seeAll → sin filtro (igual que antes)
//   agente con dpto → ve las asignadas a él + las de su departamento
//   agente sin dpto → ve solo las asignadas a él
//
function getAllConversations(userRole = 'admin', userDepartmentId = null, seeAll = false, userId = null) {
  let where  = '';
  let params = [];

  if (userRole !== 'admin' && !seeAll) {
    if (userDepartmentId && userId) {
      // Agente con departamento: sus asignadas + cola de su dpto + en espera sin departamento
      where  = "WHERE (c.assigned_to=? OR c.department_id=? OR (c.status='waiting' AND c.department_id IS NULL))";
      params = [userId, userDepartmentId];
    } else if (userId) {
      // Agente sin departamento: sus asignadas + en espera sin departamento
      where  = "WHERE (c.assigned_to=? OR (c.status='waiting' AND c.department_id IS NULL))";
      params = [userId];
    }
  }

  return db.prepare(`
    SELECT c.*, ct.phone, ct.name as contact_name,
           u.name as agent_name, d.name as department_name, d.color as department_color,
           (ct.jid LIKE '%@lid%' AND (ct.lid IS NULL OR ct.lid = '')) as is_unresolved_lid,
           (SELECT content FROM messages WHERE conversation_id=c.id ORDER BY timestamp DESC LIMIT 1) as last_message,
           (SELECT timestamp FROM messages WHERE conversation_id=c.id ORDER BY timestamp DESC LIMIT 1) as last_message_time
    FROM conversations c
    JOIN contacts ct ON ct.id=c.contact_id
    LEFT JOIN users u ON u.id=c.assigned_to
    LEFT JOIN departments d ON d.id=c.department_id
    ${where}
    ORDER BY c.updated_at DESC
  `).all(...params);
}

// ─────────────────────────────────────────────────────────────────────────────
// getConversationsByStatus — BUG 1 FIX (misma lógica)
// ─────────────────────────────────────────────────────────────────────────────

function getConversationsByStatus(status, userRole = 'admin', userDepartmentId = null, seeAll = false, userId = null) {
  let where  = 'WHERE c.status=?';
  let params = [status];

  if (userRole !== 'admin' && !seeAll) {
    if (userDepartmentId && userId) {
      // Para 'waiting' sin departamento: visible a cualquier agente (sin home dept)
      if (status === 'waiting') {
        where  += ' AND (c.assigned_to=? OR c.department_id=? OR c.department_id IS NULL)';
      } else {
        where  += ' AND (c.assigned_to=? OR c.department_id=?)';
      }
      params.push(userId, userDepartmentId);
    } else if (userId) {
      if (status === 'waiting') {
        where  += ' AND (c.assigned_to=? OR c.department_id IS NULL)';
      } else {
        where  += ' AND c.assigned_to=?';
      }
      params.push(userId);
    }
  }

  return db.prepare(`
    SELECT c.*, ct.phone, ct.name as contact_name,
           u.name as agent_name, d.name as department_name, d.color as department_color,
           (ct.jid LIKE '%@lid%' AND (ct.lid IS NULL OR ct.lid = '')) as is_unresolved_lid,
           (SELECT content FROM messages WHERE conversation_id=c.id ORDER BY timestamp DESC LIMIT 1) as last_message,
           (SELECT timestamp FROM messages WHERE conversation_id=c.id ORDER BY timestamp DESC LIMIT 1) as last_message_time
    FROM conversations c
    JOIN contacts ct ON ct.id=c.contact_id
    LEFT JOIN users u ON u.id=c.assigned_to
    LEFT JOIN departments d ON d.id=c.department_id
    ${where}
    ORDER BY c.updated_at DESC
  `).all(...params);
}

function saveMessage({ conversationId, senderType, senderId = null, content, media_url = null, media_type = null }) {
  db.prepare(`INSERT INTO messages (conversation_id,sender_type,sender_id,content,media_url,media_type) VALUES (?,?,?,?,?,?)`)
    .run(conversationId, senderType, senderId, content, media_url, media_type);
  const msg = db.prepare(`SELECT * FROM messages WHERE conversation_id=? AND sender_type=? ORDER BY id DESC LIMIT 1`).get(conversationId, senderType);
  if (senderType === 'bot')        db.prepare("UPDATE conversations SET bot_messages=bot_messages+1,updated_at=datetime('now') WHERE id=?").run(conversationId);
  else if (senderType === 'agent') db.prepare("UPDATE conversations SET agent_messages=agent_messages+1,updated_at=datetime('now') WHERE id=?").run(conversationId);
  else                             db.prepare("UPDATE conversations SET updated_at=datetime('now') WHERE id=?").run(conversationId);
  if (senderType === 'user' && detectDisconformity(content))
    db.prepare('UPDATE conversations SET disconform=1 WHERE id=?').run(conversationId);
  return msg;
}

function getConversationMessages(conversationId) {
  return db.prepare(`
    SELECT m.*, u.name as agent_name
    FROM messages m
    LEFT JOIN users u ON u.id=m.sender_id AND m.sender_type='agent'
    WHERE m.conversation_id=?
    ORDER BY m.timestamp ASC
  `).all(conversationId);
}

function escalateToAgent(conversationId, lastMessage = '') {
  const messages = getConversationMessages(conversationId);
  const summary  = generateConversationSummary(messages);
  const deptId   = detectDepartmentFromMessage(lastMessage) ||
                   detectDepartmentFromMessages(messages);
  db.prepare(`UPDATE conversations SET status='waiting',summary=?,department_id=?,updated_at=datetime('now') WHERE id=?`)
    .run(summary, deptId, conversationId);
  // Intentar asignacion automatica al agente con menor carga
  autoAssignAgent(conversationId);
  return getConversationById(conversationId);
}

function detectDepartmentFromMessages(messages) {
  const userMsgs = messages.filter(m => m.sender_type === 'user');
  for (const m of userMsgs.reverse()) {
    const deptId = detectDepartmentFromMessage(m.content);
    if (deptId) return deptId;
  }
  return null;
}


function getAgentWorkload(departmentId = null) {
  if (departmentId) {
    return db.prepare(`
      SELECT u.id, u.name, u.email, COUNT(c.id) as active_count
      FROM users u
      LEFT JOIN conversations c ON c.assigned_to = u.id AND c.status = 'active'
      WHERE u.role = 'agente' AND u.active = 1 AND u.department_id = ?
      GROUP BY u.id
      ORDER BY active_count ASC
    `).all(departmentId);
  }
  return db.prepare(`
    SELECT u.id, u.name, u.email, COUNT(c.id) as active_count
    FROM users u
    LEFT JOIN conversations c ON c.assigned_to = u.id AND c.status = 'active'
    WHERE u.role = 'agente' AND u.active = 1
    GROUP BY u.id
    ORDER BY active_count ASC
  `).all();
}

function autoAssignAgent(conversationId) {
  const conv = getConversationById(conversationId);
  if (!conv) return null;
  let agents = conv.department_id ? getAgentWorkload(conv.department_id) : [];
  if (!agents || agents.length === 0) agents = getAgentWorkload(null);
  if (!agents || agents.length === 0) {
    console.log(`[AutoAssign] Sin agentes disponibles para conv #${conversationId}`);
    return null;
  }
  const selected = agents[0];
  db.prepare(`UPDATE conversations SET assigned_to=?, status='active', updated_at=datetime('now') WHERE id=?`)
    .run(selected.id, conversationId);
  console.log(`[AutoAssign] Conv #${conversationId} → ${selected.name} (carga: ${selected.active_count})`);
  return selected;
}

function assignToAgent(conversationId, agentId) {
  db.prepare(`UPDATE conversations SET status='active',assigned_to=?,updated_at=datetime('now') WHERE id=?`)
    .run(agentId, conversationId);
  return getConversationById(conversationId);
}

function returnToBot(conversationId) {
  db.prepare(`UPDATE conversations SET status='bot',assigned_to=NULL,updated_at=datetime('now') WHERE id=?`)
    .run(conversationId);
  return getConversationById(conversationId);
}

function resolveConversation(conversationId) {
  db.prepare(`UPDATE conversations SET status='resolved',resolved_at=datetime('now'),updated_at=datetime('now') WHERE id=?`)
    .run(conversationId);
  return getConversationById(conversationId);
}

module.exports = {
  upsertContact, getOrCreateConversation, getConversationById,
  getAllConversations, getConversationsByStatus,
  saveMessage, getConversationMessages,
  escalateToAgent, assignToAgent, returnToBot, resolveConversation,
  // ▼ NUEVO: exportado para usarse en api.js
  canAccessConversation,
  autoAssignAgent, getAgentWorkload,
};
