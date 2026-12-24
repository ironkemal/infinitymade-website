// Lokales Sprachdiktat der Praxura-Box.
//
// Ein einziger Zweck: PCM-Ton rein, Text raus. Kein Internetzugang (compose-Netz `diktat` ist internal),
// keine Speicherung, kein Inhalt im Log — weder Ton noch Text. Nur `api` erreicht diesen Dienst.
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { leseWav, zerlege, WavFehler, RATE, MAX_SEKUNDEN } from './wav.mjs';

const MAX_BYTES = RATE * 2 * MAX_SEKUNDEN + 4096;
const MAX_WARTEND = 3;

/**
 * @param {{ erkenne: (samples: Float32Array) => Promise<string> }} deps
 */
export function createServer({ erkenne }) {
  let kette = Promise.resolve();
  let offen = 0;

  /** @param {http.ServerResponse} res @param {number} status @param {object} body */
  const antwort = (res, status, body) => {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') return antwort(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/transkribieren') return antwort(res, 404, { code: 'NICHT_GEFUNDEN' });
    if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'audio/wav') {
      req.resume();
      return antwort(res, 415, { code: 'FORMAT' });
    }
    // Warteschlange begrenzt: jede wartende Aufnahme liegt im Speicher.
    if (offen > MAX_WARTEND) { req.resume(); return antwort(res, 503, { code: 'BESETZT' }); }
    offen++;
    let abgebrochen = false;
    let frei = false;
    const freigeben = () => { if (!frei) { frei = true; offen--; } };
    res.on('close', () => { if (!res.writableFinished) abgebrochen = true; });

    /** @type {Buffer[]} */
    let teile = [];
    let groesse = 0;
    req.on('data', (c) => {
      if (frei) return;
      groesse += c.length;
      if (groesse > MAX_BYTES) { teile = []; freigeben(); antwort(res, 413, { code: 'ZU_GROSS' }); return; }
      teile.push(c);
    });
    req.on('error', freigeben);
    req.on('aborted', () => { teile = []; freigeben(); });
    req.on('end', () => {
      if (frei) return;
      let ton;
      try {
        ton = leseWav(Buffer.concat(teile));
      } catch (e) {
        freigeben();
        return antwort(res, e instanceof WavFehler ? 400 : 500, { code: 'FORMAT' });
      } finally { teile = []; }
      const samples = ton;
      kette = kette.then(async () => {
        const t0 = Date.now();
        try {
          const texte = [];
          for (const stueck of zerlege(samples)) {
            if (abgebrochen) return;
            texte.push((await erkenne(stueck)).trim());
          }
          antwort(res, 200, { text: texte.filter(Boolean).join(' '), sekunden: Math.round(samples.length / RATE), ms: Date.now() - t0 });
        } catch {
          console.error('diktat: Erkennung fehlgeschlagen'); // bewusst ohne Einzelheiten
          antwort(res, 500, { code: 'ERKENNUNG' });
        } finally { freigeben(); }
      });
    });
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 16;
  return server;
}

export async function ladeModell(ordner, threads) {
  const { default: sherpa } = await import('sherpa-onnx-node');
  const j = (/** @type {string} */ f) => path.join(ordner, f);
  const rec = await sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: j('encoder.int8.onnx'), decoder: j('decoder.int8.onnx'), joiner: j('joiner.int8.onnx') },
      tokens: j('tokens.txt'), numThreads: threads, provider: 'cpu', modelType: 'nemo_transducer', debug: 0
    },
    decodingMethod: 'greedy_search'
  });
  return async (/** @type {Float32Array} */ samples) => {
    const s = rec.createStream();
    s.acceptWaveform({ sampleRate: RATE, samples });
    const r = await rec.decodeAsync(s);
    return String((r && r.text) ?? rec.getResult(s).text ?? '');
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const threads = Math.min(4, Math.max(1, Number.parseInt(process.env.DIKTAT_THREADS || '2', 10) || 2));
  const erkenne = await ladeModell(process.env.MODELL_DIR || '/modell', threads);
  const server = createServer({ erkenne });
  server.listen(Number(process.env.PORT || 8080), () => console.log(`diktat: bereit (${threads} Threads)`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
}
