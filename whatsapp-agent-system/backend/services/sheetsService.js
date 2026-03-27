// services/sheetsService.js
const { google } = require('googleapis');
const { db }     = require('../models/database');

let sheetsClient = null;

async function getSheetsClient() {
  if (sheetsClient) return sheetsClient;
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key:   (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  sheetsClient = google.sheets({ version: 'v4', auth });
  return sheetsClient;
}

// ─── FAQ ──────────────────────────────────────────────────────────────────────
async function syncFAQFromSheets() {
  // FAQ no se gestiona desde Google Sheets — se administra manualmente en el dashboard
}

async function pushFAQToSheets() {
  // FAQ no se gestiona desde Google Sheets — se administra manualmente en el dashboard
}

// ─── CUMPLEAÑOS ───────────────────────────────────────────────────────────────
async function getBirthdaysFromSheets() {
  try {
    const sheets        = await getSheetsClient();
    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;

    // Hoja: Cumpleaños con columnas: nombre | telefono | fecha | ciudad | cargo
    const res  = await sheets.spreadsheets.values.get({ spreadsheetId, range: 'Cumpleaños!A2:E10000' });
    const rows = res.data.values || [];

    return rows
      .filter(row => row[0] && row[1] && row[2])
      .map(row => ({
        name:     row[0]?.trim() || '',
        phone:    String(row[1] || '').replace(/[^0-9]/g, ''),
        birthday: row[2]?.trim() || '',
        city:     row[3]?.trim() || '',
        position: row[4]?.trim() || '',
      }))
      .filter(c => c.name && c.phone && c.birthday);
  } catch(err) {
    console.error('❌ Error obteniendo cumpleaños:', err.message);
    console.error('❌ Stack:', err.stack);
    console.error('❌ Código HTTP:', err?.response?.status);
    console.error('❌ Detalle:', JSON.stringify(err?.response?.data));
    return [];
  }
}

module.exports = { syncFAQFromSheets, pushFAQToSheets, getBirthdaysFromSheets };