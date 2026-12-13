import crypto from "node:crypto";
import { CALLBACK_REFERENCE_PATTERN } from "./callbackDelivery.js";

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
const USAGE_EXCLUSIONS_TABLE = process.env.CUSTOMER_DB_USAGE_EXCLUSIONS_TABLE || "usage_count_exclusions";
const DEFAULT_PHOTOVOLTAIC_RETENTION_DAYS = 120;
const RETENTION_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastPhotovoltaicRetentionCleanupAt = 0;

function photovoltaicRetentionDays() {
  const requested = Number(process.env.CUSTOMER_DB_PHOTOVOLTAIC_RETENTION_DAYS || DEFAULT_PHOTOVOLTAIC_RETENTION_DAYS);
  if (!Number.isFinite(requested)) return DEFAULT_PHOTOVOLTAIC_RETENTION_DAYS;
  return Math.max(1, Math.min(3650, Math.floor(requested)));
}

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
  const secret = process.env.CUSTOMER_DB_HASH_SECRET || "";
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
  if (!response.ok) {
    const error = new Error(`Customer DB lead error ${response.status}`);
    if (response.status === 409) {
      const details = await response.json().catch(() => ({}));
      error.callbackReferenceCollision = details?.code === "23505" && String(details?.message || "").includes("lead_records_callback_reference_short_uidx");
    }
    throw error;
  }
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
        notification: ["mandate_consulting", "assistance_callback"].includes(lead.calculation?.requestType)
          ? (lead.notification ? { emailSent: Boolean(lead.notification.emailSent), webhookSent: Boolean(lead.notification.webhookSent), sentAt: lead.notification.sentAt || null, event: lead.notification.event || null } : null)
          : lead.notification || null,
        customerType: lead.calculation?.customerType || "privato",
        ...payload,
      },
    })]),
  });
  if (!response.ok) throw new Error(`Customer DB event error ${response.status}`);
  return true;
}

