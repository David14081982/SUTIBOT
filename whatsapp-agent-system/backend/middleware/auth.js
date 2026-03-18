// middleware/auth.js
// ─────────────────────────────────────────────────────────────────────────────
// FIX v2 — Bug: see_all_conversations no se cargaba desde la DB.
//
// PROBLEMA ORIGINAL:
//   La consulta SELECT solo traía: id, email, name, role, active, department_id
//   El campo see_all_conversations NO estaba incluido.
//   → req.user.see_all_conversations siempre era undefined.
//   → En la ruta GET /conversations: seeAll = !!undefined = false.
//   → El filtro por departamento se aplicaba solo si el agente tenía department_id.
//   → Un agente SIN department_id veía TODAS las conversaciones sin restricción.
//   → Un agente CON department_id solo veía las de su departamento (correcto),
//     pero no veía las asignadas directamente a él de otros departamentos.
//
// FIXES APLICADOS:
//   1. Agregar see_all_conversations al SELECT en authMiddleware.
//   2. Mantener todos los demás comportamientos sin cambios.
// ─────────────────────────────────────────────────────────────────────────────

const jwt    = require('jsonwebtoken');
const { db } = require('../models/database');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_in_production';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'dev_secret_change_in_production') {
  console.warn('⚠️  ADVERTENCIA DE SEGURIDAD: JWT_SECRET no configurado en .env');
  console.warn('⚠️  Configura una clave segura en backend/.env');
}

function generateToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name, department_id: user.department_id || null },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function authMiddleware(req, res, next) {
  const header = req.headers['authorization'];
  if (!header) return res.status(401).json({ error: 'Token requerido' });
  const token = header.startsWith('Bearer ') ? header.slice(7) : header;
  try {
    const decoded = verifyToken(token);
    // ▼ FIX: agregar see_all_conversations al SELECT
    // Sin este campo, seeAll = !!undefined = false siempre,
    // y agentes sin department_id veían todas las conversaciones.
    const user = db.prepare(
      'SELECT id,email,name,role,active,department_id,see_all_conversations FROM users WHERE id=?'
    ).get(decoded.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Usuario inactivo' });
    req.user = user;
    next();
  } catch(err) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' });
  next();
}

module.exports = { generateToken, verifyToken, authMiddleware, adminOnly };
