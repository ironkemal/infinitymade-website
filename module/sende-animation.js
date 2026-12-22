/**
 * sende-animation.js — Aussehen des KI-Vorschau-Dialogs und die Sende-Bühne.
 *
 * Der geprüfte Brief geht in den Umschlag, der Umschlag fliegt ab, danach schreibt ein Stift
 * Zeile für Zeile neu, bis die Antwort da ist. Kein Prozentbalken: der Fortschritt ist unbekannt.
 *
 * Grundzustand ohne Bewegung = lesbares Blatt mit Text darunter. Lagen stehen deshalb in
 * Koordinaten, nie in `transform` (dashboard.css setzt bei „Bewegung reduzieren“ `transform: none`).
 */

const STIL = `
#kiVorschauModal{--ki-blau:#2563EB;position:fixed;inset:0;z-index:1200;align-items:center;justify-content:center;padding:16px;background:rgba(11,15,23,.45)}
[data-theme="dark"] #kiVorschauModal{--ki-blau:#60A5FA}
#kiVorschauModal [hidden]{display:none!important}
#kiVorschauModal.ki-vd-fertig{pointer-events:none}
#kiVorschauModal.ki-vd-weg{opacity:0;transition:opacity 180ms ease-in}
.ki-vd-karte{width:100%;max-width:600px;max-height:min(90vh,820px);display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius,18px);box-shadow:var(--shadow-e3,0 24px 56px -12px rgba(17,24,39,.3));font-size:14px;line-height:20px}
.ki-vd-karte :is(button,summary,input):focus-visible{outline:2px solid var(--focus-ring,var(--primary));outline-offset:2px}
.ki-vd-kopf{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px 16px 0 24px}
.ki-vd-titel{margin:0;font-size:18px;line-height:24px;font-weight:500;color:var(--text-main);text-wrap:balance}
.ki-vd-unter{margin:4px 0 0;color:var(--text-muted)}
.ki-vd-zu{flex:none;width:44px;height:44px;display:grid;place-items:center;margin-top:-8px;border:0;border-radius:var(--radius-sm,12px);background:transparent;color:var(--text-muted);cursor:pointer}
.ki-vd-zu:hover{background:var(--bg-hover);color:var(--text-main)}
.ki-vd-inhalt{padding:16px 24px 20px;overflow-y:auto;overscroll-behavior:contain}
.ki-vd-brief{border:1px solid var(--border);border-radius:var(--radius-md,14px);box-shadow:var(--shadow-e1,none);overflow:hidden}
.ki-vd-betreff{display:flex;gap:12px;align-items:baseline;padding:12px 16px;border-bottom:1px solid var(--border);font-weight:500;overflow-wrap:anywhere}
.ki-vd-marke{flex:none;color:var(--text-muted);font-size:12px;line-height:16px;font-weight:400}
.ki-vd-text{padding:16px;font-size:15px;line-height:24px;white-space:pre-wrap;overflow-wrap:anywhere}
.ki-vd-text + .ki-vd-text{border-top:1px solid var(--border)}
.ki-vd-text .ki-vd-marke{display:block;margin-bottom:4px}
.ki-vd-platzhalter{padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--ki-blau) 12%,transparent);color:var(--text-main);font-size:.9em;white-space:nowrap}
.ki-vd-hinweis{display:flex;gap:12px;margin:16px 0 8px;color:var(--text-muted);font-size:13px;line-height:18px}
.ki-vd-hinweis svg{flex:none;margin-top:1px;color:var(--text-main)}
.ki-vd-hinweis p{margin:0}
.ki-vd-hinweis p + p{margin-top:4px;color:var(--text-main)}
.ki-vd-mehr{border-top:1px solid var(--border)}
.ki-vd-mehr > summary{display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;list-style:none;color:var(--text-main);border-radius:var(--radius-xxs,6px)}
.ki-vd-mehr > summary::-webkit-details-marker{display:none}
.ki-vd-mehr > summary::after{content:'';margin-left:auto;margin-right:4px;width:7px;height:7px;border:solid var(--text-muted);border-width:0 1.5px 1.5px 0;rotate:45deg;translate:0 -2px;transition:rotate 180ms cubic-bezier(.2,0,0,1)}
.ki-vd-mehr[open] > summary::after{rotate:225deg;translate:0 2px}
.ki-vd-mehr > div{padding:0 0 16px}
.ki-vd-zahl{color:var(--text-muted);font-size:12px;font-variant-numeric:tabular-nums}
.ki-vd-zeile{display:flex;gap:8px}
.ki-vd-zeile input{flex:1 1 auto;min-width:0;min-height:44px;box-sizing:border-box}
#kiVorschauModal .ki-vd-zeile button{flex:none;min-height:44px}
.ki-vd-fehler{margin:8px 0 0;color:var(--danger);font-size:13px}
.ki-vd-chips{display:flex;flex-wrap:wrap;gap:8px}
.ki-vd-chips:not(:empty){margin-top:12px}
.ki-vd-chip{display:inline-flex;align-items:center;padding-left:12px;border:1px solid var(--border-strong,var(--border));border-radius:999px;font-size:13px;overflow-wrap:anywhere}
.ki-vd-chip button{flex:none;width:36px;height:36px;display:grid;place-items:center;border:0;border-radius:999px;background:transparent;color:var(--text-muted);cursor:pointer}
.ki-vd-chip button:hover{color:var(--text-main)}
.ki-vd-roh{margin:0 0 12px;padding:12px;max-height:220px;overflow:auto;border-radius:var(--radius-sm,12px);background:var(--bg-hover);color:var(--text-main);font:12px/18px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.ki-vd-roh:last-child{margin-bottom:0}
.ki-vd-rohtitel{margin:0 0 4px;color:var(--text-muted);font-size:12px;line-height:16px}
.ki-vd-fuss{display:flex;align-items:center;justify-content:flex-end;gap:12px;padding:16px 24px;border-top:1px solid var(--border)}
.ki-vd-fuss p{flex:1 1 auto;margin:0;color:var(--text-muted);font-size:12px;line-height:16px}
#kiVorschauModal .ki-vd-fuss button{flex:none;min-height:44px}
.ki-vd-neu .ki-vd-karte{animation:kiVdEin 240ms cubic-bezier(.16,1,.3,1)}

.ki-vd-buehne{display:flex;flex-direction:column;align-items:center;padding:32px 24px 20px;text-align:center;outline:none}
.ki-vd-buehne svg{display:block;width:240px;max-width:100%;height:auto;overflow:visible}
.ki-vd-buehne .ki-vd-titel{margin-top:20px}
#kiVorschauModal .ki-vd-buehne .btn-ghost{min-height:44px;margin-top:16px}
.ki-vd-wort{display:inline-block}
.ki-vd-wort-neu{animation:kiVdWort 280ms cubic-bezier(.16,1,.3,1)}
.ki-sb-blatt,.ki-sb-huelle{fill:var(--bg-card-solid);stroke:color-mix(in srgb,var(--text-muted) 75%,var(--bg-card-solid));stroke-width:1.5;stroke-linejoin:round}
.ki-sb-alt,.ki-sb-strich{fill:none;stroke-width:5;stroke-linecap:round}
.ki-sb-alt{stroke:var(--border)}
.ki-sb-strich{stroke:var(--ki-blau);stroke-dasharray:1;stroke-dashoffset:0;animation:kiSbSchreiben 3.6s cubic-bezier(.4,0,.2,1) infinite backwards;animation-delay:calc(1.25s + var(--i)*.42s)}
.ki-sb-stift{fill:var(--ki-blau);opacity:0;animation:kiSbStift 3.6s cubic-bezier(.4,0,.2,1) infinite backwards;animation-delay:calc(1.25s + var(--i)*.42s)}
.ki-sb-seite{animation:kiSbSeite 420ms cubic-bezier(.16,1,.3,1) 860ms backwards}
.ki-sb-post{opacity:0;animation:kiSbFlug 1.06s linear}
.ki-sb-brief{animation:kiSbEinwurf 400ms cubic-bezier(.5,0,.2,1) forwards}
.ki-sb-auf{transform-box:fill-box;transform-origin:50% 100%;animation:kiSbAuf 120ms ease-in 380ms forwards}
.ki-sb-zu{transform-box:fill-box;transform-origin:50% 0;animation:kiSbZu 160ms ease-out 500ms backwards}
.ki-sb-haken{opacity:0}
.ki-sb-haken circle{fill:var(--success)}
.ki-sb-haken path{fill:none;stroke:var(--bg-card-solid);stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:0}
.ki-vd-fertig .ki-sb-post{display:none}
.ki-vd-fertig :is(.ki-sb-seite,.ki-sb-strich,.ki-sb-stift){animation:none}
.ki-vd-fertig .ki-sb-haken{opacity:1;transform-box:fill-box;transform-origin:center;animation:kiSbSiegel 260ms cubic-bezier(.16,1,.3,1)}
.ki-vd-fertig .ki-sb-haken path{animation:kiSbHaken 280ms cubic-bezier(.4,0,.2,1) 120ms backwards}
.ki-vd-fertig .ki-vd-buehne .btn-ghost{visibility:hidden}

@keyframes kiVdEin{from{opacity:0;transform:translateY(12px) scale(.985)}}
@keyframes kiVdWort{from{opacity:0;transform:translateY(6px)}}
@keyframes kiSbEinwurf{from{transform:translateY(-22px)}to{transform:translateY(38px)}}
@keyframes kiSbAuf{to{transform:scaleY(0)}}
@keyframes kiSbZu{from{transform:scaleY(0)}}
@keyframes kiSbFlug{0%{opacity:0}8%,60%{opacity:1;transform:none;animation-timing-function:cubic-bezier(.55,0,.8,.4)}96%{opacity:1}100%{opacity:0;transform:translate(210px,-90px) rotate(10deg) scale(.55)}}
@keyframes kiSbSeite{from{opacity:0;transform:translateY(18px)}}
@keyframes kiSbSchreiben{0%{stroke-dashoffset:1;opacity:1}15%,80%{stroke-dashoffset:0;opacity:1}90%{stroke-dashoffset:0;opacity:0}100%{stroke-dashoffset:1;opacity:0}}
@keyframes kiSbStift{0%{opacity:0;transform:none}1%{opacity:1}15%{opacity:1;transform:translateX(var(--l))}18%,100%{opacity:0;transform:translateX(var(--l))}}
@keyframes kiSbSiegel{from{opacity:0;transform:scale(.6)}}
@keyframes kiSbHaken{from{stroke-dashoffset:1}}

#composeSendBtn[data-sendet]::before{content:'';width:16px;height:16px;flex:none;display:inline-block;vertical-align:-3px;background:currentColor;-webkit-mask:var(--ki-flieger) center/contain no-repeat;mask:var(--ki-flieger) center/contain no-repeat;--ki-flieger:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 3 10 14M21 3l-7 18-4-7-7-4z'/%3E%3C/svg%3E");animation:kiFlieger 1.3s cubic-bezier(.4,0,.2,1) infinite}
@keyframes kiFlieger{0%{opacity:0;transform:translate(-8px,8px)}30%,60%{opacity:1;transform:none}100%{opacity:0;transform:translate(10px,-10px)}}

@media (max-width:560px){
  #kiVorschauModal{align-items:flex-end;padding:0}
  .ki-vd-karte{max-width:none;max-height:92vh;max-height:92dvh;border-width:1px 0 0;border-radius:var(--radius,18px) var(--radius,18px) 0 0}
  .ki-vd-kopf{padding:16px 8px 0 16px}
  .ki-vd-inhalt{padding:16px}
  .ki-vd-fuss{flex-wrap:wrap;gap:8px;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px))}
  .ki-vd-fuss p{flex-basis:100%}
  #kiVorschauModal .ki-vd-fuss button{flex:1 1 auto}
}
@media (prefers-reduced-motion:reduce){
  #kiVorschauModal *,#kiVorschauModal *::after,#composeSendBtn[data-sendet]::before{animation:none!important;transition:none!important}
}
`;

