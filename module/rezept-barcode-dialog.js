import { nurScanAus, scanneRezeptLokal, zaehleBarcode } from './rezept-barcode-scan.js?v=20261230pp1';
import { uebernehmeNurScan, uebernehmeRezeptInMaske } from './rezept-in-maske.js?v=20261230pp1';
import { anlegenFuerLead, setzeKameraWeg } from './verordnung-anlegen.js?v=20261230pp1';
import { oeffneVerordnungKamera } from './verordnung-kamera.js?v=20261230pp1';
import { arztnameZuLanr } from './arzt-register.js?v=20261230pp1';
import { mobilJetzt } from './mobil-lage.js?v=20261225mo1';
import { belegAusLeinwand, verwerfeBeleg } from './rezept-beleg.js?v=20261230pp1';
import { entferneBarcodeBestaetigung } from './rezept-barcode-bestaetigung.js?v=20261230bc1';

export function initBarcodeDialog(deps) {
  const g=id=>document.getElementById(id);
  if(!g('rezeptScanBtn')) return;
  if(deps.sichtbar()) g('rezeptScanBtn').style.display='';
  let stream=null, controller=null, epoch=0, reading=false, failed=false, handoff=null, liveTimer=null;
  // Live gelesener Barcode: Das Bild dazu zeigt nur den Rahmen. Für die Akte fehlt dann noch das ganze Blatt.
  let gelesen=null;
  // Live-Sucher: nur der rote Rahmen (Anteile des Videobilds, wie #rxScanFrame) wird gelesen.
  const RAHMEN={x:0.08,y:0.32,w:0.84,h:0.36};
  function rahmenFarbe(farbe) {const el=g('rxScanFrame');if(el) el.style.borderColor=farbe;}
  function error(text) {g('rxScanError').textContent=text;g('rxScanError').style.display='';}
  function chooser() {g('rxScanCamera').style.display='none';g('rxScanProcessing').style.display='none';g('rxScanChooser').style.display='flex';}
  function blattSchritt(an) {
    g('rxScanFrame').style.display=an ? 'none' : '';
    g('rxScanHint').textContent=an
      ? 'Barcode gelesen. Jetzt das ganze Blatt ins Bild halten und aufnehmen, damit der Scan in die Patientenakte kommt.'
      : 'Barcode in den Rahmen halten. Ohne Barcode die ganze Vorderseite zeigen und aufnehmen.';
    g('rxScanShotText').textContent=an ? 'Blatt aufnehmen' : 'Aufnehmen';
    g('rxScanOhneBildBtn').hidden=!an;
    if(an) g('rxScanShotBtn').focus();
  }
  function stopCamera() {clearTimeout(liveTimer);liveTimer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;gelesen=null;g('rxScanVideo').srcObject=null;rahmenFarbe('#e11d48');blattSchritt(false);}
  function cancel() {epoch++;controller?.abort();controller=null;reading=false;handoff=null;stopCamera();chooser();}
  async function scan(quelle, token) {
    const scanController=controller;
    if(token!==epoch || !scanController) return;
    g('rxScanChooser').style.display='none';g('rxScanCamera').style.display='none';g('rxScanProcessing').style.display='';g('rxScanError').style.display='none';
    let leseFehler=true;
    try {
      const result=await scanneRezeptLokal(quelle,{signal:scanController.signal,textFallback:true,mitBeleg:true});
      leseFehler=false;
      if(token!==epoch || scanController.signal.aborted) return;
      await uebernehmen(result,token,scanController);
    } catch(e) {
      if(token!==epoch || e.name==='AbortError') return;
      // Testbox 23.11.2026: die verständliche Meldung des Lesers („kein Barcode“, „zu groß“, „mehrere“)
      // wurde hier durch einen Sammeltext ersetzt — Nutzer hielt ein Bild ohne Barcode für einen Lesefehler.
      failed=true;chooser();error(leseFehler && e?.message ? e.message : 'Verordnung konnte nicht übernommen werden. Bitte erneut versuchen oder von Hand erfassen.');
      if(leseFehler) void bieteScanAn(quelle,token);
    } finally {if(handoff===token) handoff=null;if(token===epoch) reading=false;}
  }
  async function uebernehmen(result, token, scanController) {
    if(result.quelle==='barcode') zaehleBarcode('barcode_ok');
    handoff=token;deps.schliessen();
    const befund=await uebernehmeRezeptInMaske(result,{oeffneMaske:()=>deps.maske(null),patienten:deps.patienten,arztname:arztnameZuLanr,
      istAktuell:()=>token===epoch && !scanController.signal.aborted && !g('rezeptModal')?.hidden});
    // B-16: der Anwender bleibt bei seiner angefangenen Verordnung — der Scan darf nicht wortlos verschwinden.
    if(befund?.status==='maske-belegt') {
      const text='Der Scan wurde nicht übernommen: Eine andere Verordnung hat ungespeicherte Änderungen. Bitte erst speichern, dann erneut scannen.';
      if(mobilJetzt()) {deps.meldung?.(text,'error');return;}
      chooser();deps.wahl?.();error(text);
    }
  }
  async function mitLauf(tun) {
    const token=begin();if(token==null) return;
    try {await tun(token,controller);}
    catch {if(token===epoch) deps.meldung?.('Verordnung konnte nicht übernommen werden. Bitte erneut versuchen oder von Hand erfassen.','error');}
    finally {if(handoff===token) handoff=null;if(token===epoch) reading=false;}
  }
  /** Leere Maske mit dem Blatt daneben: nichts gelesen, aber das Bild kommt in die Akte. */
  const nurBild=bild=>mitLauf(async token=>{
    zaehleBarcode('fallback_manuell');failed=false;handoff=token;const lead=anlegenFuerLead();deps.schliessen();
    if(await deps.maske(lead)!==false && token===epoch && !g('rezeptModal')?.hidden) uebernehmeNurScan(bild);
  });
  /** Unlesbar heißt nicht verloren (Kemal 30.12.2026): das Blatt trotzdem behalten und daneben abtippen. */
  async function bieteScanAn(quelle, token) {
    const bild=await nurScanAus(quelle);
    if(!bild || token!==epoch || g('rxScanError').style.display==='none') return;
    const knopf=document.createElement('button');knopf.type='button';knopf.className='btn btn-secondary';knopf.id='rxScanBehaltenBtn';
    knopf.textContent='Scan behalten, von Hand ausfüllen';knopf.style.cssText='display:block;min-height:44px;margin-top:10px;';
    knopf.addEventListener('click',()=>void nurBild(bild));
    g('rxScanError').append(knopf);
  }
  // Am Handy ersetzt die Kamera die Wahl: ein Foto, alles Weitere im Hintergrund (Kemal 26.12.2026).
  setzeKameraWeg(()=>{
    if(!mobilJetzt() || !deps.sichtbar()) return false;
    cancel();failed=false;
    const vonHand=()=>g('rxScanManuellBtn').click();
    oeffneVerordnungKamera({
      vonHand,
      fertig:ergebnis=>mitLauf((token,lauf)=>uebernehmen(ergebnis,token,lauf)),
      nurBild,
    });
    return true;
  });
  // Liest alle ~0,5 s still den Rahmenausschnitt. Kein Treffer = kein Fehlertext, nur weiter suchen.
  async function liveTick(camToken) {
    liveTimer=null;
    const video=g('rxScanVideo');
    if(camToken!==epoch || !stream || reading) return;
    if(video.videoWidth && video.videoHeight) {
      const canvas=document.createElement('canvas');
      let result=null;
      try {
        const sx=Math.round(video.videoWidth*RAHMEN.x), sy=Math.round(video.videoHeight*RAHMEN.y);
        canvas.width=Math.round(video.videoWidth*RAHMEN.w);canvas.height=Math.round(video.videoHeight*RAHMEN.h);
        canvas.getContext('2d').drawImage(video,sx,sy,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
        result=await scanneRezeptLokal(canvas.toDataURL('image/png'));
      } catch { result=null; } finally { canvas.width=canvas.height=0; }
      if(camToken!==epoch || !stream || reading) return;
      if(result) {
        gelesen=result;blattSchritt(true);
        return;
      }
    }
    liveTimer=setTimeout(()=>void liveTick(camToken),500);
  }
  /** Den live gelesenen Barcode übernehmen, mit dem Bild des ganzen Blatts oder (blatt=null) ohne. */
  async function liveUebernehmen(blatt) {
    const result=gelesen;if(!result) return;
    const token=begin();if(token==null) return;
    const scanController=controller;
    try {
      const beleg=blatt ? await belegAusLeinwand(blatt) : null;
      const dataUri=blatt ? blatt.toDataURL('image/jpeg',0.85) : result.dataUri;
      if(token!==epoch) return;
      stopCamera();
      await uebernehmen({...result,dataUri,beleg},token,scanController);
    } catch { if(token===epoch){stopCamera();failed=true;chooser();error('Barcode konnte nicht übernommen werden. Bitte erneut versuchen oder von Hand erfassen.');} }
    finally { if(handoff===token) handoff=null; if(token===epoch) reading=false; }
  }
  function begin() {if(reading) return null;reading=true;controller=new AbortController();return ++epoch;}
  g('rezeptScanBtn').addEventListener('click',()=>{cancel();failed=false;g('rxScanError').style.display='none';deps.wahl(null);});
  g('rxScanFileBtn').addEventListener('click',()=>g('rxScanFileInput').click());
  function nimmDatei(file) {
    if(!file || reading) return;
    const token=begin();if(token==null) return;
    void scan(file,token);
  }
  g('rxScanFileInput').addEventListener('change',event=>{
    const file=event.target.files?.[0];event.target.value='';nimmDatei(file);
  });
  // Am Computer: Datei auf das Feld ziehen. Daneben fallen gelassen, würde der Browser sie statt der Praxis öffnen.
  const wahl=g('rxScanChooser'), ziel=an=>wahl.toggleAttribute('data-ziehen',an);
  g('rezeptScanModal').addEventListener('dragover',event=>{event.preventDefault();ziel(wahl.style.display!=='none');});
  g('rezeptScanModal').addEventListener('dragleave',event=>{if(!event.relatedTarget || !g('rezeptScanModal').contains(event.relatedTarget)) ziel(false);});
  g('rezeptScanModal').addEventListener('drop',event=>{
    event.preventDefault();ziel(false);
    if(wahl.style.display==='none') return;
    const dateien=event.dataTransfer?.files;
    if(dateien?.length>1) {error('Bitte nur eine Datei ablegen, je Verordnung eine.');return;}
    g('rxScanError').style.display='none';nimmDatei(dateien?.[0]);
  });
  g('rxScanWebcamBtn').addEventListener('click',async()=>{
    if(reading) return;
    g('rxScanError').style.display='none';
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      error('Kamera benötigt eine sichere Verbindung. Bitte Bild/PDF auswählen oder von Hand erfassen.');return;
    }
    const token=++epoch;
    stopCamera();
    try {
      let captured;
      try {captured=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1920},height:{ideal:1440}}});}
      catch(e) {if(token!==epoch) return;if(!['OverconstrainedError','NotFoundError'].includes(e.name)) throw e;captured=await navigator.mediaDevices.getUserMedia({video:true});}
      if(token!==epoch){captured.getTracks().forEach(t=>t.stop());return;}
      stream=captured;g('rxScanVideo').srcObject=stream;await g('rxScanVideo').play();
      if(token!==epoch) return;
      const v=g('rxScanVideo'), seite=v.videoWidth && v.videoHeight ? v.videoWidth/v.videoHeight : 4/3;
      // Sucher hat exakt das Seitenverhältnis des Kamerabilds, damit Rahmen und Ausschnitt deckungsgleich sind.
      const vp=g('rxScanViewport');if(vp){vp.style.aspectRatio=String(seite);vp.style.maxWidth=`calc(60vh * ${seite})`;}
      rahmenFarbe('#e11d48');
      g('rxScanChooser').style.display='none';g('rxScanCamera').style.display='';
      liveTimer=setTimeout(()=>void liveTick(token),400);
    } catch {if(token!==epoch) return;stopCamera();chooser();error('Kamera nicht verfügbar. Bitte Browserberechtigung prüfen oder Bild/PDF auswählen.');}
  });
  g('rxScanShotBtn').addEventListener('click',()=>{
    const video=g('rxScanVideo');if(!video.videoWidth || !video.videoHeight || reading) return;
    const canvas=g('rxScanCanvas');
    if(gelesen) {
      canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);
      void liveUebernehmen(canvas).finally(()=>{canvas.width=canvas.height=0;});
      return;
    }
    const token=begin();
    try {
      canvas.width=video.videoWidth;canvas.height=video.videoHeight;
      canvas.getContext('2d').drawImage(video,0,0);const image=canvas.toDataURL('image/png');stopCamera();void scan(image,token);
    } catch {cancel();error('Aufnahme fehlgeschlagen. Bitte Bild/PDF auswählen.');}
    finally {canvas.width=canvas.height=0;}
  });
  g('rxScanOhneBildBtn').addEventListener('click',()=>void liveUebernehmen(null));
  g('rxScanCancelCamBtn').addEventListener('click',cancel);
  g('rxScanCancelReadBtn')?.addEventListener('click',cancel);
  g('rxScanManuellBtn').addEventListener('click',()=>{if(failed) zaehleBarcode('fallback_manuell');failed=false;cancel();});
  deps.verdrahten(leadId=>deps.maske(leadId));
  document.querySelectorAll('[data-modal="rezeptScanModal"]').forEach(el=>el.addEventListener('click',()=>{cancel();deps.schliessen();}));
  // Generic modal close (Escape/backdrop) also cancels asynchronous acquisition.
  const observer=new MutationObserver(()=>{if(g('rezeptScanModal').hidden && !handoff) cancel();});
  observer.observe(g('rezeptScanModal'),{attributes:true,attributeFilter:['hidden']});
  const recipeModal=g('rezeptModal');
  if(recipeModal) new MutationObserver(()=>{
    if(recipeModal.hidden){cancel();entferneBarcodeBestaetigung();verwerfeBeleg();}
  }).observe(recipeModal,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('pagehide',cancel);
}
