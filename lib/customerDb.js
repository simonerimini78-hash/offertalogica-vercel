import crypto from "node:crypto";
import { sendCallbackEmails } from "./callbackDelivery.js";

const SUPABASE_URL =
  process.env.CUSTOMER_DB_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  "";

const SUPABASE_SERVICE_ROLE_KEY =
  process.env.CUSTOMER_DB_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "";

const LEADS_TABLE = process.env.CUSTOMER_DB_LEADS_TABLE || "lead_records";
const EVENTS_TABLE = process.env.CUSTOMER_DB_EVENTS_TABLE || "lead_events";
const CONFIRMED_REVENUE_STATUSES = new Set([
  "commission_approved",
  "commission_confirmed",
  "paid",
  "pagato",
]);

function configured() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

function baseUrl() {
  return String(SUPABASE_URL || "").replace(/\/+$/, "");
}

function tableUrl(table, query = "") {
  return `${baseUrl()}/rest/v1/${table}${query}`;
}

function isLegacyJwtKey(key) {
  return String(key || "").split(".").length === 3;
}

function headers(prefer = "return=minimal") {
  const output = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    "Content-Type": "application/json",
    Prefer: prefer,
  };
  if (isLegacyJwtKey(SUPABASE_SERVICE_ROLE_KEY)) {
    output.Authorization = `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
  }
  return output;
}

function cleanUndefined(value) {
  if (Array.isArray(value)) return value.map(cleanUndefined);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, cleanUndefined(item)])
  );
}

function hashValue(value) {
  const secret = process.env.CUSTOMER_DB_HASH_SECRET || process.env.OTP_SECRET || "";
  if (!secret || !value) return null;
  return crypto.createHmac("sha256", secret).update(String(value)).digest("hex");
}

function numberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pdfNumberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  return numberOrNull(value);
}

function pdfTechnicalData(input = {}) {
  return {
    filename: String(input.filename || "").slice(0, 240),
    error: String(input.error || "").slice(0, 240),
    kind: String(input.kind || "").slice(0, 40),
    commodity: String(input.commodity || "").slice(0, 20),
    fornitore: String(input.fornitore || "").slice(0, 120),
    consumo_luce_kwh: pdfNumberOrNull(input.consumo_luce_kwh),
    consumo_gas_smc: pdfNumberOrNull(input.consumo_gas_smc),
    prezzo_luce_eur_kwh: pdfNumberOrNull(input.prezzo_luce_eur_kwh),
    prezzo_gas_eur_smc: pdfNumberOrNull(input.prezzo_gas_eur_smc),
    quota_fissa_vendita_luce_eur_anno: pdfNumberOrNull(input.quota_fissa_vendita_luce_eur_anno),
    quota_fissa_vendita_gas_eur_anno: pdfNumberOrNull(input.quota_fissa_vendita_gas_eur_anno),
    potenza_impegnata_kw: pdfNumberOrNull(input.potenza_impegnata_kw),
    pod: String(input.pod || "").slice(0, 40),
    pdr: String(input.pdr || "").slice(0, 40),
    textExtracted: pdfNumberOrNull(input.textExtracted),
    needsReview: Boolean(input.needsReview),
  };
}

function scrubRecord(lead) {
  const record = cleanUndefined(JSON.parse(JSON.stringify(lead || {})));
  const ipHash = hashValue(record.meta?.ip);
  if (record.meta?.ip) delete record.meta.ip;
  if (ipHash) record.meta = { ...record.meta, ipHash };
  return record;
}

function rowFromLead(lead) {
  const calculation = lead?.calculation || {};
  const consents = lead?.consents || {};
  const proof = consents.proof || {};
  return cleanUndefined({
    id: lead.id,
    created_at: lead.meta?.createdAt || lead.verifiedAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    status: lead.status || null,
    customer_type: calculation.customerType || "privato",
    name: lead.name || null,
    email: lead.email || null,
    phone: lead.phone || null,
    source: proof.source || null,
    privacy_version: consents.privacyVersion || proof.version || null,
    consent_service: Boolean(consents.service ?? lead.consentService),
    consent_marketing: Boolean(consents.marketing ?? lead.consentMarketing),
    consent_partners: Boolean(consents.partners ?? lead.consentPartners),
    consent_profiling: Boolean(consents.profiling ?? lead.consentProfiling),
    best_saving: numberOrNull(calculation.bestSaving),
    selected_offer: lead.selectedOffer || null,
    calculation,
    record: scrubRecord(lead),
  });
}

async function upsertLeadRow(lead) {
  const response = await fetch(tableUrl(LEADS_TABLE, "?on_conflict=id"), {
    method: "POST",
    headers: headers("resolution=merge-duplicates,return=minimal"),
    body: JSON.stringify([rowFromLead(lead)]),
  });
  if (!response.ok) throw new Error(`Customer DB lead error ${response.status}`);
  return true;
}

async function insertEvent(lead, eventType, payload = {}) {
  const response = await fetch(tableUrl(EVENTS_TABLE), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify([cleanUndefined({
      lead_id: lead.id,
      event_type: eventType,
      created_at: new Date().toISOString(),
      payload: {
        status: lead.status || null,
        selectedOffer: lead.selectedOffer || null,
        monetization: lead.monetization || null,
        notification: lead.notification || null,
        customerType: lead.calculation?.customerType || "privato",
        ...payload,
      },
    })]),
  });
  if (!response.ok) throw new Error(`Customer DB event error ${response.status}`);
  return true;
}

async function insertAnalyticsEvent(event = {}) {
  const eventType = String(event.eventType || "").trim().slice(0, 80);
  if (!eventType) throw new Error("Customer DB event type missing");

  const leadId = String(event.leadId || "").trim().slice(0, 80) || null;
  const response = await fetch(tableUrl(EVENTS_TABLE), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify([cleanUndefined({
      lead_id: leadId,
      event_type: eventType,
      created_at: event.createdAt || new Date().toISOString(),
      payload: {
        sessionId: event.sessionId || null,
        page: event.page || null,
        customerType: event.customerType || null,
        dataOrigin: event.dataOrigin || null,
        source: event.source || null,
        ...event.payload,
      },
    })]),
  });
  if (!response.ok) throw new Error(`Customer DB analytics event error ${response.status}`);
  return true;
}

export function customerDbConfigured() {
  return configured();
}

export async function persistLeadSnapshot(lead, eventType, payload = {}) {
  if (!configured()) return { ok: true, skipped: true, reason: "not_configured" };
  if (!lead?.id) return { ok: false, skipped: false, error: "lead_id_missing" };
  try {
    await upsertLeadRow(lead);
    if (eventType) await insertEvent(lead, eventType, payload);
    return { ok: true, skipped: false };
  } catch (error) {
    return { ok: false, skipped: false, error: error.message || "customer_db_error" };
  }
}

export async function persistAnalyticsEvent(event = {}) {
  if (!configured()) return { ok: true, skipped: true, reason: "not_configured" };
  try {
    await insertAnalyticsEvent(event);
    return { ok: true, skipped: false };
  } catch (error) {
    return { ok: false, skipped: false, error: error.message || "customer_db_event_error" };
  }
}

export async function checkCustomerDb() {
  if (!configured()) return { ok: true, configured: false, status: "not_configured" };
  try {
    const response = await fetch(tableUrl(LEADS_TABLE, "?select=id&limit=1"), {
      method: "GET",
      headers: headers("return=minimal"),
    });
    return {
      ok: response.ok,
      configured: true,
      status: response.ok ? "ready" : `error_${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: "error",
      error: error.message || "customer_db_error",
    };
  }
}

