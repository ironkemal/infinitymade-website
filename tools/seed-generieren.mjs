#!/usr/bin/env node
// On-prem kutu paketi için referans/seed verisi üretici — O-38 (onprem/REGISTER.md).
//
// Ne yapar: canlı Postgres'ten (DATABASE_URL) belirtilen tabloyu deterministik bir
// sırayla (PK'ye göre) okur, Postgres'in KENDİ format('%L', ...) fonksiyonuyla
// (yani bizim JS tarafında yeniden icat ettiğimiz bir escape mantığı DEĞİL, Postgres'in
// kendi tırnak/kaçış kuralları) çok-satırlı INSERT ... ON CONFLICT DO UPDATE üretir.
//
// Niye JS-taraflı escaping değil: diagnosegruppen'in jsonb + text[] + regex-içeren
// sütunları var; elle yazılan bir escape fonksiyonu bir yerde yanlış kaçırırsa sonuç
// sessizce bozuk bir regex/jsonb olur. Postgres'in kendi format() fonksiyonu tek
// otorite kaynak — 12.09.2026'da tam bu tablo üzerinde gerçek bir Postgres'e karşı
// (ayrı, atılabilir bir container) doğrulandı: 57/57 satır, regex'ler fonksiyonel
// olarak test edildi (ör. DF kodunun deseni gerçekten E10.74'e eşleşiyor).
//
// Kullanım:
//   DATABASE_URL=postgres://... node tools/seed-generieren.mjs <tablo_adi>
//   → api-backend/db/migrations/ altına YAZMAZ, stdout'a basar. Elle incelenip
//     (satır sayısı + örnek satırlar) doğru numarayla migration dosyasına eklenir.
//
// SEED-1..SEED-11 (onprem/REGISTER.md §O-38, 12.09.2026, onprem-review + db-ustasi
// tasarım kilidi): ayrı bir seed-runner YOK, seed dosyaları normal migration'dır
// (api-backend/db/migrations/NNNN_seed_<tablo>.sql), migrate.js hiç değişmedi.
// Checksum kilidi "bir daha çalışmaz" der ama SaaS'ta bu veri ZATEN var (G7) —
// bu yüzden ON CONFLICT DO UPDATE zorunlu, düz INSERT değil. DELETE hiçbir yerde
// kullanılmaz (kostentraeger'ın ON DELETE CASCADE zinciri + prescriptions FK'si
// nedeniyle bir satırın silinmesi başka tabloları da götürür veya patlatır).
//
// Bir tablo daha eklemek için TABLES dizisine bir satır eklenir. Doğal anahtar
// (conflictKeys) tablonun GERÇEK unique kısıtından alınır — uydurulmaz.

import { pathToFileURL } from 'node:url';
// `pg` wird erst in main() geladen — so bleiben buildQuery/zukunftSperreSql ohne installiertes
// pg importierbar (tools/seed-generieren.test.js).

/** @typedef {{ columns: string[], conflictKeys: string[], orderBy: string, where?: string, keepOnConflict?: string[], checksumExclude?: string[], zukunftSperre?: string, afterSql?: string }} SeedTableConfig */

