// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';

/**
 * Vergleichbarer Stand einer Maske: Feldwerte, Haken, Dateien, Papierkästchen und Rezeptart.
 * Genutzt vom Speicherriegel (unten) und vom Verwerfen-Schutz (module/verwerfen-schutz.js).
 * @param {HTMLElement} root
 * @returns {string}
 */
export function maskenSchnappschuss(root) {
  const fields=/** @type {Array<HTMLInputElement>} */ (Array.from(root.querySelectorAll('input,select,textarea')));
  return JSON.stringify([
    root.dataset.rezeptart,
    fields.map(el=>[el.id,el.value,el.checked,
      el.type==='file'?Array.from(el.files || []).map(f=>[f.name,f.size,f.lastModified]):null]),
    Array.from(root.querySelectorAll('.m13-chk')).map(el=>el.className),
  ]);
}

/**
 * One save run owns one unchanged mask, including patient and paper review.
 * @param {HTMLElement | null | undefined} root
 */
export function beginRezeptSpeicherlauf(root) {
  if(!root) throw new Error(fb('Rezeptmaske nicht verfügbar.'));
  const parent=root.parentElement;
  const modal=/** @type {HTMLElement | null | undefined} */ (root.closest?.('.modal-overlay'));
  const hidden=modal?.hidden;
  const snapshot=()=>maskenSchnappschuss(root);
  const before=snapshot();
  const controls=/** @type {Array<HTMLInputElement>} */ (Array.from(root.querySelectorAll('input,select,textarea,button')));
  const previous=controls.map(el=>({el,disabled:el.disabled,readOnly:el.readOnly}));
  const inert=root.inert;
  controls.forEach(el=>{el.disabled=true;});root.inert=true;
  let released=false;
  return {
    pruefe() {
      if(released || root.isConnected===false || root.parentElement!==parent
        || modal?.hidden!==hidden || snapshot()!==before) {
        throw new Error('Angaben während des Speicherns geändert. Bitte erneut prüfen und speichern.');
      }
    },
    freigeben() {
      if(released) return;
      for(const {el,disabled,readOnly} of previous) {
        el.disabled=disabled;
        if(readOnly!==undefined) el.readOnly=readOnly;
      }
      root.inert=inert;released=true;
    },
  };
}