function limitValue(value, fallback = 50, max = 200) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(max, Math.floor(parsed)));
}

function mapLeadRow(row) {
  const record = row.record || {};
  const calculation = row.calculation || record.calculation || {};
  const workflow = row.callback_workflow || {};
  const assistanceMatch = row.callback_kind === "assistance_callback" ? String(calculation.assistanceReason || "").match(/^Offerta:\s*([^|]+)\|\s*([^|]+)(?:\|\s*(.*))?/i) : null;
  const originalOffer = row.selected_offer || record.selectedOffer || (row.callback_kind ? calculation.requestedOffer : null) || (assistanceMatch ? { provider: assistanceMatch[1].trim(), name: assistanceMatch[2].trim(), id: (assistanceMatch[3] || "").trim() } : null);
  const selectedOffer = workflow.status === "converted" ? workflow.contract : originalOffer;
  const originalDelivery = record.notification?.contactDelivery || {};
  const delivery = Object.fromEntries(["user", "consultant"].map(key => [key, originalDelivery[key]?.status === "accepted" ? originalDelivery[key] : workflow.retryDelivery?.[key] || originalDelivery[key] || null]));
  const monetization = record.monetization || {};
  const current = calculation.currentSupply || calculation.current || calculation.attuale || {};
  const comparisonProfile = calculation.comparisonProfile || {};
  const pdfDocuments = Array.isArray(calculation.pdfDocuments) ? calculation.pdfDocuments : [];
  const pdfData = calculation.pdfData && typeof calculation.pdfData === "object" ? calculation.pdfData : {};
  const luce = current.luce || calculation.luce || {};
  const gas = current.gas || calculation.gas || {};

  return {
    id: row.id,
    callback: row.callback_kind ? {
      kind: row.callback_kind, reason: calculation.callbackContext?.reason || calculation.assistanceReason || ({ mandate_consulting: "Consulenza su offerta", alternative_offer: "Richiesta alternativa", assistance_callback: "Assistenza" })[row.callback_kind],
      relationship: calculation.callbackContext?.relationship || (row.callback_kind === "mandate_consulting" ? "partner" : "unknown"),
      requestedOffer: originalOffer, reference: record.contactReference || null, consultant: record.contactRecipient?.email || null,
      verifiedAt: record.verifiedAt || null, verificationChannel: record.verificationChannel || null,
      delivery, legacyNotification: record.notification ? { emailSent: record.notification.emailSent, sentAt: record.notification.sentAt } : null,
      workflow,
    } : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    customerType: row.customer_type,
    name: row.name,
    email: row.email,
    phone: row.phone,
    source: row.source,
    dataOrigin: calculation.dataOrigin || comparisonProfile.dataOrigin || row.source || "",
    pdfDocumentCount: comparisonProfile.pdfDocumentCount ?? pdfDocuments.length,
    pdfData: pdfTechnicalData(pdfData),
    pdfDocuments: pdfDocuments.map(pdfTechnicalData),
    bestSaving: row.best_saving,
    privacyVersion: row.privacy_version,
    consents: {
      service: Boolean(row.consent_service),
      partners: Boolean(row.consent_partners),
      marketing: Boolean(row.consent_marketing),
      profiling: Boolean(row.consent_profiling),
    },
    currentSupply: {
      provider: current.provider || current.fornitore || calculation.fornitoreAttuale || "",
      luceConsumoKwh: luce.consumo || luce.consumoKwh || calculation.consumoLuceKwh || null,
      gasConsumoSmc: gas.consumo || gas.consumoSmc || calculation.consumoGasSmc || null,
      lucePrezzoEurKwh: luce.prezzoVariabile ?? luce.prezzo ?? null,
      gasPrezzoEurSmc: gas.prezzoVariabile ?? gas.prezzo ?? null,
      quotaFissaLuceAnnua: luce.quotaFissaAnnua ?? null,
      quotaFissaGasAnnua: gas.quotaFissaAnnua ?? null,
    },
    comparisonProfile: {
      tipoPrezzo: comparisonProfile.tipoPrezzo || "",
      tipoFornitura: comparisonProfile.tipoFornitura || "",
      regioneGas: comparisonProfile.regioneGas || "",
      potenzaKw: comparisonProfile.potenzaKw ?? null,
    },
    selectedOffer: selectedOffer ? {
      id: selectedOffer.id || "",
      provider: selectedOffer.provider || "",
      name: selectedOffer.name || selectedOffer.nome || "",
      destinationType: selectedOffer.destinationType || "",
      destinationStatus: selectedOffer.destinationStatus || "",
      ...(workflow.status === "converted" ? { contractReference: selectedOffer.reference || "", contractDate: selectedOffer.date || "" } : {}),
    } : null,
    monetization: {
      status: monetization.status || "",
      network: monetization.network || "",
      model: monetization.model || "",
      expectedCommission: monetization.expectedCommission ?? null,
      displayGroup: monetization.displayGroup || "",
      annualCost: monetization.annualCost ?? null,
      annualDelta: monetization.annualDelta ?? null,
      trackedAt: monetization.trackedAt || "",
    },
  };
}