/** @type {Record<string, SeedTableConfig>} */
export const TABLES = {
  kostentraeger: {
    columns: ['ik', 'name', 'das_ik', 'payer_type', 'region', 'active', 'valid_from',
      'valid_to', 'updated_at', 'kurzname', 'abrechnender_kt_ik', 'ist_abrechnender_kt',
      'quelle', 'quelle_stand', 'datensatz_status', 'dfu_email'],
    conflictKeys: ['ik'],
    // BEFORE-UPDATE-Trigger kostentraeger_updated_at (trg_billing_updated_at) setzt updated_at
    // bei jedem ON CONFLICT DO UPDATE auf now() — darf nie in MD5-Selbstchecks gehasht werden (25.11.2026).
    checksumExclude: ['updated_at'],
    where: `datensatz_status = 'echt'`,
    orderBy: 'ik',
  },
  kostentraeger_annahmestellen: {
    // ⚠️ `quelle_stand` burada eksikti (20.09.2026, Nebenbefund Schritt 1.4):
    // Komşu `kostentraeger` tablosunda varken burada unutulmuştu. Sonuç: dağıtılan
    // 0007_seed_kostentraeger_annahmestellen.sql müşteri kutusunda quelle_stand = NULL
    // yazdı ve kutuda bu alıcı listesinin NE KADAR ESKİ olduğu (hangi döneme ait olduğu)
    // cevaplanamaz hale geldi. Üçer aylık periyotlarla güncellenen ana verilerde
    // (Stammdaten) tam da bu soru belirleyicidir — yanlış dönemin Annahmestelle'si
    // §302'de doğrudan dosya reddi (Abweisung) demektir. Buraya eklendi.
    columns: ['kostentraeger_ik', 'verknuepfungsart', 'partner_ik', 'leistungserbringergruppe',
      'abrechnungscode', 'art_datenlieferung', 'uebermittlungsmedium', 'bundesland', 'quelle',
      'quelle_stand', 'valid_from', 'valid_to'],
    // O-139 (Migration 0046): valid_from/valid_to gehören zum Seed, aber ON CONFLICT DO UPDATE
    // darf valid_from einer bestehenden Zeile NICHT überschreiben — sonst stünde eine heute
    // gültige Zeile plötzlich mit dem valid_from der Seed-Quelle da (Empfänger weg).
    // valid_to darf mit: der Seed trägt das Ende, das das Ladewerkzeug gesetzt hat.
    keepOnConflict: ['valid_from'],
    // Adim 2: keine Zeile mit valid_from in der Zukunft in eine Migration schreiben, solange
    // :stable den filternden Leser nicht trägt (onprem O-139).
    zukunftSperre: 'valid_from',
    conflictKeys: ['kostentraeger_ik', 'verknuepfungsart', 'partner_ik', 'abrechnungscode',
      'art_datenlieferung', 'uebermittlungsmedium', 'bundesland'],
    orderBy: 'kostentraeger_ik, verknuepfungsart, partner_ik, abrechnungscode, art_datenlieferung, uebermittlungsmedium, bundesland',
  },
  kostentraeger_anschriften: {
    columns: ['kostentraeger_ik', 'art', 'plz', 'ort', 'strasse', 'quelle', 'quelle_stand',
      'valid_from', 'valid_to'],
    conflictKeys: ['kostentraeger_ik', 'art', 'plz', 'ort', 'strasse'],
    keepOnConflict: ['valid_from'], // siehe kostentraeger_annahmestellen
    zukunftSperre: 'valid_from',
    orderBy: 'kostentraeger_ik, art, plz, ort, strasse',
  },
  // heilmittel_tarif ABSICHTLICH entfernt (13.09.2026, O-96, db-ustasi-Review):
  // die Tabelle wurde als Preis-Override abgeschafft (resolvePreis() liest nur
  // noch den Katalog, siehe billing/preise/resolver.js Kopf). Ein Eintrag hier
  // würde einem späteren `node tools/seed-generieren.mjs heilmittel_tarif`
  // erlauben, genau das tote Seed wieder in eine neue Migration zu schreiben —
  // db/REGISTER.md → heilmittel_tarif hat die volle Historie.
  krankenkassen: {
    // ⚠️ ik_number bu listede YOK ve BİLİNÇLİ: canlıdaki 16/94 dolu değerin hepsi
    // aynı doğrulanmamış kaynaktan, en az 4'ü kanıtlanmış yanlış (db/REGISTER.md,
    // 06.09.2026 — ör. DAK'a HEK'in IK'sı yazılı). Yanlış veriyi 20 kutuya dağıtmaktansa
    // boş dağıtmak tek savunulabilir yol. Üretilen INSERT'e ELLE `, ik_number)` sütun
    // listesine ve her satırın sonuna `,NULL` eklenir (düzeltme ayrı migration, gkv-302
    // kararını bekliyor) — otomatik değil, çünkü otomatikleştirmek "unutma" riskini
    // tam da önlemeye çalıştığımız yere geri taşır.
    columns: ['id', 'name', 'abbreviation', 'type', 'created_at'],
    conflictKeys: ['id'],
    orderBy: 'name',
  },
  icd_sector_ranges: {
    columns: ['bereich', 'gte', 'lt', 'label', 'sort'],
    conflictKeys: ['bereich', 'gte', 'lt'],
    orderBy: 'bereich, gte, lt',
  },
  diagnosegruppen: {
    // O-38 Gegenlesen (db-ustasi, 12.09.2026): `icd_enforcement` burada eksikti,
    // 0011_seed_diagnosegruppen.sql'in ürettiği 57 satırın hepsi kutuda kolonun
    // DEFAULT'una ('warn') düştü — UI1/UI2 (podologie) canlıda 'hard_before_dta'.
    // Düzeltme: 0014_fix_diagnosegruppen_icd_enforcement.sql. Buraya eklendi ki
    // bir sonraki `node tools/seed-generieren.mjs diagnosegruppen` aynı hatayı
    // tekrar üretmesin.
    columns: ['code', 'label', 'untergruppen', 'icd10_codes', 'icd10_pflicht',
      'befundung_erlaubt', 'nagelspange_erlaubt', 'lokalisation_pflicht', 'bereich',
      'indikation', 'leitsymptomatik', 'hoechstmenge', 'icd_ranges', 'sort', 'aktiv',
      'icd_accept', 'icd_exclude', 'icd_auto_select', 'icd_accept_unsicher',
      'icd_enforcement'],
    conflictKeys: ['code'],
    orderBy: 'code',
  },
  heilmittel_katalog: {
    // Otorite zinciri değişmiyor (SEED-6): bu tablo api-backend/sync_heilmittel_katalog.js
    // ile billing/codes/*.js'ten üretilir. Bu script yalnız CANLI (zaten doğru üretilmiş)
    // durumu dump eder — ikinci bir üretim yolu AÇMAZ.
    columns: ['code', 'bereich', 'label', 'kuerzel', 'kategorie', 'diagnosegruppen',
      'preis_eur', 'zuzahlung_eur', 'dauer', 'gueltig_ab', 'gueltig_bis', 'deprecated',
      'ungueltig_ab', 'ersetzt_durch', 'max_pro_tag', 'max_pro_termin', 'notiz', 'gruppe',
      'telemed', 'sort'],
    conflictKeys: ['bereich', 'code', 'gueltig_ab'],
    orderBy: 'bereich, code, gueltig_ab',
  },
  icd10_titles: {
    // BfArM ICD-10-GM, Systematisches Verzeichnis (Band 1). Dağıtım hakkı doğrulandı
    // (legal-de, 12.09.2026): § 5 Abs. 2 UrhG "amtliches Werk", Downloadbedingungen
    // 01.08.2025 § 1 Nr. 3/4 yeniden dağıtımı açıkça öngörüyor. Şart: Quellenangabe
    // (image + UI, bkz. NOTICE-QUELLEN.txt) + Änderungsverbot (kod başlıkları AYNEN).
    // Band 2 (Alphabetisches Verzeichnis, Zi'nin ayrı hakları var) bu kapsamda DEĞİL.
    columns: ['code', 'titel', 'kapitel', 'ebene', 'terminal', 'code_plain', 'gruppe'],
    conflictKeys: ['code'],
    orderBy: 'code',
  },
  // dta_schluessel BİLİNÇLİ OLARAK YOK — source_version alanı bugün yanlış
  // ("Anlage 3 V22", geçerli sürüm V21) ve tablo hiçbir kod yolundan okunmuyor.
  // Yanlış sürüm etiketini checksum-kilitli bir dosyaya gömmek, kimsenin
  // düzeltemeyeceği bir hata dondurur. db-ustasi tavsiyesi: source_version
  // düzeltilene kadar atla (12.09.2026).
};

