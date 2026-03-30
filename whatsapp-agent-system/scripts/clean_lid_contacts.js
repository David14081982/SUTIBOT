#!/usr/bin/env node
/**
 * clean_lid_contacts.js
 *
 * Identifica y limpia contactos cuyo campo "phone" contiene un LID
 * de WhatsApp (identificador interno) en lugar de un número real.
 *
 * Un LID se detecta cuando:
 *   - El número tiene más de 15 dígitos (viola E.164 / ITU-T)
 *
 * IMPORTANTE: contacts.phone es UNIQUE NOT NULL → no se puede poner NULL.
 * Los registros afectados se marcan con el prefijo "LID_" seguido de su id
 * (ej: "LID_42") para que sean identificables y no rompan la restricción.
 *
 * Uso:
 *   node scripts/clean_lid_contacts.js          ← solo muestra (dry-run)
 *   node scripts/clean_lid_contacts.js --fix     ← aplica la limpieza
 */

'use strict';

const initSqlJs = require('sql.js');
const fs        = require('fs');
const path      = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const DB_PATH = process.env.DB_PATH
  || path.resolve(__dirname, '../data/database.db');

const DRY_RUN = !process.argv.includes('--fix');

// ─── Helpers ─────────────────────────────────────────────────────────────────

function onlyDigits(str) {
  return (str || '').replace(/[^0-9]/g, '');
}

function isLid(phone) {
  return onlyDigits(phone).length > 15;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

(async () => {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`❌ No se encontró la BD en: ${DB_PATH}`);
    process.exit(1);
  }

  const SQL = await initSqlJs();
  const db  = new SQL.Database(fs.readFileSync(DB_PATH));

  // ── 1. SELECT: identificar afectados ──────────────────────────────────────

  const query = db.prepare(`
    SELECT
      c.id,
      c.phone,
      c.name,
      c.created_at,
      COUNT(conv.id) AS conversations_count
    FROM contacts c
    LEFT JOIN conversations conv ON conv.contact_id = c.id
    WHERE length(replace(replace(c.phone, '+', ''), ' ', '')) > 15
    GROUP BY c.id
    ORDER BY c.id
  `);

  const affected = [];
  while (query.step()) {
    const cols = query.getColumnNames();
    const vals = query.get();
    const row  = {};
    cols.forEach((col, i) => row[col] = vals[i]);
    affected.push(row);
  }
  query.free();

  // ── 2. Reporte ────────────────────────────────────────────────────────────

  console.log('\n════════════════════════════════════════════════════════');
  console.log('  REPORTE: Contactos con LID de WhatsApp como teléfono');
  console.log('════════════════════════════════════════════════════════\n');

  if (affected.length === 0) {
    console.log('✅ No se encontraron contactos con LID almacenado como teléfono.');
    console.log('   La base de datos está limpia.\n');
    db.close();
    return;
  }

  console.log(`📊 Total de registros afectados: ${affected.length}\n`);
  console.log('─────────────────────────────────────────────────────────');
  console.log(
    ' ID'.padEnd(6) +
    ' PHONE (LID)'.padEnd(22) +
    ' NOMBRE'.padEnd(25) +
    ' CONVS'.padEnd(7) +
    ' CREADO'
  );
  console.log('─────────────────────────────────────────────────────────');

  for (const row of affected) {
    console.log(
      String(row.id).padEnd(6) +
      String(row.phone).padEnd(22) +
      String(row.name || '(sin nombre)').substring(0, 24).padEnd(25) +
      String(row.conversations_count).padEnd(7) +
      String(row.created_at || '')
    );
  }

  console.log('─────────────────────────────────────────────────────────');

  const withConvs = affected.filter(r => r.conversations_count > 0);
  if (withConvs.length > 0) {
    console.log(`\n⚠️  ${withConvs.length} de estos contactos tienen conversaciones asociadas.`);
    console.log('   Sus conversaciones se conservarán — solo se limpia el teléfono.\n');
  }

  // ── 3. Dry-run info o ejecución ───────────────────────────────────────────

  if (DRY_RUN) {
    console.log('\n🔍 MODO DRY-RUN — no se realizó ningún cambio.');
    console.log('   Para aplicar la limpieza ejecuta:');
    console.log('   node scripts/clean_lid_contacts.js --fix\n');
    db.close();
    return;
  }

  // ── 4. UPDATE: marcar phone como "LID_<id>" ───────────────────────────────

  console.log('\n🔧 Aplicando limpieza...\n');

  let updated = 0;
  let errors  = 0;

  for (const row of affected) {
    const placeholder = `LID_${row.id}`;
    try {
      db.run(
        `UPDATE contacts SET phone = ?, updated_at = datetime('now') WHERE id = ?`,
        [placeholder, row.id]
      );
      console.log(`  ✅ id=${row.id}  ${row.phone}  →  "${placeholder}"`);
      updated++;
    } catch (err) {
      console.error(`  ❌ id=${row.id}  Error: ${err.message}`);
      errors++;
    }
  }

  // ── 5. Persistir en disco ─────────────────────────────────────────────────

  if (updated > 0) {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
    console.log(`\n💾 BD guardada en: ${DB_PATH}`);
  }

  db.close();

  // ── 6. Resumen final ──────────────────────────────────────────────────────

  console.log('\n════════════════════════════════════════════════════════');
  console.log(`  Actualizados: ${updated}   Errores: ${errors}`);
  console.log('════════════════════════════════════════════════════════');
  console.log('\n📝 Los registros marcados como "LID_<id>" se resolverán');
  console.log('   automáticamente cuando ese contacto vuelva a escribir,');
  console.log('   ya que el fix en whatsappClient.js los gestionará\n');
  console.log('   correctamente a partir de ahora.\n');
})();
