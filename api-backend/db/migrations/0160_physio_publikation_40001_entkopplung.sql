-- 0160_physio_publikation_40001_entkopplung.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO; nach Backend-Expand 58f185d9, O-268)
-- ENTWURF (Physio-Migration 2, noch unnummeriert — erst nach Backend-Expand-Rollout
-- und Live-Migration-GO nummerieren und nach api-backend/db/migrations/ übernehmen).
-- Beratung: db-ustasi, gkv-302, onprem (O-268), guvenlik, 07.12.2026.
--
-- Zweck:
-- Entkoppelt alle 17 fachlichen Konflikt-Raises in den 9 SECURITY-DEFINER-Funktionen
-- aus 0113_physio_publikation_v1.sql von SQLSTATE 40001 auf PT409 (HTTP-409-Semantik
-- in PostgREST v14.12 / v14.17). Exakte Funktionssignaturen, SECURITY DEFINER,
-- SET search_path = '', Sperrlogik (NOWAIT / Advisory-Lock 827001,1), alle übrigen
-- ERRCODEs (42501, 22023, 23503, 23505, 55000, P0001) sowie das ACL-Profil bleiben
-- unverändert (0 Delta in allen Objektzählern von api-backend/db/erwartete-zaehler.json).
-- 0113_physio_publikation_v1.sql bleibt wegen SHA-256-Prüfung unangetastet.

CREATE OR REPLACE FUNCTION public.physio_v1_catalog_shared() RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
  AND classid=827001::oid AND objid=1::oid AND objsubid=2 AND mode='ExclusiveLock') THEN
  RAISE EXCEPTION 'PHYSIO_MIXED_CATALOG_TENANT' USING ERRCODE='PT409'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock_shared(827001,1);
END $$;

CREATE OR REPLACE FUNCTION public.physio_v1_catalog_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
  AND classid=827001::oid AND objid=1::oid AND objsubid=2 AND mode='ShareLock') THEN
  RAISE EXCEPTION 'PHYSIO_MIXED_TENANT_CATALOG' USING ERRCODE='PT409'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(827001,1);
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.physio_v1_tenant_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o jsonb; n jsonb; owners uuid[]; again uuid[]; u uuid; self_owner boolean;
BEGIN
 IF TG_OP<>'INSERT' THEN o:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN n:=to_jsonb(NEW); END IF;
 -- Internal revision bump must not recurse. A separate invoker trigger rejects
 -- direct client changes to this column; this is not a client-settable flag.
 IF TG_TABLE_NAME='profiles' AND TG_OP='UPDATE'
  AND (n-ARRAY['physio_source_revision','updated_at']) IS NOT DISTINCT FROM (o-ARRAY['physio_source_revision','updated_at']) THEN
  RETURN NEW;
 END IF;
 PERFORM public.physio_v1_catalog_shared();
 SELECT array_agg(DISTINCT x ORDER BY x) INTO owners FROM unnest(
  public.physio_v1_source_owners(TG_TABLE_NAME,o)||public.physio_v1_source_owners(TG_TABLE_NAME,n)) x;
 FOREACH u IN ARRAY owners LOOP
  self_owner:=TG_TABLE_NAME='profiles' AND coalesce(n->>'id',o->>'id')=u::text;
  IF NOT (self_owner AND TG_OP='INSERT') THEN
   BEGIN
    PERFORM 1 FROM public.profiles WHERE id=u FOR NO KEY UPDATE NOWAIT;
   EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'PHYSIO_SOURCE_OWNER_BUSY' USING ERRCODE='PT409';
   END;
   IF NOT FOUND THEN RAISE EXCEPTION 'PHYSIO_SOURCE_OWNER_MISSING' USING ERRCODE='23503'; END IF;
  END IF;
 END LOOP;
 -- A parent/profile reassignment may have committed while the original row was
 -- located. Never write under a stale owner mapping; re-evaluate after locks.
 SELECT array_agg(DISTINCT x ORDER BY x) INTO again FROM unnest(
  public.physio_v1_source_owners(TG_TABLE_NAME,o)||public.physio_v1_source_owners(TG_TABLE_NAME,n)) x;
 IF again IS DISTINCT FROM owners THEN RAISE EXCEPTION 'PHYSIO_SOURCE_OWNER_CHANGED' USING ERRCODE='PT409'; END IF;
 IF TG_TABLE_NAME='prescription_sessions' THEN
  IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.prescription_session_abrechnungsanspruch WHERE prescription_session_id=(o->>'id')::uuid) THEN
   RAISE EXCEPTION 'PHYSIO_CLAIMED_SESSION_FROZEN' USING ERRCODE='55000'; END IF;
 END IF;
 FOREACH u IN ARRAY owners LOOP
  self_owner:=TG_TABLE_NAME='profiles' AND coalesce(n->>'id',o->>'id')=u::text;
  IF self_owner THEN
   IF TG_OP<>'DELETE' THEN NEW.physio_source_revision:=coalesce(OLD.physio_source_revision,0)+1; END IF;
  ELSE
   UPDATE public.profiles SET physio_source_revision=physio_source_revision+1 WHERE id=u;
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.physio_v1_input_hash(p_owner uuid,p_payload jsonb) RETURNS text
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n text; a jsonb; s jsonb:='{}'; w text; cols text[];
 rx uuid[]; patients uuid[]; doctors uuid[]; v_booking_ids uuid[]; serviceids uuid[]; therapists uuid[]; codes text[];