function summaryFromRows(rows) {
  const summary = {
    recentRows: rows.length,
    verifiedRows: 0,
    byStatus: {},
    byCustomerType: {},
    withPartnerConsent: 0,
    withSelectedOffer: 0,
    expectedCommission: 0,
    confirmedRevenue: 0,
  };

  rows.forEach((row) => {
    summary.byStatus[row.status || "unknown"] = (summary.byStatus[row.status || "unknown"] || 0) + 1;
    if (row.status === "verified") summary.verifiedRows += 1;
    summary.byCustomerType[row.customerType || "unknown"] = (summary.byCustomerType[row.customerType || "unknown"] || 0) + 1;
    if (row.consents.partners) summary.withPartnerConsent += 1;
    if (row.selectedOffer) summary.withSelectedOffer += 1;
    const commission = Number(row.monetization.expectedCommission);
    if (Number.isFinite(commission)) summary.expectedCommission += commission;
    if (Number.isFinite(commission) && CONFIRMED_REVENUE_STATUSES.has(String(row.monetization.status || "").toLowerCase())) {
      summary.confirmedRevenue += commission;
    }
  });

  summary.expectedCommission = Math.round(summary.expectedCommission * 100) / 100;
  summary.confirmedRevenue = Math.round(summary.confirmedRevenue * 100) / 100;
  return summary;
}

async function leadIdsForDeletion(id = "") {
  const filter = id ? `id=eq.${encodeURIComponent(id)}` : "id=not.is.null";
  const response = await fetch(tableUrl(LEADS_TABLE, `?select=id&${filter}`), {
    method: "GET",
    headers: headers("return=representation"),
  });
  if (!response.ok) throw new Error(`Customer DB lead lookup error ${response.status}`);
  const rows = await response.json();
  return Array.isArray(rows) ? rows.map((row) => String(row.id || "")).filter(Boolean) : [];
}

async function deleteRows(table, filter) {
  const response = await fetch(tableUrl(table, `?${filter}`), {
    method: "DELETE",
    headers: headers("return=minimal"),
  });
  if (!response.ok) throw new Error(`Customer DB delete error ${response.status}`);
}

function safeLeadIds(values = []) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(value => String(value || "").trim().slice(0, 100))
    .filter(value => /^[A-Za-z0-9_-]+$/.test(value)))];
}

function safeEventIds(values = []) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(value => Number(value))
    .filter(value => Number.isSafeInteger(value) && value > 0))];
}

function inFilter(values = []) {
  return `in.(${values.join(",")})`;
}

export async function deleteCustomerLeads(options = {}) {
  if (!configured()) return { ok: false, configured: false, status: "not_configured", deletedCount: 0 };
  const id = String(options.id || "").trim().slice(0, 100);
  const ids = safeLeadIds(options.ids);
  if (id && /^[A-Za-z0-9_-]+$/.test(id) && !ids.includes(id)) ids.push(id);
  const resetAll = options.all === true;
  if (!ids.length && !resetAll) return { ok: false, configured: true, status: "invalid_request", deletedCount: 0 };

  try {
    let leadIds = ids;
    if (options.protectCallbacks !== false) {
      const safe = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const filter = resetAll ? "id=not.is.null" : `id=${inFilter(ids)}`;
        const response = await fetch(tableUrl(LEADS_TABLE, `?select=id&${filter}&callback_kind=is.null&order=id.asc&limit=${pageSize}&offset=${offset}`), { headers: headers("return=representation") });
        if (!response.ok) throw new Error("Verifica protezione ricontatti fallita");
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error("Risposta archivio non valida");
        safe.push(...rows.map(row => row.id));
        if (rows.length < pageSize) break;
        if (offset >= 100000) throw new Error("Archivio troppo grande: eliminazione bloccata");
      }
      if (!resetAll && safe.length !== ids.length) throw new Error("Ricontatti e attivazioni collegate sono protetti dall’eliminazione Lead");
      for (let i = 0; i < safe.length; i += 150) {
        const filter = inFilter(safe.slice(i, i + 150));
        await deleteRows(EVENTS_TABLE, `lead_id=${filter}`);
        await deleteRows(LEADS_TABLE, `id=${filter}&callback_kind=is.null`);
      }
      return { ok: true, configured: true, status: "ready", deletedCount: safe.length, deletedIds: safe, resetAll, callbacksPreserved: true };
    }
    if (resetAll) leadIds = await leadIdsForDeletion("");
    if (resetAll) {
      await deleteRows(EVENTS_TABLE, "lead_id=not.is.null");
      await deleteRows(LEADS_TABLE, "id=not.is.null");
    } else if (leadIds.length) {
      const filter = inFilter(leadIds);
      await deleteRows(EVENTS_TABLE, `lead_id=${filter}`);
      await deleteRows(LEADS_TABLE, `id=${filter}`);
    }
    return {
      ok: true,
      configured: true,
      status: "ready",
      deletedCount: leadIds.length,
      deletedIds: leadIds,
      resetAll,
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: "error",
      error: error.message || "customer_db_delete_error",
      deletedCount: 0,
    };
  }
}

