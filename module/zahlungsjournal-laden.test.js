import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { erstelleZahlungsjournalLader, berechneJournalSummen } from './zahlungsjournal-laden.js';
function fixture() {
 const rows=[],requests=[],toasts=[];
 const body={set innerHTML(v){rows.length=0},appendChild(row){rows.push(row)},querySelectorAll(){return []}};
 const dom={beleglisteBody:body,beleglisteEmpty:{hidden:true},blFilterFrom:{value:''},blFilterTo:{value:''},blFilterType:{value:'all'},blFilterZahlart:{value:'all'}};
 const load=erstelleZahlungsjournalLader({document:{getElementById:id=>dom[id],createElement:()=>({style:{}})},supabase:{auth:{getSession:async()=>({data:{session:{access_token:'QA'}}})}},API:'/api',location:{origin:'https://qa.invalid'},fetch:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),escapeHtml:String,zahlartLabel:String,fmtEur:String,getUserId:()=> 'QA',showToast:(...args)=>toasts.push(args),triggerStorno(){}});
 return {load,rows,requests,toasts,dom};
}
const tick=()=>new Promise(setImmediate);
const row=(type,nr)=>({type,beleg_nr:nr,amount_eur:10,created_at:'2026-10-15T10:00:00Z'});
const response=rows=>({ok:true,json:async()=>rows});
test('Latest filter owns table when old response arrives last',async()=>{
 const f=fixture();const old=f.load();await tick();f.dom.blFilterType.value='zuzahlung';const current=f.load();await tick();
 assert.equal(f.requests[1].url.searchParams.get('type'),'zuzahlung');
 f.requests[1].resolve(response([row('zuzahlung',2)]));await current;
 f.requests[0].resolve(response([row('ausfall',1)]));await old;
 assert.equal(f.rows.length,1);assert.ok(f.rows[0].innerHTML.includes('Zuzahlung'));assert.ok(!f.rows[0].innerHTML.includes('Ausfall'));
});
test('Stale empty response cannot hide current table',async()=>{
 const f=fixture();const old=f.load();await tick();const current=f.load();await tick();f.requests[1].resolve(response([row('zuzahlung',2)]));await current;f.requests[0].resolve(response([]));await old;assert.equal(f.dom.beleglisteEmpty.hidden,true);assert.equal(f.rows.length,1);
});
test('Stale errors ignored; current network error reported',async()=>{
 const f=fixture();const old=f.load();await tick();const current=f.load();await tick();f.requests[0].reject(Error('old'));await old;assert.equal(f.toasts.length,0);f.requests[1].reject(Error('current'));await current;assert.equal(f.toasts.length,1);assert.match(f.toasts[0][0],/current/);
});
test('Current empty result shows empty state',async()=>{const f=fixture();const current=f.load();await tick();f.requests[0].resolve(response([]));await current;assert.equal(f.rows.length,0);assert.equal(f.dom.beleglisteEmpty.hidden,false)});


test('Journal Storno binds original ledger ID through button and dashboard POST', async () => {
  let click;
  let sent;
  const button = { dataset: { id: 'QA-original', nr: '7', val: '30', ref: 'QA', rx: '', pat: '' }, addEventListener(event, fn) { if (event === 'click') click = fn; } };
  const rendered = [];
  const body = { innerHTML: '', appendChild(row) { rendered.push(row); }, querySelectorAll() { return [button]; } };
  const dom = { beleglisteBody: body, beleglisteEmpty: { hidden: true } };
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 'QA' } } }) } };
  const source = fs.readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const context = vm.createContext({ supabase, API: '/api', showInputModal: async () => 'Test', showToast() {}, loadBelegliste() {}, fetch: async (url, options) => { sent = JSON.parse(options.body); return { ok: true }; } });
  vm.runInContext(source.slice(source.indexOf('async function triggerStorno('), source.indexOf('// Wire filters & actions once DOM is ready / loaded')), context);
  const load = erstelleZahlungsjournalLader({ document: { getElementById: id => dom[id], createElement: () => ({ style: {} }) }, supabase, API: '/api', location: { origin: 'https://qa.invalid' }, fetch: async () => response([{ id: 'QA-original', ...row('zuzahlung', 7), amount_eur: 30 }]), escapeHtml: String, zahlartLabel: String, fmtEur: String, getUserId: () => 'QA', showToast() {}, triggerStorno: (...args) => context.triggerStorno(...args) });
  await load();
  assert.match(rendered[0].innerHTML, /data-id="QA-original"/);
  await click();
  assert.equal(sent.original_id, 'QA-original');
  assert.equal(sent.type, 'storno');
  assert.equal(sent.amount_eur, -30);
});

