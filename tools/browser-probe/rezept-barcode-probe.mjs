// Regression runner for the same synthetic fixture page inspected in T3 preview.
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
const { headers } = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url),'utf8'));
const workerPath = '/vendor/rezept-ocr/worker.js';
const workerCsp = headers.find(header=>header.source===workerPath).headers[0].value;
const browser=await chromium.launch();
const page=await browser.newPage();
const errors=[];
const foreign=[];
const writes=[];
const fontWarnings=[];
const fonts=[];
page.on('console',message=>{if(/standardFontDataUrl|fetchStandardFontData|Helvetica_path/.test(message.text())) fontWarnings.push(message.text());});
page.on('pageerror',error=>errors.push(error.message));
const konsolenfehler=[];page.on('console',message=>{if(message.type()==='error') konsolenfehler.push(message.text());}); // Befund 2 (Box-Test)
page.on('request',request=>{if(request.method()!=='GET') writes.push(request.method());
  if(request.url().includes('/vendor/pdfjs/standard_fonts/')) fonts.push(request.url());});
await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin==='http://localhost:8081' && url.pathname===workerPath) {
    const response=await route.fetch();
    return route.fulfill({response,headers:{...response.headers(),'content-security-policy':workerCsp}});
  }
  if(url.origin==='http://localhost:8081' || ['data:','blob:'].includes(url.protocol)) return route.continue();
  foreign.push(url.origin);return route.abort();
});
let result;
try {
  await page.goto('http://localhost:8081/tools/browser-probe/rezept-barcode-probe.html');
  // 76 Prüfungen im Kaltstart: auf ausgelastetem Rechner 44–102 s gemessen (10.12.2026), 60 s riss sporadisch.
  await page.waitForFunction(()=>window.m3Probe?.complete,null,{timeout:180000});
  result=await page.evaluate(()=>window.m3Probe.results);
} finally {await browser.close();}
for(const row of result) console.log(`${row.pass?'PASS':'FAIL'} ${row.name || row.file || row.error}${row.info ? ' '+JSON.stringify(row.info) : ''}`);
const pass=result.length===76 && new Set(result.map(row=>row.name || row.file)).size===76
  && result.every(row=>row.pass) && !errors.length && !konsolenfehler.length && !foreign.length && !writes.length && !fontWarnings.length && fonts.length>0;
console.log(JSON.stringify({passed:result.filter(row=>row.pass).length,total:result.length,pageErrors:errors,consoleErrors:konsolenfehler,
  blockedForeignOrigins:foreign,networkWrites:writes,fontWarnings,localFontRequests:fonts.length}));
process.exitCode=pass?0:1;