// Single, explicitly selected callback only. Never used by bulk Lead deletion.
export async function deleteCustomerCallback(id) {
  if (!configured()) return { ok: false, configured: false, status: "not_configured", deletedCount: 0 };
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return { ok: false, configured: true, status: "invalid_request", deletedCount: 0 };
  const filter = `id=eq.${id}&callback_kind=not.is.null&status=eq.verified`;
  try {
    const lookup = await fetch(tableUrl(LEADS_TABLE, `?select=id&${filter}`), { headers: headers("return=representation") });
    if (!lookup.ok) throw new Error("Verifica del ricontatto non riuscita");
    const rows = await lookup.json();
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== id) return { ok: false, configured: true, status: "not_found", error: "Ricontatto non trovato", deletedCount: 0 };
    // Same deletion order as ordinary Leads, including linked analytics events.
    await deleteRows(EVENTS_TABLE, `lead_id=eq.${id}`);
    const response = await fetch(tableUrl(LEADS_TABLE, `?${filter}&select=id`), { method: "DELETE", headers: headers("return=representation") });
    if (!response.ok) throw new Error("Eliminazione del ricontatto non riuscita; verificare lo storico e gli eventi collegati");
    const deleted = await response.json();
    if (!Array.isArray(deleted) || deleted.length !== 1 || deleted[0].id !== id) throw new Error("Eliminazione non confermata: aggiornare il ricontatto");
    return { ok: true, configured: true, status: "ready", deletedCount: 1, deletedIds: [id], resetAll: false };
  } catch (error) {
    return { ok: false, configured: true, status: "error", error: error.message || "callback_delete_failed", deletedCount: 0 };
  }
}

export async function deleteCustomerAnalytics(options = {}) {
  if (!configured()) return { ok: false, configured: false, status: "not_configured", deletedCount: 0 };
  const ids = safeEventIds(options.ids);
  const id = Number(options.id);
  if (Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) ids.push(id);
  const resetAll = options.all === true;
  if (!ids.length && !resetAll) return { ok: false, configured: true, status: "invalid_request", deletedCount: 0 };

  try {
    if (resetAll) {
      await deleteRows(EVENTS_TABLE, "id=not.is.null");
      return { ok: true, configured: true, status: "ready", deletedCount: null, deletedIds: [], resetAll: true };
    }
    await deleteRows(EVENTS_TABLE, `id=${inFilter(ids)}`);
    return { ok: true, configured: true, status: "ready", deletedCount: ids.length, deletedIds: ids, resetAll: false };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: "error",
      error: error.message || "customer_db_analytics_delete_error",
      deletedCount: 0,
    };
  }
}

const EVENT_LABELS_IT = Object.freeze({
  landing_view: "Landing visualizzata",
  calculator_view: "Calcolatore aperto",
  landing_self_service_click: "Confronto in autonomia",
  landing_assisted_click: "Percorso guidato con Switcho",
  landing_free_app_click: "App gratuita selezionata",
  landing_premium_app_click: "App Premium selezionata",
  customer_segment_selected: "Tipo cliente selezionato",
  comparison_started: "Confronto avviato",
  comparison_completed: "Confronto completato",
  comparison_path_selected: "Percorso confronto scelto",
  manual_known_consumption_selected: "Inserimento dati conosciuti selezionato",
  guided_three_questions_started: "Percorso 3 domande avviato",
  guided_three_questions_completed: "Percorso 3 domande completato",
  offers_rendered: "Offerte generate",
  offers_reached: "Classifica raggiunta (viewport)",
  offers_viewed: "Offerta visibile (viewport)",
  pdf_picker_opened: "Selettore bolletta aperto",
  pdf_file_selected: "File bolletta selezionato",
  pdf_analysis_started: "Lettura bolletta avviata",
  pdf_analysis_completed: "Bolletta letta",
  pdf_analysis_interrupted: "Lettura bolletta interrotta",
  bill_photo_camera_opened: "Fotocamera bolletta aperta",
  bill_photo_gallery_opened: "Galleria foto bolletta aperta",
  bill_photo_selected: "Foto bolletta selezionata",
  bill_photo_analysis_started: "Lettura foto avviata",
  bill_photo_analysis_completed: "Foto bolletta letta",
  bill_photo_analysis_failed: "Lettura foto fallita",
  bill_photo_comparison_auto_started: "Confronto automatico da foto",
  pdf_data_confirmed: "Dati bolletta confermati",
  lead_modal_opened: "Verifica codice aperta",
  lead_modal_closed: "Verifica codice chiusa",
  otp_request_started: "Invio codice richiesto",
  otp_sent: "Codice inviato",
  otp_failed: "Invio codice fallito",
  otp_failed_preview_fallback: "Codice non inviato: anteprima Staff",
  otp_verify_missing_code: "Codice mancante",
  otp_verify_started: "Verifica codice avviata",
  otp_verified: "Codice verificato",
  otp_verify_failed: "Verifica codice fallita",
  offer_verified_direct_redirect: "Apertura diretta offerta avviata",
  offer_switcho_redirect: "Offerta scelta → Switcho",
  switcho_landing_opened: "Landing Switcho aperta",
  activation_channel_choice_opened: "Percorso offerta aperto",
  activation_channel_selected: "Percorso offerta selezionato",
  provider_site_redirect: "Sito fornitore non affiliato",
  offer_redirect: "Redirect partner",
  business_switcho_requested: "Business → Switcho",
  assistance_switcho_redirect: "Assistenza → Switcho",
  business_photovoltaic_tool_opened: "Fotovoltaico business aperto",
  article_view: "Articolo visualizzato",
  cookie_consent_choice: "Scelta cookie Iubenda",
  session_engagement: "Tempo di permanenza",
});

function analyticsVerificationChannel(payload = {}) {
  const key = String(payload?.verificationChannel || payload?.verification_channel || "").trim().toLowerCase();
  if (key === "email") return "email";
  if (["sms", "phone", "mobile", "telefono", "cellulare"].includes(key)) return "sms";
  return "";
}

