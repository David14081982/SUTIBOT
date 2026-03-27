require('dotenv').config();
const {google} = require('./node_modules/googleapis');
const auth = new google.auth.JWT({
  email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  key: (process.env.GOOGLE_PRIVATE_KEY||'').replace(/\\n/g,'\n'),
  scopes:['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({version:'v4', auth});
sheets.spreadsheets.values.get({
  spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID_LOANS,
  range: 'HISTORIAL P V2!A2:AI200000'
}).then(r => {
  const rows = r.data.values || [];
  console.log('Total filas leídas:', rows.length);
  const seen = new Set();
  rows.forEach((row, i) => {
    const id = String(row[2]||'').trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    console.log({
      fila: i+2,
      loan_id: id,
      nombre: row[4],
      total_columnas_en_fila: row.length,
      col_AH_idx33: row[33],
      col_AI_idx34: row[34]
    });
  });
}).catch(e => console.error(e.message));
