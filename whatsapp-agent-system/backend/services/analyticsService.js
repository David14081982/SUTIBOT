// services/analyticsService.js
const { db } = require('../models/database');

function getDashboardMetrics() {
  const today = new Date().toISOString().split('T')[0];

  // Conversaciones del día
  const todayConvs = db.prepare(`
    SELECT COUNT(*) as total FROM conversations
    WHERE date(created_at) = ?
  `).get(today);

  // Por estado (total histórico — refleja estado actual del sistema)
  const byStatus = db.prepare(`
    SELECT status, COUNT(*) as count FROM conversations
    GROUP BY status
  `).all();

  const statusMap = {};
  byStatus.forEach(r => { statusMap[r.status] = r.count; });

  // Conversaciones respondidas por bot hoy (sin escalación al agente)
  const botHandled = db.prepare(`
    SELECT COUNT(*) as count FROM conversations
    WHERE date(created_at) = ?
      AND summary IS NULL
  `).get(today);

  // Tiempo promedio de PRIMERA respuesta hoy (bot o agente)
  // Agrupa por mensaje de usuario y toma el MIN para evitar contar cada respuesta
  const avgResponse = db.prepare(`
    SELECT AVG(diff_ms) as avg_ms FROM (
      SELECT MIN(
        CAST((julianday(r.timestamp) - julianday(u.timestamp)) * 86400000 AS INTEGER)
      ) as diff_ms
      FROM messages u
      JOIN messages r ON r.conversation_id = u.conversation_id
        AND r.timestamp > u.timestamp
        AND r.sender_type IN ('bot','agent')
      WHERE u.sender_type = 'user'
        AND date(u.timestamp) = ?
      GROUP BY u.id
    )
  `).get(today);

  // Clientes inconformes (total activo — no resueltos)
  const disconform = db.prepare(`
    SELECT COUNT(*) as count FROM conversations
    WHERE disconform = 1 AND status != 'resolved'
  `).get();

  // Conversaciones escaladas a agente hoy
  const escalatedToday = db.prepare(`
    SELECT COUNT(*) as count FROM conversations
    WHERE date(updated_at) = ?
      AND summary IS NOT NULL
  `).get(today);

  // Histórico 7 días
  const weekly = db.prepare(`
    SELECT
      date(created_at) as day,
      COUNT(*) as total,
      SUM(CASE WHEN summary IS NOT NULL THEN 1 ELSE 0 END) as escalated,
      SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved
    FROM conversations
    WHERE date(created_at) >= date('now', '-6 days')
    GROUP BY day
    ORDER BY day ASC
  `).all();

  return {
    today: {
      conversations: todayConvs.total,
      botResolved:    botHandled.count,
      agentEscalated: escalatedToday.count,
      avgResponseMs:  Math.round(avgResponse.avg_ms || 0),
    },
    byStatus: {
      bot:      statusMap['bot']      || 0,
      waiting:  statusMap['waiting']  || 0,
      active:   statusMap['active']   || 0,
      resolved: statusMap['resolved'] || 0,
    },
    disconform: disconform.count,
    weekly,
  };
}

// ─── Exportar historial completo de conversaciones ────────────────────────────
function getConversationsReport({ from, to } = {}) {
  const params = [];
  let where = 'WHERE 1=1';

  if (from) { where += ' AND date(c.created_at) >= ?'; params.push(from); }
  if (to)   { where += ' AND date(c.created_at) <= ?'; params.push(to);   }

  return db.prepare(`
    SELECT
      c.id                                          AS id_conversacion,
      c.created_at                                  AS fecha_inicio,
      c.resolved_at                                 AS fecha_resolucion,
      ct.name                                       AS contacto,
      ct.phone                                      AS telefono,
      c.status                                      AS estado,
      COALESCE(u.name, '')                          AS agente,
      COALESCE(d.name, '')                          AS area,
      c.bot_messages                                AS mensajes_bot,
      c.agent_messages                              AS mensajes_agente,
      (SELECT COUNT(*) FROM messages m
        WHERE m.conversation_id = c.id
          AND m.sender_type = 'user')               AS mensajes_usuario,
      CASE WHEN c.summary IS NOT NULL THEN 'Sí' ELSE 'No' END AS escalada,
      CASE WHEN c.disconform = 1      THEN 'Sí' ELSE 'No' END AS inconforme,
      COALESCE(c.summary, '')                       AS resumen_ia
    FROM conversations c
    JOIN contacts ct ON ct.id = c.contact_id
    LEFT JOIN users u ON u.id = c.assigned_to
    LEFT JOIN departments d ON d.id = c.department_id
    ${where}
    ORDER BY c.created_at DESC
  `).all(...params);
}

module.exports = { getDashboardMetrics, getConversationsReport };