function eventLabelIt(value, payload = {}) {
  const key = String(value || "").trim();
  const channel = analyticsVerificationChannel(payload);
  if (channel === "email") {
    const labels = {
      lead_modal_opened: "Verifica email aperta",
      lead_modal_closed: "Verifica email chiusa",
      otp_request_started: "Invio codice email richiesto",
      otp_sent: "Codice email inviato",
      otp_failed: "Invio codice email fallito",
      otp_failed_preview_fallback: "Codice email non inviato: anteprima Staff",
      otp_verify_missing_code: "Codice email mancante",
      otp_verify_started: "Verifica email avviata",
      otp_verified: "Email verificata",
      otp_verify_failed: "Verifica email fallita",
    };
    if (labels[key]) return labels[key];
  }
  if (channel === "sms") {
    const labels = {
      lead_modal_opened: "Verifica numero aperta",
      lead_modal_closed: "Verifica numero chiusa",
      otp_request_started: "Invio SMS richiesto",
      otp_sent: "SMS inviato",
      otp_failed: "Invio SMS fallito",
      otp_failed_preview_fallback: "SMS non inviato: anteprima Staff",
      otp_verify_missing_code: "Codice SMS mancante",
      otp_verify_started: "Verifica numero avviata",
      otp_verified: "Numero verificato",
      otp_verify_failed: "Verifica numero fallita",
    };
    if (labels[key]) return labels[key];
  }
  return EVENT_LABELS_IT[key] || key;
}

function dataOriginLabelIt(value) {
  const labels = {
    arera_average_profile: "Profilo medio ARERA",
    landing_average_profile: "Profilo medio ARERA",
    manual_input: "Consumi inseriti",
    guided_three_questions: "Consumi stimati con 3 domande",
    pdf_upload: "Bolletta/PDF",
    business_profile: "Profilo aziendale",
  };
  const key = String(value || "").trim();
  return labels[key] || key;
}

function engagementStageLabelIt(value) {
  const labels = { landing: "Landing", calculator: "Calcolatore", offers: "Offerte", otp: "Verifica numero", other: "Altro" };
  const key = String(value || "").trim();
  return labels[key] || key;
}