async function insertAnalyticsEvent(event = {}, { signal } = {}) {
  const eventType = String(event.eventType || "").trim().slice(0, 80);
  if (!eventType) throw new Error("Customer DB event type missing");

  const leadId = String(event.leadId || "").trim().slice(0, 80) || null;
  const response = await fetch(tableUrl(EVENTS_TABLE), {
    method: "POST",
    ...(signal ? { signal } : {}),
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

async function deletePhotovoltaicLeadsCreatedBefore(cutoffIso) {
  const query = new URLSearchParams({
    created_at: `lt.${cutoffIso}`,
    "calculation->>requestType": "eq.photovoltaic_consulting",
  });
  const response = await fetch(tableUrl(LEADS_TABLE, `?${query.toString()}`), {
    method: "DELETE",
    headers: headers("return=minimal"),
  });
  if (!response.ok) throw new Error(`Customer DB photovoltaic retention error ${response.status}`);
}

async function maybePrunePhotovoltaicLeads(lead) {
  if (!configured()) return { ok: true, skipped: true, reason: "not_configured" };
  if (lead?.calculation?.requestType !== "photovoltaic_consulting") {
    return { ok: true, skipped: true, reason: "not_photovoltaic" };
  }
  const now = Date.now();
  if (now - lastPhotovoltaicRetentionCleanupAt < RETENTION_CLEANUP_INTERVAL_MS) {
    return { ok: true, skipped: true, reason: "recently_checked" };
  }
  lastPhotovoltaicRetentionCleanupAt = now;
  const retentionDays = photovoltaicRetentionDays();
  const cutoffIso = new Date(now - retentionDays * 86_400_000).toISOString();
  try {
    await deletePhotovoltaicLeadsCreatedBefore(cutoffIso);
    return { ok: true, skipped: false, retentionDays, cutoffIso };
  } catch (error) {
    console.warn("customer_db_photovoltaic_retention_cleanup_failed", String(error?.message || "retention_cleanup_error").slice(0, 240));
    return { ok: false, skipped: false, retentionDays, cutoffIso, error: error?.message || "retention_cleanup_error" };
  }
}

// This is an identifier, not an authentication secret. The database index is the
// authority for uniqueness, including concurrent requests for different leads.
export async function reserveCallbackReference(lead) {
  if (!configured() || !lead?.id) throw new Error("Customer DB non disponibile");
  const query = new URLSearchParams({ select: "record", id: `eq.${lead.id}`, limit: "1" });
  const response = await fetch(tableUrl(LEADS_TABLE, `?${query}`), { headers: headers() });
  if (!response.ok) throw new Error(`Customer DB callback read error ${response.status}`);
  const rows = await response.json();
  const saved = Array.isArray(rows) ? rows[0]?.record : null;
  if (saved?.contactReference) {
    if (!CALLBACK_REFERENCE_PATTERN.test(saved.contactReference)) throw new Error("Riferimento registrato non valido");
    // Recover a committed reservation if the subsequent Redis write failed.
    if (lead.contactReference && lead.contactReference !== saved.contactReference) throw new Error("Riferimento ricontatto incoerente");
    lead.contactReference = saved.contactReference;
    lead.contactRecipient = saved.contactRecipient || lead.contactRecipient;
    if (saved.notification?.contactDelivery) {
      const stored = saved.notification.contactDelivery;
      const current = lead.notification?.contactDelivery || {};
      const contactDelivery = { ...stored, ...current };
      for (const key of ["user", "consultant", "offertalogica"]) {
        // Never downgrade an already accepted email to pending/failed on retry.
        if (stored[key]?.status === "accepted" || !current[key] || current[key].status === "pending") {
          if (stored[key]) contactDelivery[key] = stored[key];
        }
      }
      lead.notification = { ...saved.notification, ...lead.notification, contactDelivery };
    }
  }
  if (lead.contactReference) {
    if (!CALLBACK_REFERENCE_PATTERN.test(lead.contactReference)) throw new Error("Riferimento ricontatto non valido");
    await upsertLeadRow(lead);
    return;
  }
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 12; attempt++) {
    lead.contactReference = "OL-" + Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
    try { await upsertLeadRow(lead); return; }
    catch (error) {
      if (!error.callbackReferenceCollision) throw error;
      delete lead.contactReference;
    }
  }
  throw new Error("Impossibile riservare un riferimento univoco");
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
    await maybePrunePhotovoltaicLeads(lead);
    return { ok: true, skipped: false };
  } catch (error) {
    return { ok: false, skipped: false, error: error.message || "customer_db_error" };
  }
}

function usageHash(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(normalized) ? normalized : "";
}

async function readActiveUsageExclusion(subjectType, subjectHash) {
  const hash = usageHash(subjectHash);
  if (!hash) return null;
  const query = new URLSearchParams({
    select: "id,subject_type,subject_hash,label",
    subject_type: `eq.${subjectType}`,
    subject_hash: `eq.${hash}`,
    active: "eq.true",
    limit: "1",
  });
  const response = await fetch(tableUrl(USAGE_EXCLUSIONS_TABLE, `?${query.toString()}`), {
    method: "GET",
    headers: headers("return=representation"),
  });
  if (!response.ok) throw new Error(`Customer DB usage exclusion error ${response.status}`);
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

export async function findUsageCountExclusion({ visitorHash = "", ipHash = "" } = {}) {
  if (!configured()) return { ok: true, configured: false, excluded: false };
  try {
    const visitor = await readActiveUsageExclusion("visitor_hash", visitorHash);
    if (visitor) {
      return { ok: true, configured: true, excluded: true, type: "visitor_hash", id: visitor.id || "" };
    }
    const ip = await readActiveUsageExclusion("ip_hash", ipHash);
    if (ip) {
      return { ok: true, configured: true, excluded: true, type: "ip_hash", id: ip.id || "" };
    }
    return { ok: true, configured: true, excluded: false };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      excluded: false,
      error: error?.message || "usage_exclusion_check_error",
    };
  }
}

export async function persistAnalyticsEvent(event = {}, options = {}) {
  if (!configured()) return { ok: true, skipped: true, reason: "not_configured" };
  try {
    await insertAnalyticsEvent(event, options);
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
      photovoltaicRetentionDays: photovoltaicRetentionDays(),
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

function limitValue(value, fallback = 50) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(200, Math.floor(parsed)));
}

function mapLeadRow(row) {
  const record = row.record || {};
  const calculation = row.calculation || record.calculation || {};
  const selectedOffer = row.selected_offer || record.selectedOffer || null;
  const monetization = record.monetization || {};
  const current = calculation.currentSupply || calculation.current || calculation.attuale || {};
  const comparisonProfile = calculation.comparisonProfile || {};
  const pdfDocuments = Array.isArray(calculation.pdfDocuments) ? calculation.pdfDocuments : [];
  const pdfData = calculation.pdfData && typeof calculation.pdfData === "object" ? calculation.pdfData : {};
  const luce = current.luce || calculation.luce || {};
  const gas = current.gas || calculation.gas || {};

  return {
    id: row.id,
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

export async function deleteCustomerLeads(options = {}) {
  if (!configured()) return { ok: false, configured: false, status: "not_configured", deletedCount: 0 };
  const id = String(options.id || "").trim().slice(0, 100);
  const resetAll = options.all === true;
  if (!id && !resetAll) return { ok: false, configured: true, status: "invalid_request", deletedCount: 0 };

  try {
    const leadIds = await leadIdsForDeletion(id);
    if (id) {
      await deleteRows(EVENTS_TABLE, `lead_id=eq.${encodeURIComponent(id)}`);
      await deleteRows(LEADS_TABLE, `id=eq.${encodeURIComponent(id)}`);
    } else {
      await deleteRows(EVENTS_TABLE, "lead_id=not.is.null");
      await deleteRows(LEADS_TABLE, "id=not.is.null");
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

const EVENT_LABELS_IT = Object.freeze({
  landing_view: "Landing visualizzata",
  calculator_view: "Calcolatore aperto",
  landing_self_service_click: "Confronto in autonomia",
  landing_assisted_click: "Percorso guidato con Switcho",
  landing_free_app_click: "App gratuita selezionata",
  landing_premium_app_click: "App Premium selezionata",
  navigation_menu_opened: "Menu navigazione aperto",
  navigation_link_clicked: "Link navigazione selezionato",
  home_discovery_viewed: "Area Scopri visualizzata",
  home_discovery_opened: "Sezione Scopri aperta",
  home_discovery_clicked: "Link Scopri selezionato",
  site_page_view: "Pagina del percorso aperta",
  site_action_clicked: "Azione del percorso selezionata",
  customer_segment_selected: "Tipo cliente selezionato",
  comparison_started: "Confronto avviato",
  comparison_completed: "Confronto completato",
  comparison_incomplete_data: "Confronto: dati incompleti",
  comparison_missing_current_price: "Confronto: dati tariffa mancanti",
  offers_rendered: "Offerte generate",
  offers_reached: "Classifica raggiunta (viewport)",
  offers_viewed: "Offerta visibile (viewport)",
  offers_bill_prompt_shown: "Popup automatico visualizzato",
  offers_bill_prompt_accepted: "Popup automatico accettato",
  offers_bill_prompt_closed: "Popup automatico chiuso",
  pdf_analysis_started: "Lettura bolletta avviata",
  pdf_analysis_completed: "Bolletta letta",
  pdf_data_confirmed: "Dati bolletta confermati",
  pdf_reset: "Bolletta rimossa",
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
  offer_click_locked: "Offerta selezionata",
  offer_consent_opened: "Consenso offerta aperto",
  offer_partner_consent_confirmed: "Consenso partner confermato",
  offer_request_started: "Richiesta offerta avviata",
  offer_request_recorded: "Richiesta offerta registrata",
  offer_request_failed: "Richiesta offerta fallita",
  offer_verified_direct_redirect: "Apertura diretta offerta avviata",
  offer_redirect: "Redirect partner",
  partner_funnel_opened: "Clickout partner",
  offer_switcho_redirect: "Offerta scelta → Switcho",
  switcho_landing_opened: "Landing Switcho aperta",
  business_switcho_requested: "Business → Switcho",
  assistance_switcho_redirect: "Assistenza → Switcho",
  assistance_prompt_shown: "Aiuto proposto",
  assistance_prompt_closed: "Aiuto chiuso",
  business_photovoltaic_tool_opened: "Fotovoltaico business aperto",
  session_engagement: "Tempo di permanenza",
});

function analyticsVerificationChannel(payload = {}) {
  const key = String(payload?.verificationChannel || payload?.verification_channel || "").trim().toLowerCase();
  if (key === "email") return "email";
  if (["sms", "phone", "mobile", "telefono", "cellulare"].includes(key)) return "sms";
  return "";
}

function eventLabelIt(eventType, payload = {}) {
  const key = String(eventType || "").trim();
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

function engagementStageLabelIt(stage) {
  const labels = {
    landing: "Landing",
    calculator: "Calcolatore",
    offers: "Offerte",
    otp: "Verifica numero",
    other: "Altro",
  };
  return labels[String(stage || "").trim()] || String(stage || "").trim();
}

function dataOriginLabelIt(origin) {
  const labels = {
    arera_average_profile: "Profilo medio ARERA",
    landing_average_profile: "Profilo medio ARERA",
    manual_input: "Consumi inseriti",
    pdf_upload: "Bolletta/PDF",
    business_profile: "Profilo aziendale",
  };
  const key = String(origin || "").trim();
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
    channel: payload.channel || "",
    verified: Boolean(payload.verified),
    bestSaving: numberOrNull(payload.bestSaving),
    pdfDocumentCount: numberOrNull(payload.pdfDocumentCount),
    fileCount: numberOrNull(payload.fileCount),
    successCount: numberOrNull(payload.successCount),
    errorCount: numberOrNull(payload.errorCount),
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
    routingVersion: payload.routingVersion || "",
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
    reason: payload.reason || "",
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
    switchoLandings: 0,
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
    if (["offer_redirect", "partner_funnel_opened", "offer_switcho_redirect"].includes(event.eventType)) funnel.redirects += 1;
    if (event.eventType === "switcho_landing_opened") funnel.switchoLandings += 1;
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
    "select=id,created_at,updated_at,status,customer_type,name,email,phone,source,privacy_version,consent_service,consent_marketing,consent_partners,consent_profiling,best_saving,selected_offer,calculation,record",
    "order=created_at.desc",
    `limit=${limit}`,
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
    const leads = Array.isArray(rawRows) ? rawRows.map(mapLeadRow) : [];
    return {
      ok: true,
      configured: true,
      status: "ready",
      limit,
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
  const limit = limitValue(options.limit, 100);
  const query = [
    "select=id,lead_id,event_type,created_at,payload",
    "order=created_at.desc",
    `limit=${limit}`,
  ].join("&");

  try {
    const response = await fetch(tableUrl(EVENTS_TABLE, `?${query}`), {
      method: "GET",
      headers: headers("return=representation"),
    });
    if (!response.ok) {
      return { ok: false, configured: true, status: `error_${response.status}`, events: [], summary: summaryFromEvents([]) };
    }
    const rawRows = await response.json();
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