test('Bereits stornierter Originalbeleg bekommt keinen Storno-Knopf', async () => {
  const f = fixture();
  const current = f.load();
  await tick();
  f.requests[0].resolve(response([
    { ...row('zuzahlung', 1), id: 'a', bereits_storniert: true },
    { ...row('zuzahlung', 2), id: 'b', bereits_storniert: false },
    { ...row('storno', 3), id: 'c' },
  ]));
  await current;
  assert.ok(!f.rows[0].innerHTML.includes('bl-storno-btn'));
  assert.ok(f.rows[1].innerHTML.includes('bl-storno-btn'));
  assert.ok(!f.rows[2].innerHTML.includes('bl-storno-btn'));
});

test('Rechnungszahlung (invoice_id) zeigt statt Storno-Knopf den Weg über die Rechnung (Live-Test 19.12.2026)', async () => {
  const f = fixture();
  const current = f.load();
  await tick();
  f.requests[0].resolve(response([
    { ...row('rechnung', 29), id: 'r1', invoice_id: 'inv-1', bereits_storniert: false },
    { ...row('zuzahlung', 30), id: 'z1', bereits_storniert: false },
    { ...row('rechnung', 31), id: 'r2', invoice_id: 'inv-2', bereits_storniert: true },
  ]));
  await current;
  assert.ok(!f.rows[0].innerHTML.includes('bl-storno-btn'));
  assert.ok(f.rows[0].innerHTML.includes('über Rechnung'));
  assert.ok(f.rows[1].innerHTML.includes('bl-storno-btn'));
  assert.ok(!f.rows[2].innerHTML.includes('über Rechnung'), 'bereits stornierte Zahlung: kein Hinweis');
});

test('Schritt 8 (0183): Erstattung zeigt Badge „Erstattung“, Grund und keinen Storno-Knopf', async () => {
  const f = fixture();
  const current = f.load();
  await tick();
  f.requests[0].resolve(response([
    { ...row('erstattung', 4), id: 'e1', amount_eur: -40, storno_reason: 'Kulanz', bereits_storniert: false },
  ]));
  await current;
  assert.ok(f.rows[0].innerHTML.includes('Erstattung'));
  assert.ok(f.rows[0].innerHTML.includes('Kulanz'));
  assert.ok(!f.rows[0].innerHTML.includes('bl-storno-btn'));
});

