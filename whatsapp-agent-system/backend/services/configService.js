// services/configService.js
const { db } = require('../models/database');
const path   = require('path');
const fs     = require('fs');

function getConfig(key) {
  const row = db.prepare('SELECT value FROM system_config WHERE key=?').get(key);
  return row?.value || null;
}

function getAllConfig() {
  const rows = db.prepare('SELECT key, value FROM system_config').all();
  const config = {};
  rows.forEach(r => config[r.key] = r.value);
  return config;
}

function setConfig(key, value) {
  const exists = db.prepare('SELECT id FROM system_config WHERE key=?').get(key);
  if (exists) {
    db.prepare(`UPDATE system_config SET value=?, updated_at=datetime('now') WHERE key=?`).run(value, key);
  } else {
    db.prepare('INSERT INTO system_config (key,value) VALUES (?,?)').run(key, value);
  }
  return getConfig(key);
}

function updateMultipleConfig(configs) {
  for (const [key, value] of Object.entries(configs)) {
    setConfig(key, value);
  }
  return getAllConfig();
}

// FIX: estas dos funciones faltaban y causaban que whatsappClient.js
// fallara silenciosamente al importarlas como undefined
function getBotName() {
  return getConfig('bot_name') || 'Centro de Ayuda';
}

function getTransferMessage() {
  return getConfig('transfer_message') || 'Para darte una mejor solución, te voy a conectar con un asesor especializado.';
}

// Guardar icono/logo subido
function saveIcon(fileBuffer, mimeType, filename) {
  const iconsDir = './data/icons';
  if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });

  const current = getConfig('platform_icon');
  if (current) {
    const oldPath = path.join(iconsDir, path.basename(current));
    try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch(e) {}
  }

  const ext      = mimeType.includes('png') ? '.png' : mimeType.includes('svg') ? '.svg' : '.jpg';
  const newName  = `icon_${Date.now()}${ext}`;
  const filePath = path.join(iconsDir, newName);
  fs.writeFileSync(filePath, fileBuffer);

  const iconUrl = `/api/config/icon/${newName}`;
  setConfig('platform_icon', iconUrl);
  return iconUrl;
}

module.exports = {
  getConfig, getAllConfig, setConfig, updateMultipleConfig, saveIcon,
  getBotName, getTransferMessage, // FIX: exportadas correctamente
};