function mapEventRow(row) {
  const payload = row.payload || {};
  return {
    id: row.id,
    leadId: row.lead_id || "",
    eventType: row.event_type || "",
    eventLabel: eventLabelIt(row.event_type || "", payload),
    createdAt: row.created_at,
    sessionId: payload.sessionId || "",
    page: payload.page || "",
    customerType: payload.customerType || "",
    dataOrigin: payload.dataOrigin || "",
    dataOriginLabel: dataOriginLabelIt(payload.dataOrigin || ""),
    source: payload.source || payload.leadSource || "",
    leadSource: payload.leadSource || "",
    verificationChannel: payload.verificationChannel || payload.verification_channel || "",
    trafficSource: payload.trafficSource || "",
    trafficMedium: payload.trafficMedium || "",
    trafficCampaign: payload.trafficCampaign || "",
    trafficTerm: payload.trafficTerm || "",
    trafficContent: payload.trafficContent || "",
    trafficCampaignId: payload.trafficCampaignId || "",
    trafficAdGroupId: payload.trafficAdGroupId || "",
    trafficCreativeId: payload.trafficCreativeId || "",
    trafficMatchType: payload.trafficMatchType || "",
    trafficDevice: payload.trafficDevice || "",
    trafficNetwork: payload.trafficNetwork || "",
    trafficReferrer: payload.trafficReferrer || "",
    trafficLandingPage: payload.trafficLandingPage || "",
    trafficClickIdType: payload.trafficClickIdType || "",
    trafficClickId: payload.trafficClickId || "",
    articleSlug: payload.articleSlug || "",
    articleTitle: payload.articleTitle || "",
    articleCategory: payload.articleCategory || "",
    articleType: payload.articleType || "",
    articleCanonical: payload.articleCanonical || "",
    consentAction: payload.consentAction || "",
    consentSource: payload.consentSource || "",
    trafficAgent: payload.trafficAgent || "",
    trafficReason: payload.trafficReason || "",
    clientTimestamp: payload.client_timestamp || payload.clientTimestamp || "",
    sessionEventSeq: payload.session_event_seq == null && payload.sessionEventSeq == null
      ? null
      : numberOrNull(payload.session_event_seq ?? payload.sessionEventSeq),
    routingVersion: payload.routingVersion || "",
    route: payload.route || "",
    channel: payload.channel || "",
    tipoPrezzo: payload.tipoPrezzo || "",
    tipoFornitura: payload.tipoFornitura || "",
    regioneGas: payload.regioneGas || "",
    potenzaKw: numberOrNull(payload.potenzaKw),
    luceConsumoKwh: numberOrNull(payload.luceConsumoKwh),
    gasConsumoSmc: numberOrNull(payload.gasConsumoSmc),
    people: numberOrNull(payload.people),
    appliances: numberOrNull(payload.appliances),
    heating: payload.heating || "",
    estimatedKwh: numberOrNull(payload.estimatedKwh),
    estimatedSmc: numberOrNull(payload.estimatedSmc),
    fornitoreAttuale: payload.fornitoreAttuale || "",
    fornitoreLuceAttuale: payload.fornitoreLuceAttuale || "",
    fornitoreGasAttuale: payload.fornitoreGasAttuale || "",
    fornitoreNuovaOfferta: payload.fornitoreNuovaOfferta || "",
    context: payload.context || "",
    field: payload.field || "",
    mode: payload.mode || "",
    hasPendingUrl: typeof payload.hasPendingUrl === "boolean" ? payload.hasPendingUrl : null,
    assisted: typeof payload.assisted === "boolean" ? payload.assisted : null,
    businessCatalogOffersCount: numberOrNull(payload.businessCatalogOffersCount),
    businessCatalogDualOffersCount: numberOrNull(payload.businessCatalogDualOffersCount),
    staffMode: typeof payload.staffMode === "boolean" ? payload.staffMode : null,
    demoMode: typeof payload.demoMode === "boolean" ? payload.demoMode : null,
    toolCode: payload.toolCode || "",
    toolAction: payload.toolAction || "",
    toolOutcome: payload.toolOutcome || "",
    toolContext: payload.toolContext || "",
    toolVersion: payload.toolVersion || "",
    rankingOffersCount: numberOrNull(payload.rankingOffersCount),
    bestPartnerSaving: numberOrNull(payload.bestPartnerSaving),
    engagementStage: payload.engagementStage || "",
    engagementStageLabel: engagementStageLabelIt(payload.engagementStage || ""),
    engagementReason: payload.engagementReason || "",
    engagementActiveSeconds: numberOrNull(payload.engagementActiveSeconds),
    engagementElapsedSeconds: numberOrNull(payload.engagementElapsedSeconds),
    engagementLandingSeconds: numberOrNull(payload.engagementLandingSeconds),
    engagementCalculatorSeconds: numberOrNull(payload.engagementCalculatorSeconds),
    engagementOffersSeconds: numberOrNull(payload.engagementOffersSeconds),
    engagementOtpSeconds: numberOrNull(payload.engagementOtpSeconds),
    engagementFirstActionSeconds: numberOrNull(payload.engagementFirstActionSeconds),
    engagementOffersReachedSeconds: numberOrNull(payload.engagementOffersReachedSeconds),
    telemetry: Boolean(payload.telemetry),
    verified: Boolean(payload.verified),
    bestSaving: numberOrNull(payload.bestSaving),
    pdfDocumentCount: numberOrNull(payload.pdfDocumentCount),
    pdfUploadSource: payload.pdfUploadSource || "",
    pdfUploadOfferId: payload.pdfUploadOfferId || "",
    pdfUploadOfferName: payload.pdfUploadOfferName || "",
    pdfUploadProvider: payload.pdfUploadProvider || "",
    fileCount: numberOrNull(payload.fileCount),
    successCount: numberOrNull(payload.successCount),
    errorCount: numberOrNull(payload.errorCount),
    unrecognizedCount: numberOrNull(payload.unrecognizedCount),
    selectedCount: numberOrNull(payload.selectedCount),
    acceptedCount: numberOrNull(payload.acceptedCount),
    duplicateCount: numberOrNull(payload.duplicateCount),
    fieldCount: numberOrNull(payload.fieldCount),
    protectedCount: numberOrNull(payload.protectedCount),
    ocrReviewCount: numberOrNull(payload.ocrReviewCount),
    skippedCount: numberOrNull(payload.skippedCount),
    protectedSkippedCount: numberOrNull(payload.protectedSkippedCount),
    missingFieldCount: numberOrNull(payload.missingFieldCount),
    reviewFieldCount: numberOrNull(payload.reviewFieldCount),
    activeSlot: payload.activeSlot || "",
    retainedCurrentDocuments: numberOrNull(payload.retainedCurrentDocuments),
    retainedOfferDocuments: numberOrNull(payload.retainedOfferDocuments),
    pathChoice: payload.pathChoice || "",
    trigger: payload.trigger || "",
    analysisStatus: payload.analysisStatus || "",
    diagnosticCode: payload.diagnosticCode || "",
    analysisStage: payload.analysisStage || "",
    ingressMode: payload.ingressMode || "",
    diagnosticCodes: Array.isArray(payload.diagnosticCodes) ? payload.diagnosticCodes : [],
    analysisStages: Array.isArray(payload.analysisStages) ? payload.analysisStages : [],
    ingressModes: Array.isArray(payload.ingressModes) ? payload.ingressModes : [],
    documentKinds: Array.isArray(payload.documentKinds) ? payload.documentKinds : [],
    commodities: Array.isArray(payload.commodities) ? payload.commodities : [],
    missingFields: Array.isArray(payload.missingFields) ? payload.missingFields : [],
    pdfAnalysisIds: Array.isArray(payload.pdfAnalysisIds) ? payload.pdfAnalysisIds : [],
    pdfArchiveStored: typeof payload.pdfArchiveStored === "boolean" ? payload.pdfArchiveStored : null,
    pdfContractVersion: payload.pdfContractVersion || "",
    pdfParserMode: payload.pdfParserMode || "",
    pdfParserVersion: payload.pdfParserVersion || "",
    pdfReaderConfidence: payload.pdfReaderConfidence || "",
    pdfPageCount: numberOrNull(payload.pdfPageCount),
    inputSource: payload.inputSource || "",
    photoReadable: typeof payload.photoReadable === "boolean" ? payload.photoReadable : null,
    comparisonAutoStarted: typeof payload.comparisonAutoStarted === "boolean" ? payload.comparisonAutoStarted : null,
    pdfFieldDiagnostics: Array.isArray(payload.pdfFieldDiagnostics) ? payload.pdfFieldDiagnostics : [],
    mixedDocuments: Boolean(payload.mixedDocuments),
    mergeBlocked: Boolean(payload.mergeBlocked),
    gasDecision: payload.gasDecision || "",
    electricityDecision: payload.electricityDecision || "",
    hasNewOffer: typeof payload.hasNewOffer === "boolean" ? payload.hasNewOffer : null,
    visibleOffersCount: numberOrNull(payload.visibleOffersCount),
    activePartnerOffersCount: numberOrNull(payload.activePartnerOffersCount),
    consultantOffersCount: numberOrNull(payload.consultantOffersCount),
    offerId: payload.offerId || "",
    offerName: payload.offerName || "",
    provider: payload.provider || "",
    destinationType: payload.destinationType || "",
    destinationStatus: payload.destinationStatus || "",
    destination: payload.destination || "",
    item: payload.item || "",
    section: payload.section || "",
    placement: payload.placement || "",
    service: payload.service || "",
    actionKind: payload.actionKind || "",
    referrer: payload.referrer || "",
    displayGroup: payload.displayGroup || "",
    economyRank: numberOrNull(payload.economyRank),
    displayRank: numberOrNull(payload.displayRank),
    annualCost: numberOrNull(payload.annualCost),
    annualDelta: numberOrNull(payload.annualDelta),
    network: payload.network || "",
    model: payload.model || "",
    redirect: Boolean(payload.redirect),
    reason: payload.reason || "",
    usageMode: payload.usageMode || "",
    usageIdentityVersion: payload.usageIdentityVersion || "",
    usageVisitorHash: payload.usageVisitorHash || "",
    usageIpHash: payload.usageIpHash || "",
    usageAnalysisHash: payload.usageAnalysisHash || "",
    payload,
  };
}

function increment(map, key) {
  const normalized = String(key || "").trim() || "unknown";
  map[normalized] = (map[normalized] || 0) + 1;
}

