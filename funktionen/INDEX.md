# Funktionskarte

> Üretim: 2026-12-14 · `node tools/funktionskarte.mjs`
> **Elle düzenleme.** Script üretir; fonksiyon eklendiğinde "harita güncelle" ile tazelenir.

**7433 fonksiyon** (7302 JS · 104 bash · 27 ps1) · 913 dosya · 43 sidebar modülü

## Kopya adayları — aynı tabloya yazan, birbirini çağırmayan fonksiyonlar

Bu bir suçlama listesi değil, **inceleme kuyruğu**. Projede bilinçli katmanlama var
(ortak taban + alana göre modifikasyon); onu script ayırt edemez. Karar insanın.

### `profiles` — 27 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · profiles:update

**Yol 2 — `zaehlerAbgleichen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `zaehlerAbgleichen()` — [api-backend/merkez-istemci/lizenz-zaehler.js:54](api-backend/merkez-istemci/lizenz-zaehler.js#L54-L79) · 26 satır · profiles:update

**Yol 3 — `createCockpitPraxenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitPraxenRouter()` — [api-backend/routes/cockpit-praxen.js:340](api-backend/routes/cockpit-praxen.js#L340-L606) · 267 satır · profiles:update

**Yol 4 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · profiles:upsert, profiles:update

**Yol 5 — `createMailversandRouter()`** · Ekran: _UI yolu çözülemedi_
- `createMailversandRouter()` — [api-backend/routes/mailversand.js:141](api-backend/routes/mailversand.js#L141-L339) · 199 satır · profiles:update

**Yol 6 — `openStripePortal()`** · Ekran: _UI yolu çözülemedi_
- `openStripePortal()` — [dashboard.js:1674](dashboard.js#L1674-L1784) · 111 satır · profiles:update

**Yol 7 — `ensureClinicLocation()`** · Ekran: _UI yolu çözülemedi_
- `ensureClinicLocation()` — [dashboard.js:4465](dashboard.js#L4465-L4491) · 27 satır · profiles:update

**Yol 8 — `openEmpDetail()`** · Ekran: _UI yolu çözülemedi_
- `openEmpDetail()` — [dashboard.js:9161](dashboard.js#L9161-L9359) · 199 satır · profiles:update

**Yol 9 — `ensureCompanyCode()`** · Ekran: _UI yolu çözülemedi_
- `ensureCompanyCode()` — [dashboard.js:11167](dashboard.js#L11167-L11173) · 7 satır · profiles:update

**Yol 10 — `ensureBookingSlug()`** · Ekran: _UI yolu çözülemedi_
- `ensureBookingSlug()` — [dashboard.js:11184](dashboard.js#L11184-L11197) · 14 satır · profiles:update

**Yol 11 — `wireAbrechnungSettings()`** · Ekran: _UI yolu çözülemedi_
- `wireAbrechnungSettings()` — [module/abrechnung-einstellungen.js:302](module/abrechnung-einstellungen.js#L302-L465) · 164 satır · profiles:update
- `speichern()` — [module/fax-einstellungen.js:112](module/fax-einstellungen.js#L112-L134) · 23 satır · profiles:update
- `verbindeMailSignaturen()` — [module/mail-signatur-anbindung.js:3](module/mail-signatur-anbindung.js#L3-L12) · 10 satır · profiles:update
- `speichern()` — [module/praxis-rechtslinks-einstellungen.js:102](module/praxis-rechtslinks-einstellungen.js#L102-L125) · 24 satır · profiles:update

**Yol 12 — `tabelleHtml()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `mountAutoAnnahme()` — [module/anfragen-auto-annahme.js:33](module/anfragen-auto-annahme.js#L33-L83) · 51 satır · profiles:update
- `speichere()` — [module/anfragen-auto-annahme.js:47](module/anfragen-auto-annahme.js#L47-L50) · 4 satır · profiles:update
- `tabelleHtml()` — [module/extern-abgerechnet.js:39](module/extern-abgerechnet.js#L39-L230) · 192 satır · profiles:update
- `speichere()` — [module/extern-abgerechnet.js:211](module/extern-abgerechnet.js#L211-L229) · 19 satır · profiles:update

**Yol 13 — `saveAusfallSettings()`** · Ekran: _UI yolu çözülemedi_
- `saveAusfallSettings()` — [module/ausfall-einstellungen.js:76](module/ausfall-einstellungen.js#L76-L118) · 43 satır · profiles:update

**Yol 14 — `mountBrandingExtras()`** · Ekran: _UI yolu çözülemedi_
- `mountBrandingExtras()` — [module/branding-ui.js:27](module/branding-ui.js#L27-L103) · 77 satır · profiles:update
- `stempelHochladen()` — [module/stempel.js:55](module/stempel.js#L55-L68) · 14 satır · profiles:update
- `stempelEntfernen()` — [module/stempel.js:70](module/stempel.js#L70-L78) · 9 satır · profiles:update

**Yol 15 — `speichereKonten()`** · Ekran: _UI yolu çözülemedi_
- `speichereKonten()` — [module/buchungskonten.js:323](module/buchungskonten.js#L323-L353) · 31 satır · profiles:update

**Yol 16 — `nur()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `nur()` — [module/datev-einstellungen.js:49](module/datev-einstellungen.js#L49-L201) · 153 satır · profiles:update
- `renderDatevSettings()` — [module/datev-einstellungen.js:93](module/datev-einstellungen.js#L93-L163) · 71 satır · profiles:update

**Yol 17 — `renderLegendeSettings()`** · Ekran: _UI yolu çözülemedi_
- `renderLegendeSettings()` — [module/fussbefund.js:1822](module/fussbefund.js#L1822-L1887) · 66 satır · profiles:update

**Yol 18 — `renderMeinProfil()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `renderMeinProfil()` — [module/mein-profil.js:48](module/mein-profil.js#L48-L161) · 114 satır · profiles:update

**Yol 19 — `speichereStufen()`** · Ekran: _UI yolu çözülemedi_
- `speichereStufen()` — [module/selbstzahler-stufen.js:287](module/selbstzahler-stufen.js#L287-L317) · 31 satır · profiles:update

**Yol 20 — `speichereSchalter()`** · Ekran: _UI yolu çözülemedi_
- `speichereSchalter()` — [module/terminerinnerung-einstellung.js:29](module/terminerinnerung-einstellung.js#L29-L33) · 5 satır · profiles:update

**Yol 21 — `loadProfile()`** · Ekran: _UI yolu çözülemedi_
- `loadProfile()` — [onboarding.js:117](onboarding.js#L117-L175) · 59 satır · profiles:insert

**Yol 22 — `saveStepProgress()`** · Ekran: _UI yolu çözülemedi_
- `saveStepProgress()` — [onboarding.js:283](onboarding.js#L283-L287) · 5 satır · profiles:update

**Yol 23 — `bindBusiness()`** · Ekran: _UI yolu çözülemedi_
- `bindBusiness()` — [onboarding.js:406](onboarding.js#L406-L468) · 63 satır · profiles:update

**Yol 24 — `bindBilling()`** · Ekran: _UI yolu çözülemedi_
- `bindBilling()` — [onboarding.js:471](onboarding.js#L471-L531) · 61 satır · profiles:update
- `handleSave()` — [onboarding.js:475](onboarding.js#L475-L521) · 47 satır · profiles:update

**Yol 25 — `bindOwner()`** · Ekran: _UI yolu çözülemedi_
- `bindOwner()` — [onboarding.js:534](onboarding.js#L534-L560) · 27 satır · profiles:update

**Yol 26 — `bindHours()`** · Ekran: _UI yolu çözülemedi_
- `bindHours()` — [onboarding.js:838](onboarding.js#L838-L883) · 46 satır · profiles:update

**Yol 27 — `bindPlan()`** · Ekran: _UI yolu çözülemedi_
- `bindPlan()` — [onboarding.js:895](onboarding.js#L895-L1047) · 153 satır · profiles:update

### `bookings` — 16 bağımsız yazma yolu

**Yol 1 — `createBookingsFromRequestFactory()`** · Ekran: _UI yolu çözülemedi_
- `createBookingsFromRequestFactory()` — [api-backend/booking/from-request.js:28](api-backend/booking/from-request.js#L28-L254) · 227 satır · bookings:insert
- `insertBooking()` — [api-backend/booking/from-request.js:107](api-backend/booking/from-request.js#L107-L114) · 8 satır · bookings:insert

**Yol 2 — `akteNachAnnahme()`** · Ekran: _UI yolu çözülemedi_
- `akteNachAnnahme()` — [api-backend/booking/lead-aus-anfrage.js:126](api-backend/booking/lead-aus-anfrage.js#L126-L140) · 15 satır · bookings:update

**Yol 3 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · bookings:delete

**Yol 4 — `openBookingActionModal()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `openBookingActionModal()` — [dashboard.js:2354](dashboard.js#L2354-L2732) · 379 satır · bookings:update

**Yol 5 — `handleSessionDrop()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `handleSessionDrop()` — [dashboard.js:2829](dashboard.js#L2829-L2924) · 96 satır · bookings:insert

**Yol 6 — `saveFahrtStartHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtStartHandler()` — [dashboard.js:3056](dashboard.js#L3056-L3117) · 62 satır · bookings:update

**Yol 7 — `markArrivedHandler()`** · Ekran: _UI yolu çözülemedi_
- `markArrivedHandler()` — [dashboard.js:3134](dashboard.js#L3134-L3148) · 15 satır · bookings:update

**Yol 8 — `saveFahrtEndHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtEndHandler()` — [dashboard.js:3178](dashboard.js#L3178-L3261) · 84 satır · bookings:update

**Yol 9 — `handleTerminStarten()`** · Ekran: _UI yolu çözülemedi_
- `handleTerminStarten()` — [dashboard.js:3263](dashboard.js#L3263-L3340) · 78 satır · bookings:update

**Yol 10 — `initBkGroupPatientAutocomplete()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `loadGroupParticipants()` — [dashboard.js:3637](dashboard.js#L3637-L3714) · 78 satır · bookings:update
- `initBkGroupPatientAutocomplete()` — [dashboard.js:3752](dashboard.js#L3752-L3874) · 123 satır · bookings:insert

**Yol 11 — `oeffneAbwesenheitAssistent()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `oeffneAbwesenheitAssistent()` — [module/abwesenheit-termine.js:313](module/abwesenheit-termine.js#L313-L567) · 255 satır · bookings:update
- `render()` — [module/abwesenheit-termine.js:407](module/abwesenheit-termine.js#L407-L562) · 156 satır · bookings:update

**Yol 12 — `markiereNichtErschienen()`** · Ekran: _UI yolu çözülemedi_
- `korrigiereNoShow()` — [module/booking-status-korrektur.js:94](module/booking-status-korrektur.js#L94-L151) · 58 satır · bookings:update
- `markiereNichtErschienen()` — [module/termin-nicht-erschienen.js:118](module/termin-nicht-erschienen.js#L118-L213) · 96 satır · bookings:update

**Yol 13 — `bindeTermin()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `bindeTermin()` — [module/verordnung-termine.js:196](module/verordnung-termine.js#L196-L229) · 34 satır · bookings:update

**Yol 14 — `loeseTermin()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `loeseTermin()` — [module/verordnung-termine.js:232](module/verordnung-termine.js#L232-L240) · 9 satır · bookings:update

**Yol 15 — `oeffneWartelisteEinbuchen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `oeffneWartelisteEinbuchen()` — [module/warteliste-einbuchen.js:112](module/warteliste-einbuchen.js#L112-L377) · 266 satır · bookings:insert
- `entferneBreite()` — [module/warteliste-einbuchen.js:161](module/warteliste-einbuchen.js#L161-L378) · 218 satır · bookings:insert

**Yol 16 — `uebernimmSlot()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `uebernimmSlot()` — [module/warteliste-nachruecker.js:295](module/warteliste-nachruecker.js#L295-L347) · 53 satır · bookings:insert

### `prescriptions` — 12 bağımsız yazma yolu

**Yol 1 — `createExternAbgerechnetRouter()`** · Ekran: _UI yolu çözülemedi_
- `createExternAbgerechnetRouter()` — [api-backend/billing/api/extern-abgerechnet.routes.js:70](api-backend/billing/api/extern-abgerechnet.routes.js#L70-L202) · 133 satır · prescriptions:update

**Yol 2 — `kostentraegerIkZurueckschreiben()`** · Ekran: _UI yolu çözülemedi_
- `kostentraegerIkZurueckschreiben()` — [api-backend/billing/utils/kostentraeger-frisch.js:154](api-backend/billing/utils/kostentraeger-frisch.js#L154-L177) · 24 satır · prescriptions:update

**Yol 3 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · prescriptions:delete

**Yol 4 — `createDokumentMailRouter()`** · Ekran: _UI yolu çözülemedi_
- `createDokumentMailRouter()` — [api-backend/routes/dokument-mail.js:126](api-backend/routes/dokument-mail.js#L126-L516) · 391 satır · prescriptions:update

**Yol 5 — `kassiereZuzahlung()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `kassiereZuzahlung()` — [dashboard.js:5781](dashboard.js#L5781-L5853) · 73 satır · prescriptions:update
- `flipAbrechnungStatus()` — [dashboard.js:6891](dashboard.js#L6891-L6924) · 34 satır · prescriptions:update

**Yol 6 — `storniereZuzahlung()`** · Ekran: _UI yolu çözülemedi_
- `storniereZuzahlung()` — [dashboard.js:5856](dashboard.js#L5856-L5924) · 69 satır · prescriptions:update

**Yol 7 — `triggerStorno()`** · Ekran: _UI yolu çözülemedi_
- `triggerStorno()` — [dashboard.js:14644](dashboard.js#L14644-L14704) · 61 satır · prescriptions:update

**Yol 8 — `downloadDmrzForInvoice()`** · Ekran: _UI yolu çözülemedi_
- `downloadDmrzForInvoice()` — [module/rechnung-dmrz.js:111](module/rechnung-dmrz.js#L111-L189) · 79 satır · prescriptions:update

**Yol 9 — `pruefeVerordnungsfortschritt()`** · Ekran: _UI yolu çözülemedi_
- `pruefeVerordnungsfortschritt()` — [module/sitzungsfortschritt.js:134](module/sitzungsfortschritt.js#L134-L208) · 75 satır · prescriptions:update
- `zaehler()` — [module/sitzungsfortschritt.js:137](module/sitzungsfortschritt.js#L137-L179) · 43 satır · prescriptions:update

**Yol 10 — `speichereEinheiten()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `speichereEinheiten()` — [module/verordnung-einheiten.js:186](module/verordnung-einheiten.js#L186-L206) · 21 satır · prescriptions:update

**Yol 11 — `w()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `w()` — [module/verordnung-import.js:338](module/verordnung-import.js#L338-L993) · 656 satır · prescriptions:update
- `oeffneVerordnungImport()` — [module/verordnung-import.js:703](module/verordnung-import.js#L703-L992) · 290 satır · prescriptions:update
- `senden()` — [module/verordnung-import.js:906](module/verordnung-import.js#L906-L989) · 84 satır · prescriptions:update

**Yol 12 — `betragNullsetzen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `betragNullsetzen()` — [module/zuzahlung-befreiung.js:432](module/zuzahlung-befreiung.js#L432-L443) · 12 satır · prescriptions:update

### `leads` — 11 bağımsız yazma yolu

**Yol 1 — `leadAusAnfrage()`** · Ekran: _UI yolu çözülemedi_
- `leadAusAnfrage()` — [api-backend/booking/lead-aus-anfrage.js:57](api-backend/booking/lead-aus-anfrage.js#L57-L87) · 31 satır · leads:insert

**Yol 2 — `leadAlsGebuchtMarkieren()`** · Ekran: _UI yolu çözülemedi_
- `leadAlsGebuchtMarkieren()` — [api-backend/booking/lead-aus-anfrage.js:95](api-backend/booking/lead-aus-anfrage.js#L95-L101) · 7 satır · leads:update

**Yol 3 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · leads:delete, leads:update

**Yol 4 — `handleDirectAusfallrechnung()`** · Ekran: _UI yolu çözülemedi_
- `handleDirectAusfallrechnung()` — [dashboard.js:3386](dashboard.js#L3386-L3532) · 147 satır · leads:update

**Yol 5 — `maybeOfferAppointmentConfirmEmail()`** · Ekran: _UI yolu çözülemedi_
- `maybeOfferAppointmentConfirmEmail()` — [dashboard.js:6035](dashboard.js#L6035-L6122) · 88 satır · leads:update

**Yol 6 — `initSchnellerfassung()`** · Ekran: _UI yolu çözülemedi_
- `initSchnellerfassung()` — [dashboard.js:15168](dashboard.js#L15168-L15288) · 121 satır · leads:insert

**Yol 7 — `oeffnePatientenImport()`** · Ekran: _UI yolu çözülemedi_
- `oeffnePatientenImport()` — [module/patienten-import.js:451](module/patienten-import.js#L451-L649) · 199 satır · leads:insert, leads:delete
- `importiere()` — [module/patienten-import.js:599](module/patienten-import.js#L599-L618) · 20 satır · leads:insert
- `schritt3()` — [module/patienten-import.js:620](module/patienten-import.js#L620-L646) · 27 satır · leads:delete

**Yol 8 — `montiereVorgeschichte()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `montiereVorgeschichte()` — [module/podo-vorgeschichte-form.js:79](module/podo-vorgeschichte-form.js#L79-L115) · 37 satır · leads:update

**Yol 9 — `$()`** · Ekran: _UI yolu çözülemedi_
- `$()` — [module/podo-vorgeschichte-form.js:88](module/podo-vorgeschichte-form.js#L88-L116) · 29 satır · leads:update

**Yol 10 — `verordnungPatientenAbgleich()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `verordnungPatientenAbgleich()` — [module/verordnung-patient-abgleich.js:19](module/verordnung-patient-abgleich.js#L19-L98) · 80 satır · leads:update

**Yol 11 — `beantworteAltbestand()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `beantworteAltbestand()` — [module/verordnung-podo.js:924](module/verordnung-podo.js#L924-L937) · 14 satır · leads:update

### `businesses` — 7 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · businesses:update

**Yol 2 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · businesses:insert

**Yol 3 — `legeStandardStandortAn()`** · Ekran: _UI yolu çözülemedi_
- `legeStandardStandortAn()` — [api-backend/setup/standard-standort.js:20](api-backend/setup/standard-standort.js#L20-L43) · 24 satır · businesses:insert

**Yol 4 — `toggleStandortDay()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `toggleStandortDay()` — [dashboard.js:8360](dashboard.js#L8360-L8380) · 21 satır · businesses:update

**Yol 5 — `wireBusinessModal()`** · Ekran: _UI yolu çözülemedi_
- `wireBusinessModal()` — [dashboard.js:13105](dashboard.js#L13105-L13187) · 83 satır · businesses:update, businesses:insert

**Yol 6 — `deleteBusiness()`** · Ekran: _UI yolu çözülemedi_
- `deleteBusiness()` — [dashboard.js:13189](dashboard.js#L13189-L13205) · 17 satır · businesses:delete

**Yol 7 — `bindBusiness()`** · Ekran: _UI yolu çözülemedi_
- `bindBusiness()` — [onboarding.js:406](onboarding.js#L406-L468) · 63 satır · businesses:update, businesses:insert

### `document_vorlagen` — 7 bağımsız yazma yolu

**Yol 1 — `openVorlagenAnsicht()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `openVorlagenAnsicht()` — [dashboard.js:10620](dashboard.js#L10620-L10691) · 72 satır · document_vorlagen:update
- `_enterAnsichtEditMode()` — [dashboard.js:10710](dashboard.js#L10710-L10774) · 65 satır · document_vorlagen:update

**Yol 2 — `saveVorlage()`** · Ekran: _UI yolu çözülemedi_
- `saveVorlage()` — [dashboard.js:10880](dashboard.js#L10880-L10908) · 29 satır · document_vorlagen:update, document_vorlagen:insert

**Yol 3 — `deleteVorlage()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `deleteVorlage()` — [dashboard.js:10910](dashboard.js#L10910-L10916) · 7 satır · document_vorlagen:delete

**Yol 4 — `duplicateVorlage()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `duplicateVorlage()` — [dashboard.js:10918](dashboard.js#L10918-L10932) · 15 satır · document_vorlagen:insert

**Yol 5 — `startVorlagenInlineRename()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `startVorlagenInlineRename()` — [dashboard.js:10934](dashboard.js#L10934-L10963) · 30 satır · document_vorlagen:update
- `commit()` — [dashboard.js:10941](dashboard.js#L10941-L10954) · 14 satır · document_vorlagen:update

**Yol 6 — `seedDefaultVorlagen()`** · Ekran: _UI yolu çözülemedi_
- `seedDefaultVorlagen()` — [dashboard.js:10965](dashboard.js#L10965-L10969) · 5 satır · document_vorlagen:insert

**Yol 7 — `seedeVorlagen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `seedeVorlagen()` — [module/vorlagen-seed.js:37](module/vorlagen-seed.js#L37-L47) · 11 satır · document_vorlagen:insert

### `prescription_sessions` — 7 bağımsız yazma yolu

**Yol 1 — `handleSessionDrop()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `handleSessionDrop()` — [dashboard.js:2829](dashboard.js#L2829-L2924) · 96 satır · prescription_sessions:update

**Yol 2 — `linkBookingsToPrescriptionSessions()`** · Ekran: _UI yolu çözülemedi_
- `linkBookingsToPrescriptionSessions()` — [dashboard.js:5939](dashboard.js#L5939-L6033) · 95 satır · prescription_sessions:update, prescription_sessions:insert
- `gleicheSitzungenAb()` — [module/sitzung-abgleich.js:176](module/sitzung-abgleich.js#L176-L267) · 92 satır · prescription_sessions:upsert

**Yol 3 — `markiereNichtErschienen()`** · Ekran: _UI yolu çözülemedi_
- `korrigiereNoShow()` — [module/booking-status-korrektur.js:94](module/booking-status-korrektur.js#L94-L151) · 58 satır · prescription_sessions:update
- `markiereNichtErschienen()` — [module/termin-nicht-erschienen.js:118](module/termin-nicht-erschienen.js#L118-L213) · 96 satır · prescription_sessions:update
- `rebindeNoShowSitzungen()` — [module/termin-nicht-erschienen.js:298](module/termin-nicht-erschienen.js#L298-L334) · 37 satır · prescription_sessions:update

**Yol 4 — `bucheErgaenzendMit()`** · Ekran: _UI yolu çözülemedi_
- `bucheErgaenzendMit()` — [module/ergaenzend-mitbuchen.js:35](module/ergaenzend-mitbuchen.js#L35-L52) · 18 satır · prescription_sessions:update

**Yol 5 — `bindeSitzungenAnTermin()`** · Ekran: _UI yolu çözülemedi_
- `bindeSitzungenAnTermin()` — [module/sitzung-bindung.js:50](module/sitzung-bindung.js#L50-L212) · 163 satır · prescription_sessions:update

**Yol 6 — `_verdrahteSitzungsHeilmittelTausch()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `_verdrahteSitzungsHeilmittelTausch()` — [module/verordnung-detail.js:1123](module/verordnung-detail.js#L1123-L1193) · 71 satır · prescription_sessions:update

**Yol 7 — `schreibeVerordnung()`** · Ekran: _UI yolu çözülemedi_
- `schreibeVerordnung()` — [module/verordnung-maske.js:884](module/verordnung-maske.js#L884-L967) · 84 satır · prescription_sessions:update

### `services` — 6 bağımsız yazma yolu

**Yol 1 — `ensureBlankoBonusServices()`** · Ekran: _UI yolu çözülemedi_
- `ensureBlankoBonusServices()` — [dashboard.js:6132](dashboard.js#L6132-L6171) · 40 satır · services:update, services:insert

**Yol 2 — `normName()`** · Ekran: _UI yolu çözülemedi_
- `autoSeedGkvServices()` — [dashboard.js:7706](dashboard.js#L7706-L7733) · 28 satır · services:insert
- `normName()` — [onboarding.js:624](onboarding.js#L624-L753) · 130 satır · services:update, services:insert, services:delete
- `syncServices()` — [onboarding.js:643](onboarding.js#L643-L753) · 111 satır · services:update, services:insert, services:delete

**Yol 3 — `migratePodologieLegacyServices()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `migratePodologieLegacyServices()` — [dashboard.js:7860](dashboard.js#L7860-L7895) · 36 satır · services:update

**Yol 4 — `wireBusinessModal()`** · Ekran: _UI yolu çözülemedi_
- `wireBusinessModal()` — [dashboard.js:13105](dashboard.js#L13105-L13187) · 83 satır · services:insert

**Yol 5 — `loescheLeistung()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `loescheLeistung()` — [module/leistungen-feinschliff.js:147](module/leistungen-feinschliff.js#L147-L152) · 6 satır · services:delete

**Yol 6 — `migrierePhysioAltlast()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `migrierePhysioAltlast()` — [module/physio-katalog-migration.js:99](module/physio-katalog-migration.js#L99-L107) · 9 satır · services:update

### `employee_business_assignments` — 5 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · employee_business_assignments:delete

**Yol 2 — `renderOtherStandortEmps()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `renderOtherStandortEmps()` — [dashboard.js:8894](dashboard.js#L8894-L8979) · 86 satır · employee_business_assignments:upsert

**Yol 3 — `renderEmpStandortList()`** · Ekran: _UI yolu çözülemedi_
- `renderEmpStandortList()` — [dashboard.js:9025](dashboard.js#L9025-L9090) · 66 satır · employee_business_assignments:upsert, employee_business_assignments:delete

**Yol 4 — `saveEmpPermissions()`** · Ekran: _UI yolu çözülemedi_
- `saveEmpPermissions()` — [dashboard.js:9118](dashboard.js#L9118-L9159) · 42 satır · employee_business_assignments:upsert

**Yol 5 — `standortZuordnen()`** · Ekran: _UI yolu çözülemedi_
- `standortZuordnen()` — [module/mitarbeiter-zugang.js:473](module/mitarbeiter-zugang.js#L473-L480) · 8 satır · employee_business_assignments:upsert

### `ops_customers` — 5 bağımsız yazma yolu

**Yol 1 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · ops_customers:update

**Yol 2 — `createPracticeFromBooking()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `createPracticeFromBooking()` — [ops/calendar.js:254](ops/calendar.js#L254-L300) · 47 satır · ops_customers:insert

**Yol 3 — `openQuoteModal()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `updateCustomer()` — [ops/crm.js:125](ops/crm.js#L125-L129) · 5 satır · ops_customers:update
- `openLeadModal()` — [ops/crm.js:142](ops/crm.js#L142-L233) · 92 satır · ops_customers:insert
- `opt()` — [ops/crm.js:145](ops/crm.js#L145-L232) · 88 satır · ops_customers:insert
- `openPracticeModal()` — [ops/customers.js:290](ops/customers.js#L290-L479) · 190 satır · ops_customers:update, ops_customers:insert
- `openCreateTrialModal()` — [ops/customers.js:513](ops/customers.js#L513-L635) · 123 satır · ops_customers:update
- `openExtendTrialModal()` — [ops/customers.js:701](ops/customers.js#L701-L740) · 40 satır · ops_customers:update
- `renderDrawer()` — [ops/customers.js:1286](ops/customers.js#L1286-L1650) · 365 satır · ops_customers:update, ops_customers:delete
- `openQuoteModal()` — [ops/quotes.js:167](ops/quotes.js#L167-L707) · 541 satır · ops_customers:update

**Yol 4 — `syncUnlinkedSaas()`** · Ekran: _UI yolu çözülemedi_
- `syncUnlinkedSaas()` — [ops/customers.js:267](ops/customers.js#L267-L288) · 22 satır · ops_customers:insert

**Yol 5 — `renderRadar()`** · Ekran: _UI yolu çözülemedi_
- `renderRadar()` — [ops/radar.js:375](ops/radar.js#L375-L523) · 149 satır · ops_customers:update

### `employee_services` — 4 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · employee_services:delete

**Yol 2 — `loadEmpServices()`** · Ekran: _UI yolu çözülemedi_
- `loadEmpServices()` — [dashboard.js:9499](dashboard.js#L9499-L9588) · 90 satır · employee_services:insert, employee_services:delete

**Yol 3 — `zuordnungSpeichern()`** · Ekran: _UI yolu çözülemedi_
- `zuordnungSpeichern()` — [module/leistung-zuordnung.js:18](module/leistung-zuordnung.js#L18-L27) · 10 satır · employee_services:delete, employee_services:insert

**Yol 4 — `normName()`** · Ekran: _UI yolu çözülemedi_
- `normName()` — [onboarding.js:624](onboarding.js#L624-L753) · 130 satır · employee_services:insert
- `syncServices()` — [onboarding.js:643](onboarding.js#L643-L753) · 111 satır · employee_services:insert

### `mitarbeiter_anstellung` — 4 bağımsız yazma yolu

**Yol 1 — `austrittVermerken()`** · Ekran: _UI yolu çözülemedi_
- `austrittVermerken()` — [api-backend/routes/mitarbeiter-zugang.js:389](api-backend/routes/mitarbeiter-zugang.js#L389-L403) · 15 satır · mitarbeiter_anstellung:upsert

**Yol 2 — `austrittAufheben()`** · Ekran: _UI yolu çözülemedi_
- `austrittAufheben()` — [api-backend/routes/mitarbeiter-zugang.js:413](api-backend/routes/mitarbeiter-zugang.js#L413-L423) · 11 satır · mitarbeiter_anstellung:update

**Yol 3 — `speichereAnstellung()`** · Ekran: _UI yolu çözülemedi_
- `speichereAnstellung()` — [module/anstellung.js:344](module/anstellung.js#L344-L383) · 40 satır · mitarbeiter_anstellung:upsert

**Yol 4 — `mountEhemalige()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `mountEhemalige()` — [module/ehemalige-mitarbeiter.js:102](module/ehemalige-mitarbeiter.js#L102-L163) · 62 satır · mitarbeiter_anstellung:delete

### `patient_consents` — 4 bağımsız yazma yolu

**Yol 1 — `createFormularSignierenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createFormularSignierenRouter()` — [api-backend/routes/formular-signieren.js:124](api-backend/routes/formular-signieren.js#L124-L361) · 238 satır · patient_consents:insert

**Yol 2 — `noopMiddleware()`** · Ekran: _UI yolu çözülemedi_
- `noopMiddleware()` — [api-backend/routes/formular-signieren.js:128](api-backend/routes/formular-signieren.js#L128-L362) · 235 satır · patient_consents:insert

**Yol 3 — `speichereEinwilligung()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `speichereEinwilligung()` — [module/patienten-einwilligung.js:367](module/patienten-einwilligung.js#L367-L406) · 40 satır · patient_consents:insert

**Yol 4 — `widerrufen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `widerrufen()` — [module/patienten-einwilligung.js:615](module/patienten-einwilligung.js#L615-L633) · 19 satır · patient_consents:update

### `time_offs` — 4 bağımsız yazma yolu

**Yol 1 — `createAusfallMeldenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createAusfallMeldenRouter()` — [api-backend/routes/ausfall-melden.js:103](api-backend/routes/ausfall-melden.js#L103-L466) · 364 satır · time_offs:update

**Yol 2 — `openEmpDetail()`** · Ekran: _UI yolu çözülemedi_
- `loadTeam()` — [dashboard.js:8632](dashboard.js#L8632-L8792) · 161 satır · time_offs:insert
- `openEmpDetail()` — [dashboard.js:9161](dashboard.js#L9161-L9359) · 199 satır · time_offs:insert

**Yol 3 — `loescheAbwesenheit()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `loescheAbwesenheit()` — [module/abwesenheit-team.js:67](module/abwesenheit-team.js#L67-L73) · 7 satır · time_offs:delete

**Yol 4 — `mountEhemalige()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `mountEhemalige()` — [module/ehemalige-mitarbeiter.js:102](module/ehemalige-mitarbeiter.js#L102-L163) · 62 satır · time_offs:delete

### `abrechnung` — 3 bağımsız yazma yolu

**Yol 1 — `createZuzahlungsforderungRouter()`** · Ekran: _UI yolu çözülemedi_
- `aktualisiereArtefaktVersion()` — [api-backend/billing/api/artefakt-version.js:150](api-backend/billing/api/artefakt-version.js#L150-L246) · 97 satır · abrechnung:update
- `createZuzahlungsforderungRouter()` — [api-backend/billing/api/zuzahlungsforderung.routes.js:132](api-backend/billing/api/zuzahlungsforderung.routes.js#L132-L1578) · 1447 satır · abrechnung:update, abrechnung:insert

**Yol 2 — `verworfeneNummerFesthalten()`** · Ekran: _UI yolu çözülemedi_
- `verworfeneNummerFesthalten()` — [api-backend/billing/api/verworfen.js:127](api-backend/billing/api/verworfen.js#L127-L179) · 53 satır · abrechnung:insert

**Yol 3 — `downloadAbrechnungFile()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `downloadAbrechnungFile()` — [module/abrechnung-detail.js:795](module/abrechnung-detail.js#L795-L818) · 24 satır · abrechnung:update

### `aerzte` — 3 bağımsız yazma yolu

**Yol 1 — `resolveOrCreateArzt()`** · Ekran: _UI yolu çözülemedi_
- `resolveOrCreateArzt()` — [api-backend/lib/arzt-registry.js:84](api-backend/lib/arzt-registry.js#L84-L240) · 157 satır · aerzte:update, aerzte:insert

**Yol 2 — `deleteAerzte()`** · Ekran: _UI yolu çözülemedi_
- `deleteAerzte()` — [dashboard.js:12430](dashboard.js#L12430-L12436) · 7 satır · aerzte:delete

**Yol 3 — `editAerzte()`** · Ekran: _UI yolu çözülemedi_
- `editAerzte()` — [dashboard.js:12438](dashboard.js#L12438-L12483) · 46 satır · aerzte:update

### `data_access_log` — 3 bağımsız yazma yolu

**Yol 1 — `logAccess()`** · Ekran: _UI yolu çözülemedi_
- `logAccess()` — [api-backend/_lib/access-log.js:109](api-backend/_lib/access-log.js#L109-L131) · 23 satır · data_access_log:insert

**Yol 2 — `createAusfallMeldenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createAusfallMeldenRouter()` — [api-backend/routes/ausfall-melden.js:103](api-backend/routes/ausfall-melden.js#L103-L466) · 364 satır · data_access_log:insert

**Yol 3 — `createCockpitPraxenRouter()`** · Ekran: _UI yolu çözülemedi_
- `schreibeProtokoll()` — [api-backend/routes/cockpit-praxen.js:297](api-backend/routes/cockpit-praxen.js#L297-L300) · 4 satır · data_access_log:insert
- `markiereErgebnis()` — [api-backend/routes/cockpit-praxen.js:309](api-backend/routes/cockpit-praxen.js#L309-L317) · 9 satır · data_access_log:update
- `createCockpitPraxenRouter()` — [api-backend/routes/cockpit-praxen.js:340](api-backend/routes/cockpit-praxen.js#L340-L606) · 267 satır · data_access_log:insert

### `ops_alerts` — 3 bağımsız yazma yolu

**Yol 1 — `notifyUrgentTicket()`** · Ekran: _UI yolu çözülemedi_
- `notifyUrgentTicket()` — [api-backend/routes/support.js:262](api-backend/routes/support.js#L262-L305) · 44 satır · ops_alerts:insert

**Yol 2 — `wire()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `wire()` — [ops/cockpit-home.js:217](ops/cockpit-home.js#L217-L238) · 22 satır · ops_alerts:update
- `byId()` — [ops/cockpit-home.js:225](ops/cockpit-home.js#L225-L240) · 16 satır · ops_alerts:update

**Yol 3 — `renderRadar()`** · Ekran: _UI yolu çözülemedi_
- `renderRadar()` — [ops/radar.js:375](ops/radar.js#L375-L523) · 149 satır · ops_alerts:update

### `patient_dokumente` — 3 bağımsız yazma yolu

**Yol 1 — `createFormularSignierenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createFormularSignierenRouter()` — [api-backend/routes/formular-signieren.js:124](api-backend/routes/formular-signieren.js#L124-L361) · 238 satır · patient_dokumente:insert

**Yol 2 — `noopMiddleware()`** · Ekran: _UI yolu çözülemedi_
- `noopMiddleware()` — [api-backend/routes/formular-signieren.js:128](api-backend/routes/formular-signieren.js#L128-L362) · 235 satır · patient_dokumente:insert

**Yol 3 — `ladeDokumente()`** · Ekran: _UI yolu çözülemedi_
- `montiereHost()` — [module/patient-dokumente.js:189](module/patient-dokumente.js#L189-L327) · 139 satır · patient_dokumente:insert
- `ladeDokumente()` — [module/patient-dokumente.js:329](module/patient-dokumente.js#L329-L483) · 155 satır · patient_dokumente:update

### `praxis_mailversand` — 3 bağımsız yazma yolu

**Yol 1 — `speichereGmailMailversand()`** · Ekran: _UI yolu çözülemedi_
- `speichereGmailMailversand()` — [api-backend/lib/mail.js:195](api-backend/lib/mail.js#L195-L208) · 14 satır · praxis_mailversand:upsert

**Yol 2 — `meldeVerbindungsfehler()`** · Ekran: _UI yolu çözülemedi_
- `meldeVerbindungsfehler()` — [api-backend/lib/mail.js:346](api-backend/lib/mail.js#L346-L354) · 9 satır · praxis_mailversand:update

**Yol 3 — `createMailversandRouter()`** · Ekran: _UI yolu çözülemedi_
- `createMailversandRouter()` — [api-backend/routes/mailversand.js:141](api-backend/routes/mailversand.js#L141-L339) · 199 satır · praxis_mailversand:upsert, praxis_mailversand:update

### `rooms` — 3 bağımsız yazma yolu

**Yol 1 — `speichereRaum()`** · Ekran: _UI yolu çözülemedi_
- `speichereRaum()` — [module/raum-verwaltung.js:188](module/raum-verwaltung.js#L188-L264) · 77 satır · rooms:update, rooms:insert

**Yol 2 — `setzeRaumAktiv()`** · Ekran: _UI yolu çözülemedi_
- `setzeRaumAktiv()` — [module/raum-verwaltung.js:271](module/raum-verwaltung.js#L271-L286) · 16 satır · rooms:update

**Yol 3 — `loescheRaum()`** · Ekran: _UI yolu çözülemedi_
- `loescheRaum()` — [module/raum-verwaltung.js:293](module/raum-verwaltung.js#L293-L308) · 16 satır · rooms:delete

### `anamnese` — 2 bağımsız yazma yolu

**Yol 1 — `speichereNeu()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `speichereNeu()` — [module/anamnese-daten.js:69](module/anamnese-daten.js#L69-L75) · 7 satır · anamnese:insert

**Yol 2 — `markiereGeprueft()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `markiereGeprueft()` — [module/anamnese-daten.js:88](module/anamnese-daten.js#L88-L95) · 8 satır · anamnese:update

### `breaks` — 2 bağımsız yazma yolu

**Yol 1 — `renderHoursGrid()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `renderHoursGrid()` — [dashboard.js:8384](dashboard.js#L8384-L8456) · 73 satır · breaks:insert, breaks:delete

**Yol 2 — `loadEmpHours()`** · Ekran: _UI yolu çözülemedi_
- `loadEmpHours()` — [dashboard.js:9398](dashboard.js#L9398-L9497) · 100 satır · breaks:insert, breaks:delete

### `custom_days` — 2 bağımsız yazma yolu

**Yol 1 — `saveSpecialDays()`** · Ekran: _UI yolu çözülemedi_
- `saveSpecialDays()` — [dashboard.js:8529](dashboard.js#L8529-L8555) · 27 satır · custom_days:upsert

**Yol 2 — `feiertageKnopf()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `feiertageKnopf()` — [module/feiertage-knopf.js:39](module/feiertage-knopf.js#L39-L102) · 64 satır · custom_days:upsert

### `employee_scope_overrides` — 2 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:114](api-backend/dsgvo/loeschen.js#L114-L842) · 729 satır · employee_scope_overrides:delete

**Yol 2 — `saveEmpPermissions()`** · Ekran: _UI yolu çözülemedi_
- `saveEmpPermissions()` — [dashboard.js:9118](dashboard.js#L9118-L9159) · 42 satır · employee_scope_overrides:delete, employee_scope_overrides:insert

### `employee_standort_plan` — 2 bağımsız yazma yolu

**Yol 1 — `standortplanAufraeumen()`** · Ekran: _UI yolu çözülemedi_
- `standortplanAufraeumen()` — [api-backend/routes/mitarbeiter-zugang.js:365](api-backend/routes/mitarbeiter-zugang.js#L365-L378) · 14 satır · employee_standort_plan:delete

**Yol 2 — `mountStandortPlan()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `mountStandortPlan()` — [module/standort-plan.js:511](module/standort-plan.js#L511-L658) · 148 satır · employee_standort_plan:insert, employee_standort_plan:update, employee_standort_plan:delete
- `speichern()` — [module/standort-plan.js:606](module/standort-plan.js#L606-L655) · 50 satır · employee_standort_plan:insert, employee_standort_plan:update, employee_standort_plan:delete

### `fahrten` — 2 bağımsız yazma yolu

**Yol 1 — `saveFahrtStartHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtStartHandler()` — [dashboard.js:3056](dashboard.js#L3056-L3117) · 62 satır · fahrten:upsert

**Yol 2 — `saveFahrtEndHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtEndHandler()` — [dashboard.js:3178](dashboard.js#L3178-L3261) · 84 satır · fahrten:upsert

### `invoices` — 2 bağımsız yazma yolu

**Yol 1 — `saveInvoice()`** · Ekran: _UI yolu çözülemedi_
- `saveInvoice()` — [dashboard.js:12031](dashboard.js#L12031-L12147) · 117 satır · invoices:update, invoices:insert

**Yol 2 — `frageZahlungsstatus()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `markiereRechnungBezahlt()` — [module/rechnung-zahlung.js:83](module/rechnung-zahlung.js#L83-L95) · 13 satır · invoices:update
- `frageZahlungsstatus()` — [module/rechnung-zahlung.js:273](module/rechnung-zahlung.js#L273-L344) · 72 satır · invoices:update

### `mail_versandprotokoll` — 2 bağımsız yazma yolu

**Yol 1 — `reserviereMailVersand()`** · Ekran: _UI yolu çözülemedi_
- `reserviereMailVersand()` — [api-backend/lib/mail-protokoll.js:108](api-backend/lib/mail-protokoll.js#L108-L155) · 48 satır · mail_versandprotokoll:insert

**Yol 2 — `schliesseMailVersandAb()`** · Ekran: _UI yolu çözülemedi_
- `schliesseMailVersandAb()` — [api-backend/lib/mail-protokoll.js:162](api-backend/lib/mail-protokoll.js#L162-L176) · 15 satır · mail_versandprotokoll:update

### `messreihen` — 2 bağımsız yazma yolu

**Yol 1 — `refreshMessreihen()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `refreshMessreihen()` — [dashboard.js:7017](dashboard.js#L7017-L7087) · 71 satır · messreihen:update
- `saveMessung()` — [dashboard.js:7138](dashboard.js#L7138-L7172) · 35 satır · messreihen:insert

**Yol 2 — `renderFormular()`** · Ekran: ortak yardımcı — 38 modülden çağrılıyor
- `renderFormular()` — [module/physio-befund.js:721](module/physio-befund.js#L721-L1077) · 357 satır · messreihen:insert
- `speichern()` — [module/physio-befund.js:973](module/physio-befund.js#L973-L1073) · 101 satır · messreihen:insert
- `zeigeWiederholenDialog()` — [module/physio-befund.js:1082](module/physio-befund.js#L1082-L1122) · 41 satır · messreihen:insert

## Çift render adayları — aynı DOM id'ye HTML basan, birbirini çağırmayan fonksiyonlar

Tabloya yazmayan kopyaları yakalar (aynı ekranı iki yol çiziyor mu). Yaklaşık sinyal:
fonksiyon id'yi tutuyor ve gövdesinde bir yerde HTML basıyor. İnceleme kuyruğu, karar insanın.

- `#abDetailContent` — 2 yol: [`leere()`](module/abrechnung-detail.js#L178-L184) · [`zeigeAbrechnungDetail()`](module/abrechnung-detail.js#L186-L235)
- `#bkGroupParticipantsList` — 2 yol: [`loadGroupParticipants()`](dashboard.js#L3637-L3714) · [`renderLocalGroupParticipants()`](dashboard.js#L3716-L3750)
- `#bkService` — 2 yol: [`populateSrvSelect()`](dashboard.js#L4237-L4247) · [`wechsleLeistungsoptionen()`](module/termin-leistungen.js#L526-L536)
- `#bkSlotsList` — 2 yol: [`loadBookingSlots()`](booking.js#L254-L327) · [`ersterFreierTagImMonat()`](booking.js#L433-L441)
- `#zaaResult` — 2 yol: [`runZaaUpload()`](dashboard.js#L13940-L13987) · [`showZaaErrors()`](dashboard.js#L13997-L14016)

## En çok yazılan tablolar

- `profiles` — 37 ayrı fonksiyon yazıyor
- `bookings` — 21 ayrı fonksiyon yazıyor
- `prescriptions` — 16 ayrı fonksiyon yazıyor
- `leads` — 13 ayrı fonksiyon yazıyor
- `ops_customers` — 12 ayrı fonksiyon yazıyor
- `prescription_sessions` — 10 ayrı fonksiyon yazıyor
- `document_vorlagen` — 9 ayrı fonksiyon yazıyor
- `ops_todos` — 9 ayrı fonksiyon yazıyor
- `services` — 8 ayrı fonksiyon yazıyor
- `businesses` — 7 ayrı fonksiyon yazıyor
- `praxis_aufgaben` — 6 ayrı fonksiyon yazıyor
- `data_access_log` — 5 ayrı fonksiyon yazıyor
- `employee_services` — 5 ayrı fonksiyon yazıyor
- `employee_business_assignments` — 5 ayrı fonksiyon yazıyor
- `time_offs` — 5 ayrı fonksiyon yazıyor
- `messreihen` — 5 ayrı fonksiyon yazıyor
- `ops_content` — 5 ayrı fonksiyon yazıyor
- `abrechnung` — 4 ayrı fonksiyon yazıyor
- `box_lizenz_status` — 4 ayrı fonksiyon yazıyor
- `patient_dokumente` — 4 ayrı fonksiyon yazıyor

## Bilinçli aynalar — kod içinde beyan edilmiş (kopya DEĞiL)

Frontend/backend paylaşılan modül yolu yok; bu yüzden aynı kural iki dosyaya
yazılmış ve kod bunu kendi yorumunda söylemiş („Spiegel von“ / „Identisch mit“).
Bunları birleştirme — birleştirilecek olsaydı zaten tek dosya olurdu.

- `ausstellerSnapshot()` — [api-backend/lib/rechnung-snapshot.js:42](api-backend/lib/rechnung-snapshot.js#L42-L55) — Spiegel von module/branding
- `bgFehltFuerRechnung()` — [api-backend/lib/rezept-felder.js:347](api-backend/lib/rezept-felder.js#L347-L353) — Spiegel von `bgFehltFuerRechnung` in `module/bg-angaben
- `dgStamm()` — [api-backend/billing/api/verordnung-status.routes.js:132](api-backend/billing/api/verordnung-status.routes.js#L132-L136) — Spiegel von `dgWurzel()` in `module/verordnung-regeln
- `empfaengerSnapshot()` — [api-backend/lib/rechnung-snapshot.js:86](api-backend/lib/rechnung-snapshot.js#L86-L107) — Spiegel von module/bg-angaben
- `extractSpiegelHinweis()` — [tools/funktionskarte-shell.mjs:74](tools/funktionskarte-shell.mjs#L74-L98) — Spiegel von" / "Identisch mit")
- `fehlendePflichtangaben()` — [api-backend/billing/api/abrechnung.routes.js:479](api-backend/billing/api/abrechnung.routes.js#L479-L485) — Spiegel von module/beleg-druck
- `fehlendePflichtangaben()` — [module/beleg-druck.js:64](module/beleg-druck.js#L64-L70) — Identisch mit `fehlendePflichtangaben()` im Backend — beim Ändern beide
- `istEchteUebersetzung()` — [api-backend/billing/zaa/anwenden.js:17](api-backend/billing/zaa/anwenden.js#L17-L20) — identisch mit dem Dateitext (z
- `kartenIkNormalisieren()` — [module/krankenkasse-suche.js:169](module/krankenkasse-suche.js#L169-L172) — Spiegel von `kartenIkNormalisieren()` in `api-backend/lib/rezept-felder
- `leitsymptomatikAlsBitmaske()` — [api-backend/billing/dta/leitsymptomatik.js:59](api-backend/billing/dta/leitsymptomatik.js#L59-L97) — Spiegel von `leitsymptomatikListe()` in `module/verordnung-pruefung
- `leitsymptomatikListe()` — [module/verordnung-pruefung.js:117](module/verordnung-pruefung.js#L117-L129) — Spiegel von `api-backend/billing/dta/leitsymptomatik
- `pruefTitel()` — [module/verordnung-uebersicht.js:589](module/verordnung-uebersicht.js#L589-L595) — Spiegel von `pruefTitel` in module/verordnung-liste
- `spiegelYakala()` — [tools/funktionskarte.mjs:176](tools/funktionskarte.mjs#L176-L180) — Spiegel von X" / "Identisch mit X" beyanini yakalar
- `ustYorum()` — [tools/funktionskarte.mjs:153](tools/funktionskarte.mjs#L153-L168) — Spiegel von X" / "Identisch mit X" (bkz
- `zuVieleBehandlungenJeTag()` — [module/podo-behandlungstag-regel.js:84](module/podo-behandlungstag-regel.js#L84-L99) — Spiegel von behandlungstageJeDatum/TAGESHOECHSTZAHL in api-backend/billing/utils/behandlungstage

## Aynı ada sahip birden fazla tanım

Bu bir kopya listesi değil, bir isim çakışması listesi — aynı isim farklı iş yapıyor olabilir.
`aynalar` doluysa o konum bilinçli ayna; boşsa isim çakışması başka bir şeydir, incele.

- `esc` — api-backend/billing/pdf/mahnung.template.js:7 · api-backend/lib/mail-signatur.js:21 · arzt-suche.js:34 · katalog-suche.js:86 · katalog-suche.js:98 · module/abrechnung-artefakte.js:22 · module/abrechnung-auswahl.js:785 · module/abrechnung-detail.js:176 · module/abrechnung-freigabe.js:148 · module/abrechnung-stand.js:13 · module/abwesenheit-termine.js:28 · module/anamnese.js:93 · module/anfrage-behandlungsart.js:62 · module/arzt-register.js:127 · module/ausfall-melden.js:56 · module/behandelt-von.js:18 · module/branding-ui.js:16 · module/datev-einstellungen.js:35 · module/einrichtung-ring.js:13 · module/erst-checkin.js:23 · module/extern-abgerechnet.js:15 · module/itsg-zertifikat-assistent.js:438 · module/ki-nutzung.js:27 · module/ki-vorschau-dialog.js:29 · module/koerperkarte.js:103 · module/krankenkasse-suche.js:642 · module/leistungs-raum.js:7 · module/liste-werkzeug.js:17 · module/mail-entwurf.js:61 · module/mail-ki.js:27 · module/mail-signatur-editor.js:3 · module/mail-signatur.js:21 · module/mitarbeiter-app-einstellungen.js:35 · module/nur-lesen.js:14 · module/offene-posten.js:24 · module/paket-abo.js:11 · module/patienten-einwilligung.js:61 · module/patienten-import.js:361 · module/patientenkarte.js:45 · module/plan-anfrage.js:105 · module/podo-einheiten.js:380 · module/podo-vorgeschichte-form.js:17 · module/raum-tagesansicht.js:98 · module/rechnung-mail.js:19 · module/rechnung-zahlungseingang.js:225 · module/start-aufgaben.js:6 · module/startseite-ansicht.js:10 · module/startseite-geld.js:17 · module/support-kontakt.js:60 · module/systemstatus.js:17 · module/tagesplan-druck.js:20 · module/tageszentrale-ansicht.js:32 · module/team-anwesenheit.js:25 · module/termin-hinweise.js:46 · module/textbausteine.js:139 · module/therapiebericht.js:30 · module/ueber.js:26 · module/verordnung-einheiten.js:56 · module/verordnung-feldmarker.js:80 · module/verordnung-uebersicht.js:117 · module/zuzahlung-befreiung.js:445 · module/zuzahlung-korrektur.js:60 · ops/app.js:144 · sosyal/galerie.mjs:11 · tools/redesign-kontaktbogen.mjs:40
- `escapeHtml` — admin.js:61 · api-backend/billing/pdf/ausfallrechnung.template.js:16 · api-backend/billing/pdf/begleitzettel.template.js:29 · api-backend/billing/pdf/rechnung.template.js:11 · api-backend/billing/pdf/rezeptvorderseite.template.js:12 · api-backend/billing/pdf/rzg-quittung.template.js:9 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:14 · dashboard.js:535 · module/abrechnung-status.js:195 · module/abrechnungsstatus.js:751 · module/anstellung.js:101 · module/ausfallrechnung.js:19 · module/behandlungsbestaetigung.js:37 · module/diagnosegruppen-regeln.js:32 · module/ehemalige-mitarbeiter.js:15 · module/fax-deckblatt.js:30 · module/formular-editor.js:172 · module/formular-unterschreiben.js:102 · module/fussbefund.js:209 · module/kalender-raster.js:29 · module/kalender-woche.js:46 · module/leistung-farbwahl.js:30 · module/leistungen-liste.js:28 · module/patient-dokumente.js:40 · module/patient-termine.js:2 · module/physio-befund.js:49 · module/raum-streifen.js:105 · module/raum-verwaltung.js:20 · module/rezeptinfo-geld.js:74 · module/sondertag-mitteilung.js:11 · module/sondertag.js:29 · module/standort-plan.js:93 · module/termin-aktionen.js:43 · module/termin-druck.js:27 · module/termin-panel.js:34 · module/warteliste-ansicht.js:34 · module/warteliste-nachruecker.js:84 · tools/daten-seiten/render.mjs:63
- `pruefe` — api-backend/dsgvo/loeschen.js:510 · api-backend/tools/lizenzen-erzeugen.mjs:232 · module/anstellung.js:65 · module/team-anwesenheit.js:265 · tools/box-abnahme-mail/smtp-sink.mjs:13 · tools/browser-probe/abwesenheit-rechte-probe.mjs:18 · tools/browser-probe/anamnese-ablauf-probe.mjs:154 · tools/browser-probe/anfrage-maske-probe.mjs:10 · tools/browser-probe/anfrage-serie-probe.mjs:10 · tools/browser-probe/buchung-daten-probe.mjs:34 · tools/browser-probe/konsole.mjs:19 · tools/browser-probe/leistungen-probe.mjs:149 · tools/browser-probe/login-fehler-probe.mjs:11 · tools/browser-probe/offene-posten-probe.mjs:21 · tools/browser-probe/paket-abo-probe.mjs:10 · tools/browser-probe/verwerfen-probe.mjs:19 · tools/check-nur-lesen-trigger.mjs:65 · tools/fremde-hosts.mjs:135 · tools/redesign-geometrie.mjs:83
- `main` — api-backend/check_diagnosegruppen_icd.js:101 · api-backend/merkez-istemci/kayit.js:230 · api-backend/preise_autoupdate.mjs:389 · api-backend/preise_pruefen.mjs:272 · api-backend/sync_heilmittel_katalog.js:166 · sosyal/yayinci/yayinci.mjs:255 · tools/bekci-ajan/gonder-vaka.mjs:109 · tools/check-nur-lesen-trigger.mjs:92 · tools/check-select-spalten.mjs:113 · tools/daten-seiten/pruefen.mjs:102 · tools/empfaenger-zertifikat-laden.mjs:65 · tools/icd10-seed.mjs:146 · tools/indexnow.mjs:46 · tools/itsg-trust-anchor-laden.mjs:68 · tools/kostentraeger-annahmestellen-laden.mjs:473 · tools/kostentraeger-kutu-seed.mjs:905 · tools/quellen-waechter.mjs:456 · tools/seed-generieren.mjs:196
- `render` — calendar-widget.js:127 · dashboard.js:15882 · module/abwesenheit-termine.js:407 · module/app-start.js:36 · module/ki-einstellungen.js:17 · module/mail-signatur-editor.js:41 · ops/board.js:206 · ops/cmdk.js:99 · ops/decisions.js:14 · ops/files.js:52 · ops/finance.js:1121 · ops/growth.js:118 · ops/meetings.js:23 · ops/pipeline.js:143 · ops/praxen.js:220 · ops/wissen.js:66 · patient-suche.js:116
- `schliessen` — cookie-consent.js:137 · module/abrechnung-freigabe.js:201 · module/abrechnungsstatus.js:612 · module/abwesenheit-termine.js:400 · module/arzt-register.js:278 · module/ausfall-melden.js:259 · module/formular-editor.js:426 · module/patienten-import.js:479 · module/rechnung-zahlungseingang.js:584 · module/tagesplan-druck.js:307 · module/verordnung-einheiten.js:301 · module/verordnung-einheiten.js:399 · module/verordnung-einheiten.js:592 · module/verordnung-feldmarker.js:241 · module/verordnung-import.js:728 · module/zuzahlung-befreiung.js:259 · module/zuzahlung-korrektur.js:209
- `zeile` — api-backend/billing/api/extern-abgerechnet.routes.js:54 · api-backend/lib/therapiebericht.js:421 · module/anamnese-beschwerden-ansicht.js:23 · module/anamnese-verlauf.js:158 · module/branding-ui.js:39 · module/fax-deckblatt.js:54 · module/rechnung-druck.js:34 · module/team-anwesenheit.js:362 · module/verordnung-detail.js:294 · module/verordnung-detail.js:432 · module/verordnung-detail.js:500 · module/verordnung-pruefen-knopf.js:122 · tools/box-abnahme-mail/smtp-sink.mjs:14 · tools/browser-probe/anamnese-ablauf-probe.mjs:31 · tools/browser-probe/layout-probe.mjs:52 · tools/browser-probe/verwerfen-probe.mjs:69
- `$` — attendance.js:10 · module/anamnese.js:92 · module/branding-ui.js:31 · module/heilmittel-zeilen-ui.js:29 · module/kiosk.js:76 · module/podo-vorgeschichte-form.js:88 · module/rechnung-zahlungseingang.js:484 · module/ueber.js:52 · module/verordnung-einheiten.js:544 · module/verordnung-podo.js:85 · module/verordnung-pruefen-knopf.js:43 · module/zuzahlung-korrektur.js:206 · ops/app.js:141 · tools/browser-probe/abwesenheit-rechte-probe.mjs:50 · widget/booking-widget.js:25
- `wert` — api-backend/billing/offene-posten/testbestand.js:11 · module/anamnese-verlauf.js:154 · module/anfrage-bearbeiten.js:231 · module/anfrage-serie.js:40 · module/extern-abgerechnet.js:212 · module/fahrtenbuch-regeln.js:307 · module/hausbesuch-route.js:33 · module/mail-entwurf.js:131 · module/mailversand.js:338 · module/plan-anfrage.js:164 · module/team-anwesenheit.js:294 · module/verordnung-pruefen-knopf.js:44 · setup.js:290 · tools/browser-probe/icd-dg-probe.mjs:31 · tools/browser-probe/redesign-fixture.js:231
- `feld` — module/abrechnung-auswahl.js:1005 · module/anamnese-beschwerden-ansicht.js:85 · module/datev-einstellungen.js:111 · module/fussbefund.js:312 · module/kalender-luecke-warteliste.js:99 · module/m13-kaestchen.js:22 · module/mailversand.js:301 · module/mein-profil.js:89 · module/rezeptinfo-geld.js:447 · module/team-anwesenheit.js:257 · module/termin-konflikte.js:3 · module/warteliste-zusatzfelder.js:79 · tools/quellen-waechter.mjs:121 · tools/tabellenkarte.mjs:191
- `lauf` — api-backend/lib/status.js:119 · module/verordnung-detail.js:1063 · module/verordnung-podo.js:1151 · sosyal/erzeuge.mjs:68 · tools/browser-probe/anamnese-ablauf-probe.mjs:237 · tools/browser-probe/v205-leiste.mjs:20 · tools/browser-probe/v209b-dokumente.mjs:14 · tools/browser-probe/v212b-suche.mjs:8 · tools/browser-probe/v505-kalender.mjs:13 · tools/browser-probe/v602-handlungsbedarf.mjs:8 · tools/browser-probe/v6b03-geld.mjs:7 · tools/kostentraeger-check.mjs:247 · tools/quellen-waechter.mjs:233
- `oeffne` — module/kalender-kontextmenue.js:122 · module/kopf-suche-ansicht.js:122 · module/leiste-flyout.js:64 · module/leistungen-liste.js:259 · module/textbausteine.js:167 · module/verordnung-liste.js:470 · tools/browser-probe/v303-emoji.mjs:8 · tools/browser-probe/v402-abschnitte.mjs:8 · tools/browser-probe/v701-rechte.mjs:7 · tools/browser-probe/v702-akte.mjs:7 · tools/browser-probe/v703-abschluss.mjs:29 · tools/browser-probe/widget-probe.mjs:53 · tools/redesign-smoke.mjs:62
- `t` — api-backend/lib/rechnung-pdf.js:122 · api-backend/lib/rechnung-snapshot.js:15 · api-backend/lib/therapiebericht.js:123 · api-backend/server.js:4353 · dashboard.js:534 · module/anamnese.js:1206 · module/bg-angaben.js:36 · module/branding.js:29 · module/kiosk.js:58 · module/termin-rechtstexte.js:20 · ops/i18n.js:1958 · tools/rechtekonzept.mjs:43 · tools/redesign-shots.mjs:111
- `arg` — api-backend/tools/lizenzen-erzeugen.mjs:288 · ops/tools/ingest.mjs:63 · tools/bekci-ajan/gonder-vaka.mjs:104 · tools/browser-probe/v805-fingerziele.mjs:28 · tools/kostentraeger-check.mjs:314 · tools/quellen-waechter.mjs:445 · tools/rechtekonzept.mjs:94 · tools/redesign-geometrie.mjs:24 · tools/redesign-kontaktbogen.mjs:25 · tools/redesign-shots.mjs:33 · tools/redesign-smoke.mjs:33 · tools/redesign-zustaende.mjs:26
- `fmtEur` — api-backend/billing/pdf/ausfallrechnung.template.js:19 · api-backend/billing/pdf/begleitzettel.template.js:32 · api-backend/billing/pdf/mahnung.template.js:9 · api-backend/billing/pdf/rechnung.template.js:14 · api-backend/billing/pdf/rzg-quittung.template.js:12 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:17 · api-backend/routes/cockpit-sales.js:224 · module/geld.js:48 · ops/boxes.js:18 · ops/customers.js:96 · ops/ki-costs.js:12 · ops/quotes.js:25
- `g` — api-backend/merkez-istemci/lizenz.js:482 · dashboard.js:12496 · dashboard.js:12509 · dashboard.js:12663 · module/heilmittel-zeilen-ui.js:262 · module/rezept-barcode-bestaetigung.js:16 · module/rezept-barcode-dialog.js:6 · module/rezept-in-maske.js:40 · module/rezept-patientenkopf.js:8 · module/verordnung-anlegen.js:32 · module/verordnung-maske.js:464 · module/verordnung-nachweis.js:29
- `norm` — api-backend/lib/leistungen-einmalig.js:16 · katalog-suche.js:419 · module/anamnese-beschwerden.js:150 · module/anfrage-bearbeiten.js:213 · module/einstellungen-nav.js:170 · module/patienten-import.js:118 · module/termin-aktionen.js:610 · ops/cmdk.js:60 · ops/tools/regroup.mjs:77 · tools/daten-seiten/pruefen.mjs:41 · tools/pruefstand-zitate.mjs:26 · tools/redesign-smoke.mjs:51
- `r2` — api-backend/billing/api/abrechnung.routes.js:2856 · api-backend/billing/api/statistik.routes.js:270 · api-backend/billing/api/zuzahlung.routes.js:50 · api-backend/billing/dta/builder.js:138 · api-backend/billing/dta/preflight.js:1113 · api-backend/billing/preise/resolver.js:44 · api-backend/billing/utils/abrechnung-zeilen.js:39 · api-backend/billing/zuzahlung/calculator.js:143 · api-backend/billing/zuzahlung/korrektur.js:17 · api-backend/billing/zuzahlung/verordnung-soll.js:45 · module/abrechnung-verlauf.js:128 · module/zuzahlung-rechnen.js:42
- `sichtbar` — api-backend/billing/api/offene-posten.routes.js:38 · module/einstellungen-nav.js:24 · module/kopf-profil.js:34 · module/planung-bruecke.js:222 · tools/browser-probe/abwesenheit-rechte-probe.mjs:112 · tools/browser-probe/anamnese-ablauf-probe.mjs:162 · tools/browser-probe/einstellungen-nav-probe.mjs:10 · tools/browser-probe/v703-abschluss.mjs:42 · tools/browser-probe/v805-fingerziele.mjs:43 · tools/browser-probe/verwerfen-probe.mjs:20 · tools/browser-probe/widget-probe.mjs:50 · tools/redesign-geometrie.mjs:35
- `fmt` — api-backend/setup/router.js:136 · dashboard.js:1137 · dashboard.js:6933 · dashboard.js:8595 · dashboard.js:8841 · dashboard.js:11624 · dashboard.js:16066 · module/kalender-raster.js:76 · module/rechnung-ansicht.js:466 · module/rezeptinfo-geld.js:72 · module/tageszentrale-ansicht.js:544
- `fmtDate` — api-backend/billing/dta/encoding.js:107 · api-backend/billing/pdf/ausfallrechnung.template.js:24 · api-backend/billing/pdf/begleitzettel.template.js:34 · api-backend/billing/pdf/mahnung.template.js:11 · api-backend/billing/pdf/rechnung.template.js:16 · api-backend/billing/pdf/rezeptvorderseite.template.js:15 · api-backend/billing/pdf/rzg-quittung.template.js:14 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:19 · dashboard.js:998 · ops/app.js:173 · ops/praxen.js:131
- `handler` — api/admin/data.js:37 · api/admin/feedbacks.js:8 · api/config.js:6 · api/contact.js:33 · api/demo-booking.js:430 · api/onboarding/check-email.js:13 · api/onboarding/pending.js:13 · api/stripe/create-checkout-session.js:18 · api/stripe/portal-session.js:15 · api/stripe/webhook.js:98 · module/arztangaben-banner.js:104
- `leer` — api-backend/billing/dta/auftragsdatei.js:67 · api-backend/billing/offene-posten/offene-posten.js:194 · api-backend/lib/terminerinnerung-job.js:27 · module/anamnese-beschwerden.js:46 · module/fahrtenbuch-regeln.js:315 · module/fussbefund-archiv.js:200 · module/mitarbeiter-tagesplan.js:17 · module/sitzungsplan.js:114 · module/startseite-handlungsbedarf-karte.js:9 · module/verordnung-pruefung.js:102 · sosyal/yayinci/yayinci.mjs:60
- `zeichne` — module/abrechnung-auswahl.js:789 · module/abrechnungsstatus.js:625 · module/anamnese.js:906 · module/einrichtung-ring.js:44 · module/offene-posten.js:179 · module/paket-abo.js:157 · module/patienten-einwilligung.js:556 · module/patienten-import.js:394 · module/raum-auswahl.js:181 · module/rezeptinfo-geld.js:523 · module/textbausteine.js:191
- `cleanup` — dashboard.js:5664 · dashboard.js:5752 · dashboard.js:16277 · merkez/test/dev-server.js:84 · module/absagegrund-modal.js:87 · module/bestaetigungs-dialog.js:49 · module/formular-editor.js:564 · module/formular-unterschreiben.js:206 · module/formular-unterschreiben.js:384 · module/ki-vorschau-dialog.js:243
- `lesen` — cookie-consent.js:101 · module/einstellungen-nav.js:26 · module/mail-signatur-editor.js:24 · module/raum-tagesansicht.js:138 · module/rezept-barcode-scan.js:129 · module/startseite-handlungsbedarf-karte.js:40 · module/startseite-handlungsbedarf-laden.js:123 · tools/box-abnahme-mail/smtp-sink.mjs:26 · tools/browser-probe/p02-rechte.mjs:6 · tools/browser-probe/v303-emoji.mjs:14
- `onEsc` — dashboard.js:5759 · module/abwesenheit-termine.js:404 · module/ausfall-melden.js:264 · module/rechnung-leistung-picker.js:48 · module/tagesplan-druck.js:311 · module/verordnung-einheiten.js:305 · module/verordnung-einheiten.js:403 · module/verordnung-einheiten.js:597 · module/zuzahlung-befreiung.js:264 · module/zuzahlung-korrektur.js:214
- `run` — api-backend/ai/tasks/appointment-confirm-draft.js:17 · api-backend/ai/tasks/b2b-draft.js:69 · api-backend/ai/tasks/b2c-draft.js:101 · api-backend/ai/tasks/mail-assist.js:199 · api-backend/ai/tasks/rezept-normalize.js:136 · api-backend/ai/tasks/rezept-ocr.js:20 · api-backend/ai/tasks/rezept-validate.js:12 · api-backend/ai/tasks/series-scheduler.js:7 · api-backend/ai/tasks/transkribieren.js:15 · merkez/db.js:147
- `speichern` — api-backend/booking/anfrage-commit.js:32 · cookie-consent.js:120 · module/arzt-register.js:295 · module/fax-einstellungen.js:112 · module/fussbefund.js:804 · module/mailversand.js:340 · module/physio-befund.js:973 · module/praxis-rechtslinks-einstellungen.js:102 · module/standort-plan.js:606 · module/verordnung-detail.js:970
- `zeige` — module/anamnese.js:799 · module/anfragen-auto-annahme.js:41 · module/app-installieren.js:65 · module/icd-dg-verdrahtung.js:177 · module/kopf-menue.js:51 · module/mail-entwurf.js:71 · module/plan-anfrage.js:162 · module/termin-konflikte.js:47 · tools/browser-probe/abwesenheit-rechte-probe.mjs:79 · tools/kostentraeger-check.mjs:157
- `el` — module/arzt-register.js:253 · module/fussbefund.js:237 · module/mailversand.js:59 · module/mein-profil.js:36 · module/patient-notizen.js:16 · module/rechnung-editor-betraege.js:68 · module/termin-aktionsleiste.js:49 · module/termin-panel.js:39 · module/verordnung-maske.js:771
- `laden` — module/kopf-dokumente.js:55 · module/mailversand.js:193 · module/mein-urlaub.js:6 · module/plz.js:40 · module/start-aufgaben.js:351 · module/startseite-handlungsbedarf-karte.js:44 · module/team-anwesenheit.js:204 · module/team-anwesenheit.js:407 · sosyal/yayinci/yayinci.mjs:260
- `datumDe` — api-backend/lib/mail-entwurf.js:29 · api-backend/lib/system-mails.js:62 · module/ausfall-melden.js:126 · module/datum.js:78 · module/ehemalige-mitarbeiter.js:29 · module/kopf-dokumente.js:36 · module/paket-abo.js:16 · module/standort-plan.js:394
- `liste` — api-backend/routes/design.js:21 · tools/browser-probe/v805-fingerziele.mjs:29 · tools/pruefstand-zitate.mjs:130 · tools/quellen-waechter.mjs:227 · tools/redesign-geometrie.mjs:25 · tools/redesign-shots.mjs:34 · tools/redesign-smoke.mjs:34 · tools/redesign-zustaende.mjs:27
- `melde` — api-backend/booking/termin-pruefung.js:62 · module/anamnese.js:471 · module/anamnese.js:971 · module/panel-verlauf.js:71 · module/verordnung-pruefung.js:180 · module/warteliste-einbuchen.js:317 · sosyal/erzeuge.mjs:35 · tools/pruefstand-zitate.mjs:60
- `pruefen` — api-backend/merkez-istemci/lizenz.js:354 · module/anfrage-pruefung.js:75 · module/kalender-luecke-warteliste.js:119 · module/kvnr.js:111 · module/planung-bruecke.js:37 · module/plz.js:140 · module/termin-konflikte.js:20 · tools/kostentraeger-annahmestellen-laden.mjs:148
- `resolveAuth` — api-backend/billing/api/ausfall.routes.js:34 · api-backend/billing/api/mahnwesen.routes.js:31 · api-backend/billing/api/podo-empfangsnachweis.routes.js:15 · api-backend/billing/api/rechnung-zahlung.routes.js:106 · api-backend/billing/api/statistik.routes.js:112 · api-backend/billing/api/verordnung-status.routes.js:54 · api-backend/billing/api/warteliste.routes.js:34 · api-backend/billing/api/zuzahlung.routes.js:56
- `schluessel` — api-backend/billing/kostentraeger/lade-plan.js:386 · api-backend/routes/sondertag-mitteilung.js:162 · module/anfrage-bearbeiten.js:214 · module/startseite-handlungsbedarf-karte.js:10 · sosyal/yayinci/yayinci.mjs:76 · tools/hero-clip/tts.mjs:41 · tools/redesign-geometrie.mjs:82 · tools/redesign-smoke.mjs:128
- `tag` — api-backend/billing/offene-posten/offene-posten.js:49 · merkez/admin.js:302 · module/podo-vorgeschichte.js:22 · module/rechnung-dmrz.js:40 · module/rezeptinfo-geld.js:293 · module/startseite-handlungsbedarf-laden.js:13 · module/startseite-handlungsbedarf.js:7 · tools/browser-probe/anamnese-ablauf-probe.mjs:753
- `zeigeFehler` — module/abrechnung-detail.js:572 · module/abrechnung-detail.js:614 · module/ausfall-melden.js:317 · module/verordnung-einheiten.js:553 · module/zuzahlung-befreiung.js:258 · module/zuzahlung-korrektur.js:208 · ops/praxen.js:284 · widget/booking-widget.js:371

## Shell (onprem/)

### `installieren/install.ps1`
- sources: `lib-setup-jeton.sh`
- `U()` — Zeile 112 · calledBy: BoxEnv, BoxFrage, BoxImFenster, BoxZeile, EinrichtungsLink, Frage, InWsl, UiStarten, installieren/install.ps1
- `Rgb()` — Zeile 122 · calledBy: Dialog, installieren/install.ps1
- `Pt()` — Zeile 123 · calledBy: installieren/install.ps1
- `Gr()` — Zeile 124 · calledBy: installieren/install.ps1
- `UiStarten()` — Zeile 289 · calledBy: installieren/install.ps1
- `UiSchritt()` — Zeile 321 · calledBy: Log
- `UiFrage()` — Zeile 330 · calledBy: Fehler, Frage, installieren/install.ps1
- `UiAbschluss()` — Zeile 338 · calledBy: Fehler, installieren/install.ps1
- `UiZu()` — Zeile 348 · calledBy: UiAbschluss
- `KonsoleZeigen()` — Zeile 356 · calledBy: UiZu, installieren/install.ps1
- `Dialog()` — Zeile 374 · calledBy: BoxFrage, installieren/install.ps1
- `BoxFrage()` — Zeile 446 · calledBy: BoxImFenster
- `BoxZeile()` — Zeile 482 · calledBy: BoxImFenster
- `BoxImFenster()` — Zeile 490 · calledBy: installieren/install.ps1
- `Log()` — Zeile 524 · calledBy: Fehler, Ok, Warn, installieren/install.ps1
- `Ok()` — Zeile 531 · calledBy: Dialog, installieren/install.ps1
- `Warn()` — Zeile 532 · calledBy: EinrichtungOeffnen, EinrichtungsLink, installieren/install.ps1
- `Fehler()` — Zeile 533 · calledBy: UiStarten, installieren/install.ps1
- `Frage()` — Zeile 547 · calledBy: BoxImFenster, UiFrage, UiStarten, installieren/install.ps1
- `InWsl()` — Zeile 561 · calledBy: installieren/install.ps1
- `WslLeise()` — Zeile 574 · calledBy: BoxEnv, DistroVorhanden, EinrichtungsLink, installieren/install.ps1
- `WslMitFehlertext()` — Zeile 578 · calledBy: installieren/install.ps1
- `WslInBenutzung()` — Zeile 585
- `BoxEnv()` — Zeile 589 · calledBy: EinrichtungOeffnen, EinrichtungsLink, installieren/install.ps1
- `DistroVorhanden()` — Zeile 594
- `EinrichtungsLink()` — Zeile 614 · calledBy: installieren/install.ps1
- `EinrichtungOeffnen()` — Zeile 635 · calledBy: installieren/install.ps1

### `installieren/install.sh`
- sources: `os-release`
- `log()` — Zeile 19 · calledBy: docker_installieren, main
- `ok()` — Zeile 20 · calledBy: docker_installieren, main
- `fehler()` — Zeile 22 · calledBy: docker_installieren, main
- `hilfe()` — Zeile 28
- `docker_installieren()` — Zeile 43 · calledBy: main
- `main()` — Zeile 79 · calledBy: installieren/install.sh

### `onprem/backup.sh`
- `log()` — Zeile 47 · calledBy: fehler, onprem/backup.sh, sicherung_alarm
- `ok()` — Zeile 48 · calledBy: onprem/backup.sh
- `warn()` — Zeile 49 · calledBy: onprem/backup.sh, sicherung_alarm
- `fehler()` — Zeile 50 · calledBy: onprem/backup.sh
- `sicherung_alarm()` — Zeile 98 · calledBy: bitis, bitis_alarm
- `sicherung_status_yaz()` — Zeile 142 · calledBy: sicherung_alarm
- `env_wert()` — Zeile 149 · calledBy: onprem/backup.sh, sicherung_alarm
- `bitis_alarm()` — Zeile 155
- `temizle()` — Zeile 226 · calledBy: bitis
- `bitis()` — Zeile 231
- `sema_versiyonu_oku()` — Zeile 286 · calledBy: onprem/backup.sh
- `pki_sammeln()` — Zeile 299 · calledBy: onprem/backup.sh
- `parmak_izi_dek()` — Zeile 373 · calledBy: onprem/backup.sh
- `parmak_izi_db_taraf()` — Zeile 393 · calledBy: onprem/backup.sh
- `kanonischer_meta_text()` — Zeile 447 · calledBy: onprem/backup.sh
- `meta_hmac_berechnen()` — Zeile 454 · calledBy: onprem/backup.sh
- `json_deger()` — Zeile 487 · calledBy: onprem/backup.sh
- `durum_dosyasi_yaz()` — Zeile 535 · calledBy: onprem/backup.sh
- `rotasyon_vor_migration()` — Zeile 559 · calledBy: onprem/backup.sh
- `rotasyon_nightly()` — Zeile 562 · calledBy: onprem/backup.sh

### `onprem/deinstallieren.sh`
- `log()` — Zeile 37 · calledBy: fail, main
- `ok()` — Zeile 38 · calledBy: main
- `warn()` — Zeile 39 · calledBy: main
- `fail()` — Zeile 40 · calledBy: main
- `frage()` — Zeile 49 · calledBy: main
- `env_get()` — Zeile 50 · calledBy: main
- `main()` — Zeile 54 · calledBy: onprem/deinstallieren.sh

### `onprem/install.sh`
- sources: `lib-ip.sh`, `lib-setup-jeton.sh`, `||`, `lib-health.sh`
- `log()` — Zeile 68 · calledBy: fail, onprem/install.sh
- `ok()` — Zeile 69 · calledBy: lokale_ca_vorbereiten, onprem/install.sh
- `warn()` — Zeile 70 · calledBy: onprem/install.sh
- `reveal_once()` — Zeile 71 · calledBy: onprem/install.sh
- `frage()` — Zeile 85 · calledBy: onprem/install.sh
- `fail()` — Zeile 97 · calledBy: frage, lokale_ca_vorbereiten, lokaler_name_pruefen, onprem/install.sh
- `env_get()` — Zeile 117 · calledBy: onprem/install.sh
- `set_env()` — Zeile 127 · calledBy: onprem/install.sh
- `version_mindestens()` — Zeile 497 · calledBy: onprem/install.sh
- `b64url()` — Zeile 782 · calledBy: sign_jwt
- `sign_jwt()` — Zeile 783 · calledBy: onprem/install.sh
- `lokaler_name_pruefen()` — Zeile 837 · calledBy: lokale_ca_vorbereiten, onprem/install.sh
- `lokale_ca_vorbereiten()` — Zeile 857 · calledBy: onprem/install.sh

### `onprem/ip-melden.sh`
- sources: `lib-ip.sh`, `||`
- `le_konto_melden()` — Zeile 31 · calledBy: onprem/ip-melden.sh
- `zeit_melden()` — Zeile 59 · calledBy: onprem/ip-melden.sh

### `onprem/lib-health.sh`
- `warte_auf_gesundheit()` — Zeile 21 · calledBy: onprem/install.sh, onprem/update.sh
- `bereitschaft_einordnen()` — Zeile 83 · calledBy: bereitschaft_pruefen
- `bereitschaft_pruefen()` — Zeile 103 · calledBy: onprem/install.sh, onprem/update.sh

### `onprem/lib-ip.sh`
- `lan_ip_ermitteln()` — Zeile 22 · calledBy: onprem/install.sh, onprem/ip-melden.sh, onprem/update.sh
- `ist_rfc1918()` — Zeile 34 · calledBy: ip_modus_yaz, onprem/install.sh, onprem/ip-melden.sh
- `ip_modus_yaz()` — Zeile 50 · calledBy: onprem/install.sh, onprem/update.sh
- `ip_timer_kur()` — Zeile 97 · calledBy: onprem/install.sh, onprem/update.sh
- `status_datei_yaz()` — Zeile 145 · calledBy: onprem/update.sh, status_stand_yaz, zeit_melden
- `status_container_digest()` — Zeile 160 · calledBy: status_stand_yaz
- `status_stand_yaz()` — Zeile 171 · calledBy: onprem/install.sh, onprem/update.sh

### `onprem/lib-setup-jeton.sh`
- `_sj_env_lesen()` — Zeile 18 · calledBy: setup_abgeschlossen_lesen, setup_jeton_aufraeumen
- `_sj_env_setzen()` — Zeile 24 · calledBy: setup_jeton_aufraeumen, setup_jeton_neu
- `setup_abgeschlossen_lesen()` — Zeile 49 · calledBy: onprem/install.sh, setup_jeton_aufraeumen
- `setup_jeton_aufraeumen()` — Zeile 82 · calledBy: onprem/install.sh, onprem/update.sh
- `setup_jeton_neu()` — Zeile 110 · calledBy: onprem/install.sh

### `onprem/reset-owner-passwort.sh`
- `fail()` — Zeile 22 · calledBy: onprem/reset-owner-passwort.sh

### `onprem/restore.sh`
- `log()` — Zeile 44 · calledBy: fehler, onprem/restore.sh
- `ok()` — Zeile 45 · calledBy: onprem/restore.sh
- `warn()` — Zeile 46 · calledBy: onprem/restore.sh
- `fehler()` — Zeile 47 · calledBy: onprem/restore.sh
- `env_wert()` — Zeile 93 · calledBy: onprem/restore.sh
- `meta_alan()` — Zeile 119 · calledBy: onprem/restore.sh
- `restore_temizle()` — Zeile 217 · calledBy: onprem/restore.sh
- `kanonischer_meta_text()` — Zeile 286 · calledBy: onprem/restore.sh
- `meta_hmac_berechnen()` — Zeile 294 · calledBy: onprem/restore.sh
- `parmak_izi_dek()` — Zeile 456 · calledBy: onprem/restore.sh
- `parmak_izi_db_taraf()` — Zeile 464 · calledBy: onprem/restore.sh
- `pki_ca_zurueck()` — Zeile 798 · calledBy: pki_zurueckspielen
- `pki_zurueckspielen()` — Zeile 810 · calledBy: onprem/restore.sh

### `onprem/update.sh`
- sources: `lib-health.sh`, `lib-ip.sh`, `lib-setup-jeton.sh`
- `log()` — Zeile 59 · calledBy: fehler, mail_gonder_container, onprem/update.sh, zertifikat_pruefen
- `ok()` — Zeile 60 · calledBy: bildirim_degerlendir, onprem/update.sh, zertifikat_pruefen
- `warn()` — Zeile 61 · calledBy: bildirim_degerlendir, mail_gonder_container, onprem/update.sh, zertifikat_pruefen
- `fehler()` — Zeile 65 · calledBy: fail, onprem/update.sh
- `fail()` — Zeile 79
- `env_wert()` — Zeile 125 · calledBy: aktuelle_images_sammeln, onprem/update.sh, owner_bilgisini_guncelle, zertifikat_pruefen
- `mail_gonder_container()` — Zeile 141 · calledBy: bildirim_degerlendir, onprem/update.sh, zertifikat_pruefen
- `zert_json_merken()` — Zeile 177 · calledBy: zertifikat_pruefen
- `zertifikat_pruefen()` — Zeile 186 · calledBy: onprem/update.sh
- `speicher_stand_schreiben()` — Zeile 235 · calledBy: onprem/update.sh
- `speicher_ausreichend()` — Zeile 253 · calledBy: onprem/update.sh
- `manifest_feld()` — Zeile 318 · calledBy: onprem/update.sh
- `dateien_sha_icerik()` — Zeile 365 · calledBy: durumu_yaz
- `onceki_sha()` — Zeile 368 · calledBy: onprem/update.sh
- `version_mindestens()` — Zeile 377 · calledBy: onprem/update.sh
- `docker_engine_version()` — Zeile 393 · calledBy: onprem/update.sh
- `docker_compose_version()` — Zeile 400 · calledBy: onprem/update.sh
- `image_revision()` — Zeile 407 · calledBy: onprem/update.sh
- `durumu_yaz()` — Zeile 418 · calledBy: onprem/update.sh
- `owner_bilgisini_guncelle()` — Zeile 448 · calledBy: onprem/update.sh
- `bildirim_alani_oku()` — Zeile 464 · calledBy: bildirim_degerlendir, onprem/update.sh
- `bildirim_kaydet()` — Zeile 476 · calledBy: bildirim_degerlendir
- `bildirim_degerlendir()` — Zeile 493 · calledBy: durumu_yaz
- `geri_yukle()` — Zeile 666 · calledBy: onprem/update.sh
- `aktuelle_images_sammeln()` — Zeile 682 · calledBy: onprem/update.sh
- `anahtarlari_oku()` — Zeile 702 · calledBy: onprem/update.sh
- `deger_oku()` — Zeile 706 · calledBy: onprem/update.sh
