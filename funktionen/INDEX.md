# Funktionskarte

> Üretim: 2026-12-29 · `node tools/funktionskarte.mjs`
> **Elle düzenleme.** Script üretir; fonksiyon eklendiğinde "harita güncelle" ile tazelenir.

**9638 fonksiyon** (9498 JS · 113 bash · 27 ps1) · 1110 dosya · 41 sidebar modülü

## Kopya adayları — aynı tabloya yazan, birbirini çağırmayan fonksiyonlar

Bu bir suçlama listesi değil, **inceleme kuyruğu**. Projede bilinçli katmanlama var
(ortak taban + alana göre modifikasyon); onu script ayırt edemez. Karar insanın.

### `profiles` — 28 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · profiles:update

**Yol 2 — `zaehlerAbgleichen()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `zaehlerAbgleichen()` — [api-backend/merkez-istemci/lizenz-zaehler.js:54](api-backend/merkez-istemci/lizenz-zaehler.js#L54-L79) · 26 satır · profiles:update

**Yol 3 — `createCockpitPraxenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitPraxenRouter()` — [api-backend/routes/cockpit-praxen.js:340](api-backend/routes/cockpit-praxen.js#L340-L606) · 267 satır · profiles:update

**Yol 4 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · profiles:upsert, profiles:update

**Yol 5 — `createMailversandRouter()`** · Ekran: _UI yolu çözülemedi_
- `createMailversandRouter()` — [api-backend/routes/mailversand.js:141](api-backend/routes/mailversand.js#L141-L365) · 225 satır · profiles:update

**Yol 6 — `clientFuerToken()`** · Ekran: _UI yolu çözülemedi_
- `clientFuerToken()` — [api-backend/server.js:736](api-backend/server.js#L736-L1030) · 295 satır · profiles:update

**Yol 7 — `openStripePortal()`** · Ekran: _UI yolu çözülemedi_
- `openStripePortal()` — [dashboard.js:1679](dashboard.js#L1679-L1789) · 111 satır · profiles:update

**Yol 8 — `ensureClinicLocation()`** · Ekran: _UI yolu çözülemedi_
- `ensureClinicLocation()` — [dashboard.js:4360](dashboard.js#L4360-L4386) · 27 satır · profiles:update

**Yol 9 — `openEmpDetail()`** · Ekran: _UI yolu çözülemedi_
- `openEmpDetail()` — [dashboard.js:8580](dashboard.js#L8580-L8778) · 199 satır · profiles:update

**Yol 10 — `ensureCompanyCode()`** · Ekran: _UI yolu çözülemedi_
- `ensureCompanyCode()` — [dashboard.js:10333](dashboard.js#L10333-L10339) · 7 satır · profiles:update

**Yol 11 — `ensureBookingSlug()`** · Ekran: _UI yolu çözülemedi_
- `ensureBookingSlug()` — [dashboard.js:10350](dashboard.js#L10350-L10363) · 14 satır · profiles:update

**Yol 12 — `wireAbrechnungSettings()`** · Ekran: _UI yolu çözülemedi_
- `wireAbrechnungSettings()` — [module/abrechnung-einstellungen.js:302](module/abrechnung-einstellungen.js#L302-L465) · 164 satır · profiles:update
- `speichern()` — [module/fax-einstellungen.js:112](module/fax-einstellungen.js#L112-L134) · 23 satır · profiles:update
- `verbindeMailSignaturen()` — [module/mail-signatur-anbindung.js:3](module/mail-signatur-anbindung.js#L3-L12) · 10 satır · profiles:update
- `speichern()` — [module/praxis-rechtslinks-einstellungen.js:102](module/praxis-rechtslinks-einstellungen.js#L102-L125) · 24 satır · profiles:update

**Yol 13 — `tabelleHtml()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `mountAutoAnnahme()` — [module/anfragen-auto-annahme.js:33](module/anfragen-auto-annahme.js#L33-L83) · 51 satır · profiles:update
- `speichere()` — [module/anfragen-auto-annahme.js:47](module/anfragen-auto-annahme.js#L47-L50) · 4 satır · profiles:update
- `tabelleHtml()` — [module/extern-abgerechnet.js:39](module/extern-abgerechnet.js#L39-L230) · 192 satır · profiles:update
- `speichere()` — [module/extern-abgerechnet.js:211](module/extern-abgerechnet.js#L211-L229) · 19 satır · profiles:update

**Yol 14 — `saveAusfallSettings()`** · Ekran: _UI yolu çözülemedi_
- `saveAusfallSettings()` — [module/ausfall-einstellungen.js:76](module/ausfall-einstellungen.js#L76-L118) · 43 satır · profiles:update

**Yol 15 — `mountBrandingExtras()`** · Ekran: _UI yolu çözülemedi_
- `mountBrandingExtras()` — [module/branding-ui.js:27](module/branding-ui.js#L27-L103) · 77 satır · profiles:update
- `stempelHochladen()` — [module/stempel.js:55](module/stempel.js#L55-L68) · 14 satır · profiles:update
- `stempelEntfernen()` — [module/stempel.js:70](module/stempel.js#L70-L78) · 9 satır · profiles:update

**Yol 16 — `speichereKonten()`** · Ekran: _UI yolu çözülemedi_
- `speichereKonten()` — [module/buchungskonten.js:323](module/buchungskonten.js#L323-L353) · 31 satır · profiles:update

**Yol 17 — `nur()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `nur()` — [module/datev-einstellungen.js:49](module/datev-einstellungen.js#L49-L201) · 153 satır · profiles:update
- `renderDatevSettings()` — [module/datev-einstellungen.js:93](module/datev-einstellungen.js#L93-L163) · 71 satır · profiles:update

**Yol 18 — `renderLegendeSettings()`** · Ekran: _UI yolu çözülemedi_
- `renderLegendeSettings()` — [module/fussbefund.js:1874](module/fussbefund.js#L1874-L1939) · 66 satır · profiles:update

**Yol 19 — `renderMeinProfil()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `renderMeinProfil()` — [module/mein-profil.js:48](module/mein-profil.js#L48-L161) · 114 satır · profiles:update

**Yol 20 — `speichereStufen()`** · Ekran: _UI yolu çözülemedi_
- `speichereStufen()` — [module/selbstzahler-stufen.js:287](module/selbstzahler-stufen.js#L287-L317) · 31 satır · profiles:update

**Yol 21 — `speichereSchalter()`** · Ekran: _UI yolu çözülemedi_
- `speichereSchalter()` — [module/terminerinnerung-einstellung.js:29](module/terminerinnerung-einstellung.js#L29-L33) · 5 satır · profiles:update

**Yol 22 — `loadProfile()`** · Ekran: _UI yolu çözülemedi_
- `loadProfile()` — [onboarding.js:145](onboarding.js#L145-L203) · 59 satır · profiles:insert

**Yol 23 — `saveStepProgress()`** · Ekran: _UI yolu çözülemedi_
- `saveStepProgress()` — [onboarding.js:311](onboarding.js#L311-L315) · 5 satır · profiles:update

**Yol 24 — `bindBusiness()`** · Ekran: _UI yolu çözülemedi_
- `bindBusiness()` — [onboarding.js:434](onboarding.js#L434-L496) · 63 satır · profiles:update

**Yol 25 — `bindBilling()`** · Ekran: _UI yolu çözülemedi_
- `bindBilling()` — [onboarding.js:499](onboarding.js#L499-L559) · 61 satır · profiles:update
- `handleSave()` — [onboarding.js:503](onboarding.js#L503-L549) · 47 satır · profiles:update

**Yol 26 — `bindOwner()`** · Ekran: _UI yolu çözülemedi_
- `bindOwner()` — [onboarding.js:562](onboarding.js#L562-L588) · 27 satır · profiles:update

**Yol 27 — `bindHours()`** · Ekran: _UI yolu çözülemedi_
- `bindHours()` — [onboarding.js:866](onboarding.js#L866-L911) · 46 satır · profiles:update

**Yol 28 — `bindPlan()`** · Ekran: _UI yolu çözülemedi_
- `bindPlan()` — [onboarding.js:923](onboarding.js#L923-L1075) · 153 satır · profiles:update

### `bookings` — 17 bağımsız yazma yolu

**Yol 1 — `createBookingsFromRequestFactory()`** · Ekran: _UI yolu çözülemedi_
- `createBookingsFromRequestFactory()` — [api-backend/booking/from-request.js:28](api-backend/booking/from-request.js#L28-L254) · 227 satır · bookings:insert
- `insertBooking()` — [api-backend/booking/from-request.js:107](api-backend/booking/from-request.js#L107-L114) · 8 satır · bookings:insert

**Yol 2 — `akteNachAnnahme()`** · Ekran: _UI yolu çözülemedi_
- `akteNachAnnahme()` — [api-backend/booking/lead-aus-anfrage.js:126](api-backend/booking/lead-aus-anfrage.js#L126-L140) · 15 satır · bookings:update

**Yol 3 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · bookings:delete

**Yol 4 — `openBookingActionModal()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `openBookingActionModal()` — [dashboard.js:2357](dashboard.js#L2357-L2730) · 374 satır · bookings:update

**Yol 5 — `saveFahrtStartHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtStartHandler()` — [dashboard.js:2964](dashboard.js#L2964-L3025) · 62 satır · bookings:update

**Yol 6 — `markArrivedHandler()`** · Ekran: _UI yolu çözülemedi_
- `markArrivedHandler()` — [dashboard.js:3042](dashboard.js#L3042-L3056) · 15 satır · bookings:update

**Yol 7 — `saveFahrtEndHandler()`** · Ekran: _UI yolu çözülemedi_
- `saveFahrtEndHandler()` — [dashboard.js:3086](dashboard.js#L3086-L3169) · 84 satır · bookings:update

**Yol 8 — `handleTerminStarten()`** · Ekran: _UI yolu çözülemedi_
- `handleTerminStarten()` — [dashboard.js:3176](dashboard.js#L3176-L3234) · 59 satır · bookings:update

**Yol 9 — `initBkGroupPatientAutocomplete()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `loadGroupParticipants()` — [dashboard.js:3533](dashboard.js#L3533-L3610) · 78 satır · bookings:update
- `initBkGroupPatientAutocomplete()` — [dashboard.js:3648](dashboard.js#L3648-L3770) · 123 satır · bookings:insert

**Yol 10 — `oeffneAbwesenheitAssistent()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `oeffneAbwesenheitAssistent()` — [module/abwesenheit-termine.js:329](module/abwesenheit-termine.js#L329-L600) · 272 satır · bookings:update
- `render()` — [module/abwesenheit-termine.js:425](module/abwesenheit-termine.js#L425-L595) · 171 satır · bookings:update
- `montiereKalenderBlocker()` — [module/kalender-blocker.js:271](module/kalender-blocker.js#L271-L471) · 201 satır · bookings:update, bookings:insert, bookings:delete
- `speichern()` — [module/kalender-blocker.js:393](module/kalender-blocker.js#L393-L425) · 33 satır · bookings:update, bookings:insert
- `entfernen()` — [module/kalender-blocker.js:427](module/kalender-blocker.js#L427-L448) · 22 satır · bookings:delete

**Yol 11 — `korrigiereNoShow()`** · Ekran: _UI yolu çözülemedi_
- `korrigiereNoShow()` — [module/booking-status-korrektur.js:94](module/booking-status-korrektur.js#L94-L153) · 60 satır · bookings:update

**Yol 12 — `speichereGruppentermin()`** · Ekran: _UI yolu çözülemedi_
- `speichereGruppentermin()` — [module/gruppentermin.js:24](module/gruppentermin.js#L24-L49) · 26 satır · bookings:update, bookings:insert

**Yol 13 — `zieheSitzungInKalender()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `zieheSitzungInKalender()` — [module/sitzung-ziehen.js:19](module/sitzung-ziehen.js#L19-L131) · 113 satır · bookings:insert

**Yol 14 — `bindeTermin()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `bindeTermin()` — [module/verordnung-termine.js:196](module/verordnung-termine.js#L196-L229) · 34 satır · bookings:update

**Yol 15 — `loeseTermin()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `loeseTermin()` — [module/verordnung-termine.js:232](module/verordnung-termine.js#L232-L240) · 9 satır · bookings:update

**Yol 16 — `oeffneWartelisteEinbuchen()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `oeffneWartelisteEinbuchen()` — [module/warteliste-einbuchen.js:153](module/warteliste-einbuchen.js#L153-L433) · 281 satır · bookings:insert
- `entferneBreite()` — [module/warteliste-einbuchen.js:204](module/warteliste-einbuchen.js#L204-L434) · 231 satır · bookings:insert

**Yol 17 — `uebernimmSlot()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `uebernimmSlot()` — [module/warteliste-nachruecker.js:295](module/warteliste-nachruecker.js#L295-L347) · 53 satır · bookings:insert

### `prescriptions` — 16 bağımsız yazma yolu

**Yol 1 — `loeseVerknuepfung()`** · Ekran: _UI yolu çözülemedi_
- `verknuepfeVerordnungen()` — [api-backend/billing/api/abrechnung.routes.js:1057](api-backend/billing/api/abrechnung.routes.js#L1057-L1066) · 10 satır · prescriptions:update
- `loeseVerknuepfung()` — [api-backend/billing/api/abrechnung.routes.js:1072](api-backend/billing/api/abrechnung.routes.js#L1072-L1082) · 11 satır · prescriptions:update

**Yol 2 — `nimmZurueck()`** · Ekran: _UI yolu çözülemedi_
- `nimmZurueck()` — [api-backend/billing/api/abrechnung.routes.js:5388](api-backend/billing/api/abrechnung.routes.js#L5388-L5411) · 24 satır · prescriptions:update

**Yol 3 — `createExternAbgerechnetRouter()`** · Ekran: _UI yolu çözülemedi_
- `createExternAbgerechnetRouter()` — [api-backend/billing/api/extern-abgerechnet.routes.js:76](api-backend/billing/api/extern-abgerechnet.routes.js#L76-L218) · 143 satır · prescriptions:update

**Yol 4 — `schreibeBelegnummernFest()`** · Ekran: _UI yolu çözülemedi_
- `schreibeBelegnummernFest()` — [api-backend/billing/utils/belegnummer-festschreiben.js:18](api-backend/billing/utils/belegnummer-festschreiben.js#L18-L33) · 16 satır · prescriptions:update

**Yol 5 — `kostentraegerIkZurueckschreiben()`** · Ekran: _UI yolu çözülemedi_
- `kostentraegerIkZurueckschreiben()` — [api-backend/billing/utils/kostentraeger-frisch.js:154](api-backend/billing/utils/kostentraeger-frisch.js#L154-L177) · 24 satır · prescriptions:update

**Yol 6 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · prescriptions:delete

**Yol 7 — `bestaetigeMenge()`** · Ekran: _UI yolu çözülemedi_
- `bestaetigeMenge()` — [api-backend/lib/mengen-klaerung.js:94](api-backend/lib/mengen-klaerung.js#L94-L158) · 65 satır · prescriptions:update

**Yol 8 — `createDokumentMailRouter()`** · Ekran: _UI yolu çözülemedi_
- `createDokumentMailRouter()` — [api-backend/routes/dokument-mail.js:128](api-backend/routes/dokument-mail.js#L128-L564) · 437 satır · prescriptions:update
- `SCHON_GESPEICHERT()` — [api-backend/routes/dokument-mail.js:146](api-backend/routes/dokument-mail.js#L146-L565) · 420 satır · prescriptions:update

**Yol 9 — `kassiereZuzahlung()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `kassiereZuzahlung()` — [dashboard.js:5600](dashboard.js#L5600-L5672) · 73 satır · prescriptions:update
- `flipAbrechnungStatus()` — [dashboard.js:6575](dashboard.js#L6575-L6608) · 34 satır · prescriptions:update

**Yol 10 — `storniereZuzahlung()`** · Ekran: _UI yolu çözülemedi_
- `storniereZuzahlung()` — [dashboard.js:5675](dashboard.js#L5675-L5743) · 69 satır · prescriptions:update

**Yol 11 — `triggerStorno()`** · Ekran: _UI yolu çözülemedi_
- `triggerStorno()` — [dashboard.js:13433](dashboard.js#L13433-L13493) · 61 satır · prescriptions:update

**Yol 12 — `downloadDmrzForInvoice()`** · Ekran: _UI yolu çözülemedi_
- `downloadDmrzForInvoice()` — [module/rechnung-dmrz.js:111](module/rechnung-dmrz.js#L111-L189) · 79 satır · prescriptions:update

**Yol 13 — `pruefeVerordnungsfortschritt()`** · Ekran: _UI yolu çözülemedi_
- `pruefeVerordnungsfortschritt()` — [module/sitzungsfortschritt.js:134](module/sitzungsfortschritt.js#L134-L209) · 76 satır · prescriptions:update
- `zaehler()` — [module/sitzungsfortschritt.js:137](module/sitzungsfortschritt.js#L137-L180) · 44 satır · prescriptions:update

**Yol 14 — `speichereEinheiten()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichereEinheiten()` — [module/verordnung-einheiten.js:187](module/verordnung-einheiten.js#L187-L207) · 21 satır · prescriptions:update

**Yol 15 — `w()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `w()` — [module/verordnung-import.js:429](module/verordnung-import.js#L429-L1145) · 717 satır · prescriptions:update
- `oeffneVerordnungImport()` — [module/verordnung-import.js:844](module/verordnung-import.js#L844-L1144) · 301 satır · prescriptions:update
- `senden()` — [module/verordnung-import.js:1065](module/verordnung-import.js#L1065-L1141) · 77 satır · prescriptions:update

**Yol 16 — `betragNullsetzen()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `betragNullsetzen()` — [module/zuzahlung-befreiung.js:454](module/zuzahlung-befreiung.js#L454-L465) · 12 satır · prescriptions:update

### `leads` — 11 bağımsız yazma yolu

**Yol 1 — `leadAusAnfrage()`** · Ekran: _UI yolu çözülemedi_
- `leadAusAnfrage()` — [api-backend/booking/lead-aus-anfrage.js:57](api-backend/booking/lead-aus-anfrage.js#L57-L87) · 31 satır · leads:insert

**Yol 2 — `leadAlsGebuchtMarkieren()`** · Ekran: _UI yolu çözülemedi_
- `leadAlsGebuchtMarkieren()` — [api-backend/booking/lead-aus-anfrage.js:95](api-backend/booking/lead-aus-anfrage.js#L95-L101) · 7 satır · leads:update

**Yol 3 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · leads:delete, leads:update

**Yol 4 — `handleDirectAusfallrechnung()`** · Ekran: _UI yolu çözülemedi_
- `handleDirectAusfallrechnung()` — [dashboard.js:3280](dashboard.js#L3280-L3426) · 147 satır · leads:update

**Yol 5 — `maybeOfferAppointmentConfirmEmail()`** · Ekran: _UI yolu çözülemedi_
- `maybeOfferAppointmentConfirmEmail()` — [dashboard.js:5763](dashboard.js#L5763-L5850) · 88 satır · leads:update

**Yol 6 — `initSchnellerfassung()`** · Ekran: _UI yolu çözülemedi_
- `initSchnellerfassung()` — [dashboard.js:13738](dashboard.js#L13738-L13858) · 121 satır · leads:insert

**Yol 7 — `oeffnePatientenImport()`** · Ekran: _UI yolu çözülemedi_
- `oeffnePatientenImport()` — [module/patienten-import.js:451](module/patienten-import.js#L451-L649) · 199 satır · leads:insert, leads:delete
- `importiere()` — [module/patienten-import.js:599](module/patienten-import.js#L599-L618) · 20 satır · leads:insert
- `schritt3()` — [module/patienten-import.js:620](module/patienten-import.js#L620-L646) · 27 satır · leads:delete

**Yol 8 — `montiereVorgeschichte()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `montiereVorgeschichte()` — [module/podo-vorgeschichte-form.js:79](module/podo-vorgeschichte-form.js#L79-L115) · 37 satır · leads:update

**Yol 9 — `$()`** · Ekran: _UI yolu çözülemedi_
- `$()` — [module/podo-vorgeschichte-form.js:88](module/podo-vorgeschichte-form.js#L88-L116) · 29 satır · leads:update

**Yol 10 — `verordnungPatientenAbgleich()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `verordnungPatientenAbgleich()` — [module/verordnung-patient-abgleich.js:19](module/verordnung-patient-abgleich.js#L19-L98) · 80 satır · leads:update

**Yol 11 — `beantworteAltbestand()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `beantworteAltbestand()` — [module/verordnung-podo.js:927](module/verordnung-podo.js#L927-L940) · 14 satır · leads:update

### `businesses` — 7 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · businesses:update

**Yol 2 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · businesses:insert

**Yol 3 — `legeStandardStandortAn()`** · Ekran: _UI yolu çözülemedi_
- `legeStandardStandortAn()` — [api-backend/setup/standard-standort.js:20](api-backend/setup/standard-standort.js#L20-L43) · 24 satır · businesses:insert

**Yol 4 — `wireBusinessModal()`** · Ekran: _UI yolu çözülemedi_
- `wireBusinessModal()` — [dashboard.js:12161](dashboard.js#L12161-L12243) · 83 satır · businesses:update, businesses:insert

**Yol 5 — `deleteBusiness()`** · Ekran: _UI yolu çözülemedi_
- `deleteBusiness()` — [dashboard.js:12245](dashboard.js#L12245-L12261) · 17 satır · businesses:delete

**Yol 6 — `setzeOeffnungstag()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `setzeOeffnungstag()` — [module/verfuegbarkeit-ansicht.js:207](module/verfuegbarkeit-ansicht.js#L207-L220) · 14 satır · businesses:update

**Yol 7 — `bindBusiness()`** · Ekran: _UI yolu çözülemedi_
- `bindBusiness()` — [onboarding.js:434](onboarding.js#L434-L496) · 63 satır · businesses:update, businesses:insert

### `services` — 7 bağımsız yazma yolu

**Yol 1 — `ensureBlankoBonusServices()`** · Ekran: _UI yolu çözülemedi_
- `ensureBlankoBonusServices()` — [dashboard.js:5860](dashboard.js#L5860-L5900) · 41 satır · services:update, services:insert

**Yol 2 — `normName()`** · Ekran: _UI yolu çözülemedi_
- `autoSeedGkvServices()` — [dashboard.js:7374](dashboard.js#L7374-L7401) · 28 satır · services:insert
- `normName()` — [onboarding.js:652](onboarding.js#L652-L781) · 130 satır · services:update, services:insert, services:delete
- `syncServices()` — [onboarding.js:671](onboarding.js#L671-L781) · 111 satır · services:update, services:insert, services:delete

**Yol 3 — `migratePodologieLegacyServices()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `migratePodologieLegacyServices()` — [dashboard.js:7528](dashboard.js#L7528-L7563) · 36 satır · services:update

**Yol 4 — `wireBusinessModal()`** · Ekran: _UI yolu çözülemedi_
- `wireBusinessModal()` — [dashboard.js:12161](dashboard.js#L12161-L12243) · 83 satır · services:insert

**Yol 5 — `anlegen()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `anlegen()` — [module/kalender-blocker.js:79](module/kalender-blocker.js#L79-L119) · 41 satır · services:insert, services:update

**Yol 6 — `loescheLeistung()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `loescheLeistung()` — [module/leistungen-feinschliff.js:51](module/leistungen-feinschliff.js#L51-L56) · 6 satır · services:delete

**Yol 7 — `migrierePhysioAltlast()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `migrierePhysioAltlast()` — [module/physio-katalog-migration.js:99](module/physio-katalog-migration.js#L99-L107) · 9 satır · services:update

### `document_vorlagen` — 6 bağımsız yazma yolu

**Yol 1 — `_enterAnsichtEditMode()`** · Ekran: _UI yolu çözülemedi_
- `_enterAnsichtEditMode()` — [dashboard.js:9943](dashboard.js#L9943-L10007) · 65 satır · document_vorlagen:update

**Yol 2 — `saveVorlage()`** · Ekran: _UI yolu çözülemedi_
- `saveVorlage()` — [dashboard.js:10113](dashboard.js#L10113-L10141) · 29 satır · document_vorlagen:update, document_vorlagen:insert

**Yol 3 — `deleteVorlage()`** · Ekran: _UI yolu çözülemedi_
- `deleteVorlage()` — [dashboard.js:10143](dashboard.js#L10143-L10149) · 7 satır · document_vorlagen:delete

**Yol 4 — `seedDefaultVorlagen()`** · Ekran: _UI yolu çözülemedi_
- `seedDefaultVorlagen()` — [dashboard.js:10151](dashboard.js#L10151-L10155) · 5 satır · document_vorlagen:insert

**Yol 5 — `kopiere()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `kopiere()` — [module/vorlagen-ansicht.js:106](module/vorlagen-ansicht.js#L106-L113) · 8 satır · document_vorlagen:insert

**Yol 6 — `seedeVorlagen()`** · Ekran: _UI yolu çözülemedi_
- `seedeVorlagen()` — [module/vorlagen-seed.js:37](module/vorlagen-seed.js#L37-L47) · 11 satır · document_vorlagen:insert

### `ops_customers` — 6 bağımsız yazma yolu

**Yol 1 — `createKundenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createKundenRouter()` — [api-backend/kundenbereich/router.js:68](api-backend/kundenbereich/router.js#L68-L331) · 264 satır · ops_customers:update
- `meldePasswort()` — [api-backend/kundenbereich/router.js:193](api-backend/kundenbereich/router.js#L193-L331) · 139 satır · ops_customers:update

**Yol 2 — `createCockpitSalesRouter()`** · Ekran: _UI yolu çözülemedi_
- `createCockpitSalesRouter()` — [api-backend/routes/cockpit-sales.js:355](api-backend/routes/cockpit-sales.js#L355-L1211) · 857 satır · ops_customers:update

**Yol 3 — `createPracticeFromBooking()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `createPracticeFromBooking()` — [ops/calendar.js:263](ops/calendar.js#L263-L309) · 47 satır · ops_customers:insert

**Yol 4 — `updateCustomer()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `updateCustomer()` — [ops/crm.js:112](ops/crm.js#L112-L116) · 5 satır · ops_customers:update

**Yol 5 — `oeffneKontakt()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `oeffneKontakt()` — [ops/crm.js:130](ops/crm.js#L130-L185) · 56 satır · ops_customers:insert
- `fachText()` — [ops/crm.js:131](ops/crm.js#L131-L185) · 55 satır · ops_customers:insert
- `openLeadModal()` — [ops/crm.js:134](ops/crm.js#L134-L185) · 52 satır · ops_customers:insert
- `opt()` — [ops/crm.js:135](ops/crm.js#L135-L188) · 54 satır · ops_customers:insert

**Yol 6 — `openQuoteModal()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `openCreateTrialModal()` — [ops/customers.js:187](ops/customers.js#L187-L309) · 123 satır · ops_customers:update
- `openExtendTrialModal()` — [ops/customers.js:375](ops/customers.js#L375-L414) · 40 satır · ops_customers:update
- `zeichneTab()` — [ops/customers.js:775](ops/customers.js#L775-L1057) · 283 satır · ops_customers:update, ops_customers:delete
- `mountKundenbereich()` — [ops/kundenbereich.js:50](ops/kundenbereich.js#L50-L143) · 94 satır · ops_customers:update
- `openQuoteModal()` — [ops/quotes.js:167](ops/quotes.js#L167-L707) · 541 satır · ops_customers:update

### `prescription_sessions` — 6 bağımsız yazma yolu

**Yol 1 — `korrigiereNoShow()`** · Ekran: _UI yolu çözülemedi_
- `korrigiereNoShow()` — [module/booking-status-korrektur.js:94](module/booking-status-korrektur.js#L94-L153) · 60 satır · prescription_sessions:update
- `rebindeNoShowSitzungen()` — [module/termin-nicht-erschienen.js:229](module/termin-nicht-erschienen.js#L229-L265) · 37 satır · prescription_sessions:update

**Yol 2 — `bucheErgaenzendMit()`** · Ekran: _UI yolu çözülemedi_
- `bucheErgaenzendMit()` — [module/ergaenzend-mitbuchen.js:35](module/ergaenzend-mitbuchen.js#L35-L52) · 18 satır · prescription_sessions:update

**Yol 3 — `verknuepfeSerie()`** · Ekran: _UI yolu çözülemedi_
- `verknuepfeLogoSerie()` — [module/serie-verknuepfen.js:22](module/serie-verknuepfen.js#L22-L67) · 46 satır · prescription_sessions:update
- `verknuepfeSerie()` — [module/serie-verknuepfen.js:74](module/serie-verknuepfen.js#L74-L178) · 105 satır · prescription_sessions:update, prescription_sessions:insert
- `gleicheSitzungenAb()` — [module/sitzung-abgleich.js:237](module/sitzung-abgleich.js#L237-L340) · 104 satır · prescription_sessions:upsert

**Yol 4 — `tauscheHeilmittel()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `tauscheHeilmittel()` — [module/sitzung-abgleich.js:349](module/sitzung-abgleich.js#L349-L360) · 12 satır · prescription_sessions:upsert

**Yol 5 — `bindeSitzungenAnTermin()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `bindeSitzungenAnTermin()` — [module/sitzung-bindung.js:97](module/sitzung-bindung.js#L97-L223) · 127 satır · prescription_sessions:update
- `zieheSitzungInKalender()` — [module/sitzung-ziehen.js:19](module/sitzung-ziehen.js#L19-L131) · 113 satır · prescription_sessions:update

**Yol 6 — `gespeicherteItems()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `gespeicherteItems()` — [module/verordnung-maske.js:906](module/verordnung-maske.js#L906-L991) · 86 satır · prescription_sessions:update
- `schreibeVerordnung()` — [module/verordnung-maske.js:908](module/verordnung-maske.js#L908-L991) · 84 satır · prescription_sessions:update

### `employee_business_assignments` — 5 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · employee_business_assignments:delete

**Yol 2 — `renderOtherStandortEmps()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `renderOtherStandortEmps()` — [dashboard.js:8317](dashboard.js#L8317-L8402) · 86 satır · employee_business_assignments:upsert

**Yol 3 — `renderEmpStandortList()`** · Ekran: _UI yolu çözülemedi_
- `renderEmpStandortList()` — [dashboard.js:8447](dashboard.js#L8447-L8512) · 66 satır · employee_business_assignments:upsert, employee_business_assignments:delete

**Yol 4 — `saveEmpPermissions()`** · Ekran: _UI yolu çözülemedi_
- `saveEmpPermissions()` — [dashboard.js:8540](dashboard.js#L8540-L8578) · 39 satır · employee_business_assignments:upsert

**Yol 5 — `standortZuordnen()`** · Ekran: _UI yolu çözülemedi_
- `standortZuordnen()` — [module/mitarbeiter-zugang.js:537](module/mitarbeiter-zugang.js#L537-L544) · 8 satır · employee_business_assignments:upsert

### `abrechnung` — 4 bağımsız yazma yolu

**Yol 1 — `createZuzahlungsforderungRouter()`** · Ekran: _UI yolu çözülemedi_
- `aktualisiereArtefaktVersion()` — [api-backend/billing/api/artefakt-version.js:150](api-backend/billing/api/artefakt-version.js#L150-L246) · 97 satır · abrechnung:update
- `createZuzahlungsforderungRouter()` — [api-backend/billing/api/zuzahlungsforderung.routes.js:117](api-backend/billing/api/zuzahlungsforderung.routes.js#L117-L1565) · 1449 satır · abrechnung:update, abrechnung:insert

**Yol 2 — `mountBegleitzettelNeuRoutes()`** · Ekran: _UI yolu çözülemedi_
- `mountBegleitzettelNeuRoutes()` — [api-backend/billing/api/begleitzettel-neu.routes.js:62](api-backend/billing/api/begleitzettel-neu.routes.js#L62-L129) · 68 satır · abrechnung:update

**Yol 3 — `istFreigegeben()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `istFreigegeben()` — [api-backend/billing/api/nachforderung.js:50](api-backend/billing/api/nachforderung.js#L50-L417) · 368 satır · abrechnung:insert, abrechnung:update
- `registriereNachforderung()` — [api-backend/billing/api/nachforderung.js:52](api-backend/billing/api/nachforderung.js#L52-L417) · 366 satır · abrechnung:insert, abrechnung:update
- `erstelle()` — [api-backend/billing/api/nachforderung.js:134](api-backend/billing/api/nachforderung.js#L134-L262) · 129 satır · abrechnung:insert, abrechnung:update
- `verwerfen()` — [api-backend/billing/api/nachforderung.js:219](api-backend/billing/api/nachforderung.js#L219-L223) · 5 satır · abrechnung:update
- `verworfeneNummerFesthalten()` — [api-backend/billing/api/verworfen.js:127](api-backend/billing/api/verworfen.js#L127-L179) · 53 satır · abrechnung:insert

**Yol 4 — `downloadAbrechnungFile()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `downloadAbrechnungFile()` — [module/abrechnung-detail.js:977](module/abrechnung-detail.js#L977-L1000) · 24 satır · abrechnung:update

### `data_access_log` — 4 bağımsız yazma yolu

**Yol 1 — `logAccess()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `logAccess()` — [api-backend/_lib/access-log.js:109](api-backend/_lib/access-log.js#L109-L131) · 23 satır · data_access_log:insert

**Yol 2 — `createAusfallMeldenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createAusfallMeldenRouter()` — [api-backend/routes/ausfall-melden.js:190](api-backend/routes/ausfall-melden.js#L190-L555) · 366 satır · data_access_log:insert

**Yol 3 — `createCockpitPraxenRouter()`** · Ekran: _UI yolu çözülemedi_
- `schreibeProtokoll()` — [api-backend/routes/cockpit-praxen.js:297](api-backend/routes/cockpit-praxen.js#L297-L300) · 4 satır · data_access_log:insert
- `markiereErgebnis()` — [api-backend/routes/cockpit-praxen.js:309](api-backend/routes/cockpit-praxen.js#L309-L317) · 9 satır · data_access_log:update
- `createCockpitPraxenRouter()` — [api-backend/routes/cockpit-praxen.js:340](api-backend/routes/cockpit-praxen.js#L340-L606) · 267 satır · data_access_log:insert

**Yol 4 — `createVerordnungScanRouter()`** · Ekran: _UI yolu çözülemedi_
- `createVerordnungScanRouter()` — [api-backend/routes/verordnung-scan.js:27](api-backend/routes/verordnung-scan.js#L27-L91) · 65 satır · data_access_log:insert

### `employee_services` — 4 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · employee_services:delete

**Yol 2 — `loadEmpServices()`** · Ekran: _UI yolu çözülemedi_
- `loadEmpServices()` — [dashboard.js:8918](dashboard.js#L8918-L9007) · 90 satır · employee_services:insert, employee_services:delete

**Yol 3 — `zuordnungSpeichern()`** · Ekran: _UI yolu çözülemedi_
- `zuordnungSpeichern()` — [module/leistung-zuordnung.js:18](module/leistung-zuordnung.js#L18-L27) · 10 satır · employee_services:delete, employee_services:insert

**Yol 4 — `normName()`** · Ekran: _UI yolu çözülemedi_
- `normName()` — [onboarding.js:652](onboarding.js#L652-L781) · 130 satır · employee_services:insert
- `syncServices()` — [onboarding.js:671](onboarding.js#L671-L781) · 111 satır · employee_services:insert

### `mitarbeiter_anstellung` — 4 bağımsız yazma yolu

**Yol 1 — `austrittVermerken()`** · Ekran: _UI yolu çözülemedi_
- `austrittVermerken()` — [api-backend/routes/mitarbeiter-zugang.js:389](api-backend/routes/mitarbeiter-zugang.js#L389-L403) · 15 satır · mitarbeiter_anstellung:upsert

**Yol 2 — `austrittAufheben()`** · Ekran: _UI yolu çözülemedi_
- `austrittAufheben()` — [api-backend/routes/mitarbeiter-zugang.js:413](api-backend/routes/mitarbeiter-zugang.js#L413-L423) · 11 satır · mitarbeiter_anstellung:update

**Yol 3 — `speichereAnstellung()`** · Ekran: _UI yolu çözülemedi_
- `speichereAnstellung()` — [module/anstellung.js:344](module/anstellung.js#L344-L383) · 40 satır · mitarbeiter_anstellung:upsert

**Yol 4 — `mountEhemalige()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `mountEhemalige()` — [module/ehemalige-mitarbeiter.js:102](module/ehemalige-mitarbeiter.js#L102-L163) · 62 satır · mitarbeiter_anstellung:delete

### `ops_ticket_messages` — 4 bağımsız yazma yolu

**Yol 1 — `createKundenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createKundenRouter()` — [api-backend/kundenbereich/router.js:68](api-backend/kundenbereich/router.js#L68-L331) · 264 satır · ops_ticket_messages:insert
- `meldePasswort()` — [api-backend/kundenbereich/router.js:193](api-backend/kundenbereich/router.js#L193-L331) · 139 satır · ops_ticket_messages:insert

**Yol 2 — `createSupportRouter()`** · Ekran: _UI yolu çözülemedi_
- `createSupportRouter()` — [api-backend/routes/support.js:322](api-backend/routes/support.js#L322-L1183) · 862 satır · ops_ticket_messages:insert, ops_ticket_messages:update

**Yol 3 — `openTicketDrawer()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `openTicketDrawer()` — [ops/tickets.js:90](ops/tickets.js#L90-L430) · 341 satır · ops_ticket_messages:insert

**Yol 4 — `openNewTicketModal()`** · Ekran: _UI yolu çözülemedi_
- `openNewTicketModal()` — [ops/tickets.js:432](ops/tickets.js#L432-L558) · 127 satır · ops_ticket_messages:insert

### `ops_tickets` — 4 bağımsız yazma yolu

**Yol 1 — `createKundenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createKundenRouter()` — [api-backend/kundenbereich/router.js:68](api-backend/kundenbereich/router.js#L68-L331) · 264 satır · ops_tickets:insert, ops_tickets:update
- `meldePasswort()` — [api-backend/kundenbereich/router.js:193](api-backend/kundenbereich/router.js#L193-L331) · 139 satır · ops_tickets:insert, ops_tickets:update

**Yol 2 — `createSupportRouter()`** · Ekran: _UI yolu çözülemedi_
- `createSupportRouter()` — [api-backend/routes/support.js:322](api-backend/routes/support.js#L322-L1183) · 862 satır · ops_tickets:insert, ops_tickets:delete, ops_tickets:update

**Yol 3 — `openTicketDrawer()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `openTicketDrawer()` — [ops/tickets.js:90](ops/tickets.js#L90-L430) · 341 satır · ops_tickets:update, ops_tickets:delete
- `patchTicketField()` — [ops/tickets.js:242](ops/tickets.js#L242-L254) · 13 satır · ops_tickets:update

**Yol 4 — `openNewTicketModal()`** · Ekran: _UI yolu çözülemedi_
- `openNewTicketModal()` — [ops/tickets.js:432](ops/tickets.js#L432-L558) · 127 satır · ops_tickets:insert

### `patient_consents` — 4 bağımsız yazma yolu

**Yol 1 — `createFormularSignierenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createFormularSignierenRouter()` — [api-backend/routes/formular-signieren.js:125](api-backend/routes/formular-signieren.js#L125-L356) · 232 satır · patient_consents:insert

**Yol 2 — `noopMiddleware()`** · Ekran: _UI yolu çözülemedi_
- `noopMiddleware()` — [api-backend/routes/formular-signieren.js:129](api-backend/routes/formular-signieren.js#L129-L357) · 229 satır · patient_consents:insert

**Yol 3 — `speichereEinwilligung()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichereEinwilligung()` — [module/patienten-einwilligung.js:368](module/patienten-einwilligung.js#L368-L407) · 40 satır · patient_consents:insert

**Yol 4 — `widerrufen()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `widerrufen()` — [module/patienten-einwilligung.js:617](module/patienten-einwilligung.js#L617-L637) · 21 satır · patient_consents:update

### `patient_dokumente` — 4 bağımsız yazma yolu

**Yol 1 — `createFormularSignierenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createFormularSignierenRouter()` — [api-backend/routes/formular-signieren.js:125](api-backend/routes/formular-signieren.js#L125-L356) · 232 satır · patient_dokumente:insert

**Yol 2 — `noopMiddleware()`** · Ekran: _UI yolu çözülemedi_
- `noopMiddleware()` — [api-backend/routes/formular-signieren.js:129](api-backend/routes/formular-signieren.js#L129-L357) · 229 satır · patient_dokumente:insert

**Yol 3 — `ladeDateiHoch()`** · Ekran: _UI yolu çözülemedi_
- `ladeDateiHoch()` — [module/patient-dokumente.js:146](module/patient-dokumente.js#L146-L160) · 15 satır · patient_dokumente:insert

**Yol 4 — `ladeDokumente()`** · Ekran: _UI yolu çözülemedi_
- `ladeDokumente()` — [module/patient-dokumente.js:332](module/patient-dokumente.js#L332-L480) · 149 satır · patient_dokumente:update

### `prescription_documents` — 4 bağımsız yazma yolu

**Yol 1 — `kontoLoeschenIntern()`** · Ekran: _UI yolu çözülemedi_
- `kontoLoeschenIntern()` — [api-backend/dsgvo/loeschen.js:116](api-backend/dsgvo/loeschen.js#L116-L892) · 777 satır · prescription_documents:delete

**Yol 2 — `createVerordnungScanRouter()`** · Ekran: _UI yolu çözülemedi_
- `createVerordnungScanRouter()` — [api-backend/routes/verordnung-scan.js:27](api-backend/routes/verordnung-scan.js#L27-L91) · 65 satır · prescription_documents:delete

**Yol 3 — `speichereBeleg()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichereBeleg()` — [module/rezept-beleg.js:89](module/rezept-beleg.js#L89-L114) · 26 satır · prescription_documents:insert

**Yol 4 — `ladeLhbNachweisHoch()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `ladeLhbNachweisHoch()` — [module/verordnung-nachweis.js:119](module/verordnung-nachweis.js#L119-L158) · 40 satır · prescription_documents:insert

### `time_offs` — 4 bağımsız yazma yolu

**Yol 1 — `createAusfallMeldenRouter()`** · Ekran: _UI yolu çözülemedi_
- `createAusfallMeldenRouter()` — [api-backend/routes/ausfall-melden.js:190](api-backend/routes/ausfall-melden.js#L190-L555) · 366 satır · time_offs:update

**Yol 2 — `openEmpDetail()`** · Ekran: _UI yolu çözülemedi_
- `loadTeam()` — [dashboard.js:8055](dashboard.js#L8055-L8215) · 161 satır · time_offs:insert
- `openEmpDetail()` — [dashboard.js:8580](dashboard.js#L8580-L8778) · 199 satır · time_offs:insert

**Yol 3 — `loescheAbwesenheit()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `loescheAbwesenheit()` — [module/abwesenheit-team.js:66](module/abwesenheit-team.js#L66-L72) · 7 satır · time_offs:delete

**Yol 4 — `mountEhemalige()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `mountEhemalige()` — [module/ehemalige-mitarbeiter.js:102](module/ehemalige-mitarbeiter.js#L102-L163) · 62 satır · time_offs:delete

### `abrechnung_zeile` — 3 bağımsız yazma yolu

**Yol 1 — `istFreigegeben()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `istFreigegeben()` — [api-backend/billing/api/nachforderung.js:50](api-backend/billing/api/nachforderung.js#L50-L417) · 368 satır · abrechnung_zeile:insert
- `registriereNachforderung()` — [api-backend/billing/api/nachforderung.js:52](api-backend/billing/api/nachforderung.js#L52-L417) · 366 satır · abrechnung_zeile:insert
- `erstelle()` — [api-backend/billing/api/nachforderung.js:134](api-backend/billing/api/nachforderung.js#L134-L262) · 129 satır · abrechnung_zeile:insert

**Yol 2 — `createZuzahlungsforderungRouter()`** · Ekran: _UI yolu çözülemedi_
- `createZuzahlungsforderungRouter()` — [api-backend/billing/api/zuzahlungsforderung.routes.js:117](api-backend/billing/api/zuzahlungsforderung.routes.js#L117-L1565) · 1449 satır · abrechnung_zeile:insert

**Yol 3 — `markiereNachgereicht()`** · Ekran: _UI yolu çözülemedi_
- `markiereNachgereicht()` — [api-backend/billing/utils/absetzung-sperre.js:318](api-backend/billing/utils/absetzung-sperre.js#L318-L328) · 11 satır · abrechnung_zeile:update

### `aerzte` — 3 bağımsız yazma yolu

**Yol 1 — `resolveOrCreateArzt()`** · Ekran: _UI yolu çözülemedi_
- `resolveOrCreateArzt()` — [api-backend/lib/arzt-registry.js:84](api-backend/lib/arzt-registry.js#L84-L240) · 157 satır · aerzte:update, aerzte:insert

**Yol 2 — `deleteAerzte()`** · Ekran: _UI yolu çözülemedi_
- `deleteAerzte()` — [dashboard.js:11483](dashboard.js#L11483-L11489) · 7 satır · aerzte:delete

**Yol 3 — `editAerzte()`** · Ekran: _UI yolu çözülemedi_
- `editAerzte()` — [dashboard.js:11491](dashboard.js#L11491-L11536) · 46 satır · aerzte:update

### `praxis_mailversand` — 3 bağımsız yazma yolu

**Yol 1 — `speichereGmailMailversand()`** · Ekran: _UI yolu çözülemedi_
- `speichereGmailMailversand()` — [api-backend/lib/mail.js:195](api-backend/lib/mail.js#L195-L208) · 14 satır · praxis_mailversand:upsert

**Yol 2 — `meldeVerbindungsfehler()`** · Ekran: _UI yolu çözülemedi_
- `meldeVerbindungsfehler()` — [api-backend/lib/mail.js:346](api-backend/lib/mail.js#L346-L354) · 9 satır · praxis_mailversand:update

**Yol 3 — `createMailversandRouter()`** · Ekran: _UI yolu çözülemedi_
- `createMailversandRouter()` — [api-backend/routes/mailversand.js:141](api-backend/routes/mailversand.js#L141-L365) · 225 satır · praxis_mailversand:upsert, praxis_mailversand:update

### `rooms` — 3 bağımsız yazma yolu

**Yol 1 — `speichereRaum()`** · Ekran: _UI yolu çözülemedi_
- `speichereRaum()` — [module/raum-verwaltung.js:188](module/raum-verwaltung.js#L188-L264) · 77 satır · rooms:update, rooms:insert

**Yol 2 — `setzeRaumAktiv()`** · Ekran: _UI yolu çözülemedi_
- `setzeRaumAktiv()` — [module/raum-verwaltung.js:271](module/raum-verwaltung.js#L271-L286) · 16 satır · rooms:update

**Yol 3 — `loescheRaum()`** · Ekran: _UI yolu çözülemedi_
- `loescheRaum()` — [module/raum-verwaltung.js:293](module/raum-verwaltung.js#L293-L308) · 16 satır · rooms:delete

### `working_hours` — 3 bağımsız yazma yolu

**Yol 1 — `loadEmpHours()`** · Ekran: _UI yolu çözülemedi_
- `loadEmpHours()` — [dashboard.js:8817](dashboard.js#L8817-L8916) · 100 satır · working_hours:upsert

**Yol 2 — `speichere()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichere()` — [module/verfuegbarkeit-ansicht.js:163](module/verfuegbarkeit-ansicht.js#L163-L176) · 14 satır · working_hours:upsert

**Yol 3 — `bindHours()`** · Ekran: _UI yolu çözülemedi_
- `bindHours()` — [onboarding.js:866](onboarding.js#L866-L911) · 46 satır · working_hours:delete, working_hours:insert

### `anamnese` — 2 bağımsız yazma yolu

**Yol 1 — `speichereNeu()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichereNeu()` — [module/anamnese-daten.js:70](module/anamnese-daten.js#L70-L76) · 7 satır · anamnese:insert

**Yol 2 — `markiereGeprueft()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `markiereGeprueft()` — [module/anamnese-daten.js:89](module/anamnese-daten.js#L89-L98) · 10 satır · anamnese:update

### `behandlungsnotizen` — 2 bağımsız yazma yolu

**Yol 1 — `speichereEintrag()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `speichereEintrag()` — [module/behandlungsdoku-daten.js:310](module/behandlungsdoku-daten.js#L310-L326) · 17 satır · behandlungsnotizen:insert

**Yol 2 — `stornoAbfrage()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `stornoAbfrage()` — [module/behandlungsdoku-daten.js:329](module/behandlungsdoku-daten.js#L329-L332) · 4 satır · behandlungsnotizen:update

### `breaks` — 2 bağımsız yazma yolu

**Yol 1 — `loadEmpHours()`** · Ekran: _UI yolu çözülemedi_
- `loadEmpHours()` — [dashboard.js:8817](dashboard.js#L8817-L8916) · 100 satır · breaks:insert, breaks:delete

**Yol 2 — `verdrahten()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `neuePause()` — [module/verfuegbarkeit-ansicht.js:179](module/verfuegbarkeit-ansicht.js#L179-L186) · 8 satır · breaks:insert
- `verdrahten()` — [module/verfuegbarkeit-ansicht.js:222](module/verfuegbarkeit-ansicht.js#L222-L250) · 29 satır · breaks:delete

### `calendar_integrations` — 2 bağımsız yazma yolu

**Yol 1 — `clientFuerToken()`** · Ekran: _UI yolu çözülemedi_
- `clientFuerToken()` — [api-backend/server.js:736](api-backend/server.js#L736-L1030) · 295 satır · calendar_integrations:upsert

**Yol 2 — `loadSettings()`** · Ekran: ortak yardımcı — 37 modülden çağrılıyor
- `loadSettings()` — [dashboard.js:9433](dashboard.js#L9433-L9534) · 102 satır · calendar_integrations:delete

### `custom_days` — 2 bağımsız yazma yolu

**Yol 1 — `saveSpecialDays()`** · Ekran: _UI yolu çözülemedi_
- `saveSpecialDays()` — [dashboard.js:7951](dashboard.js#L7951-L7977) · 27 satır · custom_days:upsert

**Yol 2 — `feiertageKnopf()`** · Ekran: _UI yolu çözülemedi_
- `feiertageKnopf()` — [module/feiertage-knopf.js:39](module/feiertage-knopf.js#L39-L102) · 64 satır · custom_days:upsert

## Çift render adayları — aynı DOM id'ye HTML basan, birbirini çağırmayan fonksiyonlar

Tabloya yazmayan kopyaları yakalar (aynı ekranı iki yol çiziyor mu). Yaklaşık sinyal:
fonksiyon id'yi tutuyor ve gövdesinde bir yerde HTML basıyor. İnceleme kuyruğu, karar insanın.

- `#abDetailContent` — 2 yol: [`leere()`](module/abrechnung-detail.js#L182-L188) · [`zeigeAbrechnungDetail()`](module/abrechnung-detail.js#L190-L247)
- `#bkGroupParticipantsList` — 2 yol: [`loadGroupParticipants()`](dashboard.js#L3533-L3610) · [`renderLocalGroupParticipants()`](dashboard.js#L3612-L3646)
- `#bkService` — 2 yol: [`populateSrvSelect()`](dashboard.js#L4133-L4143) · [`wechsleLeistungsoptionen()`](module/termin-leistungen.js#L545-L555)
- `#bkSlotsList` — 2 yol: [`loadBookingSlots()`](booking.js#L254-L327) · [`ersterFreierTagImMonat()`](booking.js#L433-L441)
- `#pxLeistungenAnsicht` — 2 yol: [`zeigeLeistungenFehlerNeu()`](module/leistungen-praxis.js#L271-L290) · [`renderLeistungenAnsicht()`](module/leistungen-praxis.js#L308-L450)
- `#zaaResult` — 2 yol: [`runZaaUpload()`](dashboard.js#L12995-L13042) · [`showZaaErrors()`](dashboard.js#L13052-L13071)

## En çok yazılan tablolar

- `profiles` — 38 ayrı fonksiyon yazıyor
- `bookings` — 24 ayrı fonksiyon yazıyor
- `prescriptions` — 22 ayrı fonksiyon yazıyor
- `ops_customers` — 14 ayrı fonksiyon yazıyor
- `leads` — 13 ayrı fonksiyon yazıyor
- `prescription_sessions` — 11 ayrı fonksiyon yazıyor
- `abrechnung` — 9 ayrı fonksiyon yazıyor
- `services` — 9 ayrı fonksiyon yazıyor
- `ops_todos` — 9 ayrı fonksiyon yazıyor
- `businesses` — 7 ayrı fonksiyon yazıyor
- `data_access_log` — 6 ayrı fonksiyon yazıyor
- `ops_tickets` — 6 ayrı fonksiyon yazıyor
- `document_vorlagen` — 6 ayrı fonksiyon yazıyor
- `praxis_aufgaben` — 6 ayrı fonksiyon yazıyor
- `abrechnung_zeile` — 5 ayrı fonksiyon yazıyor
- `employee_services` — 5 ayrı fonksiyon yazıyor
- `employee_business_assignments` — 5 ayrı fonksiyon yazıyor
- `ops_kunden_sitzungen` — 5 ayrı fonksiyon yazıyor
- `ops_ticket_messages` — 5 ayrı fonksiyon yazıyor
- `time_offs` — 5 ayrı fonksiyon yazıyor

## Bilinçli aynalar — kod içinde beyan edilmiş (kopya DEĞiL)

Frontend/backend paylaşılan modül yolu yok; bu yüzden aynı kural iki dosyaya
yazılmış ve kod bunu kendi yorumunda söylemiş („Spiegel von“ / „Identisch mit“).
Bunları birleştirme — birleştirilecek olsaydı zaten tek dosya olurdu.

- `ausstellerSnapshot()` — [api-backend/lib/rechnung-snapshot.js:42](api-backend/lib/rechnung-snapshot.js#L42-L55) — Spiegel von module/branding
- `befreitAm()` — [module/zuzahlung-rechnen.js:91](module/zuzahlung-rechnen.js#L91-L104) — Spiegel von befreiungsgrundJeTag() in api-backend/billing/zuzahlung/tagesstatus
- `bgFehltFuerRechnung()` — [api-backend/lib/rezept-felder.js:505](api-backend/lib/rezept-felder.js#L505-L511) — Spiegel von `bgFehltFuerRechnung` in `module/bg-angaben
- `dgStamm()` — [api-backend/billing/api/verordnung-status.routes.js:135](api-backend/billing/api/verordnung-status.routes.js#L135-L139) — Spiegel von `dgWurzel()` in `module/verordnung-regeln
- `empfaengerSnapshot()` — [api-backend/lib/rechnung-snapshot.js:86](api-backend/lib/rechnung-snapshot.js#L86-L107) — Spiegel von module/bg-angaben
- `extractSpiegelHinweis()` — [tools/funktionskarte-shell.mjs:74](tools/funktionskarte-shell.mjs#L74-L98) — Spiegel von" / "Identisch mit")
- `fehlendePflichtangaben()` — [api-backend/billing/api/abrechnung.routes.js:509](api-backend/billing/api/abrechnung.routes.js#L509-L515) — Spiegel von module/beleg-druck
- `fehlendePflichtangaben()` — [module/beleg-druck.js:65](module/beleg-druck.js#L65-L71) — Identisch mit `fehlendePflichtangaben()` im Backend — beim Ändern beide
- `istEchteUebersetzung()` — [api-backend/billing/zaa/anwenden.js:17](api-backend/billing/zaa/anwenden.js#L17-L20) — identisch mit dem Dateitext (z
- `kartenIkNormalisieren()` — [module/krankenkasse-suche.js:169](module/krankenkasse-suche.js#L169-L172) — Spiegel von `kartenIkNormalisieren()` in `api-backend/lib/rezept-felder
- `leitsymptomatikAlsBitmaske()` — [api-backend/billing/dta/leitsymptomatik.js:59](api-backend/billing/dta/leitsymptomatik.js#L59-L97) — Spiegel von `leitsymptomatikListe()` in `module/verordnung-pruefung
- `leitsymptomatikListe()` — [api-backend/ai/validators/katalogRules.js:52](api-backend/ai/validators/katalogRules.js#L52-L64) — Spiegel von `api-backend/billing/dta/leitsymptomatik
- `leitsymptomatikListe()` — [module/katalog-regeln.js:52](module/katalog-regeln.js#L52-L64) — Spiegel von `api-backend/billing/dta/leitsymptomatik
- `pruefTitel()` — [module/verordnung-uebersicht.js:650](module/verordnung-uebersicht.js#L650-L656) — Spiegel von `pruefTitel` in module/verordnung-liste
- `spiegelYakala()` — [tools/funktionskarte.mjs:176](tools/funktionskarte.mjs#L176-L180) — Spiegel von X" / "Identisch mit X" beyanini yakalar
- `ustYorum()` — [tools/funktionskarte.mjs:153](tools/funktionskarte.mjs#L153-L168) — Spiegel von X" / "Identisch mit X" (bkz
- `zuVieleBehandlungenJeTag()` — [module/podo-behandlungstag-regel.js:84](module/podo-behandlungstag-regel.js#L84-L99) — Spiegel von behandlungstageJeDatum/TAGESHOECHSTZAHL in api-backend/billing/utils/behandlungstage

## Aynı ada sahip birden fazla tanım

Bu bir kopya listesi değil, bir isim çakışması listesi — aynı isim farklı iş yapıyor olabilir.
`aynalar` doluysa o konum bilinçli ayna; boşsa isim çakışması başka bir şeydir, incele.

- `esc` — api-backend/billing/pdf/mahnung.template.js:7 · api-backend/lib/mail-signatur.js:21 · arzt-suche.js:34 · katalog-suche.js:90 · katalog-suche.js:102 · module/abrechnung-artefakte.js:22 · module/abrechnung-auswahl.js:930 · module/abrechnung-detail.js:180 · module/abrechnung-freigabe.js:155 · module/abrechnung-stand.js:13 · module/abwesenheit-termine.js:30 · module/akte-warnmarken.js:18 · module/anamnese.js:102 · module/anfrage-behandlungsart.js:62 · module/arzt-register.js:128 · module/ausfall-melden.js:54 · module/behandelt-von.js:18 · module/branding-ui.js:16 · module/datev-einstellungen.js:35 · module/einrichtung-ring.js:13 · module/erst-checkin.js:23 · module/extern-abgerechnet.js:15 · module/geteilte-ansicht.js:17 · module/itsg-zertifikat-assistent.js:438 · module/kalender-blocker.js:197 · module/kalender-rezepte.js:31 · module/ki-nutzung.js:28 · module/ki-vorschau-dialog.js:35 · module/koerperkarte.js:103 · module/korrektur-auswahl.js:10 · module/krankenkasse-suche.js:642 · module/leistungen-praxis.js:22 · module/leistungs-raum.js:7 · module/liste-werkzeug.js:17 · module/logo-bericht.js:35 · module/logo-leistungsnachweis.js:17 · module/mail-entwurf.js:62 · module/mail-ki.js:39 · module/mail-signatur-editor.js:3 · module/mail-signatur.js:21 · module/mitarbeiter-app-einstellungen.js:35 · module/mitarbeiter-rechte.js:95 · module/nachforderung.js:11 · module/nur-lesen.js:14 · module/offene-posten.js:24 · module/paket-abo.js:11 · module/patienten-einwilligung.js:62 · module/patienten-import.js:361 · module/patientenkarte.js:50 · module/plan-anfrage.js:105 · module/podo-einheiten.js:380 · module/podo-vorgeschichte-form.js:17 · module/raum-tagesansicht.js:98 · module/rechnung-mail.js:19 · module/rechnung-zahlungseingang.js:280 · module/start-aufgaben.js:8 · module/startseite-ansicht.js:13 · module/startseite-geld.js:17 · module/support-kontakt.js:60 · module/systemstatus.js:17 · module/tagesplan-druck.js:21 · module/tageszentrale-ansicht.js:32 · module/team-anwesenheit.js:25 · module/termin-hinweise.js:46 · module/textbausteine.js:139 · module/therapiebericht.js:34 · module/ueber.js:26 · module/verordnung-einheiten.js:57 · module/verordnung-feldmarker.js:80 · module/verordnung-uebersicht.js:125 · module/zuzahlung-befreiung.js:467 · module/zuzahlung-korrektur.js:61 · ops/app.js:127 · sosyal/galerie.mjs:11 · tools/blog/render.mjs:10 · tools/redesign-kontaktbogen.mjs:40
- `escapeHtml` — admin.js:61 · api-backend/billing/pdf/ausfallrechnung.template.js:17 · api-backend/billing/pdf/begleitzettel.template.js:29 · api-backend/billing/pdf/rechnung.template.js:11 · api-backend/billing/pdf/rezeptvorderseite.template.js:12 · api-backend/billing/pdf/rzg-quittung.template.js:9 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:14 · dashboard.js:538 · module/abrechnung-status.js:220 · module/abrechnungsstatus.js:780 · module/anstellung.js:101 · module/ausfallrechnung.js:19 · module/behandlungsbestaetigung.js:37 · module/diagnosegruppen-regeln.js:32 · module/ehemalige-mitarbeiter.js:15 · module/fax-deckblatt.js:30 · module/formular-editor.js:172 · module/formular-unterschreiben.js:102 · module/fussbefund.js:215 · module/kalender-raster.js:29 · module/kalender-woche.js:51 · module/leistung-farbwahl.js:30 · module/leistungen-liste.js:28 · module/patient-dokumente.js:40 · module/patient-termine.js:4 · module/physio-befund.js:50 · module/raum-streifen.js:108 · module/raum-verwaltung.js:20 · module/rezeptinfo-geld.js:76 · module/sondertag-mitteilung.js:11 · module/sondertag.js:30 · module/standort-plan.js:93 · module/termin-aktionen.js:45 · module/termin-druck.js:27 · module/termin-panel.js:35 · module/warteliste-nachruecker.js:84 · tools/daten-seiten/render.mjs:63
- `zeile` — api-backend/billing/api/extern-abgerechnet.routes.js:60 · api-backend/kundenbereich/gemeinsam.js:20 · api-backend/lib/logo-bericht.js:407 · api-backend/lib/therapiebericht.js:431 · module/anamnese-beschwerden-ansicht.js:23 · module/anamnese-verlauf.js:160 · module/branding-ui.js:39 · module/fax-deckblatt.js:54 · module/kalender-status.js:106 · module/leistungen-ansicht.js:36 · module/logo-bericht.js:102 · module/mahnwesen-ansicht.js:266 · module/mitarbeiter-rechte.js:111 · module/rechnung-druck.js:35 · module/sitzung-abgleich.js:191 · module/sitzung-abgleich.js:356 · module/team-anwesenheit.js:365 · module/verfuegbarkeit-ansicht.js:95 · module/verordnung-detail.js:311 · module/verordnung-detail.js:463 · module/verordnung-detail.js:531 · module/verordnung-pruefen-knopf.js:138 · ops/cockpit-home.js:106 · ops/ekip-ajan.js:133 · ops/ekip.js:126 · ops/kundenbereich.js:29 · tools/blog/render.mjs:59 · tools/box-abnahme-mail/smtp-sink.mjs:14 · tools/browser-probe/anamnese-ablauf-probe.mjs:31 · tools/browser-probe/bereich-verlassen-probe.mjs:16 · tools/browser-probe/geteilte-ansicht-probe.mjs:201 · tools/browser-probe/geteilte-ansicht-probe.mjs:423 · tools/browser-probe/layout-probe.mjs:52 · tools/browser-probe/logo-zeilen-probe.mjs:154 · tools/browser-probe/verwerfen-probe.mjs:69
- `pruefe` — api-backend/dsgvo/loeschen.js:551 · api-backend/tools/lizenzen-erzeugen.mjs:232 · module/anstellung.js:65 · module/mobil-zurueck.js:60 · module/nachforderung.js:112 · module/neue-version.js:47 · module/rezept-abgleich.js:56 · module/team-anwesenheit.js:266 · tools/box-abnahme-mail/smtp-sink.mjs:13 · tools/browser-probe/abwesenheit-rechte-probe.mjs:18 · tools/browser-probe/anamnese-ablauf-probe.mjs:154 · tools/browser-probe/anfrage-maske-probe.mjs:10 · tools/browser-probe/anfrage-serie-probe.mjs:10 · tools/browser-probe/bereich-verlassen-probe.mjs:12 · tools/browser-probe/buchung-daten-probe.mjs:34 · tools/browser-probe/cockpit-probe.mjs:34 · tools/browser-probe/fussbefund-verwerfen-probe.mjs:12 · tools/browser-probe/gebaute-dialoge-probe.mjs:11 · tools/browser-probe/kalender-blocker-probe.mjs:73 · tools/browser-probe/konsole.mjs:19 · tools/browser-probe/kundenbereich-konto-probe.mjs:11 · tools/browser-probe/leistungen-probe.mjs:149 · tools/browser-probe/login-fehler-probe.mjs:11 · tools/browser-probe/logo-bericht-probe.mjs:82 · tools/browser-probe/offene-posten-probe.mjs:21 · tools/browser-probe/paket-abo-probe.mjs:10 · tools/browser-probe/s11-logo-menue-probe.mjs:82 · tools/browser-probe/verwerfen-probe.mjs:19 · tools/browser-probe/vier-bereiche-probe.mjs:11 · tools/check-nur-lesen-trigger.mjs:65 · tools/fremde-hosts.mjs:136 · tools/redesign-geometrie.mjs:83
- `el` — module/abrechnung-reiter.js:75 · module/anfragen-ansicht.js:130 · module/arzt-register.js:254 · module/fahrtenbuch-ansicht.js:39 · module/freie-zeiten-wahl.js:44 · module/fussbefund.js:243 · module/kalender-mobil.js:72 · module/leistungen-ansicht.js:59 · module/mahnwesen-ansicht.js:172 · module/mailversand.js:63 · module/mein-profil.js:36 · module/notizen-ansicht.js:33 · module/patient-notizen.js:17 · module/patientenliste.js:148 · module/post-ansicht.js:48 · module/rechnung-editor-betraege.js:68 · module/termin-aktionsleiste.js:51 · module/termin-panel.js:40 · module/therapiebericht.js:196 · module/verfuegbarkeit-ansicht.js:36 · module/verordnung-liste.js:51 · module/verordnung-maske.js:790 · module/vorlagen-ansicht.js:25 · module/warteliste-ansicht.js:42
- `feld` — api-backend/billing/dta/ursprung-beleg.js:11 · module/abrechnung-auswahl.js:1153 · module/anamnese-beschwerden-ansicht.js:85 · module/behandlungsdoku.js:330 · module/datev-einstellungen.js:111 · module/fussbefund.js:318 · module/gruppentermin.js:51 · module/kalender-blocker.js:295 · module/kalender-luecke-warteliste.js:101 · module/logo-akte-druck.js:249 · module/logo-bericht.js:91 · module/m13-kaestchen.js:22 · module/mailversand.js:305 · module/mein-profil.js:89 · module/rezeptinfo-geld.js:468 · module/team-anwesenheit.js:258 · module/termin-konflikte.js:3 · module/warteliste-zusatzfelder.js:79 · tools/browser-probe/logo-bericht-probe.mjs:79 · tools/browser-probe/s9b-logo-probe.mjs:146 · tools/browser-probe/vier-bereiche-probe.mjs:52 · tools/browser-probe/vier-bereiche-probe.mjs:88 · tools/quellen-waechter.mjs:121 · tools/tabellenkarte.mjs:191
- `wert` — api-backend/billing/offene-posten/testbestand.js:11 · api-backend/lib/mengen-klaerung.js:36 · module/akte-warnmarken.js:30 · module/anamnese-verlauf.js:156 · module/anfrage-bearbeiten.js:260 · module/anfrage-serie.js:40 · module/extern-abgerechnet.js:212 · module/fahrtenbuch-ansicht.js:251 · module/fahrtenbuch-regeln.js:307 · module/hausbesuch-route.js:33 · module/ki-vorschau-dialog.js:243 · module/logo-bericht.js:160 · module/mail-entwurf.js:132 · module/mailversand.js:342 · module/plan-anfrage.js:164 · module/team-anwesenheit.js:297 · module/verordnung-pruefen-knopf.js:47 · setup.js:290 · tools/browser-probe/icd-dg-probe.mjs:31 · tools/browser-probe/redesign-fixture.js:262 · tools/browser-probe/v702-akte.mjs:39 · tools/test-supabase-attrappe.js:67
- `zeichne` — module/abrechnung-auswahl.js:934 · module/abrechnungsstatus.js:643 · module/akte-rueckweg.js:28 · module/anamnese.js:989 · module/einrichtung-ring.js:44 · module/einstellungen-mobil.js:103 · module/fahrtenbuch-ansicht.js:185 · module/freie-zeiten-wahl.js:62 · module/kalender-mobil.js:163 · module/mahnwesen-ansicht.js:256 · module/offene-posten.js:187 · module/paket-abo.js:170 · module/patienten-einwilligung.js:558 · module/patienten-import.js:394 · module/patientenkarte.js:381 · module/raum-auswahl.js:181 · module/rezeptinfo-geld.js:545 · module/textbausteine.js:191 · module/therapiebericht.js:211 · module/verordnung-liste.js:99 · ops/cockpit-home.js:101 · tools/browser-probe/verordnung-kamera-probe.mjs:17
- `schliessen` — api-backend/billing/api/absetzung-sperre.harness.mjs:156 · cookie-consent.js:170 · module/abrechnung-freigabe.js:208 · module/abrechnungsstatus.js:627 · module/abwesenheit-termine.js:418 · module/arzt-register.js:279 · module/ausfall-melden.js:224 · module/formular-editor.js:426 · module/kalender-blocker.js:316 · module/kalender-rezepte.js:263 · module/patienten-import.js:479 · module/rechnung-zahlungseingang.js:676 · module/tagesplan-druck.js:308 · module/verordnung-einheiten.js:299 · module/verordnung-einheiten.js:397 · module/verordnung-einheiten.js:591 · module/verordnung-feldmarker.js:241 · module/verordnung-import.js:870 · module/zuzahlung-befreiung.js:281 · module/zuzahlung-korrektur.js:230
- `sichtbar` — api-backend/billing/api/offene-posten.routes.js:42 · module/einstellungen-nav.js:26 · module/kopf-profil.js:34 · module/mobil-zurueck.js:29 · module/patientenliste.js:151 · module/planung-bruecke.js:222 · tools/browser-probe/abwesenheit-rechte-probe.mjs:112 · tools/browser-probe/anamnese-ablauf-probe.mjs:162 · tools/browser-probe/einstellungen-nav-probe.mjs:10 · tools/browser-probe/ergo-anamnese-probe.mjs:78 · tools/browser-probe/logo-anamnese-probe.mjs:78 · tools/browser-probe/logo-zeilen-probe.mjs:136 · tools/browser-probe/s9b-logo-probe.mjs:88 · tools/browser-probe/seiten-mobil-probe.mjs:8 · tools/browser-probe/team-mobil-probe.mjs:8 · tools/browser-probe/v703-abschluss.mjs:42 · tools/browser-probe/v805-fingerziele.mjs:43 · tools/browser-probe/verwerfen-probe.mjs:20 · tools/browser-probe/widget-probe.mjs:50 · tools/redesign-geometrie.mjs:35
- `main` — api-backend/check_diagnosegruppen_icd.js:101 · api-backend/merkez-istemci/kayit.js:230 · api-backend/preise_autoupdate.mjs:409 · api-backend/preise_pruefen.mjs:275 · api-backend/sync_heilmittel_katalog.js:208 · sosyal/yayinci/yayinci.mjs:255 · tools/bekci-ajan/gonder-vaka.mjs:109 · tools/bekci-ajan/mevzuat-adim.mjs:298 · tools/check-nur-lesen-trigger.mjs:92 · tools/check-select-spalten.mjs:113 · tools/daten-seiten/pruefen.mjs:102 · tools/empfaenger-zertifikat-laden.mjs:65 · tools/icd10-seed.mjs:146 · tools/indexnow.mjs:46 · tools/itsg-trust-anchor-laden.mjs:68 · tools/kostentraeger-annahmestellen-laden.mjs:473 · tools/kostentraeger-kutu-seed.mjs:905 · tools/quellen-waechter.mjs:456 · tools/seed-generieren.mjs:196
- `oeffne` — module/kalender-kontextmenue.js:136 · module/kopf-suche-ansicht.js:122 · module/leiste-flyout.js:64 · module/leistungen-liste.js:262 · module/team-mobil.js:165 · module/textbausteine.js:167 · ops/kontakte.js:222 · tools/browser-probe/abrechnung-reiter-probe.mjs:8 · tools/browser-probe/kalender-status-probe.mjs:13 · tools/browser-probe/logo-annahme-probe.mjs:151 · tools/browser-probe/logo-bericht-probe.mjs:70 · tools/browser-probe/mobil-ansicht-probe.mjs:9 · tools/browser-probe/v303-emoji.mjs:8 · tools/browser-probe/v402-abschnitte.mjs:8 · tools/browser-probe/v701-rechte.mjs:7 · tools/browser-probe/v702-akte.mjs:8 · tools/browser-probe/v703-abschluss.mjs:29 · tools/browser-probe/widget-probe.mjs:53 · tools/redesign-smoke.mjs:62
- `$` — attendance.js:10 · module/anamnese.js:101 · module/branding-ui.js:31 · module/heilmittel-zeilen-ui.js:31 · module/kiosk.js:76 · module/mobil-shell.js:55 · module/podo-vorgeschichte-form.js:88 · module/rechnung-zahlungseingang.js:573 · module/team-mobil.js:43 · module/ueber.js:52 · module/verordnung-einheiten.js:543 · module/verordnung-kamera.js:105 · module/verordnung-podo.js:87 · module/verordnung-pruefen-knopf.js:46 · module/zuzahlung-korrektur.js:227 · ops/app.js:124 · tools/browser-probe/abwesenheit-rechte-probe.mjs:50 · widget/booking-widget.js:25
- `ok` — tools/browser-probe/behandlungsdoku-probe.mjs:58 · tools/browser-probe/ergo-anamnese-probe.mjs:60 · tools/browser-probe/geteilte-ansicht-probe.mjs:11 · tools/browser-probe/geteilte-ansicht-rest-probe.mjs:11 · tools/browser-probe/logo-akte-druck-probe.mjs:35 · tools/browser-probe/logo-anamnese-probe.mjs:60 · tools/browser-probe/logo-annahme-probe.mjs:53 · tools/browser-probe/logo-bericht-probe.mjs:45 · tools/browser-probe/logo-gruppe-probe.mjs:19 · tools/browser-probe/logo-zeilen-probe.mjs:88 · tools/browser-probe/physio-ablauf-fixture.mjs:101 · tools/browser-probe/s10-leistungsnachweis-probe.mjs:62 · tools/browser-probe/s11-logo-menue-probe.mjs:38 · tools/browser-probe/s9b-logo-probe.mjs:78 · tools/browser-probe/therapiebericht-probe.mjs:41 · tools/browser-probe/widget-probe.mjs:30 · tools/lizenz-race-test.mjs:22
- `render` — calendar-widget.js:127 · dashboard.js:14452 · module/abwesenheit-termine.js:425 · module/app-start.js:36 · module/ki-einstellungen.js:41 · module/mail-signatur-editor.js:41 · ops/board.js:206 · ops/cmdk.js:98 · ops/decisions.js:14 · ops/ekip.js:163 · ops/files.js:52 · ops/finance.js:932 · ops/growth.js:118 · ops/meetings.js:23 · ops/praxen.js:239 · ops/wissen.js:66 · patient-suche.js:116
- `arg` — api-backend/tools/lizenzen-erzeugen.mjs:288 · ops/tools/ingest.mjs:63 · tools/bekci-ajan/gonder-vaka.mjs:104 · tools/blog/freigabe.mjs:62 · tools/browser-probe/abgeschnitten-probe.mjs:16 · tools/browser-probe/fehler-statt-leer-probe.mjs:13 · tools/browser-probe/knopf-inventur.mjs:20 · tools/browser-probe/v805-fingerziele.mjs:28 · tools/kostentraeger-check.mjs:388 · tools/quellen-waechter.mjs:445 · tools/rechtekonzept.mjs:94 · tools/redesign-geometrie.mjs:24 · tools/redesign-kontaktbogen.mjs:25 · tools/redesign-shots.mjs:33 · tools/redesign-smoke.mjs:33 · tools/redesign-zustaende.mjs:26
- `lauf` — api-backend/lib/status.js:119 · module/verordnung-detail.js:1107 · module/verordnung-podo.js:1154 · sosyal/erzeuge.mjs:68 · tools/browser-probe/anamnese-ablauf-probe.mjs:256 · tools/browser-probe/geteilte-ansicht-probe.mjs:12 · tools/browser-probe/geteilte-ansicht-rest-probe.mjs:12 · tools/browser-probe/team-mobil-probe.mjs:11 · tools/browser-probe/v205-leiste.mjs:20 · tools/browser-probe/v209b-dokumente.mjs:14 · tools/browser-probe/v212b-suche.mjs:8 · tools/browser-probe/v505-kalender.mjs:13 · tools/browser-probe/v602-handlungsbedarf.mjs:8 · tools/browser-probe/v6b03-geld.mjs:7 · tools/kostentraeger-check.mjs:315 · tools/quellen-waechter.mjs:233
- `tag` — api-backend/billing/offene-posten/offene-posten.js:49 · merkez/admin.js:311 · module/behandlungsdoku.js:40 · module/fahrtenbuch-ansicht.js:45 · module/logo-akte-druck.js:34 · module/mahnwesen-ansicht.js:64 · module/podo-vorgeschichte.js:22 · module/rechnung-dmrz.js:40 · module/rezept-abgleich.js:40 · module/rezept-entlass.js:29 · module/rezeptinfo-geld.js:304 · module/startseite-handlungsbedarf-laden.js:16 · module/startseite-handlungsbedarf.js:7 · tools/browser-probe/anamnese-ablauf-probe.mjs:776 · tools/browser-probe/cockpit-fixture.js:2 · tools/browser-probe/mobil-ansicht-probe.mjs:19
- `zeige` — module/anamnese.js:866 · module/anfragen-auto-annahme.js:41 · module/app-installieren.js:67 · module/icd-dg-verdrahtung.js:177 · module/kalender-blocker.js:335 · module/kopf-menue.js:51 · module/logo-bericht.js:228 · module/mail-entwurf.js:72 · module/neue-version.js:29 · module/notiz-ki.js:94 · module/plan-anfrage.js:162 · module/termin-konflikte.js:47 · module/therapiebericht.js:201 · module/verordnung-kamera.js:255 · tools/browser-probe/abwesenheit-rechte-probe.mjs:79 · tools/kostentraeger-check.mjs:160
- `bild` — tools/browser-probe/anamnese-ablauf-probe.mjs:165 · tools/browser-probe/behandlungsdoku-probe.mjs:69 · tools/browser-probe/ergo-anamnese-probe.mjs:64 · tools/browser-probe/ergo-termin-probe.mjs:92 · tools/browser-probe/kalender-status-probe.mjs:11 · tools/browser-probe/kundenbereich-konto-probe.mjs:31 · tools/browser-probe/logo-anamnese-probe.mjs:64 · tools/browser-probe/logo-annahme-probe.mjs:93 · tools/browser-probe/logo-bericht-probe.mjs:107 · tools/browser-probe/logo-zeilen-probe.mjs:128 · tools/browser-probe/offene-posten-probe.mjs:37 · tools/browser-probe/s10-leistungsnachweis-probe.mjs:104 · tools/browser-probe/s11-logo-menue-probe.mjs:78 · tools/browser-probe/s9b-logo-probe.mjs:80 · tools/browser-probe/therapiebericht-probe.mjs:69
- `melde` — api-backend/billing/dta/logo-pruefung.js:201 · api-backend/booking/termin-pruefung.js:62 · module/anamnese.js:538 · module/anamnese.js:1052 · module/logo-bericht.js:192 · module/logo-leistungsnachweis.js:234 · module/notiz-ki.js:58 · module/panel-verlauf.js:71 · module/therapiebericht.js:123 · module/verordnung-klaerung.js:110 · module/verordnung-pruefung.js:166 · module/warteliste-einbuchen.js:373 · sosyal/erzeuge.mjs:35 · tools/browser-probe/fehler-statt-leer-probe.mjs:47 · tools/pruefstand-zitate.mjs:60
- `t` — api-backend/lib/logo-bericht.js:43 · api-backend/lib/rechnung-pdf.js:128 · api-backend/lib/rechnung-snapshot.js:15 · api-backend/lib/therapiebericht.js:124 · api-backend/server.js:4404 · dashboard.js:537 · module/anamnese.js:1295 · module/bg-angaben.js:36 · module/branding.js:29 · module/kiosk.js:58 · module/termin-rechtstexte.js:20 · ops/i18n.js:1529 · tools/browser-probe/mobil-ansicht-probe.mjs:28 · tools/rechtekonzept.mjs:43 · tools/redesign-shots.mjs:111
- `lies` — api-backend/billing/dta/taeglich-regel.js:13 · api-backend/dsgvo/fristen.js:133 · api-backend/dsgvo/loeschen.js:982 · api-backend/kundenbereich/betreiber.js:31 · module/akte-aktionen.js:64 · module/erst-checkin.js:26 · module/taeglich-regel.js:13 · tools/blog/freigabe.mjs:22 · tools/box-abnahme-mail/abnahme.mjs:51 · tools/browser-probe/v209b-dokumente.mjs:12 · tools/ergo-regeln-erzeugen.mjs:18 · tools/fremde-hosts.mjs:142 · tools/funktionskarte.mjs:728 · tools/redesign-wachen.mjs:193
- `norm` — api-backend/ai/notiz-pruefung.js:51 · api-backend/lib/leistungen-einmalig.js:16 · katalog-suche.js:431 · module/anamnese-beschwerden.js:150 · module/anfrage-bearbeiten.js:242 · module/einstellungen-nav.js:175 · module/patienten-import.js:118 · module/termin-aktionen.js:627 · ops/cmdk.js:59 · ops/tools/regroup.mjs:77 · tools/bekci-ajan/mevzuat-adim.mjs:37 · tools/daten-seiten/pruefen.mjs:41 · tools/pruefstand-zitate.mjs:26 · tools/redesign-smoke.mjs:51
- `r2` — api-backend/billing/api/abrechnung.routes.js:3012 · api-backend/billing/api/begleitzettel-neu.routes.js:22 · api-backend/billing/api/statistik.routes.js:297 · api-backend/billing/api/zuzahlung.routes.js:55 · api-backend/billing/dta/builder.js:145 · api-backend/billing/dta/preflight.js:1128 · api-backend/billing/preise/resolver.js:51 · api-backend/billing/utils/abrechnung-zeilen.js:39 · api-backend/billing/zuzahlung/calculator.js:143 · api-backend/billing/zuzahlung/korrektur.js:17 · api-backend/billing/zuzahlung/quittung-betrag.js:12 · api-backend/billing/zuzahlung/verordnung-soll.js:48 · module/abrechnung-verlauf.js:133 · module/zuzahlung-rechnen.js:43
- `seite` — tools/browser-probe/behandlungsdoku-probe.mjs:77 · tools/browser-probe/cockpit-probe.mjs:11 · tools/browser-probe/ergo-anamnese-probe.mjs:93 · tools/browser-probe/ergo-termin-probe.mjs:59 · tools/browser-probe/logo-anamnese-probe.mjs:100 · tools/browser-probe/logo-annahme-probe.mjs:56 · tools/browser-probe/logo-bericht-probe.mjs:49 · tools/browser-probe/logo-gruppe-probe.mjs:22 · tools/browser-probe/logo-zeilen-probe.mjs:91 · tools/browser-probe/s10-leistungsnachweis-probe.mjs:65 · tools/browser-probe/s11-logo-menue-probe.mjs:41 · tools/browser-probe/s9b-logo-probe.mjs:119 · tools/browser-probe/termin-anfrage-bis-liste-probe.mjs:179 · tools/browser-probe/therapiebericht-probe.mjs:44
- `stand` — api-backend/billing/api/nachforderung.js:356 · dashboard.js:4813 · module/anamnese-beschwerden.js:213 · module/behandlungsdoku.js:331 · module/extern-abgerechnet.js:104 · module/logo-bericht.js:195 · module/physio-befund.js:969 · module/rezept-in-maske.js:232 · module/sitzung-abgleich.js:353 · module/team-mobil.js:68 · module/therapiebericht.js:335 · ops/ekip-ajan.js:177 · tools/browser-probe/geteilte-ansicht-probe.mjs:394 · tools/browser-probe/knopf-inventur.mjs:154
- `waehle` — module/abrechnung-verlauf.js:372 · module/anfragen-ansicht.js:241 · module/kalender-blocker.js:88 · module/kalender-mobil.js:110 · module/notizen-ansicht.js:151 · module/verfuegbarkeit-ansicht.js:108 · module/verordnung-liste.js:235 · ops/kontakte.js:216 · ops/posteingang.js:114 · tools/browser-probe/ergo-anamnese-probe.mjs:104 · tools/browser-probe/ergo-termin-probe.mjs:117 · tools/browser-probe/fussbefund-verwerfen-probe.mjs:15 · tools/browser-probe/logo-anamnese-probe.mjs:111 · tools/browser-probe/v702-akte.mjs:34
- `laden` — module/kopf-dokumente.js:55 · module/mailversand.js:197 · module/mein-urlaub.js:6 · module/plz.js:40 · module/start-aufgaben.js:357 · module/startseite-handlungsbedarf-karte.js:44 · module/team-anwesenheit.js:204 · module/team-anwesenheit.js:410 · ops/ekip.js:178 · ops/kontakte.js:96 · ops/posteingang.js:35 · sosyal/yayinci/yayinci.mjs:260 · tools/browser-probe/knopf-inventur.mjs:132
- `leer` — api-backend/billing/dta/auftragsdatei.js:67 · api-backend/billing/offene-posten/offene-posten.js:182 · api-backend/lib/terminerinnerung-job.js:27 · module/anamnese-beschwerden.js:46 · module/fahrtenbuch-ansicht.js:70 · module/fahrtenbuch-regeln.js:315 · module/fussbefund-archiv.js:200 · module/mitarbeiter-tagesplan.js:17 · module/sitzungsplan.js:114 · module/startseite-handlungsbedarf-karte.js:9 · module/verordnung-pruefung.js:110 · ops/ekip.js:85 · sosyal/yayinci/yayinci.mjs:60
- `text` — api-backend/ai/validators/katalogRules.js:38 · api-backend/ai/validators/logoZeilenRegeln.js:94 · api-backend/kundenbereich/gemeinsam.js:14 · module/anamnese-verlauf.js:231 · module/behandlungsdoku.js:472 · module/diktat-wav.js:26 · module/einstellungen-mobil.js:47 · module/katalog-regeln.js:38 · module/logo-zeilen-regeln.js:94 · module/team-mobil.js:44 · module/verordnung-an-backend.js:30 · ops/ekip.js:73 · tools/browser-probe/paket-abo-probe.mjs:21
- `zeichneListe` — module/anfragen-ansicht.js:207 · module/behandlungsdoku.js:92 · module/einstellungen-mobil.js:80 · module/kalender-rezepte.js:179 · module/notizen-ansicht.js:97 · module/patientenliste.js:245 · module/team-mobil.js:70 · module/therapiebericht.js:127 · module/verfuegbarkeit-ansicht.js:93 · module/vorlagen-ansicht.js:65 · module/warteliste-ansicht.js:242 · ops/kontakte.js:114 · ops/posteingang.js:53
- `fmtEur` — api-backend/billing/pdf/ausfallrechnung.template.js:20 · api-backend/billing/pdf/begleitzettel.template.js:32 · api-backend/billing/pdf/mahnung.template.js:9 · api-backend/billing/pdf/rechnung.template.js:14 · api-backend/billing/pdf/rzg-quittung.template.js:12 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:17 · api-backend/routes/cockpit-sales.js:224 · module/geld.js:48 · ops/boxes.js:23 · ops/customers.js:85 · ops/ki-costs.js:12 · ops/quotes.js:25
- `g` — api-backend/merkez-istemci/lizenz.js:499 · dashboard.js:11549 · dashboard.js:11562 · dashboard.js:11717 · module/heilmittel-zeilen-ui.js:360 · module/rezept-barcode-bestaetigung.js:18 · module/rezept-barcode-dialog.js:10 · module/rezept-in-maske.js:42 · module/rezept-patientenkopf.js:8 · module/verordnung-anlegen.js:32 · module/verordnung-maske.js:482 · module/verordnung-nachweis.js:32
- `knopf` — cookie-consent.js:179 · module/abrechnung-reiter.js:83 · module/anamnese-beschwerden-ansicht.js:62 · module/anamnese.js:1691 · module/extern-abgerechnet.js:100 · module/mitarbeiter-app-einstellungen.js:54 · module/mobil-shell.js:99 · module/notiz-ki.js:42 · module/planung-bruecke.js:221 · module/team-mobil.js:124 · module/verordnung-belege.js:65 · ops/ekip.js:80
- `speichern` — api-backend/booking/anfrage-commit.js:32 · cookie-consent.js:152 · module/arzt-register.js:296 · module/fax-einstellungen.js:112 · module/fussbefund.js:837 · module/kalender-blocker.js:393 · module/mailversand.js:344 · module/physio-befund.js:986 · module/praxis-rechtslinks-einstellungen.js:102 · module/standort-plan.js:606 · module/verordnung-detail.js:1014 · tools/browser-probe/s9b-logo-probe.mjs:247
- `zahl` — api-backend/lib/datev.js:404 · module/frequenz-pruefung.js:151 · module/patientenliste.js:332 · module/rechnung-summen.js:14 · module/rezept-abgleich.js:77 · module/rezept-in-maske.js:282 · module/startseite-darstellung.js:168 · module/startseite-geld.js:18 · ops/ekip-ajan.js:93 · ops/ekip.js:122 · tools/browser-probe/logo-akte-druck-probe.mjs:18 · tools/browser-probe/s10-leistungsnachweis-probe.mjs:39
- `datumDe` — api-backend/lib/mail-entwurf.js:29 · api-backend/lib/system-mails.js:62 · module/ausfall-melden.js:73 · module/behandlungsdoku-daten.js:380 · module/datum.js:78 · module/ehemalige-mitarbeiter.js:29 · module/kopf-dokumente.js:36 · module/logo-leistungsnachweis.js:94 · module/paket-abo.js:16 · module/standort-plan.js:394 · tools/blog/render.mjs:35
- `fmt` — api-backend/setup/router.js:136 · dashboard.js:1141 · dashboard.js:6617 · dashboard.js:8018 · dashboard.js:8264 · dashboard.js:10683 · dashboard.js:14620 · module/kalender-raster.js:76 · module/rechnung-ansicht.js:531 · module/rezeptinfo-geld.js:74 · module/tageszentrale-ansicht.js:547
- `fmtDate` — api-backend/billing/dta/encoding.js:107 · api-backend/billing/pdf/ausfallrechnung.template.js:25 · api-backend/billing/pdf/begleitzettel.template.js:34 · api-backend/billing/pdf/mahnung.template.js:11 · api-backend/billing/pdf/rechnung.template.js:16 · api-backend/billing/pdf/rezeptvorderseite.template.js:15 · api-backend/billing/pdf/rzg-quittung.template.js:14 · api-backend/billing/pdf/zuzahlungsrechnung.template.js:19 · dashboard.js:1002 · ops/app.js:156 · ops/praxen.js:150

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
- `BoxImFenster()` — Zeile 491 · calledBy: installieren/install.ps1
- `Log()` — Zeile 525 · calledBy: Fehler, Ok, Warn, installieren/install.ps1
- `Ok()` — Zeile 532 · calledBy: Dialog, installieren/install.ps1
- `Warn()` — Zeile 533 · calledBy: EinrichtungOeffnen, EinrichtungsLink, installieren/install.ps1
- `Fehler()` — Zeile 534 · calledBy: UiStarten, installieren/install.ps1
- `Frage()` — Zeile 548 · calledBy: BoxImFenster, UiFrage, UiStarten, installieren/install.ps1
- `InWsl()` — Zeile 562 · calledBy: installieren/install.ps1
- `WslLeise()` — Zeile 575 · calledBy: BoxEnv, DistroVorhanden, EinrichtungsLink, installieren/install.ps1
- `WslMitFehlertext()` — Zeile 579 · calledBy: installieren/install.ps1
- `WslInBenutzung()` — Zeile 586
- `BoxEnv()` — Zeile 590 · calledBy: EinrichtungOeffnen, EinrichtungsLink, installieren/install.ps1
- `DistroVorhanden()` — Zeile 595
- `EinrichtungsLink()` — Zeile 615 · calledBy: installieren/install.ps1
- `EinrichtungOeffnen()` — Zeile 636 · calledBy: installieren/install.ps1

### `installieren/install.sh`
- sources: `os-release`
- `log()` — Zeile 22 · calledBy: docker_installieren, main
- `ok()` — Zeile 23 · calledBy: docker_installieren, main
- `fehler()` — Zeile 25 · calledBy: docker_installieren, main
- `hilfe()` — Zeile 31
- `docker_installieren()` — Zeile 49 · calledBy: main
- `main()` — Zeile 77 · calledBy: installieren/install.sh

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

### `onprem/diktat.sh`
- sources: `lib-health.sh`
- `log()` — Zeile 16 · calledBy: onprem/diktat.sh
- `ok()` — Zeile 17 · calledBy: onprem/diktat.sh
- `warn()` — Zeile 18
- `fail()` — Zeile 19 · calledBy: onprem/diktat.sh
- `setze_schalter()` — Zeile 39 · calledBy: onprem/diktat.sh

### `onprem/install.sh`
- sources: `lib-ip.sh`, `lib-setup-jeton.sh`, `||`, `lib-health.sh`
- `log()` — Zeile 68 · calledBy: fail, onprem/install.sh
- `ok()` — Zeile 69 · calledBy: lokale_ca_vorbereiten, onprem/install.sh
- `warn()` — Zeile 70 · calledBy: onprem/install.sh
- `reveal_once()` — Zeile 71 · calledBy: onprem/install.sh
- `frage()` — Zeile 85 · calledBy: onprem/install.sh
- `fail()` — Zeile 97 · calledBy: frage, lokale_ca_vorbereiten, lokaler_name_pruefen, onprem/install.sh
- `ist_ja()` — Zeile 110 · calledBy: onprem/install.sh
- `env_get()` — Zeile 122 · calledBy: onprem/install.sh
- `set_env()` — Zeile 132 · calledBy: onprem/install.sh
- `version_mindestens()` — Zeile 509 · calledBy: onprem/install.sh
- `b64url()` — Zeile 794 · calledBy: sign_jwt
- `sign_jwt()` — Zeile 795 · calledBy: onprem/install.sh
- `lokaler_name_pruefen()` — Zeile 849 · calledBy: lokale_ca_vorbereiten, onprem/install.sh
- `lokale_ca_vorbereiten()` — Zeile 869 · calledBy: onprem/install.sh

### `onprem/ip-melden.sh`
- sources: `lib-ip.sh`, `||`
- `le_konto_melden()` — Zeile 31 · calledBy: onprem/ip-melden.sh
- `zeit_melden()` — Zeile 59 · calledBy: onprem/ip-melden.sh

### `onprem/lib-health.sh`
- `warte_auf_gesundheit()` — Zeile 21 · calledBy: onprem/install.sh, onprem/update.sh
- `diktat_gewuenscht()` — Zeile 74 · calledBy: diktat_abgleichen, onprem/diktat.sh
- `diktat_zustand()` — Zeile 79 · calledBy: diktat_abgleichen, onprem/diktat.sh
- `diktat_abgleichen()` — Zeile 87 · calledBy: onprem/diktat.sh, onprem/update.sh
- `bereitschaft_einordnen()` — Zeile 114 · calledBy: bereitschaft_pruefen
- `bereitschaft_pruefen()` — Zeile 134 · calledBy: onprem/install.sh, onprem/update.sh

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
- `anahtarlari_oku()` — Zeile 704 · calledBy: onprem/update.sh
- `deger_oku()` — Zeile 708 · calledBy: onprem/update.sh