BEGIN
 PERFORM public.physio_v1_owner(p_owner);
 SELECT array_agg(x::uuid) INTO rx FROM jsonb_array_elements_text(p_payload->'prescription_ids') x;
 -- Fail closed on the complete dependency chain. UUID FKs alone do not prove
 -- tenant ownership; otherwise a B-service edit would bypass A's revision.
 IF coalesce(cardinality(rx),0)=0 OR cardinality(rx)<>(SELECT count(*) FROM public.prescriptions WHERE id=ANY(rx) AND owner_id=p_owner)
  OR EXISTS(SELECT 1 FROM public.prescriptions r WHERE r.id=ANY(rx) AND (
   (r.patient_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.leads l WHERE l.id=r.patient_id AND l.owner_id=p_owner)) OR
   (r.arzt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.aerzte a WHERE a.id=r.arzt_id AND a.owner_id=p_owner)) OR
   (r.business_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=r.business_id AND b.owner_id=p_owner))))
  OR EXISTS(SELECT 1 FROM public.prescription_sessions s WHERE s.prescription_id=ANY(rx) AND s.booking_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.bookings b JOIN public.profiles p ON p.id=b.user_id
    WHERE b.id=s.booking_id AND coalesce(p.owner_id,p.id)=p_owner
     AND (b.owner_id IS NULL OR b.owner_id=p_owner)
     AND (b.service_id IS NULL OR EXISTS(SELECT 1 FROM public.services v
      LEFT JOIN public.profiles vp ON vp.id=v.user_id WHERE v.id=b.service_id
       AND (v.owner_id IS NULL OR v.owner_id=p_owner)
       AND (v.user_id IS NULL OR coalesce(vp.owner_id,vp.id)=p_owner)
       AND (v.owner_id=p_owner OR coalesce(vp.owner_id,vp.id)=p_owner))))) THEN
  RAISE EXCEPTION 'PHYSIO_DEPENDENCY_OWNER_MISMATCH' USING ERRCODE='PT409';
 END IF;
 SELECT array_agg(patient_id),array_agg(arzt_id) INTO patients,doctors FROM public.prescriptions WHERE owner_id=p_owner AND id=ANY(rx);
 SELECT array_agg(booking_id) INTO v_booking_ids FROM public.prescription_sessions WHERE prescription_id=ANY(rx);
 SELECT array_agg(service_id),array_agg(user_id) INTO serviceids,therapists FROM public.bookings WHERE id=ANY(v_booking_ids);
 SELECT array_agg(DISTINCT right(c,4)) INTO codes FROM (
  SELECT unnest(ARRAY[heilmittel_position,ergaenzend_position,'X9950','X9951','X9922']) c FROM public.prescriptions WHERE owner_id=p_owner AND id=ANY(rx)
  UNION ALL SELECT trim(both '"' from j::text) FROM public.prescriptions r,
   LATERAL jsonb_path_query(r.heilmittel_items,'$.** ? (@.type() == "string")') j
   WHERE r.owner_id=p_owner AND r.id=ANY(rx)) q WHERE c ~ '^[X0-9][0-9]{4}$';
 FOREACH n IN ARRAY ARRAY['profiles','prescriptions','prescription_sessions','leads','aerzte',
  'bookings','services','therapist_certificates','zuzahlung_befreiung','prescription_documents',
  'heilmittel_katalog','heilmittel_position','heilmittel_tarif','kostentraeger',
  'kostentraeger_annahmestellen','krankenkassen','terapeut_zertifikat',
  'betriebsart_empfaenger','empfaenger_zertifikate','businesses'] LOOP
  w:=CASE n
   WHEN 'profiles' THEN 't.id=$1 OR (t.id=ANY($8) AND t.owner_id=$1)'
   WHEN 'prescriptions' THEN 't.owner_id=$1 AND t.id=ANY($2)'
   WHEN 'prescription_sessions' THEN 't.prescription_id=ANY($2)'
   WHEN 'leads' THEN 't.owner_id=$1 AND t.id=ANY($3)'
   WHEN 'aerzte' THEN 't.owner_id=$1 AND t.id=ANY($4)'
   WHEN 'bookings' THEN 't.id=ANY($5)'
   WHEN 'services' THEN 't.id=ANY($6)'
   WHEN 'therapist_certificates' THEN 't.owner_id=$1 AND t.profile_id=ANY($8)'
   WHEN 'zuzahlung_befreiung' THEN 't.owner_id=$1 AND t.patient_id=ANY($3)'
   WHEN 'prescription_documents' THEN 't.owner_id=$1 AND t.prescription_id=ANY($2)'
   WHEN 'heilmittel_katalog' THEN 't.bereich=''physio'' AND right(t.code,4)=ANY($7)'
   WHEN 'heilmittel_position' THEN 'right(t.positionsnummer,4)=ANY($7)'
   WHEN 'heilmittel_tarif' THEN 'right(t.position_nr,4)=ANY($7) AND (t.kostentraeger_ik IS NULL OR t.kostentraeger_ik=$9)'
   WHEN 'kostentraeger' THEN 't.ik IN ($9,$10)'
   WHEN 'kostentraeger_annahmestellen' THEN 't.kostentraeger_ik=$9'
   WHEN 'krankenkassen' THEN 'EXISTS(SELECT 1 FROM public.prescriptions r WHERE r.id=ANY($2) AND r.owner_id=$1 AND r.krankenkasse_ik=t.ik_number)'
   WHEN 'terapeut_zertifikat' THEN 't.owner_id=$1'
   WHEN 'betriebsart_empfaenger' THEN 't.owner_id=$1 AND t.empfaenger_ik=$10'
   WHEN 'empfaenger_zertifikate' THEN 't.ik=$10'
   WHEN 'businesses' THEN 't.owner_id=$1 AND t.id=$11' END;
  cols:=CASE n
   WHEN 'profiles' THEN ARRAY['id','owner_id','physio_source_revision','is_active','role','business_name','sector','street','house_number','zip','city','phone','bundesland']
   WHEN 'prescriptions' THEN ARRAY['id','owner_id','patient_id','arzt_id','status','rezept_typ','rezeptart','therapie_bereich','ausstellungsdatum','behandlungsbeginn','icd10','icd10_2','diagnosegruppe','heilmittel','heilmittel_position','heilmittel_items','anzahl_einheiten','frequenz','is_dringend','hausbesuch','is_blanko','is_lhb_bvb','hausbesuch_ort','doppelbehandlung','ergaenzend_position','ergaenzend_einheiten','vorrangig_einheiten','doctor_lanr','doctor_bsnr','leitsymptomatik','pat_leitsymptomatik','zuzahlung_eur','zuzahlung_befreit','kostentraeger_ik','krankenkasse_ik','abrechnung_status','abrechnung_id','belegnummer','verordnungsnummer','business_id','bericht_angefordert','bericht_status','gueltig_bis']
   WHEN 'prescription_sessions' THEN ARRAY['id','prescription_id','booking_id','session_number','status','done_at','heilmittel_index','ergaenzend_erbracht']
   WHEN 'leads' THEN ARRAY['id','owner_id','first_name','last_name','geburtsdatum','versichertennummer','versichertenstatus','krankenkasse','patientennummer','street','plz','city']
   WHEN 'aerzte' THEN ARRAY['id','owner_id','lanr','bsnr','arzt_name']
   WHEN 'bookings' THEN ARRAY['id','user_id','service_id','hausbesuch','status','start_time','end_time']
   WHEN 'prescription_documents' THEN ARRAY['id','owner_id','prescription_id','art','storage_path','groesse_bytes','created_at']
   WHEN 'empfaenger_zertifikate' THEN ARRAY['ik','fingerprint_sha256','gueltig_von','gueltig_bis']
   ELSE NULL END;
  EXECUTE format('SELECT coalesce(jsonb_agg(v ORDER BY v::text),''[]''::jsonb) FROM (SELECT CASE WHEN $12::text[] IS NULL THEN to_jsonb(t) ELSE (SELECT jsonb_object_agg(key,value) FROM jsonb_each(to_jsonb(t)) WHERE key=ANY($12)) END v FROM public.%I t WHERE %s) q',n,w)
   INTO a USING p_owner,rx,patients,doctors,v_booking_ids,serviceids,codes,therapists,p_payload->>'kostentraeger_ik',p_payload->>'empfaenger_ik',(p_payload->>'business_id')::uuid,cols;
  s:=s||jsonb_build_object(n,a);
 END LOOP;
 RETURN public.physio_v1_hash(s);
