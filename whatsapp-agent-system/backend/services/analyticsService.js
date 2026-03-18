// services/analyticsService.js
const { db } = require('../models/database');

function getDashboardMetrics() {
  const today = new Date().toISOString().split('T')[0];

  // Conversaciones del día
  const todayConvs = db.prepare(`
    SELECT COUNT(*) as total FROM conversations
    WHERE date(created_at) = ?
  `).get(today);

  // Por estado
  const byStatus = db.prepare(`
    SELECT status, COUNT(*) as count FROM conversations
    GROUP BY status
  `).all();

  const statusMap = {};
  byStatus.forEach(r => { statusMap[r.status] = r.count; });

  // Mensajes bot vs agente hoy
  const msgStats = db.prepare(`
    SELECT
      SUM(bot_messages) as bot_total,
      SUM(agent_messages) as agent_total
    FROM conversations
    WHERE date(created_at) = ?
  `).get(today);

  // Tiempo promedio de respuesta (ms entre mensaje usuario y respuesta bot/agente)
  const avgResponse = db.prepare(`
    SELECT AVG(
      CAST((julianday(r.timestamp) - julianday(u.timestamp)) * 86400000 AS INTEGER)
    ) as avg_ms
    FROM messages u
    JOIN messages r ON r.conversation_id = u.conversation_id
      AND r.timestamp > u.timestamp
      AND r.sender_type IN ('bot','agent')
    WHERE u.sender_type = 'user'
      AND date(u.timestamp) = ?
  `).get(today);

  // Clientes inconformes
  const disconform = db.prepare(`
    SELECT COUNT(*) as count FROM conversations WHERE disconform = 1
  `).get();

  // Conversaciones escaladas hoy
  const escalatedToday = db.prepare(`
    SELECT COUNT(*) as count FROM conversations
    WHERE status IN ('waiting','active','resolved')
      AND date(updated_at) = ?
      AND summary IS NOT NULL
  `).get(today);

  // Agentes más activos
  const topAgents = db.prepare(`
    SELECT u.name,
      COUNT(CASE WHEN c.status = 'active' THEN 1 END) as active,
      COUNT(CASE WHEN c.status = 'resolved' AND date(c.resolved_at) = ? THEN 1 END) as resolved_today
    FROM users u
    JOIN conversations c ON c.assigned_to = u.id
    WHERE u.active = 1
    GROUP BY u.id
    ORDER BY resolved_today DESC
    LIMIT 5
  `).all(today);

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
      botResolved: msgStats.bot_total || 0,
      agentEscalated: escalatedToday.count,
      avgResponseMs: Math.round(avgResponse.avg_ms || 0),
    },
    byStatus: {
      bot:      statusMap['bot']      || 0,
      waiting:  statusMap['waiting']  || 0,
      active:   statusMap['active']   || 0,
      resolved: statusMap['resolved'] || 0,
    },
    disconform: disconform.count,
    topAgents,
    weekly,
  };
}

module.exports = { getDashboardMetrics };