const BATCH_SIZE = 500;

/**
 * Spalten für einen MD5-Selbstcheck: blendet Trigger-Spalten (z. B. updated_at) aus,
 * die bei ON CONFLICT DO UPDATE auf now() springen würden.
 * @param {SeedTableConfig} cfg
 * @returns {string[]}
 */
export function checksumSpalten(cfg) {
  const aus = new Set(cfg.checksumExclude || []);
  return cfg.columns.filter((c) => !aus.has(c));
}

/**
 * SQL: Anzahl Zeilen mit Spalte > heute (Berlin) — nur für Tabellen mit zukunftSperre.
 * @param {string} table
 * @param {string} spalte
 */
export function zukunftSperreSql(table, spalte) {
  return `SELECT count(*)::int AS n FROM public.${table} WHERE ${spalte} > (now() AT TIME ZONE 'Europe/Berlin')::date`;
}

/**
 * @param {string} table
 * @param {SeedTableConfig} cfg
 */
export function buildQuery(table, cfg) {
  const cols = cfg.columns.join(', ');
  const literalCols = cfg.columns.map(() => `%L`).join(',');
  const fmtArgs = cfg.columns.join(', ');
  const updateCols = cfg.columns.filter((c) => !cfg.conflictKeys.includes(c) && !(cfg.keepOnConflict || []).includes(c));
  const setClause = updateCols.map((c) => `${c}=EXCLUDED.${c}`).join(', ');
  const where = cfg.where ? `WHERE ${cfg.where}` : '';

  return `
WITH src AS (SELECT * FROM public.${table} ${where}),
batched AS (SELECT *, (row_number() OVER (ORDER BY ${cfg.orderBy}) - 1) / ${BATCH_SIZE} AS batch FROM src),
rows_txt AS (
  SELECT batch, string_agg(format('(${literalCols})', ${fmtArgs}), E',\\n  ' ORDER BY ${cfg.orderBy}) AS vals
  FROM batched GROUP BY batch ORDER BY batch
)
SELECT string_agg(
  format(E'INSERT INTO public.${table} (${cols}) VALUES\\n  %s\\nON CONFLICT (${cfg.conflictKeys.join(', ')}) DO UPDATE SET\\n  ${setClause};', vals),
  E'\\n\\n'
) AS sql_out
FROM rows_txt;`.trim();
}

async function main() {
  const tableName = process.argv[2];
  if (!tableName || !TABLES[tableName]) {
    console.error(`Kullanım: node tools/seed-generieren.mjs <${Object.keys(TABLES).join('|')}>`);
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL gerekli (canlı Postgres bağlantısı, direkt — PostgREST değil).');
    process.exit(1);
  }

  const cfg = TABLES[tableName];
  const { Client } = (await import('pg')).default ?? (await import('pg'));
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    if (cfg.zukunftSperre) {
      const { rows: z } = await client.query(zukunftSperreSql(tableName, cfg.zukunftSperre));
      if (z[0].n > 0) {
        console.error(`${tableName}: ${z[0].n} Zeile(n) mit ${cfg.zukunftSperre} in der Zukunft — O-139 Adim 2: :stable filtreyi taşımadan önceden yükleme yok. Seed wird nicht erzeugt.`);
        process.exit(4);
      }
    }
    const { rows } = await client.query(buildQuery(tableName, cfg));
    process.stdout.write(rows[0].sql_out + '\n');
    if (cfg.afterSql) process.stdout.write('\n' + cfg.afterSql + '\n');
  } finally {
    await client.end();
  }
}

// Nur als Skript starten, nicht beim Import (Tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