function topEntries(map, limit = 8) {
  return Object.entries(map)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);
}

function summaryFromEvents(events) {
  const byEventType = {};
  const byCustomerType = {};
  const byDataOrigin = {};
  const byProvider = {};
  const byOffer = {};
  const sessions = new Set();
  const leads = new Set();

  const funnel = {
    pdfStarted: 0,
    pdfCompleted: 0,
    comparisons: 0,
    offersRendered: 0,
    leadModalOpened: 0,
    otpSent: 0,
    otpVerified: 0,
    offersUnlocked: 0,
    offerConsentOpened: 0,
    partnerConsentConfirmed: 0,
    redirects: 0,
    consultantRequests: 0,
    failedRequests: 0,
  };

  events.forEach((event) => {
    increment(byEventType, event.eventType);
    if (event.customerType) increment(byCustomerType, event.customerType);
    if (event.dataOrigin) increment(byDataOrigin, event.dataOrigin);
    if (event.provider) increment(byProvider, event.provider);
    if (event.offerName) increment(byOffer, `${event.provider || "Fornitore"} - ${event.offerName}`);
    if (event.sessionId) sessions.add(event.sessionId);
    if (event.leadId) leads.add(event.leadId);

    if (event.eventType === "pdf_analysis_started") funnel.pdfStarted += 1;
    if (event.eventType === "pdf_analysis_completed") funnel.pdfCompleted += 1;
    if (event.eventType === "comparison_completed") funnel.comparisons += 1;
    if (event.eventType === "offers_rendered") funnel.offersRendered += 1;
    if (event.eventType === "lead_modal_opened") funnel.leadModalOpened += 1;
    if (event.eventType === "otp_sent") funnel.otpSent += 1;
    if (event.eventType === "otp_verified") funnel.otpVerified += 1;
    if (event.eventType === "offers_unlocked") funnel.offersUnlocked += 1;
    if (event.eventType === "offer_consent_opened") funnel.offerConsentOpened += 1;
    if (event.eventType === "offer_partner_consent_confirmed") funnel.partnerConsentConfirmed += 1;
    if (event.eventType === "offer_redirect") funnel.redirects += 1;
    if (event.eventType === "offer_request_recorded") funnel.consultantRequests += 1;
    if (event.eventType === "offer_request_failed") funnel.failedRequests += 1;
  });

  return {
    recentEvents: events.length,
    uniqueSessions: sessions.size,
    linkedLeads: leads.size,
    byEventType,
    byCustomerType,
    byDataOrigin,
    topProviders: topEntries(byProvider),
    topOffers: topEntries(byOffer),
    funnel,
  };
}

export async function listCustomerLeads(options = {}) {
  if (!configured()) return { ok: true, configured: false, status: "not_configured", leads: [], summary: summaryFromRows([]) };
  const limit = limitValue(options.limit, 50);
  const query = [
    "select=id,created_at,updated_at,status,customer_type,name,email,phone,source,privacy_version,consent_service,consent_marketing,consent_partners,consent_profiling,best_saving,selected_offer,calculation,record" + (options.scope ? ",callback_kind,callback_workflow" : ""),
    ...(options.scope === "callbacks" ? ["callback_kind=not.is.null", "status=eq.verified"] : options.scope === "leads" ? ["or=(callback_kind.is.null,callback_converted.eq.true)"] : []),
    options.scope === "leads" ? "order=updated_at.desc,created_at.desc,id.desc" : "order=created_at.desc,id.desc",
    `limit=${options.scope === "callbacks" ? limit + 1 : limit}`,
    ...(options.scope === "callbacks" ? [`offset=${Math.min(1000000, Math.max(0, Math.floor(Number(options.offset) || 0)))}`] : []),
  ].join("&");

  try {
    const response = await fetch(tableUrl(LEADS_TABLE, `?${query}`), {
      method: "GET",
      headers: headers("return=representation"),
    });
    if (!response.ok) {
      return { ok: false, configured: true, status: `error_${response.status}`, leads: [], summary: summaryFromRows([]) };
    }
    const rawRows = await response.json();
    const hasMore = options.scope === "callbacks" && Array.isArray(rawRows) && rawRows.length > limit;
    const leads = Array.isArray(rawRows) ? rawRows.slice(0, limit).map(mapLeadRow) : [];
    return {
      ok: true,
      configured: true,
      status: "ready",
      limit,
      hasMore,
      leads,
      summary: summaryFromRows(leads),
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: "error",
      error: error.message || "customer_db_list_error",
      leads: [],
      summary: summaryFromRows([]),
    };
  }
}

export async function listCustomerAnalytics(options = {}) {
  if (!configured()) {
    return {
      ok: true,
      configured: false,
      status: "not_configured",
      events: [],
      summary: summaryFromEvents([]),
    };
  }
  const sessionId = String(options.sessionId || "").trim().slice(0, 160);
  const eventType = String(options.eventType || "").trim().slice(0, 80);
  const limit = limitValue(options.limit, 100, sessionId ? 5000 : eventType ? 10000 : 2000);
  const query = new URLSearchParams({
    select: "id,lead_id,event_type,created_at,payload",
    order: sessionId || options.paginate === true ? "created_at.desc,id.desc" : "created_at.desc",
    limit: String(limit),
  });
  if (sessionId) query.set("payload->>sessionId", `eq.${sessionId}`);
  if (eventType) query.set("event_type", `eq.${eventType}`);
  const from = String(options.from || "").trim();
  const to = String(options.to || "").trim();
  if (from) query.append("created_at", `gte.${from}`);
  if (to) query.append("created_at", `lt.${to}`);

  try {
    const readPage = async (params) => {
      const response = await fetch(tableUrl(EVENTS_TABLE, `?${params.toString()}`), {
        method: "GET", headers: headers("return=representation"),
      });
      if (!response.ok) throw new Error(`error_${response.status}`);
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error("invalid_analytics_rows");
      return rows;
    };
    let rawRows;
    if (sessionId || options.paginate === true) {
      rawRows = [];
      while (rawRows.length < limit) {
        const pageQuery = new URLSearchParams(query);
        const size = Math.min(1000, limit - rawRows.length);
        pageQuery.set("limit", String(size));
        pageQuery.set("offset", String(rawRows.length));
        const page = await readPage(pageQuery);
        rawRows.push(...page);
        if (page.length < size) break;
      }
      if (sessionId && rawRows.length >= limit) {
        const overflowQuery = new URLSearchParams(query);
        overflowQuery.set("limit", "1"); overflowQuery.set("offset", String(limit));
        if ((await readPage(overflowQuery)).length) throw new Error("Sessione oltre il limite di lettura sicura: nessun dettaglio parziale restituito");
      }
    } else {
      // Keep original behavior for other analytics and control modes.
      const response = await fetch(tableUrl(EVENTS_TABLE, `?${query.toString()}`), {method:"GET",headers:headers("return=representation")});
      if (!response.ok) return {ok:false,configured:true,status:`error_${response.status}`,events:[],summary:summaryFromEvents([])};
      rawRows = await response.json();
    }
    const events = Array.isArray(rawRows) ? rawRows.map(mapEventRow) : [];
    return {
      ok: true,
      configured: true,
      status: "ready",
      limit,
      events,
      summary: summaryFromEvents(events),
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: "error",
      error: error.message || "customer_db_analytics_error",
      events: [],
      summary: summaryFromEvents([]),
    };
  }
}

