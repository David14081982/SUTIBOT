// services/agentService.js
const bcrypt = require('bcryptjs');
const { db } = require('../models/database');

// ─── DEPARTAMENTOS ────────────────────────────────────────────────────────────

function getAllDepartments() {
  return db.prepare(`
    SELECT d.*, COUNT(u.id) as agent_count
    FROM departments d
    LEFT JOIN users u ON u.department_id = d.id AND u.active = 1
    WHERE d.active = 1
    GROUP BY d.id
    ORDER BY d.name
  `).all();
}

function getDepartmentById(id) {
  return db.prepare('SELECT * FROM departments WHERE id=?').get(id);
}

function createDepartment({ name, description, color }) {
  const exists = db.prepare('SELECT id FROM departments WHERE name=?').get(name);
  if (exists) throw new Error('Ya existe un área con ese nombre');
  db.prepare('INSERT INTO departments (name,description,color) VALUES (?,?,?)').run(name.trim(), description || '', color || '#3b82f6');
  return db.prepare('SELECT * FROM departments WHERE name=?').get(name.trim());
}

function updateDepartment(id, { name, description, color, active }) {
  const current = db.prepare('SELECT * FROM departments WHERE id=?').get(id);
  if (!current) throw new Error('Área no encontrada');
  db.prepare('UPDATE departments SET name=?,description=?,color=?,active=? WHERE id=?').run(
    name        ?? current.name,
    description ?? current.description,
    color       ?? current.color,
    active      !== undefined ? (active ? 1 : 0) : current.active,
    id
  );
  return getDepartmentById(id);
}

function deleteDepartment(id) {
  // Desasignar agentes antes de eliminar
  db.prepare('UPDATE users SET department_id=NULL WHERE department_id=?').run(id);
  db.prepare('UPDATE departments SET active=0 WHERE id=?').run(id);
}

// ─── AGENTES ──────────────────────────────────────────────────────────────────

function getAllAgents() {
  return db.prepare(`
    SELECT u.id, u.email, u.name, u.role, u.active, u.created_at, u.last_login,
           u.department_id, u.see_all_conversations, d.name as department_name, d.color as department_color
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    ORDER BY u.role DESC, u.name ASC
  `).all();
}

function getAgentById(id) {
  return db.prepare(`
    SELECT u.*, d.name as department_name, d.color as department_color
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    WHERE u.id=?
  `).get(id);
}

function createAgent({ email, password, name, role = 'agente', department_id }) {
  const existing = db.prepare('SELECT id FROM users WHERE email=?').get(email);
  if (existing) throw new Error('El email ya está registrado');
  const hash = bcrypt.hashSync(password, 10);
  db.prepare(`INSERT INTO users (email,password,name,role,department_id) VALUES (?,?,?,?,?)`).run(email, hash, name, role, department_id || null);
  return db.prepare(`
    SELECT u.*, d.name as department_name FROM users u
    LEFT JOIN departments d ON d.id=u.department_id
    WHERE u.email=?
  `).get(email);
}

function updateAgent(id, { email, name, role, active, password, department_id, see_all_conversations }) {
  const current = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!current) throw new Error('Agente no encontrado');
  const hash = password ? bcrypt.hashSync(password, 10) : current.password;
  db.prepare(`UPDATE users SET email=?,name=?,role=?,active=?,password=?,department_id=?,see_all_conversations=? WHERE id=?`).run(
    email         ?? current.email,
    name          ?? current.name,
    role          ?? current.role,
    active        !== undefined ? (active ? 1 : 0) : current.active,
    hash,
    department_id !== undefined ? department_id : current.department_id,
    see_all_conversations !== undefined ? (see_all_conversations ? 1 : 0) : (current.see_all_conversations || 0),
    id
  );
  return getAgentById(id);
}

function deleteAgent(id) {
  db.prepare('UPDATE users SET active=0 WHERE id=?').run(id);
  db.prepare(`UPDATE conversations SET status='waiting', assigned_to=NULL WHERE assigned_to=? AND status='active'`).run(id);
}

function getAgentStats() {
  return db.prepare(`
    SELECT u.id, u.name, d.name as department_name, d.color as department_color,
      COUNT(CASE WHEN c.status='active' THEN 1 END) as active_conversations,
      COUNT(CASE WHEN c.status='resolved' AND date(c.resolved_at)=date('now') THEN 1 END) as resolved_today,
      COUNT(c.id) as total_assigned
    FROM users u
    LEFT JOIN departments d ON d.id=u.department_id
    LEFT JOIN conversations c ON c.assigned_to=u.id
    WHERE u.role='agente' AND u.active=1
    GROUP BY u.id
    ORDER BY resolved_today DESC
  `).all();
}

// Obtener agentes disponibles de un departamento
function getAgentsByDepartment(departmentId) {
  return db.prepare(`
    SELECT * FROM users
    WHERE department_id=? AND role='agente' AND active=1
    ORDER BY name
  `).all(departmentId);
}

module.exports = {
  getAllDepartments, getDepartmentById, createDepartment, updateDepartment, deleteDepartment,
  getAllAgents, getAgentById, createAgent, updateAgent, deleteAgent,
  getAgentStats, getAgentsByDepartment,
};