END $$;

CREATE OR REPLACE FUNCTION public.physio_v1_owner(p_owner uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.physio_v1_catalog_shared();
 PERFORM 1 FROM public.profiles WHERE id=p_owner AND is_active IS TRUE FOR NO KEY UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.abrechnung_artefakt_freeze WHERE owner_id=p_owner) THEN
  RAISE EXCEPTION 'PHYSIO_OWNER_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 BEGIN
  PERFORM 1 FROM auth.users WHERE id=p_owner FOR KEY SHARE NOWAIT;
 EXCEPTION WHEN lock_not_available THEN RAISE EXCEPTION 'PHYSIO_AUTH_SOURCE_BUSY' USING ERRCODE='PT409'; END;
END $$;

CREATE OR REPLACE FUNCTION public.abrechnung_idempotency_reserve(p_owner uuid,p_key text,p_payload jsonb,p_expected_input text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.abrechnung%ROWTYPE; v_hash text; v_input text; rx uuid[]; ss uuid[];
 v_abs text; v_mode text; v_ref bigint; v_transfer integer; v_now timestamptz:=clock_timestamp();
BEGIN
 IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,128}$' OR p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
  OR p_payload->>'vkz' IS DISTINCT FROM '01' OR p_payload->>'bereich' IS DISTINCT FROM 'physio'
  OR jsonb_typeof(p_payload->'prescription_ids') IS DISTINCT FROM 'array'
  OR jsonb_typeof(p_payload->'session_ids') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'PHYSIO_REQUEST_INVALID' USING ERRCODE='22023'; END IF;
 v_hash:=public.physio_v1_hash(p_payload);
 PERFORM public.physio_v1_owner(p_owner);
 SELECT * INTO h FROM public.abrechnung WHERE owner_id=p_owner AND publication_key=p_key FOR UPDATE;
 IF FOUND THEN
  IF h.publication_payload_sha256<>v_hash OR (p_expected_input IS NOT NULL AND p_expected_input<>h.publication_input_sha256) THEN
   RAISE EXCEPTION 'PHYSIO_KEY_PAYLOAD_CONFLICT' USING ERRCODE='PT409'; END IF;
  IF h.publication_state='published' THEN RETURN h.publication_result||jsonb_build_object('worker_granted',false); END IF;
  IF h.publication_state='aborted' THEN RETURN jsonb_build_object('state','aborted','abrechnungId',h.id,'worker_granted',false); END IF;
  IF h.publication_lease_until>v_now THEN
   RETURN jsonb_build_object('state','preparing','worker_granted',false,'abrechnungId',h.id,'generation',h.publication_generation,
    'input_sha256',h.publication_input_sha256,'updated_at',h.updated_at::text,'lease_until',h.publication_lease_until); END IF;
  v_input:=public.physio_v1_input_hash(p_owner,p_payload);
  IF v_input<>h.publication_input_sha256 THEN RAISE EXCEPTION 'PHYSIO_INPUT_CHANGED' USING ERRCODE='PT409'; END IF;
  UPDATE public.abrechnung SET publication_generation=publication_generation+1,
   publication_lease_until=v_now+interval '5 minutes',publication_package_sha256=NULL WHERE id=h.id RETURNING * INTO h;
 ELSE
  v_input:=public.physio_v1_input_hash(p_owner,p_payload);
  IF p_expected_input IS NOT NULL AND p_expected_input<>v_input THEN RAISE EXCEPTION 'PHYSIO_INPUT_CHANGED' USING ERRCODE='PT409'; END IF;
  SELECT array_agg(x::uuid ORDER BY x) INTO rx FROM jsonb_array_elements_text(p_payload->'prescription_ids') x;
  SELECT array_agg(x::uuid ORDER BY x) INTO ss FROM jsonb_array_elements_text(p_payload->'session_ids') x;
  IF coalesce(cardinality(rx),0)=0 OR coalesce(cardinality(ss),0)=0
   OR cardinality(rx)<>(SELECT count(DISTINCT x) FROM unnest(rx) x)
   OR cardinality(ss)<>(SELECT count(DISTINCT x) FROM unnest(ss) x)
   OR cardinality(rx)<>(SELECT count(*) FROM public.prescriptions r WHERE r.id=ANY(rx)
    AND r.owner_id=p_owner AND r.therapie_bereich='physio' AND r.rezeptart='kassen'
    AND r.status<>'parsed' AND coalesce(r.abrechnung_status,'bereit')='bereit' AND r.abrechnung_id IS NULL
    AND NOT coalesce(r.is_blanko,false) AND r.rezept_typ='standard'
    AND r.kostentraeger_ik=p_payload->>'kostentraeger_ik')
   OR cardinality(ss)<>(SELECT count(*) FROM public.prescription_sessions s WHERE s.id=ANY(ss)
     AND s.prescription_id=ANY(rx) AND s.status='done' AND s.done_at IS NOT NULL)
   OR EXISTS(SELECT 1 FROM public.prescription_sessions s WHERE s.prescription_id=ANY(rx)
     AND (s.status='planned' OR (s.status='done' AND NOT s.id=ANY(ss))))
   OR EXISTS(SELECT 1 FROM unnest(rx) r WHERE NOT EXISTS(SELECT 1 FROM public.prescription_sessions s WHERE s.prescription_id=r AND s.id=ANY(ss)))
   OR EXISTS(SELECT 1 FROM public.prescription_session_abrechnungsanspruch WHERE prescription_session_id=ANY(ss)) THEN
   RAISE EXCEPTION 'PHYSIO_SOURCE_SCOPE_OR_CLAIM' USING ERRCODE='PT409'; END IF;
  IF p_payload->>'business_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=(p_payload->>'business_id')::uuid AND b.owner_id=p_owner) THEN
   RAISE EXCEPTION 'PHYSIO_BUSINESS_SCOPE' USING ERRCODE='42501'; END IF;
  SELECT ik_nummer,betriebsart INTO v_abs,v_mode FROM public.terapeut_zertifikat WHERE owner_id=p_owner;
  IF v_abs IS NULL OR p_payload->>'empfaenger_ik' IS NULL THEN RAISE EXCEPTION 'PHYSIO_RECIPIENT_REQUIRED'; END IF;
  SELECT coalesce((SELECT betriebsart FROM public.betriebsart_empfaenger WHERE owner_id=p_owner AND empfaenger_ik=p_payload->>'empfaenger_ik'),v_mode) INTO v_mode;
  v_ref:=public.naechste_datenaustauschreferenz(p_owner,v_abs,p_payload->>'empfaenger_ik');
  v_transfer:=public.naechste_transfernummer(p_owner,v_abs,p_payload->>'empfaenger_ik');
  INSERT INTO public.abrechnung(owner_id,business_id,kostentraeger_ik,empfaenger_ik,status,verarbeitungskennzeichen,
   datenaustauschreferenz,transfernummer,rechnungsnummer,betriebsart,publication_protocol,publication_state,
   publication_key,publication_payload,publication_payload_sha256,publication_input_sha256,publication_generation,publication_lease_until)
  VALUES(p_owner,(p_payload->>'business_id')::uuid,p_payload->>'kostentraeger_ik',p_payload->>'empfaenger_ik','erstellt','01',
   v_ref,v_transfer,'R'||to_char(v_now AT TIME ZONE 'Europe/Berlin','IYYY')||'-W'||to_char(v_now AT TIME ZONE 'Europe/Berlin','IW')||'-'||lpad(v_ref::text,greatest(3,length(v_ref::text)),'0'),v_mode,
   'physio-v1','preparing',p_key,p_payload,v_hash,v_input,1,v_now+interval '5 minutes') RETURNING * INTO h;
 END IF;
 RETURN jsonb_build_object('state','preparing','worker_granted',true,'abrechnungId',h.id,'generation',h.publication_generation,
  'input_sha256',h.publication_input_sha256,'updated_at',h.updated_at::text,'lease_until',h.publication_lease_until,
  'rechnungsnummer',h.rechnungsnummer,'datenaustauschreferenz',h.datenaustauschreferenz,'transfernummer',h.transfernummer);