test('P2-6: erstes Öffnen setzt laufenden Berlin-Monat; Nutzerfilter bleiben erhalten',async()=>{
  const f=fixture(); const loading=f.load();await tick();
  const heute=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date());
  assert.equal(f.dom.blFilterFrom.value,heute.slice(0,7)+'-01');
  assert.ok(f.dom.blFilterTo.value.startsWith(heute.slice(0,7)));
  f.requests[0].resolve(response([]));await loading;
  f.dom.blFilterFrom.value='2026-01-01';const next=f.load();await tick();
  assert.equal(f.requests[1].url.searchParams.get('from'),'2026-01-01');f.requests[1].resolve(response([]));await next;
});
test('P2-6/18.11.: CSV lädt per Header-Token mit Zeitraum herunter, nie ?token= in der URL',async()=>{
  const source=fs.readFileSync(new URL('../dashboard.js',import.meta.url),'utf8');
  const fn=source.slice(source.indexOf('function initBeleglisteUI()'),source.indexOf('// Mahnwesen (Dunning) UI'));
  const lauf=async(status)=>{
    let click;const toasts=[],aufrufe=[],links=[];
    const dom={blExportCsvBtn:{addEventListener:(name,fn)=>{click=fn;}},blFilterFrom:{value:'2026-11-01',addEventListener(){}},blFilterTo:{value:'2026-11-30',addEventListener(){}}};
    const doc={getElementById:id=>dom[id]||null,createElement:()=>{const a={click(){links.push(a);},remove(){}};return a;},body:{appendChild(){}}};
    const fetchFn=async(url,opts)=>{aufrufe.push({url:new URL(url),auth:opts?.headers?.Authorization});return new Response(status===200?'Beleg-Nr.;Datum':'{"error":"Invalid token"}',{status});};
    const UrlMitBlob=class extends URL{static createObjectURL(){return 'blob:x';} static revokeObjectURL(){}};
    const c=vm.createContext({document:doc,loadBelegliste(){},supabase:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}},API:'/api',location:{origin:'https://qa.invalid'},URL:UrlMitBlob,fetch:fetchFn,setTimeout:()=>{},apiFehlertext:async()=>'Ihre Anmeldung ist nicht mehr gültig.',showToast:(...a)=>toasts.push(a)});
    vm.runInContext(fn+'\ninitBeleglisteUI()',c);await click();
    return {toasts,aufrufe,links};
  };
  const ok=await lauf(200);
  assert.equal(ok.aufrufe.length,1);assert.equal(ok.aufrufe[0].url.searchParams.get('from'),'2026-11-01');
  assert.equal(ok.aufrufe[0].url.searchParams.has('token'),false,'Token nie in der URL (Backend lehnt das ab)');
  assert.equal(ok.aufrufe[0].auth,'Bearer synthetic');
  assert.equal(ok.links.length,1);assert.match(ok.links[0].download,/zahlungsjournal_2026-11-01_2026-11-30\.csv/);
  const fehler=await lauf(401);
  assert.equal(fehler.links.length,0);assert.ok(fehler.toasts.some(t=>/CSV-Export: Ihre Anmeldung/.test(t[0])&&t[1]==='error'));
  assert.ok(!fehler.toasts.some(t=>/[{}]/.test(t[0])),'kein rohes JSON');
});

test('V-12: berechneJournalSummen ermittelt Tagessumme (Berlin) und Zeitraum-Saldo centgenau', async () => {
  const s = berechneJournalSummen([
    { amount_eur: 27.76, zahlart: 'bar', created_at: '2026-12-14T09:00:00Z' },
    { amount_eur: -27.76, zahlart: 'bar', created_at: '2026-12-14T09:05:00Z' },
    { amount_eur: 27.76, zahlart: 'ec', created_at: '2026-12-14T09:10:00Z' },
    { amount_eur: 25.00, zahlart: 'ueberweisung', created_at: '2026-12-13T15:00:00Z' },
  ], '2026-12-14');
  assert.equal(s.anzahl, 4);
  assert.equal(s.gesamtEur, 52.76);
  assert.equal(s.heuteAnzahl, 3);
  assert.equal(s.heuteEur, 27.76);
  assert.equal(s.heuteZahlartEur.bar, 0);
  assert.equal(s.heuteZahlartEur.ec, 27.76);

  const f = fixture();
  f.dom.blSummary = { innerHTML: '', hidden: true };
  f.dom.blFilterFrom.value = '2026-12-14';
  f.dom.blFilterTo.value = '2026-12-14';
  const loadP = f.load();
  await tick();
  f.requests[0].resolve(response([
    { ...row('zuzahlung', 1), amount_eur: 27.76, zahlart: 'ec', created_at: '2026-12-14T10:00:00Z' },
  ]));
  await loadP;
  assert.equal(f.dom.blSummary.hidden, false);
  assert.match(f.dom.blSummary.innerHTML, /Tagessumme \(14\.12\.2026\)/);
  assert.match(f.dom.blSummary.innerHTML, /27\.76/);
});
test('F-J1: Rechnungszahlung mit Verordnung zeigt die Art aus anzeige_art, Storno-Knopf nach gespeichertem Typ',async()=>{
 const f=fixture();const p=f.load();await tick();
 f.requests[0].resolve(response([{...row('zuzahlung',2),anzeige_art:'rechnung'},{...row('zuzahlung',1),anzeige_art:'zuzahlung'}]));await p;
 assert.equal(f.rows.length,2);
 assert.ok(f.rows[0].innerHTML.includes('>Rechnung<'));assert.ok(!f.rows[0].innerHTML.includes('>Zuzahlung<'));
 assert.ok(f.rows[1].innerHTML.includes('>Zuzahlung<'));
 assert.ok(f.rows[0].innerHTML.includes('Storno'));
});