/** Fügt den Stil einmal ein. @param {Document | undefined} doc */
export function sendeStil(doc) {
  if (!doc?.head || doc.getElementById('sendeAnimationStil')) return;
  const s = doc.createElement('style');
  s.id = 'sendeAnimationStil';
  s.textContent = STIL;
  doc.head.appendChild(s);
}

/** @type {Record<string, { text: string, zeilen: number[] }>} */
const AKTION = {
  schreiben: { text: 'Die KI schreibt Ihren Entwurf …', zeilen: [72, 66, 72, 40] },
  verbessern: { text: 'Die KI verbessert Ihren Text …', zeilen: [72, 66, 72, 40] },
  kuerzen: { text: 'Die KI kürzt Ihren Text …', zeilen: [52, 34] },
  zusammenfassen: { text: 'Die KI fasst den Text zusammen …', zeilen: [58, 46, 52] }
};

/** Statuszeile zur Aktion, auch für die Leiste hinter dem Dialog. @param {string} [aktion] */
export function kiArbeitetText(aktion = '') {
  return Object.prototype.hasOwnProperty.call(AKTION, aktion) ? AKTION[aktion].text : 'Die KI bereitet Ihren Text vor …';
}

/** Markup der Sende-Bühne. @param {string} [aktion] */
export function sendeBuehneHtml(aktion = '') {
  const neu = Object.prototype.hasOwnProperty.call(AKTION, aktion) ? AKTION[aktion].zeilen : [72, 66, 72, 40];
  const alt = [72, 66, 72, 40];
  const y = (/** @type {number} */ i) => 66 + i * 17;
  return `
    <div class="ki-vd-buehne" tabindex="-1">
      <svg viewBox="0 0 240 164" aria-hidden="true" focusable="false">
        <g class="ki-sb-seite">
          <rect class="ki-sb-blatt" x="70" y="14" width="100" height="136" rx="10"/>
          <path class="ki-sb-alt" d="M84 38h34"/>
          ${alt.map((l, i) => `<path class="ki-sb-alt" d="M84 ${y(i)}h${l}"/>`).join('')}
          ${neu.map((l, i) => `<path class="ki-sb-strich" style="--i:${i}" pathLength="1" d="M84 ${y(i)}h${l}"/>`).join('')}
          ${neu.map((l, i) => `<path class="ki-sb-stift" style="--i:${i};--l:${l}px" d="M84 ${y(i) - 10}l2.6 7.4 7.4 2.6-7.4 2.6-2.6 7.4-2.6-7.4-7.4-2.6 7.4-2.6z"/>`).join('')}
          <g class="ki-sb-haken"><circle cx="168" cy="140" r="18"/><path pathLength="1" d="M160 140.5l5.5 5.5 10.5-11"/></g>
        </g>
        <g class="ki-sb-post">
          <path class="ki-sb-huelle ki-sb-auf" d="M60 76 120 34l60 42z"/>
          <g class="ki-sb-brief">
            <rect class="ki-sb-blatt" x="72" y="42" width="96" height="66" rx="8"/>
            <path class="ki-sb-alt" d="M86 58h34M86 74h66M86 90h40"/>
          </g>
          <path class="ki-sb-huelle" d="M60 76l60 40 60-40v66a8 8 0 0 1-8 8H68a8 8 0 0 1-8-8z"/>
          <path class="ki-sb-huelle ki-sb-zu" d="M60 76l60 44 60-44z"/>
        </g>
      </svg>
      <h3 id="kiVorschauTitle" class="ki-vd-titel" role="status" aria-live="polite"><span class="ki-vd-wort" data-ki-status>Ihr Text wird gesendet …</span></h3>
      <p class="ki-vd-unter" data-ki-unter>Eine E-Mail wird dabei nicht verschickt.</p>
      <button type="button" class="btn-ghost" id="kiVorschauAusblendenBtn" data-modal="kiVorschauModal">Ausblenden</button>
    </div>`;
}