END $$;

CREATE OR REPLACE FUNCTION public.physio_artefakt_readback(p_owner uuid,p_id uuid,p_generation bigint,p_sha256 text,p_bytes bigint,p_package_sha256 text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.abrechnung%ROWTYPE; r public.abrechnung_artefakt_version%ROWTYPE;
BEGIN
 PERFORM public.physio_v1_owner(p_owner);
 SELECT * INTO r FROM public.abrechnung_artefakt_version WHERE id=p_id AND owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHYSIO_ARTIFACT_SCOPE' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.abrechnung WHERE id=r.abrechnung_id AND owner_id=p_owner FOR UPDATE;
 SELECT * INTO r FROM public.abrechnung_artefakt_version WHERE id=p_id FOR UPDATE;
 IF h.publication_protocol IS DISTINCT FROM 'physio-v1' OR h.publication_state<>'preparing'
  OR h.publication_generation IS DISTINCT FROM p_generation OR r.execution_generation IS DISTINCT FROM p_generation
  OR h.publication_lease_until<=clock_timestamp() OR r.state<>'reserved' OR r.upload_state<>'uploaded'
  OR p_sha256 IS NULL OR r.sha256 IS DISTINCT FROM p_sha256 OR p_bytes IS NULL OR p_bytes<=0
  OR p_package_sha256 IS NULL OR p_package_sha256 !~ '^[0-9a-f]{64}$'
  OR (h.publication_package_sha256 IS NOT NULL AND h.publication_package_sha256<>p_package_sha256) THEN
  RAISE EXCEPTION 'PHYSIO_READBACK_INVALID' USING ERRCODE='PT409'; END IF;
 IF r.readback_at IS NOT NULL THEN
  IF ROW(r.readback_sha256,r.readback_bytes,r.readback_package_sha256) IS DISTINCT FROM ROW(p_sha256,p_bytes,p_package_sha256) THEN
   RAISE EXCEPTION 'PHYSIO_READBACK_CONFLICT'; END IF;
  RETURN true;
 END IF;
 UPDATE public.abrechnung SET publication_package_sha256=p_package_sha256 WHERE id=h.id;
 UPDATE public.abrechnung_artefakt_version SET readback_sha256=p_sha256,readback_bytes=p_bytes,
  readback_package_sha256=p_package_sha256,readback_at=clock_timestamp() WHERE id=p_id;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.abrechnung_physio_finalize(p_owner uuid,p_abrechnung uuid,p_key text,p_payload_sha256 text,
 p_input_sha256 text,p_generation bigint,p_expected_updated_at text,p_package jsonb,p_manifest jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.abrechnung%ROWTYPE; r public.abrechnung_artefakt_version%ROWTYPE; it jsonb; ln jsonb; comp jsonb;
 rx uuid[]; ss uuid[]; seen_rx uuid[]:='{}'; seen_ss uuid[]:='{}'; line_ss uuid[]; rid uuid; zid uuid;
 v_input text; ph text; b bigint; z bigint; total_b bigint:=0;total_z bigint:=0; calc_b bigint; v_result jsonb;
BEGIN
 PERFORM public.physio_v1_owner(p_owner);
 SELECT * INTO h FROM public.abrechnung WHERE id=p_abrechnung AND owner_id=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHYSIO_HEADER_SCOPE' USING ERRCODE='42501'; END IF;
 IF h.publication_protocol IS DISTINCT FROM 'physio-v1' OR h.publication_key IS DISTINCT FROM p_key
  OR h.publication_payload_sha256 IS DISTINCT FROM p_payload_sha256 OR h.publication_input_sha256 IS DISTINCT FROM p_input_sha256 THEN
  RAISE EXCEPTION 'PHYSIO_BINDING_CONFLICT' USING ERRCODE='PT409'; END IF;
 IF h.publication_state='published' THEN RETURN h.publication_result||jsonb_build_object('worker_granted',false); END IF;
 IF h.publication_state<>'preparing' OR h.publication_generation IS DISTINCT FROM p_generation
  OR h.publication_lease_until<=clock_timestamp() OR h.updated_at IS DISTINCT FROM p_expected_updated_at::timestamptz THEN
  RAISE EXCEPTION 'PHYSIO_GENERATION_OR_CAS_CONFLICT' USING ERRCODE='PT409'; END IF;
 BEGIN
  PERFORM 1 FROM public.prescriptions WHERE id IN (SELECT value::uuid FROM jsonb_array_elements_text(h.publication_payload->'prescription_ids')) ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.prescription_sessions WHERE id IN (SELECT value::uuid FROM jsonb_array_elements_text(h.publication_payload->'session_ids')) ORDER BY id FOR KEY SHARE NOWAIT;
  PERFORM 1 FROM public.businesses WHERE id=h.business_id FOR KEY SHARE NOWAIT;
 EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'PHYSIO_SOURCE_ROW_BUSY' USING ERRCODE='PT409';
 END;
 IF EXISTS(SELECT 1 FROM public.abrechnung_zeile WHERE abrechnung_id=h.id) THEN RAISE EXCEPTION 'PHYSIO_EXISTING_LINES'; END IF;
 v_input:=public.physio_v1_input_hash(p_owner,h.publication_payload);
 IF v_input<>h.publication_input_sha256 THEN RAISE EXCEPTION 'PHYSIO_INPUT_CHANGED' USING ERRCODE='PT409'; END IF;
 ph:=public.physio_v1_hash(p_package);
 IF ph IS NULL OR ph IS DISTINCT FROM h.publication_package_sha256 OR jsonb_typeof(p_package->'lines') IS DISTINCT FROM 'array'
  OR nullif(btrim(p_package->>'dateiname'),'') IS NULL
  OR coalesce((p_package->>'dta_segment_count')::integer,0)<=0
  OR jsonb_typeof(p_manifest) IS DISTINCT FROM 'array' OR jsonb_array_length(p_manifest)<>3
  OR (SELECT count(DISTINCT x->>'role') FROM jsonb_array_elements(p_manifest) x WHERE x->>'role' IN ('dta','auftrag','begleit'))<>3 THEN
  RAISE EXCEPTION 'PHYSIO_MANIFEST_OR_PACKAGE_INVALID' USING ERRCODE='22023'; END IF;
 FOR it IN SELECT x FROM jsonb_array_elements(p_manifest) x ORDER BY x->>'id' LOOP
  SELECT * INTO r FROM public.abrechnung_artefakt_version WHERE id=(it->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR r.owner_id<>p_owner OR r.abrechnung_id<>h.id OR r.execution_generation IS DISTINCT FROM p_generation
   OR r.state<>'reserved' OR r.upload_state<>'uploaded' OR r.kind<>'unsigned'
   OR r.role IS DISTINCT FROM it->>'role' OR r.storage_path IS DISTINCT FROM it->>'path'
   OR r.sha256 IS DISTINCT FROM it->>'sha256' OR r.readback_sha256 IS DISTINCT FROM r.sha256
   OR r.readback_bytes IS DISTINCT FROM (it->>'bytes')::bigint OR r.readback_at IS NULL
   OR (r.role='auftrag' AND r.readback_bytes<>348)
   OR r.readback_package_sha256 IS DISTINCT FROM ph THEN RAISE EXCEPTION 'PHYSIO_ARTIFACT_NOT_VERIFIED'; END IF;
 END LOOP;
 SELECT array_agg(x::uuid ORDER BY x) INTO rx FROM jsonb_array_elements_text(h.publication_payload->'prescription_ids') x;
 SELECT array_agg(x::uuid ORDER BY x) INTO ss FROM jsonb_array_elements_text(h.publication_payload->'session_ids') x;
 IF EXISTS(SELECT 1 FROM public.prescription_session_abrechnungsanspruch WHERE prescription_session_id=ANY(ss)) THEN
  RAISE EXCEPTION 'PHYSIO_SESSION_CLAIM_CONFLICT' USING ERRCODE='23505'; END IF;
 FOR ln IN SELECT x FROM jsonb_array_elements(p_package->'lines') x LOOP
  rid:=(ln->>'prescription_id')::uuid;
  IF rid IS NULL OR NOT rid=ANY(rx) OR rid=ANY(seen_rx) OR jsonb_typeof(ln->'leistungen') IS DISTINCT FROM 'array'
   OR jsonb_array_length(ln->'leistungen')=0 THEN RAISE EXCEPTION 'PHYSIO_LINE_SCOPE'; END IF;
  seen_rx:=array_append(seen_rx,rid);
  b:=(ln->>'brutto_cents')::bigint; z:=(ln->>'zuzahlung_cents')::bigint; calc_b:=0; line_ss:='{}';
  FOR comp IN SELECT x FROM jsonb_array_elements(ln->'leistungen') x LOOP
   IF NOT EXISTS(SELECT 1 FROM public.prescription_sessions s WHERE s.id=(comp->>'session_id')::uuid AND s.id=ANY(ss) AND s.prescription_id=rid AND s.status='done')
    OR comp->>'positionsnummer' IS NULL OR (comp->>'anzahl')::integer IS NULL OR (comp->>'anzahl')::integer<=0
    OR comp->>'einzelbetrag_cents' IS NULL OR (comp->>'einzelbetrag_cents')::bigint<0 THEN RAISE EXCEPTION 'PHYSIO_COMPONENT_INVALID'; END IF;
   calc_b:=calc_b+(comp->>'anzahl')::integer*(comp->>'einzelbetrag_cents')::bigint;
   IF NOT (comp->>'session_id')::uuid=ANY(line_ss) THEN line_ss:=array_append(line_ss,(comp->>'session_id')::uuid); END IF;
  END LOOP;
  IF b IS NULL OR z IS NULL OR b<0 OR z<0 OR z>b OR b<>calc_b OR nullif(btrim(ln->>'belegnummer'),'') IS NULL
   OR nullif(btrim(ln->>'einzel_rechnungsnummer'),'') IS NULL THEN RAISE EXCEPTION 'PHYSIO_LINE_TOTAL_OR_NUMBER'; END IF;
  IF EXISTS(SELECT 1 FROM public.prescriptions WHERE id=rid AND belegnummer IS NOT NULL AND belegnummer IS DISTINCT FROM ln->>'belegnummer') THEN
   RAISE EXCEPTION 'PHYSIO_BELEG_FROZEN'; END IF;
  IF EXISTS(SELECT 1 FROM public.prescriptions WHERE id=rid AND bericht_angefordert AND bericht_status<>'erledigt') THEN
   IF nullif(btrim(h.publication_payload->'bericht_override'->>rid::text),'') IS NULL THEN RAISE EXCEPTION 'PHYSIO_REPORT_MISSING'; END IF;
   INSERT INTO public.prescription_validations(prescription_id,engine,input_snapshot,result,ok,blockers_count,proceeded_anyway,validated_by,overridden_rules,proceed_reason)
    SELECT rid,'abrechnung-freigabe',jsonb_build_object('bericht_angefordert',bericht_angefordert,'bericht_status',bericht_status),
     jsonb_build_object('abrechnung_id',h.id),false,1,true,p_owner,ARRAY['THERAPIEBERICHT_FEHLT'],left(h.publication_payload->'bericht_override'->>rid::text,500)
    FROM public.prescriptions WHERE id=rid;
  END IF;
  INSERT INTO public.abrechnung_zeile(abrechnung_id,owner_id,business_id,prescription_id,kostentraeger_ik,karten_ik,
   einzel_rechnungsnummer,sort_order,belegnummer,patient_name,versichertennummer,verordnungsdatum,therapie_bereich,
   heilmittel_position,anzahl_einheiten,leistungen,brutto_eur,zuzahlung_eur,netto_eur)
   SELECT h.id,p_owner,h.business_id,rid,h.kostentraeger_ik,krankenkasse_ik,ln->>'einzel_rechnungsnummer',
    (ln->>'sort_order')::smallint,ln->>'belegnummer',ln->>'patient_name',ln->>'versichertennummer',
    (ln->>'verordnungsdatum')::date,'physio',ln->>'heilmittel_position',(ln->>'anzahl_einheiten')::integer,
    ln->'leistungen',b/100.0,z/100.0,(b-z)/100.0 FROM public.prescriptions WHERE id=rid RETURNING id INTO zid;
  INSERT INTO public.prescription_session_abrechnungsanspruch(prescription_session_id,owner_id,prescription_id,abrechnung_zeile_id)
   SELECT x,p_owner,rid,zid FROM unnest(line_ss) x;
  seen_ss:=seen_ss||line_ss; total_b:=total_b+b;total_z:=total_z+z;
  UPDATE public.prescriptions SET belegnummer=ln->>'belegnummer',abrechnung_id=h.id,abrechnung_status='in_abrechnung',status='billed' WHERE id=rid;
 END LOOP;
 IF cardinality(seen_rx)<>cardinality(rx) OR cardinality(seen_ss)<>cardinality(ss)
  OR NOT seen_ss @> ss OR NOT ss @> seen_ss THEN RAISE EXCEPTION 'PHYSIO_INCOMPLETE_MAPPING'; END IF;
 FOR it IN SELECT x FROM jsonb_array_elements(p_manifest) x LOOP
  UPDATE public.abrechnung_artefakt_version SET state='published',published_at=clock_timestamp() WHERE id=(it->>'id')::uuid;
 END LOOP;
 v_result:=jsonb_build_object('ok',true,'state','published','worker_granted',false,'abrechnungId',h.id,'rechnungsnummer',h.rechnungsnummer,
  'prescriptionCount',cardinality(rx),'zeilenGespeichert',cardinality(rx));
 UPDATE public.abrechnung SET
  storage_path=(SELECT x->>'path' FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='dta'),
  dta_sha256=(SELECT x->>'sha256' FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='dta'),
  dta_file_size=(SELECT (x->>'bytes')::integer FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='dta'),
  auftragsdatei_path=(SELECT x->>'path' FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='auftrag'),
  auftragsdatei_sha256=(SELECT x->>'sha256' FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='auftrag'),
  auftragsdatei_size=(SELECT (x->>'bytes')::integer FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='auftrag'),
  begleitzettel_path=(SELECT x->>'path' FROM jsonb_array_elements(p_manifest) x WHERE x->>'role'='begleit'),
  dateiname=p_package->>'dateiname',dta_segment_count=(p_package->>'dta_segment_count')::integer,
  prescription_count=cardinality(rx),total_eur=total_b/100.0,zuzahlung_total=total_z/100.0,
  publication_state='published',publication_at=clock_timestamp(),publication_result=v_result WHERE id=h.id;
 RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.abrechnung_physio_abort(p_owner uuid,p_abrechnung uuid,p_key text,p_generation bigint,p_grund text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.abrechnung%ROWTYPE;
BEGIN
 IF p_grund IS NULL OR p_grund !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_generation IS NULL OR p_generation<=0 THEN
  RAISE EXCEPTION 'PHYSIO_ABORT_INVALID' USING ERRCODE='22023'; END IF;
 PERFORM public.physio_v1_owner(p_owner);
 SELECT * INTO h FROM public.abrechnung WHERE id=p_abrechnung AND owner_id=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHYSIO_HEADER_SCOPE' USING ERRCODE='42501'; END IF;
 IF h.publication_protocol IS DISTINCT FROM 'physio-v1' OR h.publication_key IS DISTINCT FROM p_key THEN
  RAISE EXCEPTION 'PHYSIO_BINDING_CONFLICT' USING ERRCODE='PT409'; END IF;
 IF h.publication_state='aborted' THEN
  RETURN jsonb_build_object('state','aborted','abrechnungId',h.id,'generation',h.publication_generation,
   'worker_granted',false,'wiederholt',true); END IF;
 IF h.publication_state='published' THEN RAISE EXCEPTION 'PHYSIO_ABORT_PUBLISHED' USING ERRCODE='55000'; END IF;
 IF h.publication_generation IS DISTINCT FROM p_generation THEN
  RAISE EXCEPTION 'PHYSIO_GENERATION_OR_CAS_CONFLICT' USING ERRCODE='PT409'; END IF;
 UPDATE public.abrechnung SET publication_state='aborted',publication_lease_until=clock_timestamp(),
  status='verworfen',verwerfungsgrund=p_grund WHERE id=h.id RETURNING * INTO h;
 RETURN jsonb_build_object('state','aborted','abrechnungId',h.id,'generation',h.publication_generation,
  'worker_granted',false,'wiederholt',false);
END $$;

-- Statisches ACL-Profil exakt wie 0113_physio_publikation_v1.sql (5 interne Funktionen ohne
-- service_role-Execute; 4 RPCs ausschließlich für service_role; kompatibel mit check-security-definer-grants.mjs).
REVOKE ALL ON FUNCTION public.physio_v1_catalog_shared() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.physio_v1_catalog_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.physio_v1_tenant_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.physio_v1_input_hash(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.physio_v1_owner(uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.abrechnung_idempotency_reserve(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.physio_artefakt_readback(uuid, uuid, bigint, text, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.abrechnung_physio_finalize(uuid, uuid, text, text, text, bigint, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.abrechnung_physio_abort(uuid, uuid, text, bigint, text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.abrechnung_idempotency_reserve(uuid, text, jsonb, text),
  public.physio_artefakt_readback(uuid, uuid, bigint, text, bigint, text),
  public.abrechnung_physio_finalize(uuid, uuid, text, text, text, bigint, text, jsonb, jsonb),
  public.abrechnung_physio_abort(uuid, uuid, text, bigint, text)
  TO service_role;