const CALLBACK_STATUSES = new Set(["new", "in_progress", "contacted", "closed", "converted"]);
export async function mutateCallback({ id, action, status, note, provider, offer, contractReference, contractDate, actor, deliveryKey }) {
  if (!configured()) throw new Error("Customer DB non configurato");
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id || "")) throw new Error("ID ricontatto non valido");
  const query = new URLSearchParams({ select: "*", id: `eq.${id}`, callback_kind: "not.is.null", status: "eq.verified", limit: "1" });
  const response = await fetch(tableUrl(LEADS_TABLE, `?${query}`), { headers: headers("return=representation") });
  if (!response.ok) throw new Error("Lettura ricontatto fallita");
  const [row] = await response.json();
  if (!row) throw new Error("Ricontatto verificato non trovato");
  let workflow = row.callback_workflow || {};
  const previousStatus = workflow.status || "new";
  const now = new Date().toISOString();
  const clean = (value, max = 500) => String(value || "").trim().slice(0, max);
  const history = (entry, base = workflow) => [...(Array.isArray(base.history) ? base.history : []), { ...entry, at: new Date().toISOString(), actor: clean(actor, 150) }];
  const save = async next => {
    const revision = workflow.revision;
    const params = new URLSearchParams({ id: `eq.${id}`, callback_kind: "not.is.null", status: "eq.verified", "callback_workflow->>revision": revision == null ? "is.null" : `eq.${revision}` });
    const updated = { ...next, revision: Number(revision || 0) + 1, updatedAt: new Date().toISOString() };
    const result = await fetch(tableUrl(LEADS_TABLE, `?${params}`), { method: "PATCH", headers: headers("return=representation"), body: JSON.stringify({ callback_workflow: updated, ...(next.status === "converted" && workflow.status !== "converted" ? { updated_at: updated.updatedAt } : {}) }) });
    if (!result.ok) throw new Error("Salvataggio ricontatto fallito");
    const rows = await result.json();
    if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Ricontatto aggiornato da un altro operatore: ricarica la pagina");
    workflow = updated;
    return mapLeadRow(rows[0]);
  };
  if (action === "retry") {
    if (row.callback_kind !== "mandate_consulting" || !["user", "consultant"].includes(deliveryKey)) throw new Error("Reinvio non consentito");
    const record = row.record || {};
    const previous = mapLeadRow(row).callback.delivery;
    const target = previous[deliveryKey];
    if (!record.contactRecipient?.email || !record.contactReference || target?.status !== "failed" || workflow.retryLock) throw new Error("Invio non reinviabile automaticamente: verifica lo storico");
    if (!Number.isFinite(Date.parse(target.failedAt)) || Date.now() - Date.parse(target.failedAt) < 600000) throw new Error("Attendi 10 minuti dal tentativo fallito per evitare sovrapposizioni con la verifica cliente");
    await save({ ...workflow, retryLock: { key: deliveryKey, at: now }, history: history({ action: "retry_started", key: deliveryKey }) });
    // Se il processo viene interrotto, il lock resta visibile: non si duplica un invio di esito incerto.
    const result = await sendCallbackEmails(record, { only: deliveryKey, previous });
    return save({ ...workflow, retryLock: null, retryDelivery: result.contactDelivery, history: history({ action: "retry_finished", key: deliveryKey, status: result.contactDelivery[deliveryKey]?.status }) });
  }
  if (workflow.retryLock) throw new Error("Invio in corso o da verificare");
  if (previousStatus === "converted") throw new Error("Ricontatto già convertito: attivazione esistente");
  if (action === "convert") {
    if (previousStatus === "closed") throw new Error("Riapri il ricontatto prima di convertirlo");
    const contract = { provider: clean(provider, 160), name: clean(offer, 220), reference: clean(contractReference, 120), date: clean(contractDate, 10), destinationStatus: "contract_concluded", destinationType: "callback_conversion" };
    if (!contract.provider || !contract.name || !contract.reference || !/^\d{4}-\d{2}-\d{2}$/.test(contract.date) || !Number.isFinite(Date.parse(contract.date)) || new Date(contract.date).toISOString().slice(0,10) !== contract.date || contract.date > now.slice(0,10)) throw new Error("Fornitore, offerta, riferimento e data contratto validi obbligatori");
    return save({ ...workflow, status: "converted", contract, convertedAt: now, history: history({ action: "converted", contract, note: clean(note) }) });
  }
  if (action !== "update" || !CALLBACK_STATUSES.has(status) || status === "converted" || (status === "closed" && !clean(note))) throw new Error("Stato o motivazione non validi");
  return save({ ...workflow, status, history: history({ action: "status", from: previousStatus, to: status, note: clean(note) }) });
}
