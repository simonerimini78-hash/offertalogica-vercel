(() => {
  "use strict";

  const SUPABASE_URL = "https://kzxdamhfmzaxonpkytcf.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_poz1xBKiXceLCFV3u_tPIg_5_-ycHcl";
  const STORAGE_KEY = "offertalogica-premium-staff-auth";
  const ALLOWED_ROLES = new Set(["reviewer", "technician", "admin", "owner"]);
  const VALID_TABS = new Set(["overview", "cases", "protection", "leads", "callbacks", "checks", "customers", "analytics", "usage", "collaborators", "pdf", "costs"]);
  const PREMIUM_APP_URL = "https://premium.offertalogica.it/app.html";
  const PREMIUM_STAFF_BILLING_URL = `${SUPABASE_URL}/functions/v1/premium-staff-billing`;
  const PREMIUM_STAFF_INVITE_URL = `${SUPABASE_URL}/functions/v1/premium-staff-invite`;
  const HUMAN_COST_EUR_PER_HOUR = 30;
  const VERIFIED_COST_PRICING_VERSIONS = new Set(["premium-eur-v0.36.42", "premium-ecb-eur-v0.36.43"]);
  const COST_METRICS_PAGE_SIZE = 1000;
  const ANALYTICS_MONTH_STORAGE_KEY = "offertalogica-staff-analytics-month";
  const ANALYTICS_CALENDAR_MONTH_KEY = "offertalogica-staff-analytics-calendar-month";

  let client = null;
  let currentSession = null;
  let currentStaff = null;
  let activeTab = "overview";
  let busy = false;
  let authSubscription = null;
  let staffVerificationRequest = null;
  let staffContextKey = "";
  let mfaRedirectInProgress = false;
  let complimentaryCustomer = null;
  let includeRemovedCollaborators = false;
  let collaboratorsLoaded = false;
  let auditLoaded = false;
  let analyticsLoadSequence = 0;
  let analyticsSummarySequence = 0;
  let overviewAnalyticsState = "idle";
  let analyticsSessionRows = [];
  let analyticsSessionSequence = 0;
  let selectedSupplierKey = "";
  let supplierPickerActiveIndex = -1;
  let selectedRegistrySupplierId = "";
  let supplierRegistryActiveIndex = -1;
  let supplierRegistryVisibleCount = 120;
  const SUPPLIER_REGISTRY_PAGE_SIZE = 120;

  const cache = {
    leads: [],
    callbacks: [],
    leadSummary: {},
    protection: [],
    protectionTimeline: [],
    protectionSuppliers: [],
    supplierNumbers: [],
    analytics: [],
    analyticsSummary: {},
    overviewAnalyticsSummary: {},
    analyticsAggregationMode: "",
    journeyWindow: null,
    journeys: [],
    journeyPage: null,
    pdfPage: null,
    funnelSnapshot: "",
    funnelContext: "",
    funnelLoading: false,
    funnelTimings: {},
    diagnosticsLoaded: false,
    archiveLoaded: false,
    journeySummary: {},
    switcho: { rows: [], summary: {} },
    offerRoutes: { summary: {} },
    photoJourneySummary: {},
    landingPath: null,
    usage: { mode: "shadow", summary: {}, rows: [], exclusions: [] },
    customers: [],
    checks: [],
    communications: [],
    cases: [],
    runs: [],
    costEvents: [],
    costSummary: {},
    systemConfig: null,
    collaborators: [],
    audit: [],
  };


  const USAGE_PAGE_SIZE = 25;
  const usageUi = {
    view: "watch",
    periodDays: 7,
    tool: "all",
    sort: "density",
    page: 1,
  };

  const byId = id => document.getElementById(id);

  function analyticsCurrentMonthKey() {
    const parts = new Intl.DateTimeFormat("en", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit" }).formatToParts(new Date());
    const year = parts.find(part => part.type === "year")?.value || "";
    const month = parts.find(part => part.type === "month")?.value || "";
    return /^\d{4}$/.test(year) && /^\d{2}$/.test(month) ? `${year}-${month}` : new Date().toISOString().slice(0, 7);
  }

  function normalizeAnalyticsMonth(value) {
    const normalized = String(value || "").trim();
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(normalized) ? normalized : "";
  }

  function analyticsStoredMonth() {
    const current = analyticsCurrentMonthKey();
    try {
      const calendarMonth = normalizeAnalyticsMonth(localStorage.getItem(ANALYTICS_CALENDAR_MONTH_KEY));
      const stored = normalizeAnalyticsMonth(localStorage.getItem(ANALYTICS_MONTH_STORAGE_KEY));
      if (calendarMonth === current && stored && stored <= current) return stored;
      localStorage.setItem(ANALYTICS_MONTH_STORAGE_KEY, current);
      localStorage.setItem(ANALYTICS_CALENDAR_MONTH_KEY, current);
    } catch {}
    return current;
  }

  function analyticsSelectedMonth() {
    const input=byId("analyticsMonth");
    if (input) input.max=analyticsCurrentMonthKey();
    return normalizeAnalyticsMonth(input?.value) || analyticsStoredMonth();
  }

  function storeAnalyticsMonth(value) {
    const current = analyticsCurrentMonthKey();
    const month = normalizeAnalyticsMonth(value);
    const safe = month && month <= current ? month : current;
    try {
      localStorage.setItem(ANALYTICS_MONTH_STORAGE_KEY, safe);
      localStorage.setItem(ANALYTICS_CALENDAR_MONTH_KEY, current);
    } catch {}
    return safe;
  }

  function analyticsMonthLabel(value) {
    const normalized = normalizeAnalyticsMonth(value);
    if (!normalized) return "mese corrente";
    const [year, month] = normalized.split("-").map(Number);
    return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", month: "long", year: "numeric" }).format(new Date(Date.UTC(year, month - 1, 15, 12)));
  }

  const STAFF_EVENT_LABELS_IT = Object.freeze({
    landing_view: "Landing visualizzata",
    calculator_view: "Calcolatore aperto",
    landing_self_service_click: "Confronto in autonomia",
    landing_assisted_click: "Percorso guidato con Switcho",
    landing_free_app_click: "App gratuita selezionata",
    landing_premium_app_click: "App Premium selezionata",
    home_discovery_viewed: "Area Scopri visualizzata",
    home_discovery_opened: "Sezione Scopri aperta",
    home_discovery_clicked: "Link Scopri selezionato",
    navigation_link_clicked: "Link navigazione selezionato",
    site_page_view: "Pagina del percorso aperta",
    site_action_clicked: "Azione del percorso selezionata",
    customer_segment_selected: "Tipo cliente selezionato",
    business_calculation_incomplete: "Calcolo business incompleto",
    business_calculation_completed: "Calcolo business completato",
    business_lead_modal_requested: "Contatto business richiesto",
    business_photovoltaic_tool_opened: "Fotovoltaico business aperto",
    comparison_incomplete_data: "Confronto: dati incompleti",
    comparison_implausible_data: "Confronto: dati non plausibili",
    navigation_menu_opened: "Menu navigazione aperto",
    switcho_direct_opened: "Switcho aperto direttamente",
    alternative_offer_request_started: "Richiesta alternativa avviata",
    alternative_offer_request_verified: "Richiesta alternativa verificata",
    comparison_started: "Confronto avviato",
    comparison_missing_current_price: "Confronto: tariffa attuale incompleta",
    comparison_completed: "Confronto completato",
    comparison_path_selected: "Percorso confronto scelto",
    manual_known_consumption_selected: "Inserimento dati conosciuti selezionato",
    guided_three_questions_started: "Percorso 3 domande avviato",
    guided_three_questions_completed: "Percorso 3 domande completato",
    offers_rendered: "Offerte generate",
    offers_reached: "Classifica raggiunta (viewport)",
    offers_viewed: "Offerta visibile (viewport)",
    offers_unlocked: "Offerte sbloccate",
    offers_bill_prompt_shown: "Popup automatico visualizzato",
    offers_bill_prompt_accepted: "Popup automatico accettato",
    offers_bill_prompt_closed: "Popup automatico chiuso",
    offers_bill_prompt_dismissed: "Invito bolletta chiuso",
    offers_bill_prompt_clicked: "Invito bolletta selezionato",
    lead_modal_opened: "Verifica codice aperta",
    lead_modal_closed: "Verifica codice chiusa",
    lead_form_invalid: "Dati contatto non validi",
    lead_created_client: "Contatto registrato",
    otp_request_started: "Invio codice richiesto",
    otp_sent: "Codice inviato",
    otp_failed: "Invio codice fallito",
    otp_failed_preview_fallback: "Codice non inviato: anteprima Staff",
    otp_verify_missing_code: "Codice mancante",
    otp_verify_started: "Verifica codice avviata",
    otp_verified: "Codice verificato",
    otp_verify_failed: "Verifica codice fallita",
    activation_channel_choice_opened: "Scelta canale attivazione aperta",
    activation_channel_selected: "Canale attivazione selezionato",
    activation_data_copied: "Dati attivazione copiati",
    activation_assistant_opened: "Assistente attivazione aperto",
    offer_card_clicked: "Card offerta cliccata",
    offer_click_locked: "Offerta selezionata",
    offer_consent_opened: "Consenso offerta aperto",
    offer_partner_consent_missing: "Consenso partner mancante",
    offer_partner_consent_confirmed: "Consenso partner confermato",
    offer_request_missing_link: "Link offerta mancante",
    offer_request_started: "Richiesta offerta avviata",
    offer_verified_direct_redirect: "Apertura diretta offerta avviata",
    offer_request_recorded: "Richiesta offerta registrata",
    offer_request_failed: "Richiesta offerta fallita",
    offer_redirect: "Redirect partner",
    partner_funnel_opened: "Percorso partner aperto",
    assistance_prompt_shown: "Invito assistenza mostrato",
    assistance_prompt_closed: "Invito assistenza chiuso",
    assistance_guide_opened: "OLI: guida aperta",
    oli_action_clicked: "OLI: scelta",
    oli_closed: "OLI: chiusura",
    oli_stage_changed: "OLI: cambio fase",
    oli_resource_clicked: "OLI: guida selezionata",
    oli_navigation_requested: "OLI: navigazione richiesta",
    assistance_callback_started: "Richiamata richiesta",
    assistance_callback_verified: "Richiamata verificata",
    pdf_no_file_selected: "Nessuna bolletta selezionata",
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
    bill_photo_server_diagnostic: "Diagnostica IA foto salvata",
    bill_photo_comparison_auto_started: "Confronto automatico da foto",
    pdf_data_confirmed: "Dati bolletta confermati",
    pdf_autofill_preview_opened: "Anteprima dati bolletta aperta",
    pdf_autofill_preview_confirmed: "Anteprima dati bolletta confermata",
    pdf_reset: "Bolletta rimossa",
    switcho_observed_offer_selected: "Offerta Switcho osservata selezionata",
    switcho_landing_opened: "Landing Switcho aperta",
    offer_switcho_redirect: "Offerta scelta → Switcho",
    provider_site_redirect: "Uscita al sito del fornitore",
    business_switcho_requested: "Business → Switcho",
    assistance_switcho_redirect: "Assistenza → Switcho",
    social_entry_viewed: "Ingresso social visualizzato",
    social_entry_saving_ready: "Stima landing pronta",
    social_entry_saving_fallback: "Stima landing di riserva",
    social_entry_offer_clicked: "Offerta landing selezionata",
    session_engagement: "Tempo di permanenza",
    interactive_tool_event: "Strumento interattivo",
    article_view: "Articolo visualizzato",
    cookie_consent_choice: "Scelta cookie Iubenda",
  });

  const STAFF_DATA_ORIGIN_LABELS_IT = Object.freeze({
    arera_average_profile: "Profilo medio ARERA",
    landing_average_profile: "Profilo medio ARERA",
    manual_input: "Consumi inseriti",
    guided_three_questions: "Consumi stimati con 3 domande",
    pdf_upload: "Bolletta/PDF",
    business_profile: "Profilo aziendale",
  });

  const STAFF_ENGAGEMENT_REASON_LABELS_IT = Object.freeze({
    checkpoint: "Aggiornamento periodico",
    hidden: "Pagina in secondo piano",
    pagehide: "Uscita dalla pagina",
    beforeunload: "Chiusura pagina",
    final: "Chiusura sessione",
  });

  function staffVerificationChannel(event = {}) {
    const payload = event?.payload && typeof event.payload === "object" ? event.payload : {};
    const key = String(
      event?.verificationChannel || event?.verification_channel ||
      payload.verificationChannel || payload.verification_channel || ""
    ).trim().toLowerCase();
    if (key === "email") return "email";
    if (["sms", "phone", "mobile", "telefono", "cellulare"].includes(key)) return "sms";
    return "";
  }

  function staffEventLabel(value, fallback = "") {
    const event = value && typeof value === "object" ? value : null;
    const key = String(event ? event.eventType || "" : value || "").trim();
    const verificationChannel = event ? staffVerificationChannel(event) : "";
    if (verificationChannel === "email") {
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
    if (verificationChannel === "sms") {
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
    return String(STAFF_EVENT_LABELS_IT[key] || event?.eventLabel || fallback || key || "—");
  }

  function staffDataOriginLabel(value, fallback = "") {
    const event = value && typeof value === "object" ? value : null;
    const key = String(event ? event.dataOrigin || "" : value || "").trim();
    return String(event?.dataOriginLabel || STAFF_DATA_ORIGIN_LABELS_IT[key] || fallback || key || "—");
  }

  function staffEngagementStageLabel(event = {}) {
    if (event?.engagementStageLabel) return String(event.engagementStageLabel);
    return ({ landing: "Landing", calculator: "Calcolatore", offers: "Offerte", otp: "Verifica codice", other: "Altro" })[String(event?.engagementStage || "")] || "";
  }

  function staffEngagementReasonLabel(reason = "") {
    const key = String(reason || "").trim().toLowerCase();
    return STAFF_ENGAGEMENT_REASON_LABELS_IT[key] || String(reason || "");
  }

  function formatDurationSeconds(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0) return "";
    const rounded = Math.round(seconds);
    if (rounded < 60) return `${rounded}s`;
    const minutes = Math.floor(rounded / 60);
    const rest = rounded % 60;
    if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins ? `${hours}h ${mins}m` : `${hours}h`;
  }


  function confirmAction({ title = "Conferma operazione", message = "", keyword = "", confirmLabel = "CONFERMA" } = {}) {
    const layer = byId("staffConfirmLayer");
    if (!layer) return Promise.resolve(false);
    const normalizedKeyword = String(keyword || "").trim().toUpperCase();
    const input = byId("staffConfirmKeyword");
    const keywordWrap = byId("staffConfirmKeywordWrap");
    const error = byId("staffConfirmError");
    text(byId("staffConfirmTitle"), title);
    text(byId("staffConfirmMessage"), message);
    text(byId("staffConfirmKeywordLabel"), normalizedKeyword);
    text(byId("staffConfirmAccept"), confirmLabel);
    keywordWrap.hidden = !normalizedKeyword;
    input.value = "";
    error.textContent = "";
    layer.hidden = false;

    return new Promise(resolve => {
      let settled = false;
      const finish = result => {
        if (settled) return;
        settled = true;
        layer.hidden = true;
        document.removeEventListener("keydown", onKeydown);
        resolve(Boolean(result));
      };
      const validate = () => {
        if (normalizedKeyword && input.value.trim().toUpperCase() !== normalizedKeyword) {
          error.textContent = `Scrivi ${normalizedKeyword} per continuare.`;
          input.focus();
          return;
        }
        finish(true);
      };
      const onKeydown = event => {
        if (event.key === "Escape") finish(false);
        if (event.key === "Enter" && (!normalizedKeyword || document.activeElement === input)) validate();
      };
      byId("staffConfirmCancel").onclick = () => finish(false);
      byId("staffConfirmAccept").onclick = validate;
      layer.onclick = event => { if (event.target === layer) finish(false); };
      document.addEventListener("keydown", onKeydown);
      window.setTimeout(() => (normalizedKeyword ? input : byId("staffConfirmAccept"))?.focus(), 0);
    });
  }

  window.OffertaLogicaStaffConfirm = confirmAction;

  function text(element, value) {
    if (!element) return;
    const next = value == null ? "" : String(value);
    if (element.textContent !== next) element.textContent = next;
  }

  function clear(element) {
    if (element) element.replaceChildren();
  }

  function node(tag, options = {}, children = []) {
    const element = document.createElement(tag);
    if (options.className) element.className = options.className;
    if (options.text != null) element.textContent = String(options.text);
    if (options.type) element.type = options.type;
    if (options.value != null) element.value = String(options.value);
    if (options.dataset) Object.entries(options.dataset).forEach(([key, value]) => { element.dataset[key] = String(value); });
    if (options.attrs) Object.entries(options.attrs).forEach(([key, value]) => {
      if (value !== null && value !== undefined && value !== false) element.setAttribute(key, String(value));
    });
    (Array.isArray(children) ? children : [children]).filter(Boolean).forEach(child => element.append(child));
    return element;
  }

  function badge(label, kind = "") {
    return node("span", { className: `badge${kind ? ` ${kind}` : ""}`, text: label });
  }

  function formatDate(value, includeTime = true) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("it-IT", includeTime ? {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
    } : { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
  }

  function formatMoney(value, fallback = "—") {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return fallback;
    return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(amount);
  }

  function formatNumber(value, digits = 0) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "0";
    return new Intl.NumberFormat("it-IT", { maximumFractionDigits: digits }).format(number);
  }

  function roleLabel(role) {
    return {
      owner: "Proprietario",
      admin: "Amministratore",
      technician: "Tecnico",
      reviewer: "Revisore",
    }[String(role || "").trim().toLowerCase()] || "Staff";
  }

  function friendlyError(error) {
    const raw = String(error?.message || error || "").trim();
    const message = raw.toLowerCase();
    if (!message) return "Operazione non riuscita.";
    if (message.includes("invalid login credentials")) return "Email o password non corrette.";
    if (message.includes("email not confirmed")) return "L’indirizzo email non è stato confermato.";
    if (message.includes("account staff non autorizzato") || message.includes("ruolo staff non autorizzato")) return "L’account non è autorizzato a questo modulo.";
    if (message.includes("sessione staff")) return "La sessione staff non è più valida. Accedi nuovamente.";
    if (message.includes("failed to fetch") || message.includes("network")) return "Connessione non disponibile. Controlla la rete e riprova.";
    if (message.includes("premium_staff_account_delete_blocked")) return "Un blocco selezionato appartiene a un account staff attivo e non può essere eliminato da questa funzione.";
    if (message.includes("premium_delete_limit_exceeded")) return "La selezione supera 500 elementi. Riduci il filtro e riprova.";
    if (message.includes("premium_account_deletion_not_requested")) return "L’account non ha una richiesta di cancellazione attiva.";
    if (message.includes("premium_account_storage_not_empty")) return "I PDF dell’account non sono stati rimossi dal bucket. Riprova dopo la cancellazione dei file.";
    if (message.includes("premium_account_delete_confirmation_required")) return "Conferma di cancellazione account non valida.";
    if (message.includes("premium_admin_required")) return "Questa funzione è riservata agli amministratori.";
    if (message.includes("stripe_subscription_not_linked") || message.includes("premium_subscription_missing")) return "Questo cliente non ha un abbonamento Stripe collegato da sincronizzare.";
    if (message.includes("stripe_subscription_mismatch") || message.includes("stripe_customer_mismatch") || message.includes("stripe_user_mismatch")) return "I riferimenti Stripe non corrispondono al cliente. Nessun aggiornamento è stato eseguito.";
    if (message.includes("stripe_read_failed")) return "Stripe non ha restituito lo stato dell’abbonamento. Riprova tra poco.";
    if (message.includes("stripe_secret_key_missing")) return "La chiave Stripe del backend non è configurata.";
    if (message.includes("premium_complimentary_profile_not_active")) return "Il profilo cliente non è attivo.";
    if (message.includes("premium_complimentary_duration_invalid")) return "Durata dell’omaggio non valida.";
    if (message.includes("premium_complimentary_paid_subscription_conflict")) return "Il cliente ha già un abbonamento Stripe attivo o da regolarizzare. L’omaggio non può sostituirlo.";
    if (message.includes("premium_complimentary_active_subscription_not_found")) return "Non risulta un Premium omaggio attivo da revocare.";
    if (message.includes("premium_account_not_found")) return "Account Auth non trovato per questo cliente.";
    if (message.includes("premium_staff_required")) return "Questa verifica è riservata allo staff autorizzato.";
    if (message.includes("premium_owner_required")) return "Questa funzione è riservata al Proprietario.";
    if (message.includes("premium_owner_protected")) return "Il Proprietario è protetto e non può essere modificato.";
    if (message.includes("staff_reporting_source_type_invalid") || message.includes("staff_reporting_source_id_invalid")) return "Riferimento del dato sorgente non valido.";
    if (message.includes("staff_reporting_exclusion_reason_required")) return "Serve una motivazione per escludere il dato dai calcoli.";
    if (message.includes("staff_management_month_invalid")) return "Mese gestionale non valido.";
    if (message.includes("premium_staff_auth_user_not_found")) return "Nessun account Auth trovato con questa email.";
    if (message.includes("premium_staff_email_invalid")) return "Inserisci un indirizzo email valido.";
    if (message.includes("premium_staff_role_invalid")) return "Ruolo collaboratore non valido.";
    if (message.includes("premium_staff_member_not_found")) return "Collaboratore non trovato.";
    if (message.includes("premium_staff_remove_reason_required")) return "Impossibile rimuovere il collaboratore senza una motivazione.";
    if (message.includes("premium_staff_already_removed")) return "Il collaboratore risulta già rimosso.";
    if (message.includes("premium_staff_not_removed")) return "Il collaboratore non risulta rimosso.";
    if (message.includes("premium_staff_purge_confirmation_required")) return "Conferma di eliminazione definitiva non valida.";
    if (message.includes("premium_staff_purge_requires_removed")) return "Prima di eliminarlo definitivamente, il collaboratore deve risultare già rimosso.";
    if (message.includes("premium_staff_history_present")) return "Eliminazione definitiva bloccata: il collaboratore ha attività storica reale. Può restare rimosso, ma il suo storico non può essere cancellato.";
    if (message.includes("premium_staff_update_failed")) return "Aggiornamento collaboratore non riuscito.";
    if (message.includes("premium_staff_auth_user_exists")) return "Esiste già un account Auth con questa email. Usa “Aggiungi esistente”.";
    if (message.includes("premium_staff_invite_redirect_invalid")) return "Origine Staff non valida per il link di invito.";
    if (message.includes("supplier_duplicate_vat")) return "Esiste già un fornitore con questa P.IVA.";
    if (message.includes("supplier_duplicate_domain")) return "Esiste già un fornitore con questo dominio web.";
    if (message.includes("supplier_duplicate_name")) return "Esiste già un fornitore con questo nome.";
    if (message.includes("supplier_not_found_create_supplier_first")) return "Prima crea o seleziona il fornitore nell’anagrafica nazionale.";
    if (message.includes("supplier_not_found")) return "Fornitore non trovato nell’anagrafica nazionale.";
    if (message.includes("invalid_supplier_key")) return "Chiave fornitore non valida. Usa lettere minuscole, numeri e trattini.";
    if (message.includes("supplier_service_required")) return "Indica almeno uno tra luce e gas.";
    if (message.includes("invalid_relationship_type")) return "Tipo di collaborazione OL non valido.";
    if (message.includes("premium_staff_invite_failed")) return "Supabase non ha inviato l’invito. Controlla configurazione email e Redirect URLs.";
    if (message.includes("premium_staff_membership_create_failed")) return "Invito annullato: non è stato possibile creare il ruolo Staff.";
    if (message.includes("supabase_admin_configuration_missing")) return "La funzione inviti Staff non ha le credenziali backend Supabase.";
    if (message.includes("rate limit") || message.includes("too many requests")) return "Troppe email richieste in poco tempo. Attendi qualche minuto e riprova.";
    if (message.includes("row-level security") || message.includes("permission denied")) return "Operazione non autorizzata dalle regole di sicurezza.";
    return raw;
  }

  function setMessage(kind, message) {
    const element = byId("staffPageMessage");
    if (!element) return;
    element.className = `message${kind ? ` ${kind}` : ""}`;
    element.textContent = message || "";
    element.hidden = !message;
  }

  function setAuthMessage(kind, message) {
    const element = byId("staffAuthMessage");
    if (!element) return;
    element.className = `message${kind ? ` ${kind}` : ""}`;
    element.textContent = message || "";
    element.hidden = !message;
  }

  function setBusy(value) {
    busy = Boolean(value);
    document.body.setAttribute("aria-busy", busy ? "true" : "false");
    document.querySelectorAll("button, input, select, textarea").forEach(element => {
      if (element.closest("#staffLoginForm") && !currentStaff) element.disabled = busy;
      else if (element.closest("#staffApp") || element.closest("#staffTopActions")) element.disabled = busy;
    });
  }

  function setHidden(element, hidden) {
    if (element && element.hidden !== Boolean(hidden)) element.hidden = Boolean(hidden);
  }

  function setView(mode) {
    setHidden(byId("staffAuthView"), mode !== "auth");
    setHidden(byId("staffDeniedView"), mode !== "denied");
    setHidden(byId("staffApp"), mode !== "app");
    setHidden(byId("staffTopActions"), mode !== "app");
  }

  async function accessToken() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const token = data?.session?.access_token;
    if (!token) throw new Error("Sessione staff richiesta");
    return token;
  }

  async function staffFetch(path, options = {}) {
    const token = await accessToken();
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(path, { ...options, headers });
    const contentType = response.headers.get("content-type") || "";
    if (options.expectBlob) {
      if (!response.ok) {
        const payload = contentType.includes("application/json") ? await response.json().catch(() => ({})) : {};
        throw new Error(payload.error || `Errore HTTP ${response.status}`);
      }
      return response.blob();
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) throw new Error(payload.error || payload.status || `Errore HTTP ${response.status}`);
    return payload;
  }

  function isAdmin() {
    return ["admin", "owner"].includes(String(currentStaff?.role || "").trim().toLowerCase());
  }

  function isOwner() {
    return String(currentStaff?.role || "").trim().toLowerCase() === "owner";
  }

  function uniqueValues(values = []) {
    return [...new Set((Array.isArray(values) ? values : []).filter(Boolean))];
  }

  function requireTypedConfirmation(message, keyword = "ELIMINA") {
    return confirmAction({ title: "Conferma eliminazione", message, keyword, confirmLabel: "ELIMINA" });
  }

  async function deletePremiumRecords(resource, ids) {
    if (!isAdmin()) throw new Error("Operazione riservata agli amministratori.");
    const cleanIds = uniqueValues(ids);
    if (!cleanIds.length) throw new Error("Nessun elemento da eliminare.");
    const { data, error } = await client.rpc("premium_staff_delete_records", {
      p_resource: resource,
      p_ids: cleanIds,
    });
    if (error) throw error;
    return data || { deleted_count: cleanIds.length };
  }

  async function listManagementSourceData(month) {
    if (!isOwner()) throw new Error("premium_owner_required");
    const normalizedMonth = String(month || "").trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalizedMonth)) throw new Error("staff_management_month_invalid");
    const { data, error } = await client.rpc("premium_owner_management_source_data", { p_month: normalizedMonth });
    if (error) throw error;
    return data || { ok: true, month: normalizedMonth, rows: [] };
  }

  async function setReportingExclusion(sourceType, sourceId, excluded, label = "dato") {
    if (!isOwner() || busy) return false;
    const type = String(sourceType || "").trim();
    const id = String(sourceId || "").trim();
    if (!type || !id) return false;
    const isExclusion = Boolean(excluded);
    const confirmed = await confirmAction(isExclusion ? {
      title: "Escludi dai calcoli e dalle statistiche",
      message: `Escludere “${label || id}” dal Gestionale? Il record resterà nel database e nell’audit, ma non contribuirà più ai KPI ufficiali.`,
      keyword: "ESCLUDI",
      confirmLabel: "ESCLUDI",
    } : {
      title: "Riattiva nei calcoli",
      message: `Riammettere “${label || id}” nei calcoli e nelle statistiche ufficiali?`,
      confirmLabel: "RIATTIVA",
    });
    if (!confirmed) return false;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_set_reporting_exclusion", {
        p_source_type: type,
        p_source_id: id,
        p_excluded: isExclusion,
        p_reason: isExclusion ? "Dato escluso dai calcoli/statistiche dal Proprietario nel Control Center" : "",
      });
      if (error) throw error;
      setMessage("success", isExclusion ? "Dato escluso dai calcoli e dalle statistiche. Il record originale resta conservato." : "Dato riammesso nei calcoli e nelle statistiche.");
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      window.dispatchEvent(new CustomEvent("offertalogica:management-source-changed", { detail: { sourceType: type, sourceId: id, excluded: isExclusion } }));
      return true;
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function reportingExclusionButton(sourceType, sourceId, label = "dato") {
    if (!isOwner() || !sourceId) return null;
    const button = node("button", { className: "button secondary compact", type: "button", text: "Escludi dai calcoli" });
    button.title = "Conserva il record ma lo esclude dai KPI e dalle statistiche ufficiali";
    button.addEventListener("click", () => void setReportingExclusion(sourceType, sourceId, true, label));
    return button;
  }

  window.OffertaLogicaStaffDataControl = Object.freeze({
    list: listManagementSourceData,
    exclude: (sourceType, sourceId, label) => setReportingExclusion(sourceType, sourceId, true, label),
    restore: (sourceType, sourceId, label) => setReportingExclusion(sourceType, sourceId, false, label),
  });

  async function removePremiumStorage(paths = []) {
    const uniquePaths = uniqueValues(paths.map(value => String(value || "").trim()).filter(Boolean));
    if (!uniquePaths.length) return { removed: 0 };
    const { error } = await client.storage.from("premium-bills").remove(uniquePaths);
    if (error) throw error;
    return { removed: uniquePaths.length };
  }

  async function runDestructiveAction(action, successMessage) {
    if (!isAdmin() || busy) return;
    setBusy(true);
    setMessage("info", "Eliminazione in corso…");
    try {
      await action();
      setMessage("success", successMessage);
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  function setTab(name, { updateHash = true, refresh = true } = {}) {
    const requested = VALID_TABS.has(name) ? name : "overview";
    const target = (requested === "collaborators" && !isOwner()) || (["protection", "callbacks"].includes(requested) && !isAdmin()) ? "overview" : requested;
    activeTab = target;
    document.querySelectorAll("[data-staff-tab]").forEach(button => button.classList.toggle("active", button.dataset.staffTab === target));
    document.querySelectorAll("[data-staff-view]").forEach(view => view.classList.toggle("active", view.dataset.staffView === target));
    if (updateHash) history.replaceState(null, "", `#${target}`);
    setMessage("", "");
    if (target === "checks") ensureFrame("checksFrame");
    if (target === "pdf") ensureFrame("pdfFrame");
    if (refresh) refreshTab(target, { silent: true }).catch(error => setMessage("error", friendlyError(error)));
  }

  function ensureFrame(id) {
    const frame = byId(id);
    if (frame && !frame.getAttribute("src")) frame.src = frame.dataset.src;
  }

  function protectionSearchText(item) {
    return [item?.email, item?.phone_e164, item?.user_id].filter(Boolean).join(" ").toLowerCase();
  }

  function filteredProtectionRows() {
    const query = String(byId("protectionSearch")?.value || "").trim().toLowerCase();
    if (!query) return cache.protection;
    return cache.protection.filter(item => protectionSearchText(item).includes(query));
  }

  function renderProtectionMetrics() {
    const rows = Array.isArray(cache.protection) ? cache.protection : [];
    text(byId("protectionMetricActive"), rows.filter(item => item.protection_active === true).length);
    text(byId("protectionMetricPhones"), rows.filter(item => Boolean(item.phone_verified_at)).length);
    text(byId("protectionMetricNewsletter"), rows.filter(item => item.newsletter_enabled === true).length);
    text(byId("protectionMetricContacts"), rows.reduce((sum, item) => sum + Number(item.active_contact_requests || 0), 0));
    text(byId("navProtectionCount"), rows.filter(item => item.protection_active === true).length);
  }

  function renderProtection() {
    renderProtectionMetrics();
    const body = byId("protectionRows");
    clear(body);
    const rows = filteredProtectionRows();
    if (!rows.length) {
      body?.append(node("tr", {}, [node("td", { attrs: { colspan: "7" } }, [node("div", { className: "empty", text: "Nessun account Protezione corrispondente." })])]));
      return;
    }
    rows.forEach(item => {
      const details = node("button", { className: "button secondary compact", type: "button", text: "Timeline" });
      details.addEventListener("click", () => loadProtectionTimeline(item).catch(error => setMessage("error", friendlyError(error))));
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: item.email || "Account" }), node("small", { text: item.user_id || "" })]),
        node("td", {}, [badge(item.protection_active ? "Attiva" : "Non attiva", item.protection_active ? "ok" : "warn"), node("small", { text: item.protection_activated_at ? `Dal ${formatDate(item.protection_activated_at)}` : "Attivazione non completata" })]),
        node("td", {}, [node("strong", { text: item.phone_e164 || "—" }), node("small", { text: item.phone_verified_at ? `Verificato ${formatDate(item.phone_verified_at)}` : "Non verificato" })]),
        node("td", {}, [badge(item.newsletter_enabled ? "Attive" : "Non attive", item.newsletter_enabled ? "ok" : ""), node("small", { text: item.newsletter_updated_at ? formatDate(item.newsletter_updated_at) : "Nessuna scelta registrata" })]),
        node("td", {}, [node("strong", { text: Number(item.active_contact_requests || 0) }), node("small", { text: `${Number(item.total_contact_requests || 0)} richieste OL registrate` })]),
        node("td", {}, [node("strong", { text: formatDate(item.last_activity_at) }), node("small", { text: item.last_contact_request_at ? `Ultimo contatto ${formatDate(item.last_contact_request_at)}` : "Nessuna richiesta OL" })]),
        node("td", {}, [node("div", { className: "row-actions" }, [details])]),
      ]));
    });
  }

  function protectionTimelineDetail(item = {}) {
    const detail = item?.detail && typeof item.detail === "object" ? item.detail : {};
    if (item?.event_type === "phone_verified") return [detail.phone, detail.method].filter(Boolean).join(" · ");
    if (String(item?.event_type || "").startsWith("consent_")) return [detail.action, detail.policy_version].filter(Boolean).join(" · ");
    if (String(item?.event_type || "").startsWith("offer_")) return [detail.partner_name || detail.partner_id, detail.offer_id, detail.action].filter(Boolean).join(" · ");
    if (String(item?.event_type || "").startsWith("contact_request_")) return [detail.service_name, detail.partner_name, detail.status].filter(Boolean).join(" · ");
    if (item?.event_type === "account_created") return detail.email || "";
    return "";
  }

  function renderProtectionTimeline(item) {
    const panel = byId("protectionTimelinePanel");
    const target = byId("protectionTimeline");
    text(byId("protectionTimelineTitle"), `Timeline · ${item?.email || "account"}`);
    clear(target);
    const rows = Array.isArray(cache.protectionTimeline) ? cache.protectionTimeline : [];
    if (!rows.length) {
      target?.append(node("div", { className: "empty", text: "Nessun evento Protezione registrato." }));
    } else {
      rows.forEach(event => target?.append(node("div", { className: "rank-row" }, [
        node("div", {}, [node("strong", { text: event.event_label || event.event_type || "Evento" }), node("small", { text: protectionTimelineDetail(event) })]),
        node("span", { text: formatDate(event.event_at) }),
      ])));
    }
    if (panel) panel.hidden = false;
    panel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function loadProtectionTimeline(item) {
    if (!isAdmin()) return;
    const { data, error } = await client.rpc("staff_protection_timeline", {
      p_user_id: item?.user_id || null,
      p_limit: 200,
    });
    if (error) throw error;
    cache.protectionTimeline = Array.isArray(data) ? data : [];
    renderProtectionTimeline(item);
  }

  async function loadProtection({ silent = false } = {}) {
    const restricted = !isAdmin();
    byId("protectionRestricted").hidden = !restricted;
    byId("protectionContent").hidden = restricted;
    if (restricted) {
      cache.protection = [];
      cache.protectionTimeline = [];
      cache.protectionSuppliers = [];
      cache.supplierNumbers = [];
      renderProtectionMetrics();
      renderSupplierRegistry();
      renderSupplierNumbers();
      return;
    }
    if (!silent) setMessage("info", "Aggiornamento Protezione OL…");
    const limit = Math.max(1, Math.min(500, Number(byId("protectionLimit")?.value || 250)));
    const search = String(byId("protectionSearch")?.value || "").trim();
    const { data, error } = await client.rpc("staff_protection_accounts", {
      p_search: search,
      p_limit: limit,
    });
    if (error) throw error;
    cache.protection = Array.isArray(data) ? data : [];
    cache.protectionTimeline = [];
    if (byId("protectionTimelinePanel")) byId("protectionTimelinePanel").hidden = true;
    renderProtection();
    await Promise.all([
      loadProtectionSuppliers({ silent: true }),
      loadSupplierNumbers({ silent: true }),
    ]);
    if (!silent) setMessage("success", "Protezione OL aggiornata.");
  }


  function supplierRelationshipLabel(value) {
    return ({
      direct_affiliate: "Affiliato diretto",
      commercial_partner: "Partner commerciale",
      network_partner: "Partner di rete",
    })[String(value || "").trim().toLowerCase()] || String(value || "—");
  }

  function normalizeSupplierKey(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  }

  function normalizeWebsiteDomain(value) {
    const raw = String(value || "").trim().toLowerCase();
    if (!raw) return "";
    try {
      const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
      return url.hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      return raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].trim();
    }
  }

  function supplierRegistrySearchText(item) {
    return [
      item?.display_name,
      item?.legal_name,
      item?.supplier_key,
      item?.vat_number,
      item?.website_domain,
      ...(Array.isArray(item?.aliases) ? item.aliases : []),
    ].filter(Boolean).join(" ").toLowerCase();
  }

  function supplierRegistryItems() {
    const search = String(byId("supplierRegistrySearch")?.value || "").trim().toLowerCase();
    return (Array.isArray(cache.protectionSuppliers) ? cache.protectionSuppliers : [])
      .filter(item => !search || supplierRegistrySearchText(item).includes(search))
      .slice()
      .sort((a, b) => String(a?.display_name || a?.supplier_key || "").localeCompare(String(b?.display_name || b?.supplier_key || ""), "it", { sensitivity: "base" }));
  }

  function normalizeSupplierAlpha(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  function jumpSupplierRegistry(prefix, { open = false } = {}) {
    const query = normalizeSupplierAlpha(prefix);
    if (!query) return false;

    const filter = byId("supplierRegistrySearch");
    if (filter && String(filter.value || "").trim()) {
      filter.value = "";
    }

    const items = supplierRegistryItems();
    if (!items.length) return false;

    let index = items.findIndex(item =>
      normalizeSupplierAlpha(item?.display_name || item?.supplier_key).startsWith(query)
    );

    if (index < 0) {
      index = items.findIndex(item =>
        normalizeSupplierAlpha(item?.display_name || item?.supplier_key)
          .localeCompare(query, "it", { sensitivity: "base" }) >= 0
      );
    }
    if (index < 0) index = items.length - 1;

    supplierRegistryActiveIndex = index;
    supplierRegistryVisibleCount = Math.max(supplierRegistryVisibleCount, index + 1);
    renderSupplierRegistryDirectory();
    const option = byId(`supplierRegistryOption-${index}`);
    option?.scrollIntoView({ block: "start" });

    if (open && items[index]?.supplier_id) {
      selectRegistrySupplier(items[index].supplier_id);
    }
    return true;
  }

  function registrySupplierById(id = selectedRegistrySupplierId) {
    const key = String(id || "");
    return (Array.isArray(cache.protectionSuppliers) ? cache.protectionSuppliers : []).find(item => String(item?.supplier_id || "") === key) || null;
  }

  function selectRegistrySupplier(id) {
    const item = registrySupplierById(id);
    if (!item) return;
    selectedRegistrySupplierId = String(item.supplier_id || "");
    const items = supplierRegistryItems();
    supplierRegistryActiveIndex = Math.max(0, items.findIndex(row => String(row?.supplier_id || "") === selectedRegistrySupplierId));
    renderSupplierRegistry();
  }

  function renderSupplierRegistryDirectory() {
    const target = byId("supplierRegistryResults");
    if (!target) return;
    const items = supplierRegistryItems();
    clear(target);
    text(byId("supplierRegistryHint"), `${items.length} ${items.length === 1 ? "fornitore" : "fornitori"}${String(byId("supplierRegistrySearch")?.value || "").trim() ? " trovati" : " nell’archivio nazionale"}`);
    if (!items.length) {
      target.append(node("div", { className: "supplier-number-empty", text: "Nessun fornitore corrispondente." }));
      if (byId("supplierRegistryMore")) byId("supplierRegistryMore").hidden = true;
      return;
    }
    if (supplierRegistryActiveIndex < 0) supplierRegistryActiveIndex = 0;
    if (supplierRegistryActiveIndex >= items.length) supplierRegistryActiveIndex = items.length - 1;
    items.slice(0, supplierRegistryVisibleCount).forEach((item, index) => {
      const selected = String(item?.supplier_id || "") === selectedRegistrySupplierId;
      const numbersCount = Number(item?.numbers_total || 0);
      const coverageCount = Number(item?.coverage_records || 0);
      const coverageText = coverageCount ? ` · ${coverageCount} ${coverageCount === 1 ? "copertura" : "coperture"}` : "";
      const status = item?.partner_id && item?.partner_active !== false ? "Partner OL · " : "";
      const meta = `${status}${numbersCount} ${numbersCount === 1 ? "numero" : "numeri"}${coverageText}`;
      const option = node("button", {
        className: `supplier-directory-option${index === supplierRegistryActiveIndex ? " is-active" : ""}`,
        type: "button",
        attrs: {
          role: "option",
          id: `supplierRegistryOption-${index}`,
          "aria-selected": selected ? "true" : "false",
        },
      }, [
        node("strong", { text: item?.display_name || item?.supplier_key || "Fornitore" }),
        node("small", { text: meta }),
      ]);
      option.addEventListener("click", () => selectRegistrySupplier(item.supplier_id));
      target.append(option);
    });
    const more = byId("supplierRegistryMore");
    if (more) {
      const remaining = Math.max(0, items.length - supplierRegistryVisibleCount);
      more.hidden = remaining === 0;
      more.textContent = `Mostra altri fornitori (${remaining} rimanenti)`;
    }
  }

  function moveSupplierRegistryActive(delta) {
    const items = supplierRegistryItems();
    if (!items.length) return;
    supplierRegistryActiveIndex = supplierRegistryActiveIndex < 0
      ? (delta > 0 ? 0 : items.length - 1)
      : Math.max(0, Math.min(items.length - 1, supplierRegistryActiveIndex + delta));
    supplierRegistryVisibleCount = Math.max(supplierRegistryVisibleCount, supplierRegistryActiveIndex + 1);
    renderSupplierRegistryDirectory();
    byId(`supplierRegistryOption-${supplierRegistryActiveIndex}`)?.scrollIntoView({ block: "nearest" });
  }

  function chooseSupplierRegistryActive() {
    const items = supplierRegistryItems();
    if (!items.length) return false;
    const index = supplierRegistryActiveIndex >= 0 ? supplierRegistryActiveIndex : 0;
    if (!items[index]) return false;
    selectRegistrySupplier(items[index].supplier_id);
    return true;
  }

  function renderSupplierRegistry() {
    renderSupplierRegistryDirectory();
    const registryEntries = Array.isArray(cache.protectionSuppliers) ? cache.protectionSuppliers : [];
    text(byId("supplierRegistryOverviewTotal"), String(registryEntries.length));
    text(byId("supplierRegistryOverviewPartners"), String(registryEntries.filter(row => row?.partner_id && row?.partner_active !== false).length));
    text(byId("supplierRegistryOverviewNumbers"), String(registryEntries.filter(row => Number(row?.numbers_verified || 0) > 0).length));
    const item = registrySupplierById();
    const selected = byId("supplierRegistrySelected");
    const empty = byId("supplierRegistryEmpty");
    const detail = byId("supplierRegistryDetail");
    const meta = byId("supplierRegistrySelectedMeta");
    const actions = byId("supplierRegistryActions");
    const registryNumbers = byId("supplierRegistryNumbers");
    clear(detail);
    clear(meta);
    clear(actions);
    clear(registryNumbers);

    if (!item) {
      if (selected) selected.hidden = true;
      if (empty) empty.hidden = false;
      text(byId("supplierRegistryNumbersHint"), "0 numeri");
      return;
    }
    if (selected) selected.hidden = false;
    if (empty) empty.hidden = true;
    text(byId("supplierRegistrySelectedName"), item.display_name || item.supplier_key || "Fornitore");
    text(byId("supplierRegistrySelectedKey"), item.supplier_key || "—");

    meta?.append(badge("Archivio Protezione", item.supplier_active === false ? "danger" : "ok"));
    if (item.supplier_active === false) meta?.append(badge("Fornitore inattivo", "danger"));
    if (item.partner_id) meta?.append(badge(item.partner_active === false ? "Collaborazione inattiva" : "Partner OL", item.partner_active === false ? "danger" : "ok"));
    else meta?.append(badge("Non partner OL", ""));
    if (item.offers_pipeline_enabled) meta?.append(badge("Pipeline offerte", "ok"));
    if (Number(item.numbers_verified || 0)) meta?.append(badge(`${Number(item.numbers_verified || 0)} recapiti con fonte verificata`, "ok"));

    const identity = node("div", {}, [
      node("span", { text: "Anagrafica" }),
      node("strong", { text: item.legal_name || item.display_name || "—" }),
      node("small", { text: item.vat_number ? `P.IVA ${item.vat_number}` : "P.IVA non registrata" }),
    ]);
    const web = node("div", {}, [
      node("span", { text: "Sito / servizi" }),
      node("strong", { text: item.website_domain || "Dominio non registrato" }),
      node("small", { text: [item.electricity ? "Luce" : "", item.gas ? "Gas" : ""].filter(Boolean).join(" · ") || "Servizi non indicati" }),
    ]);
    const ol = node("div", {}, [
      node("span", { text: "Offerta Logica" }),
      node("strong", { text: item.partner_id ? supplierRelationshipLabel(item.relationship_type) : "Nessuna collaborazione" }),
      node("small", { text: item.partner_id
        ? (item.offers_pipeline_enabled ? `Cartella offerte: ${item.offers_folder_slug || item.supplier_key}` : "Pipeline offerte non attiva")
        : "Può essere collegato senza duplicare il fornitore" }),
    ]);
    const archive = node("div", {}, [
      node("span", { text: "Archivio Protezione" }),
      node("strong", { text: `${Number(item.numbers_total || 0)} numeri · ${Number(item.coverage_records || 0)} coperture` }),
      node("small", { text: item.supplier_last_verified_at ? `Ultima verifica ${formatDate(item.supplier_last_verified_at)}` : "Verifica anagrafica non registrata" }),
    ]);
    detail?.append(identity, web, ol, archive);

    const supplierKey = String(item.supplier_key || "").trim().toLowerCase();
    const registryNumberItems = (Array.isArray(cache.supplierNumbers) ? cache.supplierNumbers : [])
      .filter(row => String(row?.supplier_key || row?.supplier_name || "").trim().toLowerCase() === supplierKey)
      .sort((a, b) => String(a.phone_e164 || "").localeCompare(String(b.phone_e164 || "")));
    text(byId("supplierRegistryNumbersHint"), `${registryNumberItems.length} ${registryNumberItems.length === 1 ? "numero" : "numeri"}`);
    if (registryNumberItems.length) registryNumberItems.forEach(number => registryNumbers?.append(buildSupplierNumberCard(number)));
    else registryNumbers?.append(node("div", { className: "supplier-number-empty", text: "Nessun numero registrato per questo fornitore." }));

    if (isOwner()) {
      const edit = node("button", { className: "button secondary compact", type: "button", text: "Modifica anagrafica" });
      edit.addEventListener("click", () => openSupplierRegistryEditor(item));
      const partner = node("button", { className: "button primary compact", type: "button", text: item.partner_id ? "Modifica collaborazione OL" : "Collega a Offerta Logica" });
      partner.addEventListener("click", () => openSupplierPartnerEditor(item));
      const addNumber = node("button", { className: "button secondary compact", type: "button", text: "Aggiungi numero" });
      addNumber.addEventListener("click", () => openSupplierNumberEditor(null, item));
      actions?.append(edit, partner, addNumber);
    }
  }

  function closeSupplierRegistryEditor() {
    if (byId("supplierRegistryEditor")) byId("supplierRegistryEditor").hidden = true;
    byId("supplierRegistryForm")?.reset();
    if (byId("supplierRegistryId")) byId("supplierRegistryId").value = "";
  }

  function openSupplierRegistryEditor(item = null) {
    if (!isOwner()) {
      setMessage("error", "La gestione dell’anagrafica fornitori è riservata al Proprietario con MFA.");
      return;
    }
    const panel = byId("supplierRegistryEditor");
    if (!panel) return;
    text(byId("supplierRegistryEditorTitle"), item ? `Modifica · ${item.display_name || item.supplier_key}` : "Nuovo fornitore nazionale");
    byId("supplierRegistryId").value = item?.supplier_id || "";
    byId("supplierRegistryKey").value = item?.supplier_key || "";
    byId("supplierRegistryKey").readOnly = Boolean(item?.supplier_id);
    byId("supplierRegistryName").value = item?.display_name || "";
    byId("supplierRegistryLegalName").value = item?.legal_name || "";
    byId("supplierRegistryVat").value = item?.vat_number || "";
    byId("supplierRegistryWebsite").value = item?.website_url || "";
    byId("supplierRegistryDomain").value = item?.website_domain || "";
    byId("supplierRegistryAliases").value = Array.isArray(item?.aliases) ? item.aliases.join(", ") : "";
    byId("supplierRegistryElectricity").checked = item ? item.electricity !== false : true;
    byId("supplierRegistryGas").checked = item ? item.gas !== false : true;
    byId("supplierRegistryActive").checked = item ? item.supplier_active !== false : true;
    byId("supplierRegistrySource").value = item?.source_reference || "";
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    window.setTimeout(() => byId("supplierRegistryName")?.focus(), 0);
  }

  async function saveSupplierRegistry(event) {
    event?.preventDefault();
    if (!isOwner() || busy) return;
    const id = String(byId("supplierRegistryId")?.value || "").trim() || null;
    const displayName = String(byId("supplierRegistryName")?.value || "").trim();
    const keyInput = String(byId("supplierRegistryKey")?.value || "").trim();
    const supplierKey = id ? keyInput : (keyInput || normalizeSupplierKey(displayName));
    if (!displayName || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(supplierKey)) {
      setMessage("error", "Inserisci il nome del fornitore; la chiave deve contenere solo lettere minuscole, numeri e trattini.");
      return;
    }
    const websiteUrl = String(byId("supplierRegistryWebsite")?.value || "").trim() || null;
    const websiteDomain = normalizeWebsiteDomain(String(byId("supplierRegistryDomain")?.value || "").trim() || websiteUrl || "") || null;
    const aliases = String(byId("supplierRegistryAliases")?.value || "")
      .split(",")
      .map(value => value.trim())
      .filter(Boolean);
    setBusy(true);
    setMessage("info", id ? "Aggiornamento anagrafica fornitore…" : "Creazione fornitore…");
    try {
      const { data, error } = await client.rpc("owner_protection_supplier_upsert", {
        p_id: id,
        p_supplier_key: supplierKey,
        p_display_name: displayName,
        p_legal_name: String(byId("supplierRegistryLegalName")?.value || "").trim() || null,
        p_vat_number: String(byId("supplierRegistryVat")?.value || "").trim() || null,
        p_website_url: websiteUrl,
        p_website_domain: websiteDomain,
        p_aliases: aliases,
        p_electricity: Boolean(byId("supplierRegistryElectricity")?.checked),
        p_gas: Boolean(byId("supplierRegistryGas")?.checked),
        p_source_reference: String(byId("supplierRegistrySource")?.value || "").trim() || null,
        p_active: Boolean(byId("supplierRegistryActive")?.checked),
      });
      if (error) throw error;
      selectedRegistrySupplierId = String(data || id || "");
      closeSupplierRegistryEditor();
      await Promise.all([loadProtectionSuppliers({ silent: true }), loadSupplierNumbers({ silent: true })]);
      setMessage("success", id ? "Anagrafica fornitore aggiornata." : "Fornitore creato nell’anagrafica nazionale.");
    } finally {
      setBusy(false);
    }
  }

  function closeSupplierPartnerEditor() {
    if (byId("supplierPartnerEditor")) byId("supplierPartnerEditor").hidden = true;
    byId("supplierPartnerForm")?.reset();
    if (byId("supplierPartnerSupplierId")) byId("supplierPartnerSupplierId").value = "";
  }

  function openSupplierPartnerEditor(item) {
    if (!isOwner()) {
      setMessage("error", "La gestione delle collaborazioni OL è riservata al Proprietario con MFA.");
      return;
    }
    if (!item?.supplier_id) return;
    const panel = byId("supplierPartnerEditor");
    if (!panel) return;
    text(byId("supplierPartnerEditorTitle"), item.partner_id ? `Collaborazione OL · ${item.display_name}` : `Collega a OL · ${item.display_name}`);
    text(byId("supplierPartnerSupplierName"), item.display_name || item.supplier_key || "Fornitore");
    byId("supplierPartnerSupplierId").value = item.supplier_id;
    byId("supplierPartnerRelationship").value = item.relationship_type || "commercial_partner";
    byId("supplierPartnerAgreement").value = item.agreement_reference || "";
    byId("supplierPartnerLeadAllowed").checked = item.partner_id ? item.ol_lead_contact_allowed === true : true;
    byId("supplierPartnerNumbersRequired").checked = item.partner_id ? item.declared_numbers_required !== false : true;
    byId("supplierPartnerPipeline").checked = item.partner_id ? item.offers_pipeline_enabled === true : true;
    byId("supplierPartnerValidFrom").value = toLocalDateTimeInput(item.partner_valid_from);
    byId("supplierPartnerValidUntil").value = toLocalDateTimeInput(item.partner_valid_until);
    byId("supplierPartnerActive").checked = item.partner_id ? item.partner_active !== false : true;
    text(byId("supplierPartnerFolderPreview"), item.offers_folder_slug || item.supplier_key || "—");
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function saveSupplierPartner(event) {
    event?.preventDefault();
    if (!isOwner() || busy) return;
    const supplierId = String(byId("supplierPartnerSupplierId")?.value || "").trim();
    if (!supplierId) {
      setMessage("error", "Seleziona un fornitore dall’anagrafica.");
      return;
    }
    setBusy(true);
    setMessage("info", "Salvataggio collaborazione Offerta Logica…");
    try {
      const { error } = await client.rpc("owner_protection_partner_upsert", {
        p_supplier_id: supplierId,
        p_relationship_type: String(byId("supplierPartnerRelationship")?.value || "commercial_partner"),
        p_agreement_reference: String(byId("supplierPartnerAgreement")?.value || "").trim() || null,
        p_ol_lead_contact_allowed: Boolean(byId("supplierPartnerLeadAllowed")?.checked),
        p_declared_numbers_required: Boolean(byId("supplierPartnerNumbersRequired")?.checked),
        p_offers_pipeline_enabled: Boolean(byId("supplierPartnerPipeline")?.checked),
        p_valid_from: toRpcTimestamp(byId("supplierPartnerValidFrom")?.value),
        p_valid_until: toRpcTimestamp(byId("supplierPartnerValidUntil")?.value),
        p_active: Boolean(byId("supplierPartnerActive")?.checked),
      });
      if (error) throw error;
      closeSupplierPartnerEditor();
      await loadProtectionSuppliers({ silent: true });
      setMessage("success", "Collaborazione OL salvata. Se la pipeline offerte è attiva, il sincronizzatore Mac creerà la struttura del fornitore senza cancellare cartelle esistenti.");
    } finally {
      setBusy(false);
    }
  }

  async function loadProtectionSuppliers({ silent = false } = {}) {
    if (!isAdmin()) {
      cache.protectionSuppliers = [];
      renderSupplierRegistry();
      renderSupplierNumbers();
      return;
    }
    setHidden(byId("supplierRegistryNew"), !isOwner());
    if (!silent) setMessage("info", "Aggiornamento anagrafica fornitori…");
    const { data, error } = await client.rpc("staff_protection_suppliers", { p_search: "", p_limit: 1000 });
    if (error) throw error;
    cache.protectionSuppliers = Array.isArray(data) ? data : [];
    if (selectedRegistrySupplierId && !registrySupplierById(selectedRegistrySupplierId)) selectedRegistrySupplierId = "";
    supplierRegistryVisibleCount = 120;
    renderSupplierRegistry();
    renderSupplierNumbers();
    if (!silent) setMessage("success", "Anagrafica fornitori aggiornata.");
  }


  function supplierNumberTypeLabel(value) {
    return ({
      commercial: "Commerciale",
      outbound: "Outbound",
      customer_service: "Assistenza clienti",
      call_center: "Call center",
      toll_free: "Numero verde",
      unknown: "Non classificato",
    })[String(value || "").trim().toLowerCase()] || String(value || "—");
  }

  function supplierNumberSourceLabel(value) {
    return ({
      official_published: "Fonte ufficiale",
      partner_declared: "Dichiarato dal partner",
      ol_verified: "Fonte controllata da OL",
    })[String(value || "").trim().toLowerCase()] || String(value || "—");
  }

  function supplierNumberStatusLabel(value, sourceType = "") {
    const status = String(value || "").trim().toLowerCase();
    if (status === "verified") {
      const source = String(sourceType || "").trim().toLowerCase();
      if (source === "official_published") return "Fonte ufficiale verificata";
      if (source === "partner_declared") return "Dichiarazione verificata";
      if (source === "ol_verified") return "Fonte controllata da OL";
      return "Fonte verificata";
    }
    return ({ pending: "Da verificare", rejected: "Scartato" })[status] || String(value || "—");
  }

  function supplierNumberStatusKind(value) {
    const status = String(value || "").trim().toLowerCase();
    if (status === "verified") return "ok";
    if (status === "pending") return "warn";
    if (status === "rejected") return "danger";
    return "";
  }

  function toLocalDateTimeInput(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return shifted.toISOString().slice(0, 16);
  }

  function toRpcTimestamp(value) {
    const raw = String(value || "").trim();
    if (!raw) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) throw new Error("Data o ora non valida.");
    return date.toISOString();
  }

  function supplierSourceNode(value) {
    const raw = String(value || "").trim();
    if (!raw) return node("small", { text: "Nessun riferimento" });
    try {
      const url = new URL(raw);
      if (["http:", "https:"].includes(url.protocol)) {
        return node("a", { className: "supplier-source-link", text: "Apri fonte", attrs: { href: url.href, target: "_blank", rel: "noopener noreferrer", title: raw } });
      }
    } catch {}
    return node("small", { text: raw });
  }

  function partnerSuppliers() {
    return (Array.isArray(cache.protectionSuppliers) ? cache.protectionSuppliers : [])
      .filter(item => Boolean(item?.partner_id))
      .slice()
      .sort((a, b) => String(a?.display_name || a?.supplier_key || "").localeCompare(String(b?.display_name || b?.supplier_key || ""), "it", { sensitivity: "base" }));
  }

  function supplierNumberGroups() {
    const grouped = new Map();
    (Array.isArray(cache.supplierNumbers) ? cache.supplierNumbers : []).forEach(item => {
      const key = String(item?.supplier_key || item?.supplier_name || "senza-chiave").trim().toLowerCase();
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(item);
    });
    return [...grouped.entries()].sort((a, b) => {
      const an = String(a[1][0]?.supplier_name || a[0]);
      const bn = String(b[1][0]?.supplier_name || b[0]);
      return an.localeCompare(bn, "it", { sensitivity: "base" });
    });
  }

  function numbersForSupplierKey(key) {
    const normalized = String(key || "").trim().toLowerCase();
    if (!normalized) return [];
    return (Array.isArray(cache.supplierNumbers) ? cache.supplierNumbers : []).filter(item => String(item?.supplier_key || item?.supplier_name || "").trim().toLowerCase() === normalized);
  }

  function renderSupplierNumberMetrics() {
    const partners = partnerSuppliers();
    const partnerKeys = new Set(partners.map(item => String(item?.supplier_key || "").trim().toLowerCase()).filter(Boolean));
    const partnerNumbers = (Array.isArray(cache.supplierNumbers) ? cache.supplierNumbers : []).filter(item => partnerKeys.has(String(item?.supplier_key || item?.supplier_name || "").trim().toLowerCase()));
    text(byId("supplierMetricActive"), partners.filter(item => item.partner_active !== false).length);
    text(byId("supplierMetricVerified"), partners.filter(item => item.partner_active !== false && item.offers_pipeline_enabled === true).length);
    text(byId("supplierMetricPending"), partnerNumbers.filter(item => item.active === true && item.verification_status === "verified").length);
    text(byId("supplierMetricRejected"), partnerNumbers.filter(item => item.active === true && item.verification_status === "pending").length);
  }

  function supplierDirectoryItems() {
    return partnerSuppliers().map(item => {
      const key = String(item?.supplier_key || "").trim().toLowerCase();
      return {
        key,
        name: String(item?.display_name || item?.supplier_key || "Partner"),
        count: numbersForSupplierKey(key).length,
        relationshipType: item?.relationship_type || "commercial_partner",
        active: item?.partner_active !== false,
        pipeline: item?.offers_pipeline_enabled === true,
      };
    });
  }

  function selectSupplierKey(key) {
    const item = supplierDirectoryItems().find(row => row.key === key);
    if (!item) return;
    selectedSupplierKey = key;
    const items = supplierDirectoryItems();
    supplierPickerActiveIndex = Math.max(0, items.findIndex(row => row.key === key));
    renderSupplierDirectory();
    renderSupplierNumbers();
  }

  function renderSupplierDirectory() {
    const list = byId("supplierNumberSupplierResults");
    if (!list) return;
    const items = supplierDirectoryItems();
    clear(list);
    if (!items.length) {
      list.append(node("div", { className: "supplier-number-empty", text: "Nessun partner Offerta Logica registrato." }));
      return;
    }
    items.forEach((item, index) => {
      const selected = item.key === selectedSupplierKey;
      const relation = supplierRelationshipLabel(item.relationshipType);
      const state = item.active ? "" : " · inattivo";
      const option = node("button", {
        className: `supplier-directory-option${index === supplierPickerActiveIndex ? " is-active" : ""}`,
        type: "button",
        attrs: {
          role: "option",
          id: `supplierNumberSupplierOption-${index}`,
          "aria-selected": selected ? "true" : "false",
        },
      }, [
        node("strong", { text: item.name }),
        node("small", { text: `${relation}${state} · ${item.count} ${item.count === 1 ? "numero" : "numeri"}` }),
      ]);
      option.addEventListener("click", () => selectSupplierKey(item.key));
      list.append(option);
    });
  }

  function moveSupplierPickerActive(delta) {
    const items = supplierDirectoryItems();
    if (!items.length) return;
    supplierPickerActiveIndex = supplierPickerActiveIndex < 0
      ? (delta > 0 ? 0 : items.length - 1)
      : Math.max(0, Math.min(items.length - 1, supplierPickerActiveIndex + delta));
    renderSupplierDirectory();
    byId(`supplierNumberSupplierOption-${supplierPickerActiveIndex}`)?.scrollIntoView({ block: "nearest" });
  }

  function chooseSupplierPickerActive() {
    const items = supplierDirectoryItems();
    if (!items.length) return false;
    const index = supplierPickerActiveIndex >= 0 ? supplierPickerActiveIndex : 0;
    if (!items[index]) return false;
    selectSupplierKey(items[index].key);
    return true;
  }

  function updateSupplierPickerHint() {
    const items = supplierDirectoryItems();
    text(byId("supplierNumberPickerHint"), `${items.length} ${items.length === 1 ? "partner OL" : "partner OL"} · scorri l’elenco`);
    if (selectedSupplierKey && !items.some(item => item.key === selectedSupplierKey)) selectedSupplierKey = "";
    if (supplierPickerActiveIndex < 0 && items.length) supplierPickerActiveIndex = 0;
    if (supplierPickerActiveIndex >= items.length) supplierPickerActiveIndex = Math.max(0, items.length - 1);
    renderSupplierDirectory();
  }

  function buildSupplierNumberCard(item) {
    const actions = [];
    if (isOwner()) {
      const edit = node("button", { className: "button secondary compact", type: "button", text: "Modifica" });
      edit.addEventListener("click", () => openSupplierNumberEditor(item));
      actions.push(edit);

      const status = String(item.verification_status || "").toLowerCase();
      if (status === "pending") {
        const verify = node("button", { className: "button primary compact", type: "button", text: "Verifica fonte" });
        verify.addEventListener("click", () => setSupplierNumberStatus(item, "verified").catch(error => setMessage("error", friendlyError(error))));
        const reject = node("button", { className: "button danger compact", type: "button", text: "Scarta" });
        reject.addEventListener("click", () => setSupplierNumberStatus(item, "rejected").catch(error => setMessage("error", friendlyError(error))));
        actions.push(verify, reject);
      } else {
        const reopen = node("button", { className: "button secondary compact", type: "button", text: status === "rejected" ? "Ripristina" : "Riapri verifica" });
        reopen.addEventListener("click", () => setSupplierNumberStatus(item, "pending").catch(error => setMessage("error", friendlyError(error))));
        actions.push(reopen);
      }

      const active = node("button", { className: `button ${item.active ? "danger" : "secondary"} compact`, type: "button", text: item.active ? "Disattiva" : "Riattiva" });
      active.addEventListener("click", () => setSupplierNumberActive(item, !item.active).catch(error => setMessage("error", friendlyError(error))));
      actions.push(active);
    } else {
      actions.push(node("small", { text: "Sola lettura" }));
    }

    const validity = [];
    if (item.valid_from) validity.push(node("small", { text: `Dal ${formatDate(item.valid_from)}` }));
    if (item.valid_until) validity.push(node("small", { text: `Fino al ${formatDate(item.valid_until)}` }));
    validity.push(node("small", { text: item.last_verified_at ? `Ultimo controllo fonte ${formatDate(item.last_verified_at)}` : "Controllo fonte non registrato" }));

    const source = node("div", {}, [
      node("span", { text: "Fonte" }),
      node("strong", { text: supplierNumberSourceLabel(item.source_type) }),
      supplierSourceNode(item.source_reference),
    ]);
    return node("article", { className: `supplier-number-card${item.active === false ? " supplier-row-muted" : ""}` }, [
      node("div", { className: "supplier-number-card-head" }, [
        node("div", {}, [
          node("strong", { text: item.phone_e164 || "—" }),
          node("small", { text: item.phone_label || "Nessuna etichetta" }),
        ]),
        node("div", { className: "supplier-number-card-status" }, [
          badge(supplierNumberStatusLabel(item.verification_status, item.source_type), supplierNumberStatusKind(item.verification_status)),
          item.active === false ? badge("Disattivato", "danger") : badge("Attivo", "ok"),
        ]),
      ]),
      node("div", { className: "supplier-number-card-grid" }, [
        node("div", {}, [node("span", { text: "Tipo" }), node("strong", { text: supplierNumberTypeLabel(item.number_type) })]),
        source,
        node("div", {}, [node("span", { text: "Validità / controllo" }), ...validity]),
      ]),
      node("div", { className: "supplier-number-card-actions" }, actions),
    ]);
  }

  function renderSupplierNumbers() {
    renderSupplierNumberMetrics();
    updateSupplierPickerHint();
    const body = byId("supplierNumberRows");
    clear(body);
    const selectedPanel = byId("supplierNumberSelected");
    const empty = byId("supplierNumberEmpty");
    const items = supplierDirectoryItems();

    setHidden(byId("supplierNumberNew"), !isOwner() || !selectedSupplierKey);

    if (!selectedSupplierKey) {
      if (selectedPanel) selectedPanel.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }

    const directoryItem = items.find(item => item.key === selectedSupplierKey);
    const partner = partnerSuppliers().find(item => String(item?.supplier_key || "").trim().toLowerCase() === selectedSupplierKey);
    if (!directoryItem || !partner) {
      selectedSupplierKey = "";
      if (selectedPanel) selectedPanel.hidden = true;
      if (empty) empty.hidden = false;
      setHidden(byId("supplierNumberNew"), true);
      return;
    }

    const numbers = numbersForSupplierKey(selectedSupplierKey)
      .slice()
      .sort((a, b) => String(a.phone_e164 || "").localeCompare(String(b.phone_e164 || "")));
    if (selectedPanel) selectedPanel.hidden = false;
    if (empty) empty.hidden = true;
    text(byId("supplierNumberSelectedName"), directoryItem.name);
    text(byId("supplierNumberSelectedKey"), partner.supplier_key || selectedSupplierKey);

    const meta = byId("supplierNumberSelectedMeta");
    clear(meta);
    meta?.append(badge(supplierRelationshipLabel(partner.relationship_type), partner.partner_active === false ? "danger" : "ok"));
    meta?.append(badge(partner.partner_active === false ? "Collaborazione inattiva" : "Partner OL attivo", partner.partner_active === false ? "danger" : "ok"));
    if (partner.offers_pipeline_enabled) meta?.append(badge("Pipeline offerte", "ok"));
    const activeItems = numbers.filter(item => item.active === true);
    const verified = activeItems.filter(item => item.verification_status === "verified").length;
    const pending = activeItems.filter(item => item.verification_status === "pending").length;
    const rejected = activeItems.filter(item => item.verification_status === "rejected").length;
    const inactive = numbers.filter(item => item.active === false).length;
    if (verified) meta?.append(badge(`${verified} con fonte verificata`, "ok"));
    if (pending) meta?.append(badge(`${pending} da verificare`, "warn"));
    if (rejected) meta?.append(badge(`${rejected} scartat${rejected === 1 ? "o" : "i"}`, "danger"));
    if (inactive) meta?.append(badge(`${inactive} disattivat${inactive === 1 ? "o" : "i"}`, "danger"));

    if (numbers.length) numbers.forEach(item => body?.append(buildSupplierNumberCard(item)));
    else body?.append(node("div", { className: "supplier-number-empty" }, [
      node("strong", { text: "Nessun numero partner registrato" }),
      document.createTextNode("La collaborazione OL esiste; puoi aggiungere numeri con fonte dichiarata o verificabile quando disponibili."),
    ]));
  }

  function closeSupplierNumberEditor() {
    const panel = byId("supplierNumberEditor");
    if (panel) panel.hidden = true;
    byId("supplierNumberForm")?.reset();
    if (byId("supplierNumberId")) byId("supplierNumberId").value = "";
  }

  function openSupplierNumberEditor(item = null, supplierOverride = null) {
    if (!isOwner()) {
      setMessage("error", "La gestione dell’archivio numeri è riservata al Proprietario con MFA.");
      return;
    }
    const panel = byId("supplierNumberEditor");
    if (!panel) return;
    const selectedGroup = !item && selectedSupplierKey ? supplierNumberGroups().find(([key]) => key === selectedSupplierKey) : null;
    const registrySupplier = supplierOverride || (!item && selectedSupplierKey
      ? (Array.isArray(cache.protectionSuppliers) ? cache.protectionSuppliers : []).find(row => String(row?.supplier_key || "").toLowerCase() === selectedSupplierKey)
      : null);
    const supplierKey = item?.supplier_key || selectedGroup?.[0] || registrySupplier?.supplier_key || "";
    const supplierName = item?.supplier_name || selectedGroup?.[1]?.[0]?.supplier_name || registrySupplier?.display_name || "";
    if (!item && (!supplierKey || !supplierName)) {
      setMessage("error", "Seleziona prima un fornitore dall’anagrafica nazionale o dall’archivio numeri.");
      return;
    }
    text(byId("supplierNumberEditorTitle"), item ? `Modifica · ${supplierName || item.phone_e164 || "numero"}` : `Nuovo numero · ${supplierName}`);
    byId("supplierNumberId").value = item?.id || "";
    byId("supplierNumberKey").value = supplierKey;
    byId("supplierNumberName").value = supplierName;
    byId("supplierNumberKey").readOnly = true;
    byId("supplierNumberName").readOnly = true;
    byId("supplierNumberPhone").value = item?.phone_e164 || "";
    byId("supplierNumberLabel").value = item?.phone_label || "";
    byId("supplierNumberType").value = item?.number_type || "unknown";
    byId("supplierNumberSourceType").value = item?.source_type || "official_published";
    byId("supplierNumberSourceReference").value = item?.source_reference || "";
    byId("supplierNumberValidFrom").value = toLocalDateTimeInput(item?.valid_from);
    byId("supplierNumberValidUntil").value = toLocalDateTimeInput(item?.valid_until);
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    window.setTimeout(() => byId("supplierNumberPhone")?.focus(), 0);
  }

  async function saveSupplierNumber(event) {
    event?.preventDefault();
    if (!isOwner() || busy) return;
    const id = String(byId("supplierNumberId")?.value || "").trim() || null;
    const supplierKey = String(byId("supplierNumberKey")?.value || "").trim().toLowerCase();
    const supplierName = String(byId("supplierNumberName")?.value || "").trim();
    const phone = String(byId("supplierNumberPhone")?.value || "").trim();
    const sourceReference = String(byId("supplierNumberSourceReference")?.value || "").trim();
    if (!supplierKey || !supplierName || !/^\+[1-9][0-9]{7,14}$/.test(phone) || !sourceReference) {
      setMessage("error", "Compila fornitore, numero in formato E.164 e fonte/riferimento.");
      return;
    }
    setBusy(true);
    setMessage("info", id ? "Aggiornamento numero…" : "Inserimento numero…");
    try {
      const { error } = await client.rpc("owner_supplier_number_upsert", {
        p_id: id,
        p_supplier_key: supplierKey,
        p_supplier_name: supplierName,
        p_phone_e164: phone,
        p_phone_label: String(byId("supplierNumberLabel")?.value || "").trim() || null,
        p_number_type: String(byId("supplierNumberType")?.value || "unknown"),
        p_source_type: String(byId("supplierNumberSourceType")?.value || "official_published"),
        p_source_reference: sourceReference,
        p_valid_from: toRpcTimestamp(byId("supplierNumberValidFrom")?.value),
        p_valid_until: toRpcTimestamp(byId("supplierNumberValidUntil")?.value),
      });
      if (error) throw error;
      closeSupplierNumberEditor();
      await loadSupplierNumbers({ silent: true });
      setMessage("success", id ? "Numero aggiornato e rimesso in verifica." : "Numero inserito come da verificare.");
    } finally {
      setBusy(false);
    }
  }

  async function setSupplierNumberStatus(item, nextStatus) {
    if (!isOwner() || busy) return;
    const status = String(nextStatus || "").trim().toLowerCase();
    const reason = status === "verified"
      ? "Fonte verificata dal Proprietario"
      : status === "pending"
        ? "Nuova verifica richiesta dal Proprietario"
        : "Numero scartato dal Proprietario nel Control Center";
    const confirmed = await confirmAction({
      title: status === "verified" ? "Conferma controllo della fonte" : status === "rejected" ? "Scarta numero" : "Riapri verifica",
      message: `${item?.supplier_name || "Fornitore"} · ${item?.phone_e164 || "numero"}. Stato: ${supplierNumberStatusLabel(status, item?.source_type)}. Il controllo della fonte non autentica la chiamata.`,
      confirmLabel: status === "verified" ? "CONFERMA FONTE" : status === "rejected" ? "SCARTA" : "CONFERMA",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const { error } = await client.rpc("owner_supplier_number_set_status", { p_id: item?.id || null, p_status: status, p_reason: reason });
      if (error) throw error;
      await loadSupplierNumbers({ silent: true });
      setMessage("success", `Stato recapito aggiornato: ${supplierNumberStatusLabel(status, item?.source_type)}.`);
    } finally {
      setBusy(false);
    }
  }

  async function setSupplierNumberActive(item, nextActive) {
    if (!isOwner() || busy) return;
    const reason = nextActive
      ? "Riattivazione manuale dal Control Center"
      : "Disattivazione manuale dal Control Center";
    const confirmed = await confirmAction({
      title: nextActive ? "Riattiva numero" : "Disattiva numero",
      message: `${item?.supplier_name || "Fornitore"} · ${item?.phone_e164 || "numero"}.`,
      confirmLabel: nextActive ? "RIATTIVA" : "DISATTIVA",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const { error } = await client.rpc("owner_supplier_number_set_active", { p_id: item?.id || null, p_active: Boolean(nextActive), p_reason: reason });
      if (error) throw error;
      await loadSupplierNumbers({ silent: true });
      setMessage("success", nextActive ? "Numero riattivato." : "Numero disattivato.");
    } finally {
      setBusy(false);
    }
  }

  async function loadSupplierNumbers({ silent = false } = {}) {
    if (!isAdmin()) {
      cache.supplierNumbers = [];
      renderSupplierRegistry();
      renderSupplierNumbers();
      return;
    }
    setHidden(byId("supplierNumberNew"), !isOwner() || !selectedSupplierKey);
    setHidden(byId("supplierNumberEditor"), !isOwner() || byId("supplierNumberEditor")?.hidden !== false);
    if (!silent) setMessage("info", "Aggiornamento archivio numeri…");
    // Protezione OL: acquisizione completa, con pagine stabili lato database.
    // Aggiorna la cache solo dopo che tutte le pagine sono state lette con successo.
    const pageSize = 400;
    const rows = [];
    const ids = new Set();
    for (let page = 0; page < 100; page += 1) {
      const { data, error } = await client.rpc("staff_supplier_numbers", {
        p_search: "", p_limit: pageSize, p_offset: page * pageSize,
      });
      if (error) throw error;
      const batch = Array.isArray(data) ? data : [];
      for (const item of batch) {
        const id = String(item?.id || "");
        if (id && ids.has(id)) throw new Error("supplier_numbers_duplicate_page_record");
        if (id) ids.add(id);
        rows.push(item);
      }
      if (batch.length < pageSize) {
        cache.supplierNumbers = rows;
        renderSupplierRegistry();
        renderSupplierNumbers();
        if (!silent) setMessage("success", `Archivio numeri aggiornato: ${rows.length} recapiti.`);
        return;
      }
    }
    throw new Error("supplier_numbers_pagination_safety_limit");
  }

  function leadSearchText(lead) {
    return [lead.id, lead.name, lead.email, lead.phone, lead.source, lead.dataOrigin, lead.selectedOffer?.provider, lead.selectedOffer?.name]
      .filter(Boolean).join(" ").toLowerCase();
  }

  function monetizationText(monetization = {}) {
    const status = String(monetization.status || "").toLowerCase();
    if (["commission_approved", "commission_confirmed", "paid", "pagato"].includes(status)) return { label: "Entrata confermata", kind: "ok" };
    if (status === "ready_to_redirect") return { label: "Click fornitore", kind: "warn" };
    if (status === "partner_request_recorded") return { label: "Richiesta registrata", kind: "warn" };
    return { label: "Nessuna entrata confermata", kind: "" };
  }

  function renderLeadMetrics() {
    const summary = cache.leadSummary || {};
    text(byId("leadMetricTotal"), summary.recentRows || 0);
    text(byId("leadMetricVerified"), summary.verifiedRows || 0);
    text(byId("leadMetricOffers"), summary.withSelectedOffer || 0);
    text(byId("leadMetricRevenue"), formatMoney(summary.confirmedRevenue || 0, "€ 0,00"));
    text(byId("navLeadCount"), summary.recentRows || 0);
  }

  function filteredLeadRows() {
    const query = String(byId("leadSearch")?.value || "").trim().toLowerCase();
    return cache.leads.filter(lead => !query || leadSearchText(lead).includes(query));
  }

  function renderLeads() {
    const body = byId("leadRows");
    clear(body);
    const rows = filteredLeadRows();
    if (!rows.length) {
      body.append(node("tr", {}, [node("td", { text: cache.leads.length ? "Nessun lead corrisponde alla ricerca." : "Nessun lead disponibile.", attrs: { colspan: "8" } })]));
      return;
    }
    rows.forEach(lead => {
      const offer = lead.selectedOffer || {};
      const consents = lead.consents || {};
      const money = monetizationText(lead.monetization);
      const detailsButton = node("button", { className: "button secondary compact", type: "button", text: "Copia dati" });
      detailsButton.addEventListener("click", () => copyLeadData(lead));
      const deleteButton = node("button", { className: "button danger compact", type: "button", text: "Elimina" });
      deleteButton.addEventListener("click", () => lead.callback ? deleteCallback(lead) : deleteLead(lead));
      if (lead.callback) deleteButton.title = "Elimina il ricontatto e la relativa attivazione";
      const supply = lead.currentSupply || {};
      const originCell = node("td", {}, [
        node("strong", { text: lead.dataOrigin ? staffDataOriginLabel(lead.dataOrigin) : (lead.source || "—") }),
        node("small", { text: `PDF ${lead.pdfDocumentCount || 0} · ${supply.provider || "fornitore non indicato"}` }),
        node("small", { text: [supply.luceConsumoKwh ? `${supply.luceConsumoKwh} kWh` : "", supply.gasConsumoSmc ? `${supply.gasConsumoSmc} Smc` : ""].filter(Boolean).join(" · ") || "Consumi non disponibili" })
      ]);
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: formatDate(lead.createdAt) }), node("small", { text: lead.id || "" })]),
        node("td", {}, [node("strong", { text: lead.name || "Cliente" }), badge(lead.status || "—", lead.status === "verified" ? "ok" : "info"), node("small", { text: lead.callback?.workflow?.status === "converted" ? `Contratto concluso · ${lead.callback.workflow.contract?.reference || ""}` : lead.customerType || "—" })]),
        node("td", {}, [node("strong", { text: lead.phone || "—" }), node("small", { text: lead.email || "—" })]),
        originCell,
        node("td", {}, [node("strong", { text: offer.provider || "—" }), node("small", { text: offer.name || "Nessuna offerta scelta" }), node("small", { text: offer.destinationStatus || "" })]),
        node("td", {}, [badge(`servizio ${consents.service ? "sì" : "no"}`, consents.service ? "ok" : "warn"), document.createTextNode(" "), badge(`partner ${consents.partners ? "sì" : "no"}`, consents.partners ? "ok" : "warn")]),
        node("td", {}, [badge(money.label, money.kind), node("small", { text: lead.monetization?.expectedCommission == null ? "" : `Potenziale ${formatMoney(lead.monetization.expectedCommission)}` })]),
        node("td", {}, [node("div", { className: "row-actions" }, [detailsButton, deleteButton])])
      ]));
    });
  }

  let callbackOffset = 0, callbackHasMore = false;
  const callbackLabels = { new: "Da contattare", in_progress: "In lavorazione", contacted: "Contattato", closed: "Chiuso senza contratto", converted: "Contratto concluso" };
  const callbackRelationshipLabels = { partner: "Partner", non_partner: "Non partner", mixed: "Misto", unknown: "Non documentato" };
  const callbackDeliveryLabels = { accepted: "Accettata dal servizio email", failed: "Invio fallito", uncertain: "Esito incerto: verificare", pending: "In attesa" };
  function callbackButton(label, fn, className = "button secondary") {
    const button = node("button", { type: "button", className, text: label });
    button.addEventListener("click", () => Promise.resolve(fn()).catch(error => setMessage("error", friendlyError(error))));
    return button;
  }
  async function callbackMutation(lead, values) {
    if (!isAdmin() || busy) return;
    setBusy(true);
    try {
      await staffFetch("/api/staff-leads?callbacks=1", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: lead.id, ...values }) });
      await Promise.all([loadCallbacks({ silent: true }), loadLeads({ silent: true })]);
      setMessage("success", "Ricontatto aggiornato.");
    } finally { setBusy(false); byId("callbackPrev").disabled = callbackOffset === 0; byId("callbackNext").disabled = !callbackHasMore; }
  }
  async function deleteCallback(lead) {
    if (!isAdmin() || busy || !lead?.callback) return;
    const converted = lead.callback.workflow?.status === "converted";
    const message = `Eliminare definitivamente la richiesta di “${lead.name || lead.email || lead.id}” e gli eventi collegati? ${converted ? "Il contratto registrato verrà rimosso anche da Lead e attivazioni. " : "Se la richiesta è stata convertita, verrà rimossa anche da Lead e attivazioni. "}L’operazione è irreversibile.`;
    if (!(await requireTypedConfirmation(message, "ELIMINA")) || busy) return;
    setBusy(true);
    try {
      const result = await staffFetch(`/api/staff-leads?callbacks=1&id=${encodeURIComponent(lead.id)}`, {
        method: "DELETE",
        headers: { "X-Staff-Confirmation": "ELIMINA_RICONTATTO" },
      });
      if (result.deletedCount !== 1 || !result.deletedIds?.includes(lead.id)) throw new Error("Eliminazione non confermata dal server");
      cache.callbacks = (cache.callbacks || []).filter(row => row.id !== lead.id);
      cache.leads = (cache.leads || []).filter(row => row.id !== lead.id);
      renderCallbacks(); renderLeads();
      const refreshed = await Promise.allSettled([loadCallbacks({ silent: true }), loadLeads({ silent: true }), loadAnalytics({ silent: true })]);
      if (refreshed[0].status === "fulfilled" && !cache.callbacks.length && callbackOffset > 0) {
        callbackOffset = Math.max(0, callbackOffset - 200);
        await loadCallbacks({ silent: true }).catch(() => { refreshed[0] = { status: "rejected" }; });
      }
      setMessage(refreshed.some(item => item.status === "rejected") ? "info" : "success", refreshed.some(item => item.status === "rejected") ? "Ricontatto eliminato. Aggiornare le sezioni per riallineare i dati." : "Ricontatto eliminato.");
    } catch (error) { setMessage("error", friendlyError(error)); }
    finally { setBusy(false); byId("callbackPrev").disabled = callbackOffset === 0; byId("callbackNext").disabled = !callbackHasMore; }
  }
  function renderCallbacks() {
    const all = cache.callbacks || [];
    const statusOf = lead => lead.callback?.workflow?.status || "new";
    const count = status => all.filter(lead => statusOf(lead) === status).length;
    text(byId("cbNew"), count("new")); text(byId("cbProgress"), count("in_progress") + count("contacted")); text(byId("cbConverted"), count("converted")); text(byId("cbClosed"), count("closed"));
    if (callbackOffset === 0) text(byId("navCallbackCount"), count("new"));
    text(byId("callbackPage"), `Pagina ${Math.floor(callbackOffset / 200) + 1} · ${all.length} richieste · filtri sulla pagina`);
    byId("callbackPrev").disabled = callbackOffset === 0; byId("callbackNext").disabled = !callbackHasMore;
    const errors = all.filter(lead => Object.values(lead.callback?.delivery || {}).some(value => ["failed", "uncertain"].includes(value?.status))).length;
    const conversion = all.length ? (100 * count("converted") / all.length).toFixed(1) : "0";
    const contactTimes = all.map(l => { const at = (l.callback.workflow?.history || []).find(h => h.action === "status" && h.to === "contacted")?.at; const base = Date.parse(l.callback.verifiedAt || l.createdAt); return (Date.parse(at) - base) / 3600000; }).filter(n => Number.isFinite(n) && n >= 0);
    const average = contactTimes.length ? `${(contactTimes.reduce((a,b) => a+b,0)/contactTimes.length).toFixed(1)} h` : "—";
    text(byId("callbackKpi"), `Pagina: ${all.length} richieste verificate · Conversione ${conversion}% · Tempo medio al contatto registrato ${average} · Invii con errori o esito incerto: ${errors} · Partner convertiti: ${all.filter(l => statusOf(l) === "converted" && l.callback.relationship === "partner").length} · Non partner convertiti: ${all.filter(l => statusOf(l) === "converted" && l.callback.relationship === "non_partner").length}`);
    const byConsultant = new Map(); for (const lead of all) { const key = lead.callback.consultant || "Non documentato"; const counts = byConsultant.get(key) || { total: 0, converted: 0 }; counts.total++; if (statusOf(lead) === "converted") counts.converted++; byConsultant.set(key, counts); }
    text(byId("callbackConsultantKpi"), [...byConsultant].map(([key, counts]) => `${key}: ${counts.converted} contratti / ${counts.total} richieste`).join(" · "));
    const search = String(byId("callbackSearch").value || "").trim().toLowerCase();
    const filter = byId("callbackStatus").value, relationship = byId("callbackRelationship").value;
    const rows = all.filter(lead => (!filter || statusOf(lead) === filter) && (!relationship || lead.callback.relationship === relationship) && (!search || [lead.name, lead.email, lead.phone, lead.id, lead.callback.reason, lead.callback.reference, lead.callback.consultant, lead.callback.requestedOffer?.provider, lead.callback.requestedOffer?.name].filter(Boolean).join(" ").toLowerCase().includes(search)));
    const root = byId("callbackRows"); clear(root);
    if (!rows.length) { root.append(node("p", { text: "Nessuna richiesta corrispondente." })); return; }
    for (const lead of rows) {
      const cb = lead.callback, wf = cb.workflow || {}, requested = cb.requestedOffer || {};
      const status = statusOf(lead), consents = lead.consents || {};
      const panel = node("article", { className: "callback-card" });
      const field = (label, value) => node("div", { className: "callback-field" }, [node("span", { className: "callback-label", text: label }), node("span", { className: "callback-value", text: value == null || value === "" ? "—" : String(value) })]);
      const group = (title, children) => node("section", { className: "callback-group" }, [node("h4", { text: title }), ...children]);
      const reasonLabels = { offer_support: "Consulenza sull’offerta", business_general_consulting: "Consulenza business", domestic_plausibility_check: "Verifica dei dati domestici", oli_user_requested: "Assistenza richiesta tramite OLI", manual: "Richiesta manuale" };
      const sourceLabels = { mandate_consulting: "Consulenza su offerta", alternative_offer_request: "Richiesta alternativa", assistance_callback: "Richiesta assistenza" };
      const reason = Object.hasOwn(reasonLabels, cb.reason) ? reasonLabels[cb.reason] : cb.reason;
      const source = Object.hasOwn(sourceLabels, lead.source) ? sourceLabels[lead.source] : lead.source;
      const money = value => value == null || value === "" ? "—" : formatMoney(value);
      const deliveryBadge = (key, label) => {
        const d = cb.delivery?.[key];
        const short = { accepted: "accettata", failed: "fallita", uncertain: "da verificare", pending: "in attesa" };
        return badge(`${label}: ${d ? short[d.status] || d.status || "non documentata" : "non documentata"}`, d?.status === "accepted" ? "ok" : ["failed", "uncertain"].includes(d?.status) ? "warn" : "");
      };
      const header = node("div", { className: "callback-head" }, [node("div", { className: "callback-identity" }, [node("h3", { text: lead.name || lead.email || "Cliente" }), node("small", { text: `Richiesta del ${formatDate(lead.createdAt)}` })]), badge(callbackLabels[status] || status, status === "converted" ? "ok" : status === "new" ? "warn" : status === "closed" ? "" : "info")]);
      const headerActions = node("div", { className: "callback-head-actions" });
      headerActions.append(header.lastElementChild);
      if (isAdmin()) headerActions.append(callbackButton("Elimina", () => deleteCallback(lead), "button danger compact"));
      header.append(headerActions);
      const summary = node("div", { className: "callback-grid callback-overview" }, [
        group("Cliente", [field("Email", lead.email), field("Telefono", lead.phone), field("Motivo", reason)]),
        group("Offerta richiesta", [node("div", { className: "callback-provider" }, [node("strong", { text: requested.provider || "Fornitore non indicato" }), badge(callbackRelationshipLabels[cb.relationship] || "Non documentato", cb.relationship === "partner" ? "ok" : "")]), field("Offerta", requested.name), node("div", { className: "callback-costs" }, [field("Costo annuo", money(requested.annualCost)), field("Differenza annua", money(requested.annualDelta))])]),
        group("Consulente e notifiche", [field("Codice identificativo (non OTP)", cb.reference), field("Destinatario", cb.consultant || "Non documentato"), node("div", { className: "callback-badges" }, [deliveryBadge("user", "Cliente"), deliveryBadge("consultant", "Consulente")])])
      ]);
      panel.append(header, summary);
      if (wf.retryLock) panel.append(node("p", { className: "callback-notice", text: "Reinvio in corso o interrotto: verificare il servizio email prima di ulteriori invii." }));
      if (cb.legacyNotification && !cb.delivery?.user && !cb.delivery?.consultant) panel.append(node("p", { className: "callback-notice", text: `Notifica storica: ${cb.legacyNotification.emailSent ? "invio aggregato registrato" : "invio non confermato"} · ${formatDate(cb.legacyNotification.sentAt)}. Esiti individuali non documentati.` }));
      if (wf.contract) panel.append(node("div", { className: "callback-contract-result" }, [field("Contratto concluso", `${wf.contract.provider} · ${wf.contract.name} · ${wf.contract.reference} · ${wf.contract.date}`), callbackButton("Apri Lead e attivazioni", () => { setTab("leads"); byId("leadSearch").value = lead.email || lead.name || lead.id; renderLeads(); })]));
      const detail = node("details", { className: "callback-details" }, [node("summary", { text: "Gestisci richiesta e visualizza dettagli" })]);
      const body = node("div", { className: "callback-detail-body" });
      if (status !== "converted" && !wf.retryLock) {
        const state = node("select"); for (const k of ["new", "in_progress", "contacted", "closed"]) state.append(node("option", { text: callbackLabels[k], attrs: { value: k } })); state.value = status;
        const note = node("textarea", { attrs: { placeholder: "Note, tentativo di contatto o motivazione chiusura", maxlength: "500", rows: "3" } });
        const actions = node("div", { className: "callback-actions" }, [node("label", {}, [node("span", { text: "Stato ricontatto" }), state]), node("label", {}, [node("span", { text: "Nota operativa" }), note]), callbackButton("Salva stato / nota", () => callbackMutation(lead, { action: "update", status: state.value, note: note.value }))]);
        body.append(group("Lavorazione", [actions]));
        if (status !== "closed") {
          const contract = node("details", { className: "callback-subdetails" }, [node("summary", { text: "Converti in attivazione (contratto già concluso)" })]);
          const contractGrid = node("div", { className: "callback-contract-grid" });
          const inputs = [["provider", "Fornitore effettivo", "text"], ["offer", "Offerta effettiva", "text"], ["contractReference", "Riferimento contratto", "text"], ["contractDate", "Data contratto", "date"]].map(([key, label, type]) => { const input = node("input", { attrs: { type, placeholder: label, required: "required" } }); contractGrid.append(node("label", {}, [node("span", { text: label }), input])); return [key, input]; });
          contract.append(contractGrid, callbackButton("Conferma contratto concluso", async () => { if (!inputs.every(([, input]) => input.reportValidity())) return; const confirmed = await confirmAction({ title: "Converti in attivazione", message: "Confermi che il contratto è già concluso? La richiesta resterà nello storico e comparirà anche in Lead e attivazioni." }); if (confirmed) await callbackMutation(lead, { action: "convert", ...Object.fromEntries(inputs.map(([key, input]) => [key, input.value])), note: note.value }); }, "button primary")); body.append(contract);
        }
      }
      const notifications = node("div", { className: "callback-grid callback-two" });
      for (const key of ["user", "consultant"]) {
        const d = cb.delivery?.[key], label = key === "user" ? "cliente" : "consulente";
        const delivery = group(`Email ${label}`, [field("Esito", d ? callbackDeliveryLabels[d.status] || d.status : "Esito individuale non documentato")]);
        if (d) delivery.append(field("Destinatario", d.recipient), field("Data invio / errore", formatDate(d.sentAt || d.failedAt)), field("ID messaggio", d.messageId), ...(d.error ? [field("Errore", d.error)] : []));
        if (d?.status === "failed" && !wf.retryLock && cb.kind === "mandate_consulting") delivery.append(callbackButton(`Reinvia solo email ${label}`, () => callbackMutation(lead, { action: "retry", deliveryKey: key })));
        if (d?.attempts?.length) { const attempts = node("details", { className: "callback-subdetails" }, [node("summary", { text: `Tentativi (${d.attempts.length})` })]); for (const a of d.attempts) attempts.append(field(formatDate(a.startedAt), `${a.recipient} · ${callbackDeliveryLabels[a.status] || a.status}${a.error ? ` · ${a.error}` : ""}`)); delivery.append(attempts); }
        notifications.append(delivery);
      }
      body.append(notifications);
      const technical = node("details", { className: "callback-subdetails" }, [node("summary", { text: "Dati richiesta, verifica e consensi" }), node("div", { className: "callback-grid callback-two" }, [group("Dati richiesta", [field("ID richiesta", lead.id), field("Motivo originale", cb.reason), field("Origine", source), field("Origine tecnica", lead.source), field("Verifica", `${cb.verificationChannel || "—"} · ${formatDate(cb.verifiedAt)}`), field("ID offerta", requested.id), field("Fornitura / tariffa", [requested.fornitura, requested.tariffType].filter(Boolean).join(" · "))]), group("Consensi", [field("Servizio", consents.service ? "Sì" : "No"), field("Partner", consents.partners ? "Sì" : "No"), field("Marketing", consents.marketing ? "Sì" : "No"), field("Profilazione", consents.profiling ? "Sì" : "No"), field("Versione privacy", lead.privacyVersion)])])]);
      const comparison = node("details", { className: "callback-subdetails" }, [node("summary", { text: "Dati originali del confronto" }), node("div", { className: "callback-grid callback-two" }, [group("Fornitura attuale", [field("Tipo cliente / origine dati", `${lead.customerType || "—"} · ${lead.dataOrigin || "—"}`), field("Fornitore", lead.currentSupply?.provider), field("Consumi attuali", [lead.currentSupply?.luceConsumoKwh == null ? null : `${lead.currentSupply.luceConsumoKwh} kWh`, lead.currentSupply?.gasConsumoSmc == null ? null : `${lead.currentSupply.gasConsumoSmc} Smc`].filter(Boolean).join(" · "))]), group("Confronto", [field("Profilo", [lead.comparisonProfile?.tipoFornitura, lead.comparisonProfile?.tipoPrezzo, lead.comparisonProfile?.regioneGas, lead.comparisonProfile?.potenzaKw == null ? null : `${lead.comparisonProfile.potenzaKw} kW`].filter(Boolean).join(" · ")), field("Risparmio stimato", money(lead.bestSaving)), field("PDF acquisiti", lead.pdfDocumentCount)])])]);
      const history = node("details", { className: "callback-subdetails" }, [node("summary", { text: `Storico lavorazione (${(wf.history || []).length})` })]);
      for (const h of (wf.history || []).slice().reverse()) history.append(field(formatDate(h.at), [h.actor, h.action, h.to && callbackLabels[h.to], h.note, h.status].filter(Boolean).join(" · ")));
      if (!(wf.history || []).length) history.append(node("p", { className: "callback-empty-note", text: "Nessuna lavorazione registrata." }));
      body.append(technical, comparison, history); detail.append(body); panel.append(detail);
      root.append(panel);
    }
  }
  async function loadCallbacks({ silent = false } = {}) {
    const restricted = !isAdmin(); byId("callbackRestricted").hidden = !restricted; byId("callbackContent").hidden = restricted;
    if (restricted) { cache.callbacks = []; return; }
    const payload = await staffFetch(`/api/staff-leads?callbacks=1&limit=200&offset=${callbackOffset}`);
    callbackHasMore = payload.hasMore === true;
    cache.callbacks = (payload.leads || []).filter(lead => lead.callback); renderCallbacks();
    if (!silent) setMessage("success", "Ricontatti aggiornati.");
  }

  async function loadLeads({ silent = false } = {}) {
    const restricted = !isAdmin();
    byId("leadRestricted").hidden = !restricted;
    byId("leadContent").hidden = restricted;
    if (restricted) {
      cache.leads = [];
      cache.leadSummary = {};
      renderLeadMetrics();
      return;
    }
    if (!silent) setMessage("info", "Aggiornamento lead…");
    const limit = byId("leadLimit")?.value || "50";
    const payload = await staffFetch(`/api/staff-leads?limit=${encodeURIComponent(limit)}`);
    cache.leads = Array.isArray(payload.leads) ? payload.leads : [];
    cache.leadSummary = payload.summary || {};
    renderLeadMetrics();
    renderLeads();
    if (!silent) setMessage("success", "Lead aggiornati.");
  }

  async function copyLeadData(lead) {
    const payload = JSON.stringify({
      id: lead.id,
      customer: { name: lead.name, email: lead.email, phone: lead.phone },
      currentSupply: lead.currentSupply || {},
      comparisonProfile: lead.comparisonProfile || {},
      selectedOffer: lead.selectedOffer || null,
      pdfData: lead.pdfData || {},
      pdfDocuments: lead.pdfDocuments || [],
    }, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      setMessage("success", "Dati tecnici del lead copiati.");
    } catch {
      setMessage("error", "Copia non disponibile su questo browser.");
    }
  }

  async function deleteLead(lead) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina contatto", message: `Eliminare definitivamente “${lead.name || lead.id}”?`, confirmLabel: "ELIMINA" }))) return;
    setBusy(true);
    try {
      await staffFetch(`/api/staff-leads?id=${encodeURIComponent(lead.id)}`, {
        method: "DELETE",
        headers: { "X-Staff-Confirmation": "ELIMINA_LEAD" },
      });
      await Promise.allSettled([loadLeads({ silent: true }), loadAnalytics({ silent: true })]);
      setMessage("success", "Lead eliminato.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteVisibleLeads() {
    if (!isAdmin() || busy) return;
    const rows = filteredLeadRows().filter(lead => !lead.callback);
    if (!rows.length) {
      setMessage("error", "Nessun lead visibile eliminabile.");
      return;
    }
    if (!(await requireTypedConfirmation(`Eliminare definitivamente ${rows.length} lead visibili e gli eventi collegati?`, "ELIMINA"))) return;
    await runDestructiveAction(async () => {
      const payload = await staffFetch("/api/staff-leads", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-Staff-Confirmation": "ELIMINA_LEAD_VISIBILI" },
        body: JSON.stringify({ ids: rows.map(lead => lead.id) }),
      });
      await loadLeads({ silent: true });
      await loadAnalytics({ silent: true });
      return payload;
    }, `${rows.length} lead visibili eliminati.`);
  }

  async function resetLeads() {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Azzera archivio lead", message: "Eliminare i lead e gli eventi collegati? I ricontatti e le relative attivazioni saranno conservati.", keyword: "AZZERA", confirmLabel: "AZZERA" }))) return;
    setBusy(true);
    try {
      const payload = await staffFetch("/api/staff-leads?scope=all", {
        method: "DELETE",
        headers: { "X-Staff-Confirmation": "AZZERA_LEAD" },
      });
      await Promise.allSettled([loadLeads({ silent: true }), loadAnalytics({ silent: true })]);
      setMessage("success", `Lead rimossi: ${payload.deletedCount || 0}. Ricontatti e attivazioni collegate conservati.`);
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function downloadLeadCsv() {
    if (!isAdmin()) return;
    try {
      const limit = byId("leadLimit")?.value || "200";
      await recordExportAudit("leads", { targetId: limit, metadata: { limit: Number(limit) || 0 } });
      const blob = await staffFetch(`/api/staff-leads?limit=${encodeURIComponent(limit)}&format=csv`, { expectBlob: true });
      const url = URL.createObjectURL(blob);
      const link = node("a", { attrs: { href: url, download: `offertalogica-leads-${new Date().toISOString().slice(0, 10)}.csv` } });
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("success", "CSV generato.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    }
  }

  const activityFunnelDefinitions = [
    ["photoPathSelected", "Foto scelta"], ["pdfPathSelected", "PDF scelti"], ["pdfPickerOpened", "Selettori PDF"], ["pdfFileSelected", "File PDF scelti"],
    ["pdfStarted", "PDF avviati"], ["pdfCompleted", "PDF letti"], ["pdfInterrupted", "PDF interrotti"], ["comparisons", "Confronti reali"],
    ["landingPreviews", "Anteprime automatiche landing"], ["leadModalOpened", "Popup verifica contatto aperti"],
    ["leadModalClosed", "Popup chiusi"], ["leadFormInvalid", "Form non validi"], ["otpRequestStarted", "Richieste OTP avviate"],
    ["leadCreatedClient", "Lead creati"], ["otpSent", "OTP inviati"], ["otpFailed", "Errori OTP"], ["otpVerified", "OTP verificati"],
    ["offersUnlocked", "Offerte sbloccate"], ["offerConsentOpened", "Consenso offerta aperto"],
    ["partnerConsentConfirmed", "Consensi partner"], ["redirects", "Redirect"],
    ["consultantRequests", "Richieste assistite"], ["failedRequests", "Errori richiesta"]
  ];
  const sessionFunnelDefinitions = [
    ["entries", "Sessioni analizzabili"],
    ["pathSelected", "Scelta percorso"],
    ["selfServiceSelected", "Autonomia"],
    ["assistedSelected", "Guidato → Switcho"],
    ["averageSelected", "Vedi subito offerte"],
    ["photoSelected", "Foto bolletta"],
    ["pdfSelected", "PDF"],
    ["manualSelected", "Manuale"],
    ["guidedSelected", "Tre domande"],
    ["guidedCompleted", "Tre domande completate"],
    ["businessCalculated", "Calcolo business completato"],
    ["comparisons", "Confronto completato"],
    ["offersLegacy", "Arrivo offerte (criterio storico)"],
    ["newSelfService", "Clic autonomia (nuovo tracking)"],
    ["newReachedAfterClick", "Classifica raggiunta dopo clic"],
    ["newViewedAfterClick", "Offerte viste dopo arrivo"],
    ["offersReached", "Classifica raggiunta (tutti i percorsi)"],
    ["offersViewed", "Offerte viste (viewport)"],
    ["cardClicked", "Card cliccate"],
    ["billPersonalizationFromOffer", "Personalizzazione da card"],
    ["popupShown", "Popup automatico visualizzato"],
    ["popupAcceptedMeasured", "Popup accettato dopo visualizzazione"],
    ["popupClosedMeasured", "Popup chiuso dopo visualizzazione"],
    ["popupNoAction", "Popup senza azione rilevata"],
    ["popupActionUnpaired", "Azione popup senza abbinamento certo"],
    ["popupMethod", "Metodo scelto dopo accettazione"],
    ["popupCompleted", "Confronto sui consumi completato dopo popup"],
    ["popupViewed", "Offerte sui consumi viste dopo popup"],
    ["popupCard", "Card cliccata dopo visione sui consumi"],
    ["popupLegacyAccepted", "Accettazioni precedenti / non abbinate"],
    ["popupLegacyDismissed", "Chiusure precedenti / non abbinate"],
    ["switcho", "Redirect Switcho registrato"],
    ["partnerRedirects", "Redirect partner / fornitore registrato"],
    ["requestRecorded", "Richiesta / assistenza registrata"]
  ];

  function renderActivityFunnel(target, funnel = {}) {
    clear(target);
    activityFunnelDefinitions.forEach(([key, label]) => target.append(node("div", { className: "funnel-step" }, [
      node("strong", { text: funnel[key] || 0 }), node("span", { text: label })
    ])));
  }

  function renderSessionFunnel(target, funnel = {}, definitions = sessionFunnelDefinitions) {
    clear(target);
    if (!target) return;
    const entries = Number(funnel.entries || 0);
    definitions.forEach(([key, label]) => {
      const count = Number(funnel[key] || 0);
      const offersViewed = Number(funnel.offersViewed || 0);
      const cardClickedStandard = Number(funnel.cardClickedStandard || 0);
      const detail = key === "popupAcceptedMeasured" || key === "popupClosedMeasured" || key === "popupNoAction" ? (funnel.popupShown ? `${formatNumber(count / funnel.popupShown * 100, 1)}% dei popup visualizzati` : "— · nessuna comparsa misurata")
        : key === "popupCompleted" || key === "popupMethod" ? (funnel.popupAcceptedMeasured ? `${formatNumber(count / funnel.popupAcceptedMeasured * 100, 1)}% delle accettazioni misurate` : "—")
        : key === "popupViewed" || key === "popupCard" ? (funnel.popupCompleted ? `${formatNumber(count / funnel.popupCompleted * 100, 1)}% dei confronti sui consumi completati` : "—")
        : key === "popupLegacyAccepted" || key === "popupLegacyDismissed" || key === "popupActionUnpaired" ? "Non utilizzato nei tassi del nuovo popup"
        : key === "offersLegacy" ? "Criterio precedente: classifica generata"
        : key === "newSelfService" ? "Solo clic con nuovo tracking"
        : key === "newReachedAfterClick" ? (funnel.newSelfService ? `${formatNumber(count / funnel.newSelfService * 100, 1)}% dei clic con nuovo tracking` : "—")
        : key === "newViewedAfterClick" ? (funnel.newReachedAfterClick ? `${formatNumber(count / funnel.newReachedAfterClick * 100, 1)}% degli arrivi misurati dopo clic` : "—")
        : key === "offersReached" || key === "offersViewed" ? "Solo eventi misurati"
        : key === "entries"
        ? "Sessioni uniche"
        : key === "cardClicked"
          ? (offersViewed ? `${formatNumber((Number(funnel.cardClickedWithView || 0) / offersViewed) * 100, 1)}% con clic dopo visione della stessa classifica · standard ${formatNumber(funnel.cardClickedStandard||0)}, personalizzate ${formatNumber(funnel.cardClickedPrecise||0)}, stimate ${formatNumber(funnel.cardClickedEstimated||0)}` : `— tasso non misurato · standard ${formatNumber(funnel.cardClickedStandard||0)}, personalizzate ${formatNumber(funnel.cardClickedPrecise||0)}, stimate ${formatNumber(funnel.cardClickedEstimated||0)}`)
          : key === "billPersonalizationFromOffer"
            ? (cardClickedStandard ? `${formatNumber((count / cardClickedStandard) * 100, 1)}% delle card standard cliccate` : "— delle card standard cliccate")
            : entries
              ? `${formatNumber((count / entries) * 100, 1)}% degli ingressi`
              : "— degli ingressi";
      target.append(node("div", { className: "funnel-step" }, [
        node("strong", { text: count }), node("span", { text: label }), node("small", { text: detail })
      ]));
    });
  }

  const OLI_ACTION_LABELS = {pdf:"PDF",foto:"Foto",media:"Stima ARERA",manuale:"Manuale",business:"Business",completa:"Completa dati",avvia:"Avvia confronto",offerte:"Vai alle offerte",contatti:"Assistenza",privacy:"Privacy"};
  const OLI_EVENT_TYPES = new Set(["assistance_guide_opened","oli_action_clicked","oli_closed","oli_stage_changed","oli_resource_clicked","oli_navigation_requested"]);
  function oliEventDescription(event) {
    const item = event.item || event.payload?.item || "";
    const names = {desktop_toggle:"pulsante desktop",mobile_toggle:"pulsante mobile",programmatic:"apertura contestuale",landing_resume:"ripresa dalla landing",close_button:"pulsante chiudi",escape:"tasto Escape",action:"dopo una scelta",offers_focus:"passaggio alle offerte",calculator:"calcolatore",offers_card:"card delle offerte",contact_form:"modulo assistenza"};
    const label=OLI_ACTION_LABELS[item]||names[item]||item;
    const context=event.context || event.payload?.context || "";
    const stage=String(event.placement || event.payload?.placement || "").match(/^oli_step_([1-4])$/)?.[1];
    return `${staffEventLabel(event.eventType)}${label?` · ${label}`:" · dettaglio storico non disponibile"}${context?` · ${OLI_ACTION_LABELS[context]||context}`:""}${stage?` · fase ${stage}/4`:""}`;
  }
  function renderOliSummary(target, oli) {
    clear(target); if (!target) return;
    if (!oli) { target.append(node("small",{text:"Dati OLI non disponibili per questa risposta."})); return; }
    const expanded=Boolean(target.dataset.expanded==="1");
    const summary = node("p",{text:`${formatNumber(oli.sessions)} sessioni con OLI · ${formatNumber(oli.opens)} aperture · ${formatNumber(oli.actions)} scelte in ${formatNumber(oli.sessionsWithChoice)} sessioni`});
    const openingBreakdown = node("small",{text:`Aperture volontarie da pulsante: ${formatNumber(oli.desktopOpens||0)} desktop e ${formatNumber(oli.mobileOpens||0)} mobile · Contestuali ${formatNumber(oli.contextualOpens||0)} · Riprese dalla landing ${formatNumber(oli.resumed||0)} · Storiche non attribuibili ${formatNumber(oli.legacyOpens||0)}. Scelte: ${formatNumber(oli.landingActions||0)} dalla landing, ${formatNumber(oli.calculatorActions||0)} dal calcolatore.`});
    target.append(summary,openingBreakdown,node("small",{text:`Chiusure ${formatNumber(oli.closed)} (esplicite ${formatNumber(oli.explicitClosed)}) · Guide ${formatNumber(oli.resources)} · Navigazioni richieste ${formatNumber(oli.navigation)} · Cambi fase ${formatNumber(oli.stages)}. Il tracking storico non distingue le scelte; zero non significa che OLI non sia stato usato.`}));
    const table = node("div",{className:"table-wrap"},[node("table",{className:"data-table analytics-compact-table"},[node("thead",{},[node("tr",{},[node("th",{text:"Scelta OLI"}),node("th",{text:"Clic registrati"})])]),node("tbody",{},Object.entries(OLI_ACTION_LABELS).map(([key,label])=>node("tr",{},[node("td",{text:label}),node("td",{text:formatNumber(oli.choices?.[key]||0)})])))])]);
    const details=node("details",{className:"analytics-details"},[node("summary",{text:"Tutte le scelte OLI"}),table]);
    details.open=expanded; details.addEventListener("toggle",()=>{target.dataset.expanded=details.open?"1":"0";});
    target.append(details);
  }
  function renderCompactAnalyticsFunnel(target, funnel = {}, timings = {}) {
    if (!target) return;
    const secondaryOpen=Boolean(target.querySelector("details")?.open);
    clear(target);
    const groups = [
      ["Ingressi e risultati commerciali", ["entries","selfServiceSelected","assistedSelected","offersReached","offersViewed","cardClicked","switcho","partnerRedirects","requestRecorded"]],
      ["Autonomia — nuovo tracking (stessa sequenza)", ["newSelfService","newReachedAfterClick","newViewedAfterClick"]],
      ["Storico — criterio precedente", ["offersLegacy"]],
      ["Popup automatico di personalizzazione", ["popupShown","popupAcceptedMeasured","popupClosedMeasured","popupNoAction","popupCompleted","popupCard"]],
    ];
    const used = new Set();
    for (const [label, keys] of groups) {
      keys.forEach(key=>used.add(key));
      const grid = node("div", {className:keys.includes("entries")?"funnel":"funnel analytics-funnel-dense"});
      target.append(node("h4", {text:label, attrs:{style:"margin:10px 0 6px"}}),grid);
      renderSessionFunnel(grid,funnel,keys.map(key=>sessionFunnelDefinitions.find(item=>item[0]===key)).filter(Boolean));
      if (keys.includes("newSelfService")) {
        const click=Number(funnel.newSelfService||0), reached=Number(funnel.newReachedAfterClick||0), viewed=Number(funnel.newViewedAfterClick||0);
        target.append(node("small",{text:`Senza arrivo registrato dopo il clic: ${formatNumber(Math.max(0,click-reached))} · Senza visione registrata dopo l’arrivo: ${formatNumber(Math.max(0,reached-viewed))}. Solo coorte con nuovo tracking.`}));
      }
    }
    // Modalities already have their own non-duplicated table below.
    const routeKeys = new Set(["averageSelected","photoSelected","pdfSelected","manualSelected","guidedSelected","businessCalculated"]);
    const secondary = node("details",{className:"analytics-details"});
    secondary.open=secondaryOpen;
    const secondaryGrid = node("div",{className:"funnel analytics-funnel-dense"});
    secondary.append(node("summary",{text:"Altri passaggi, verifiche e personalizzazione"}),secondaryGrid);
    renderSessionFunnel(secondaryGrid,funnel,sessionFunnelDefinitions.filter(([key])=>!used.has(key)&&!routeKeys.has(key)));
    target.append(secondary);
    const body = byId("analyticsTimingRows");
    clear(body);
    if (body) for (const [key,label] of Object.entries({active:"Tempo attivo totale",landing:"Landing",calculator:"Calcolatore",offers:"Fase offerte",otp:"Verifica contatto",firstAction:"Prima azione",reach:"Raggiungimento fase offerte"})) {
      const item = timings[key] || {};
      body.append(node("tr",{},[node("td",{text:label}),node("td",{text:item.median==null?"—":`${formatNumber(item.median,1)} s`}),node("td",{text:formatNumber(item.measured||0)})]));
    }
  }

  function renderTrafficComparison(target, rows=[], funnels={}) {
    clear(target); if (!target) return;
    if (!rows.length) { target.append(node("div",{className:"empty",text:"Nessuna sessione nel mese visualizzato"})); return; }
    const header=["Provenienza","Sessioni","Autonomia","Guidato","Offerte viste","Switcho","Partner / fornitore","OLI"];
    const table=node("table",{className:"data-table analytics-compact-table"},[
      node("thead",{},[node("tr",{},header.map(label=>node("th",{text:label})))]),
      node("tbody",{},rows.map(item=>{
        const f=funnels[item.key];
        const select=node("button",{className:"button secondary compact",type:"button",text:item.label||analyticsSourceLabel(item.key)});
        select.addEventListener("click",()=>{const filter=byId("analyticsSourceFilter"); if(filter){filter.value=item.key;filter.dispatchEvent(new Event("change",{bubbles:true}));}});
        const values=[item.count,f?.selfServiceSelected,f?.assistedSelected,f?.offersViewed,f?.switcho,f?.partnerRedirects,f?.oli?.sessions];
        return node("tr",{},[node("td",{},[select]),...values.map(value=>node("td",{text:value==null?"—":formatNumber(value)}))]);
      }))]);
    target.append(node("div",{className:"table-wrap"},[table]),node("small",{text:"Clicca sulla provenienza per filtrare funnel e sessioni. Le colonne sono conteggi di sessioni distinte e non vanno sommate."}));
  }
  function renderRankList(target, rows = [], emptyLabel = "Nessun dato") {
    clear(target);
    if (!rows.length) {
      target.append(node("div", { className: "empty", text: emptyLabel }));
      return;
    }
    rows.forEach(item => target.append(node("div", { className: "rank-row" }, [node("strong", { text: item.key }), node("span", { text: item.count })])));
  }

  function offerNetworkMeta(stats = null) {
    const data = stats && typeof stats === "object" ? stats : null;
    if (!data) return { label: "NON CLASSIFICATO", tone: "route-unknown", detail: "Dati precedenti al nuovo routing o percorso non ancora aperto." };
    const network = String(data.network || "unknown");
    const labels = {
      offertalogica_partner: ["PARTNER OL", "route-ol"],
      switcho_provider: ["SWITCHO", "route-switcho"],
      external_provider: ["ESTERNO", "route-external"],
      no_route: ["NESSUN PERCORSO", "route-none"],
      mixed: ["MISTO", "route-mixed"],
      unknown: ["NON CLASSIFICATO", "route-unknown"],
    };
    const [label, tone] = labels[network] || labels.unknown;
    const parts = [
      Number(data.opens) > 0 ? `${formatNumber(data.opens)} aperture` : "",
      Number(data.billUploads) > 0 ? `${formatNumber(data.billUploads)} bolletta` : "",
      Number(data.switchoChoices) > 0 ? `${formatNumber(data.switchoChoices)} → Switcho` : "",
      Number(data.partnerRedirects) > 0 ? `${formatNumber(data.partnerRedirects)} → partner OL` : "",
      Number(data.providerRedirects) > 0 ? `${formatNumber(data.providerRedirects)} → sito fornitore` : "",
      Number(data.noActionAfterOpen) > 0 ? `${formatNumber(data.noActionAfterOpen)} senza scelta` : "",
    ].filter(Boolean);
    return { label, tone, detail: parts.join(" · ") || "Nessun passaggio successivo ancora registrato." };
  }

  function renderOfferRoutingRankList(target, rows = [], emptyLabel = "Nessun dato") {
    clear(target);
    if (!rows.length) {
      target.append(node("div", { className: "empty", text: emptyLabel }));
      return;
    }
    rows.forEach((item) => {
      const route = offerNetworkMeta(item.routeStats);
      const heading = node("div", { className: "rank-route-heading" }, [
        node("strong", { text: item.key }),
        node("span", { className: `badge ${route.tone}`, text: route.label }),
      ]);
      const left = node("div", { className: "rank-route-main" }, [
        heading,
        node("small", { className: "rank-route-meta", text: route.detail }),
      ]);
      target.append(node("div", { className: "rank-row offer-routing-row" }, [
        left,
        node("span", { className: "rank-route-count", text: item.count }),
      ]));
    });
  }

  function ensureLandingTrafficMetrics() {
    let target = byId("landingTrafficMetrics");
    if (target) return target;

    const anchor = byId("landingPathSelections")?.closest(".landing-path-metrics");
    if (!anchor) return null;

    const selectionCard = byId("landingPathSelections")?.closest(".metric");
    if (selectionCard) {
      text(selectionCard.querySelector("span"), "Scelte probabili persone");
      text(selectionCard.querySelector("small"), "Click sui due percorsi classificati come probabile persona");
    }

    target = node("div", {
      className: "metrics landing-path-traffic-metrics",
      attrs: { id: "landingTrafficMetrics", "aria-label": "Classificazione impressioni landing" },
    }, [
      node("article", { className: "metric priority" }, [
        node("span", { text: "Probabili persone" }),
        node("strong", { text: "—", attrs: { id: "landingTrafficProbable" } }),
        node("small", { text: "Browser standard con interazione esplicita" }),
      ]),
      node("article", { className: "metric technical" }, [
        node("span", { text: "Automazioni / bot" }),
        node("strong", { text: "—", attrs: { id: "landingTrafficSuspicious" } }),
        node("small", { text: "—", attrs: { id: "landingTrafficSuspiciousDetail" } }),
      ]),
      node("article", { className: "metric technical" }, [
        node("span", { text: "Non determinabili" }),
        node("strong", { text: "—", attrs: { id: "landingTrafficUndetermined" } }),
        node("small", { text: "Firma o comportamento non sufficienti" }),
      ]),
      node("article", { className: "metric" }, [
        node("span", { text: "Quota probabili persone" }),
        node("strong", { text: "—", attrs: { id: "landingTrafficProbableShare" } }),
        node("small", { text: "Sul totale delle impressioni landing" }),
      ]),
    ]);
    anchor.insertAdjacentElement("afterend", target);
    return target;
  }

  function renderLandingTraffic() {
    if (!ensureLandingTrafficMetrics()) return;
    const landing = cache.landingPath;
    const traffic = landing?.traffic || {};
    const num = value=>landing?.ok?formatNumber(value||0):"—";
    for (const [id,key] of Object.entries({landingPathViews:"views",landingPathSelections:"totalSelections",landingPathSelfCount:"selfServiceClicks",landingPathAssistedCount:"assistedClicks"})) text(byId(id),num(landing?.[key]));
    for (const [id,key,bar] of [["landingPathSelfShare","selfServiceShare","landingPathSelfBar"],["landingPathAssistedShare","assistedShare","landingPathAssistedBar"]]) {
      const value=landing?.[key]; text(byId(id),value==null?"—":`${formatNumber(value,1)}%`);
      if(byId(bar))byId(bar).style.width=`${Math.min(100,Math.max(0,Number(value)||0))}%`;
    }
    text(byId("landingPathStatus"),landing?.ok?"Conteggi del periodo selezionato. Le percentuali confrontano i click sui due percorsi; non sono vendite.":"Statistiche landing non disponibili.");
    const available = Boolean(landing?.ok && landing?.configured !== false);
    const probable = Number(traffic.probablePersonViews);
    const knownBot = Number(traffic.knownBotViews);
    const automation = Number(traffic.automationViews);
    const suspicious = Number(traffic.suspiciousViews);
    const undetermined = Number(traffic.undeterminedViews);
    const probableShare = traffic.probablePersonShare == null ? null : Number(traffic.probablePersonShare);

    text(byId("landingTrafficProbable"), available && Number.isFinite(probable) ? formatNumber(probable) : "—");
    text(byId("landingTrafficSuspicious"), available && Number.isFinite(suspicious) ? formatNumber(suspicious) : "—");
    text(byId("landingTrafficUndetermined"), available && Number.isFinite(undetermined) ? formatNumber(undetermined) : "—");
    text(byId("landingTrafficProbableShare"), available && Number.isFinite(probableShare) ? `${formatNumber(probableShare, 1)}%` : "—");
    text(byId("landingTrafficSuspiciousDetail"), available
      ? `Bot ${formatNumber(knownBot)} · automazioni ${formatNumber(automation)}`
      : "Classificazione non disponibile");
  }

  const LEAD_OTP_EVENT_TYPES = new Set([
    "lead_modal_opened", "lead_modal_closed", "lead_form_invalid", "otp_request_started",
    "lead_created_client", "otp_sent", "otp_failed", "otp_verified"
  ]);
  const EXPECTED_ANALYTICS_EVENT_TYPES = [
    "landing_view", "calculator_view", "landing_self_service_click", "landing_assisted_click",
    "landing_free_app_click", "landing_premium_app_click",
    "comparison_started", "comparison_completed", "comparison_path_selected", "offers_rendered", "offers_reached", "offers_viewed",
    "offers_bill_prompt_shown", "offers_bill_prompt_accepted", "offers_bill_prompt_closed",
    "manual_known_consumption_selected", "guided_three_questions_started", "guided_three_questions_completed",
    "pdf_picker_opened", "pdf_file_selected", "pdf_analysis_started", "pdf_analysis_completed", "pdf_analysis_interrupted",
    "bill_photo_camera_opened", "bill_photo_gallery_opened", "bill_photo_selected", "bill_photo_analysis_started",
    "bill_photo_analysis_completed", "bill_photo_analysis_failed", "bill_photo_comparison_auto_started",
    "lead_modal_opened", "lead_modal_closed", "lead_form_invalid", "otp_request_started",
    "lead_created_client", "otp_sent", "otp_failed", "otp_verified", "offers_unlocked",
    "offer_consent_opened", "offer_partner_consent_confirmed", "offer_switcho_redirect",
    "offer_redirect", "switcho_landing_opened", "business_switcho_requested", "assistance_switcho_redirect",
    "offer_request_recorded", "offer_request_failed", "business_photovoltaic_tool_opened",
    "session_engagement", "article_view", "cookie_consent_choice", "assistance_guide_opened", "oli_action_clicked", "oli_closed", "oli_stage_changed", "oli_resource_clicked", "oli_navigation_requested"
  ];

  function analyticsOrigin(event = {}) {
    return String(event.dataOrigin || "").trim();
  }

  const selectedAnalyticsEventFilters = new Set();
  let analyticsEventFilterMode = "any";

  function analyticsEventFilterMatchesType(filterValue, eventType) {
    return filterValue === "__lead_otp__" ? LEAD_OTP_EVENT_TYPES.has(eventType) : eventType === filterValue;
  }

  function updateAnalyticsEventFilterUi() {
    const summary = byId("analyticsEventFilterSummary");
    const selected = [...selectedAnalyticsEventFilters];
    if (summary) {
      summary.textContent = !selected.length
        ? "Tutti gli eventi"
        : selected.length === 1
          ? (selected[0] === "__lead_otp__" ? "Funnel lead / OTP" : staffEventLabel(selected[0]))
          : `${selected.length} eventi selezionati · ${analyticsEventFilterMode === "all" ? "AND" : "OR"}`;
    }
    byId("analyticsEventModeAny")?.classList.toggle("active", analyticsEventFilterMode === "any");
    byId("analyticsEventModeAll")?.classList.toggle("active", analyticsEventFilterMode === "all");
  }

  function populateAnalyticsFilters() {
    const compatibilitySelect = byId("analyticsEventFilter");
    const eventOptions = byId("analyticsEventFilterOptions");
    const originSelect = byId("analyticsOriginFilter");
    const sourceSelect = byId("analyticsSourceFilter");
    if (!compatibilitySelect || !eventOptions || !originSelect || !sourceSelect) return;

    const selectedSource = sourceSelect.value;
    const trafficSources = Array.isArray(cache.journeySummary?.trafficSources) && cache.journeySummary.trafficSources.length
      ? cache.journeySummary.trafficSources : Array.isArray(cache.analyticsSummary?.trafficSources) ? cache.analyticsSummary.trafficSources : [];
    sourceSelect.replaceChildren(node("option",{value:"",text:"Tutte le provenienze"}),...trafficSources.map(item=>node("option",{value:String(item.key||""),text:`${item.label||item.key} (${formatNumber(item.count||0)})`})));
    sourceSelect.value=trafficSources.some(item=>String(item.key||"")===selectedSource)?selectedSource:"";
    if (!byId("analyticsArchiveDetails")?.open || !cache.archiveLoaded) return;
    const selectedOrigin = originSelect.value;
    const observedEventTypes = cache.analytics.map(event => String(event.eventType || "").trim()).filter(Boolean);
    const eventTypes = [...new Set([...EXPECTED_ANALYTICS_EVENT_TYPES, ...Object.keys(STAFF_EVENT_LABELS_IT), ...observedEventTypes])].sort();
    const validFilters = new Set(["__lead_otp__", ...eventTypes]);
    [...selectedAnalyticsEventFilters].forEach(value => { if (!validFilters.has(value)) selectedAnalyticsEventFilters.delete(value); });
    const origins = [...new Set(cache.analytics.map(analyticsOrigin).filter(Boolean))].sort();

    compatibilitySelect.replaceChildren(node("option", { value: "", text: "Tutti gli eventi" }));
    compatibilitySelect.value = "";
    const makeEventOption = (value, label) => {
      const input = node("input", { attrs: { type: "checkbox", value } });
      input.checked = selectedAnalyticsEventFilters.has(value);
      input.addEventListener("change", () => {
        if (input.checked) selectedAnalyticsEventFilters.add(value);
        else selectedAnalyticsEventFilters.delete(value);
        updateAnalyticsEventFilterUi();
        analyticsPages.events = 1;
        renderAnalytics();
      });
      return node("label", {}, [input, node("span", { text: label })]);
    };
    eventOptions.replaceChildren(
      makeEventOption("__lead_otp__", "Funnel lead / OTP"),
      ...eventTypes.map(value => {
        const observed = observedEventTypes.includes(value);
        return makeEventOption(value, observed ? staffEventLabel(value) : `${staffEventLabel(value)} (0)`);
      })
    );
    originSelect.replaceChildren(
      node("option", { value: "", text: "Tutte le origini" }),
      ...origins.map(value => node("option", { value, text: staffDataOriginLabel(value) }))
    );
    originSelect.value = origins.includes(selectedOrigin) ? selectedOrigin : "";
    updateAnalyticsEventFilterUi();
  }

  function filteredAnalyticsEvents() {
    const eventFilters = [...selectedAnalyticsEventFilters];
    const originFilter = String(byId("analyticsOriginFilter")?.value || "");
    const sourceFilter = String(byId("analyticsSourceFilter")?.value || "");
    const baseRows = cache.analytics.filter(event => {
      const originMatches = !originFilter || analyticsOrigin(event) === originFilter;
      const sourceMatches = !sourceFilter || String(event.trafficSource || "") === sourceFilter;
      return originMatches && sourceMatches;
    });
    if (!eventFilters.length) return baseRows;
    if (analyticsEventFilterMode === "any") {
      return baseRows.filter(event => eventFilters.some(filterValue => analyticsEventFilterMatchesType(filterValue, String(event.eventType || ""))));
    }
    const qualifyingSessions = new Set();
    const rowsBySession = new Map();
    baseRows.forEach(event => {
      const sessionId = String(event.sessionId || "").trim();
      if (!sessionId) return;
      if (!rowsBySession.has(sessionId)) rowsBySession.set(sessionId, []);
      rowsBySession.get(sessionId).push(event);
    });
    rowsBySession.forEach((rows, sessionId) => {
      const types = rows.map(event => String(event.eventType || ""));
      if (eventFilters.every(filterValue => types.some(type => analyticsEventFilterMatchesType(filterValue, type)))) qualifyingSessions.add(sessionId);
    });
    return baseRows.filter(event => qualifyingSessions.has(String(event.sessionId || "").trim()));
  }


  function analyticsEventSequence(event = {}) {
    const raw = event.sessionEventSeq ?? event.session_event_seq;
    if (raw === null || raw === undefined || raw === "") return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }

  function analyticsEventTime(value) {
    if (!value) return null;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }

  function compareAnalyticsEventOrder(a = {}, b = {}) {
    const aSeq = analyticsEventSequence(a);
    const bSeq = analyticsEventSequence(b);
    if (aSeq !== null && bSeq !== null && aSeq !== bSeq) return aSeq - bSeq;
    const aClient = analyticsEventTime(a.clientTimestamp || a.client_timestamp);
    const bClient = analyticsEventTime(b.clientTimestamp || b.client_timestamp);
    if (aClient !== null && bClient !== null && aClient !== bClient) return aClient - bClient;
    const aServer = analyticsEventTime(a.createdAt);
    const bServer = analyticsEventTime(b.createdAt);
    if (aServer !== null && bServer !== null && aServer !== bServer) return aServer - bServer;
    const aId = Number(a.id);
    const bId = Number(b.id);
    if (Number.isFinite(aId) && Number.isFinite(bId) && aId !== bId) return aId - bId;
    return String(a.id || "").localeCompare(String(b.id || ""));
  }

  function pdfStatusLabel(status = "") {
    return ({
      success: "Successo completo",
      success_missing_data: "Successo con dati mancanti / da confermare",
      partial: "Analisi parziale",
      failed: "Errore tecnico",
      unrecognized: "Documento non riconosciuto",
      interrupted: "Analisi interrotta / abbandonata",
      unknown: "Esito non determinato",
    })[String(status || "").trim().toLowerCase()] || String(status || "").replaceAll("_", " ") || "Esito non determinato";
  }

  function pdfDiagnosticReason({ status = "", codes = [], missingFieldCount = 0, mixedDocuments = false, mergeBlocked = false } = {}) {
    const normalizedStatus = String(status || "").trim().toLowerCase();
    const sourceCodes = Array.isArray(codes) ? codes : String(codes || "").split(/[|,]/);
    const list = [...new Set(sourceCodes.map(code => String(code || "").trim().toUpperCase()).filter(Boolean))];
    const signature = list.join(" ");
    if (mixedDocuments || mergeBlocked) return "Documenti incompatibili o misti";
    if (normalizedStatus === "unrecognized") return "Documento non riconosciuto";
    if (normalizedStatus === "success_missing_data" || Number(missingFieldCount || 0) > 0) return "Dati insufficienti o da confermare";
    if (/TIMEOUT|DEADLINE|INSUFFICIENT_TIME_BUDGET/.test(signature)) return "Timeout analisi";
    if (/NETWORK|FETCH|UPLOAD|DIRECT_UPLOAD|UPLOAD_/.test(signature)) return "Errore di rete o caricamento";
    if (/PDF_INVALID|PDF_PROTECTED|PDF_TOO_LARGE|FILE_MISSING/.test(signature)) return "PDF non valido o non leggibile";
    if (/UNRECOGNIZED|NOT_RECOGNIZED/.test(signature)) return "Documento non riconosciuto";
    if (/INVALID_RESULT|INVALID_OUTPUT|EMPTY_OUTPUT|JSON_PARSE|INCOMPLETE|REFUSAL|RESPONSE_INVALID/.test(signature)) return "Risposta analisi non utilizzabile";
    if (normalizedStatus === "interrupted") return "Analisi interrotta o abbandonata";
    if (normalizedStatus === "failed" || list.length) return list.length ? "Errore interno / altro" : "Errore tecnico (evento storico senza codice)";
    return "";
  }

  function pdfEventDiagnosticReason(event = {}) {
    const codes = Array.isArray(event.diagnosticCodes) && event.diagnosticCodes.length
      ? event.diagnosticCodes
      : event.diagnosticCode ? [event.diagnosticCode] : [];
    return pdfDiagnosticReason({
      status: event.analysisStatus,
      codes,
      missingFieldCount: event.missingFieldCount,
      mixedDocuments: event.mixedDocuments,
      mergeBlocked: event.mergeBlocked,
    });
  }

  function pdfFieldReasonLabel(reason = "") {
    const key = String(reason || "").trim();
    const labels = {
      non_estratto_per_policy_privacy_lettore: "Non estratto dal lettore IA per policy privacy; il PDF originale resta disponibile nell’archivio diagnostico privato.",
      non_individuato_dopo_rilettura_ia_mirata: "Non individuato neppure dopo la seconda lettura IA mirata sul dato mancante.",
      rilettura_ia_mirata_non_completata: "La rilettura IA mirata non si è completata; controllare la diagnostica tecnica dell’analisi.",
      non_individuato_dal_lettore_ia: "Il lettore IA non ha individuato un valore utilizzabile nel documento.",
      non_restituito_dal_lettore_ia: "Il lettore IA non ha restituito un valore utilizzabile per questo campo.",
      valore_non_estratto: "Nessun valore è stato estratto per questo campo.",
      indirizzo_non_estratto: "L’indirizzo non è stato estratto.",
      pod_non_estratto: "Il POD non è stato estratto.",
      pdr_non_estratto: "Il PDR non è stato estratto.",
      codice_fiscale_non_estratto: "Il codice fiscale non è stato estratto.",
      codice_cliente_non_estratto: "Il codice cliente non è stato estratto.",
      intestatario_non_estratto: "L’intestatario non è stato estratto.",
      tipo_prezzo_non_estratto: "Il tipo di prezzo non è stato individuato.",
      indice_atteso_non_estratto: "Era atteso un indice di riferimento ma non è stato individuato.",
      periodo_non_estratto: "Decorrenza e scadenza delle condizioni economiche non sono state individuate.",
      valore_fuori_intervallo: "Il valore estratto esiste ma è fuori dall’intervallo considerato plausibile.",
      formato_pod_non_valido: "È stato trovato un possibile POD, ma il formato non è valido.",
      formato_pdr_non_valido: "È stato trovato un possibile PDR, ma il formato non è valido.",
      formato_codice_fiscale_non_valido: "È stato trovato un possibile codice fiscale, ma il formato non è valido.",
      formato_codice_cliente_non_valido: "È stato trovato un possibile codice cliente, ma il formato non è valido.",
      conflitto_tra_documenti: "Documenti diversi hanno restituito valori in conflitto per questo campo.",
    };
    return labels[key] || (key ? key.replaceAll("_", " ") : "Motivo non registrato");
  }

  function analyticsPdfUploadSourceLabel(eventOrSource = {}) {
    const event = eventOrSource && typeof eventOrSource === "object" ? eventOrSource : {};
    const key = String(typeof eventOrSource === "string" ? eventOrSource : (event.pdfUploadSource || event.payload?.pdfUploadSource || "")).trim().toLowerCase();
    const labels = {
      pdf_panel: "box PDF principale",
      offer_card: "card di una specifica offerta",
      optional_offer_card: "card per confrontare un’offerta specifica",
      pending_gas_followup: "richiesta della seconda bolletta gas",
      pending_luce_followup: "richiesta della seconda bolletta luce",
      mobile_pdf_followup: "passo successivo del percorso PDF mobile",
      guided_assistant: "assistente guidato",
      offers_personalization: "personalizzazione delle offerte",
    };
    let label = labels[key] || (key ? key.replaceAll("_", " ") : "");
    const offerName = String(event.pdfUploadOfferName || event.payload?.pdfUploadOfferName || "").trim();
    const provider = String(event.pdfUploadProvider || event.payload?.pdfUploadProvider || "").trim();
    if (key === "offer_card" && (offerName || provider)) label += ` (${[provider, offerName].filter(Boolean).join(" · ")})`;
    return label;
  }

  function analyticsEventValueText(event = {}) {
    if (OLI_EVENT_TYPES.has(String(event.eventType || ""))) return oliEventDescription(event);
    if (String(event.eventType || "") === "article_view") return [event.articleTitle || event.articleSlug || "articolo", event.articleCategory || ""].filter(Boolean).join(" · ");
    if (String(event.eventType || "") === "cookie_consent_choice") return event.consentAction === "accept" ? "cookie accettati" : event.consentAction === "reject" ? "cookie rifiutati" : "preferenze cookie aperte";
    if (String(event.eventType || "") === "session_engagement") {
      return [
        staffEngagementStageLabel(event) ? `fase ${staffEngagementStageLabel(event).toLowerCase()}` : "",
        event.engagementActiveSeconds != null && Number(event.engagementActiveSeconds) > 0 ? `attivo ${formatDurationSeconds(event.engagementActiveSeconds)}` : "",
        event.engagementLandingSeconds != null && Number(event.engagementLandingSeconds) > 0 ? `landing ${formatDurationSeconds(event.engagementLandingSeconds)}` : "",
        event.engagementCalculatorSeconds != null && Number(event.engagementCalculatorSeconds) > 0 ? `calcolatore ${formatDurationSeconds(event.engagementCalculatorSeconds)}` : "",
        event.engagementOffersSeconds != null && Number(event.engagementOffersSeconds) > 0 ? `offerte ${formatDurationSeconds(event.engagementOffersSeconds)}` : "",
        event.engagementOtpSeconds != null && Number(event.engagementOtpSeconds) > 0 ? `verifica ${formatDurationSeconds(event.engagementOtpSeconds)}` : "",
        event.engagementFirstActionSeconds != null && Number(event.engagementFirstActionSeconds) > 0 ? `prima azione ${formatDurationSeconds(event.engagementFirstActionSeconds)}` : "",
        event.engagementOffersReachedSeconds != null && Number(event.engagementOffersReachedSeconds) > 0 ? `alle offerte ${formatDurationSeconds(event.engagementOffersReachedSeconds)}` : "",
      ].filter(Boolean).join(" · ") || "—";
    }
    const selectedOfferValueEvent = ["offer_card_clicked", "offer_click_locked", "offer_consent_opened", "offer_partner_consent_confirmed", "offer_request_started", "offer_request_recorded", "offer_switcho_redirect", "switcho_landing_opened", "provider_site_redirect", "offer_redirect", "partner_funnel_opened", "activation_channel_choice_opened", "activation_channel_selected"].includes(String(event.eventType || ""));
    const savingValue = selectedOfferValueEvent && event.annualDelta != null ? event.annualDelta : event.bestSaving;
    const routeLabels = { offertalogica_partner: "partner OffertaLogica", switcho_provider: "Switcho", provider_site: "sito fornitore", no_route: "nessun percorso" };
    const channelLabels = { bill_upload: "carica bolletta", switcho: "Switcho", provider_site: "sito fornitore", partner_redirect: "offerta partner" };
    return [
      event.route ? `percorso ${routeLabels[String(event.route).toLowerCase()] || event.route}` : "",
      event.channel ? `azione ${channelLabels[String(event.channel).toLowerCase()] || event.channel}` : "",
      savingValue != null && Math.abs(Number(savingValue)) > 0 ? `risparmio ${formatMoney(savingValue)}` : "",
      event.annualCost != null && Math.abs(Number(event.annualCost)) > 0 ? `costo ${formatMoney(event.annualCost)}` : "",
      event.visibleOffersCount != null && Number(event.visibleOffersCount) > 0 ? `${event.visibleOffersCount} offerte` : "",
      event.fileCount != null && Number(event.fileCount) > 0 ? `${event.fileCount} file` : "",
      analyticsPdfUploadSourceLabel(event) ? `origine caricamento ${analyticsPdfUploadSourceLabel(event)}` : "",
      event.analysisStatus ? `esito ${pdfStatusLabel(event.analysisStatus)}` : "",
      pdfEventDiagnosticReason(event) ? `motivo ${pdfEventDiagnosticReason(event)}` : "",
      event.successCount != null ? `${event.successCount} riusciti` : "",
      event.unrecognizedCount != null ? `${event.unrecognizedCount} non riconosciuti` : "",
      event.errorCount != null ? `${event.errorCount} errori` : "",
      event.missingFieldCount != null && Number(event.missingFieldCount) > 0 ? `${event.missingFieldCount} dati mancanti` : "",
      Array.isArray(event.diagnosticCodes) && event.diagnosticCodes.length ? `diagnostica ${event.diagnosticCodes.join(", ")}` : (event.diagnosticCode ? `diagnostica ${event.diagnosticCode}` : ""),
    ].filter(Boolean).join(" · ") || "—";
  }

  const SESSION_USER_ACTION_EVENTS = new Set([
    "landing_self_service_click", "landing_assisted_click", "landing_free_app_click", "landing_premium_app_click",
    "home_discovery_opened", "home_discovery_clicked", "navigation_link_clicked", "site_action_clicked",
    "comparison_path_selected", "manual_known_consumption_selected", "guided_three_questions_started", "guided_three_questions_completed", "comparison_started", "pdf_picker_opened", "pdf_file_selected", "pdf_analysis_started", "pdf_analysis_interrupted", "lead_modal_opened", "otp_request_started", "otp_verified",
    "activation_channel_choice_opened", "activation_channel_selected", "provider_site_redirect",
    "offer_card_clicked", "offer_click_locked", "offer_consent_opened", "offer_partner_consent_confirmed", "offer_request_started",
    "offer_verified_direct_redirect", "offer_request_recorded", "offer_switcho_redirect", "switcho_landing_opened", "offer_redirect",
    "partner_funnel_opened", "business_photovoltaic_tool_opened", "assistance_guide_opened",
    "assistance_callback_started", "assistance_callback_verified", "assistance_switcho_redirect",
  ]);

  const SESSION_COMMERCIAL_EVENTS = new Set([
    "offer_switcho_redirect", "switcho_landing_opened", "switcho_direct_opened", "provider_site_redirect", "offer_redirect", "partner_funnel_opened",
    "assistance_switcho_redirect",
  ]);

  const SESSION_OFFER_ACTION_EVENTS = new Set([
    "offer_click_locked", "offer_consent_opened", "offer_partner_consent_missing",
    "offer_partner_consent_confirmed", "offer_request_started", "offer_verified_direct_redirect", "offer_request_recorded",
    "offer_switcho_redirect", "switcho_landing_opened", "provider_site_redirect", "offer_redirect", "partner_funnel_opened",
  ]);

  const SESSION_MAIN_EVENT_TYPES = new Set([
    "landing_view", "landing_self_service_click", "landing_assisted_click", "landing_free_app_click", "landing_premium_app_click",
    "home_discovery_viewed", "home_discovery_opened", "home_discovery_clicked", "navigation_link_clicked", "site_page_view", "site_action_clicked",
    "calculator_view", "comparison_path_selected", "manual_known_consumption_selected", "guided_three_questions_started", "guided_three_questions_completed", "comparison_started", "comparison_completed", "offers_rendered", "offers_reached", "offers_viewed",
    "offers_bill_prompt_shown", "offers_bill_prompt_accepted", "offers_bill_prompt_closed", "offers_bill_prompt_clicked", "offers_bill_prompt_dismissed", "pdf_picker_opened", "pdf_file_selected", "pdf_analysis_started", "pdf_analysis_completed", "pdf_analysis_interrupted", "pdf_data_confirmed",
    "lead_modal_opened", "otp_request_started", "otp_sent", "otp_verified",
    "offer_card_clicked", "offer_click_locked", "offer_consent_opened", "offer_partner_consent_missing", "offer_partner_consent_confirmed",
    "offer_request_started", "offer_verified_direct_redirect", "offer_request_recorded", "offer_request_failed", "offer_switcho_redirect",
    "activation_channel_choice_opened", "activation_channel_selected", "provider_site_redirect",
    "switcho_landing_opened", "offer_redirect", "partner_funnel_opened",
    "assistance_prompt_shown", "assistance_prompt_closed", "assistance_guide_opened", "oli_action_clicked", "oli_closed", "oli_stage_changed", "oli_resource_clicked", "oli_navigation_requested",
    "assistance_callback_started", "assistance_callback_verified", "assistance_switcho_redirect",
    "business_switcho_requested", "business_calculation_completed", "business_calculation_incomplete", "switcho_direct_opened",
    "article_view", "cookie_consent_choice",
  ]);

  function analyticsSessionTypes(rows = []) {
    return new Set(rows.map(item => String(item.eventType || "")).filter(Boolean));
  }

  function analyticsSessionActiveSeconds(rows = []) {
    const lastByPage = new Map();
    let total = 0;
    rows.forEach(item => {
      if (String(item.eventType || "") !== "session_engagement") return;
      const current = Number(item.engagementActiveSeconds);
      if (!Number.isFinite(current) || current <= 0) return;
      const key = String(item.page || item.engagementStage || "session");
      const previous = Number(lastByPage.get(key) || 0);
      total += current >= previous ? current - previous : current;
      lastByPage.set(key, current);
    });
    return Math.round(total);
  }

  function analyticsSessionLatestOffersCount(rows = []) {
    const values = rows
      .filter(item=>item.eventType === "offers_rendered" && item.dataOrigin !== "landing_average_profile")
      .map(item => Number(item.visibleOffersCount))
      .filter(value => Number.isFinite(value) && value > 0);
    return values.length ? values[values.length - 1] : null;
  }

  function analyticsCommercialActivationChoice(item = {}) {
    const type = String(item.eventType || "");
    if (!["activation_channel_choice_opened", "activation_channel_selected"].includes(type)) return false;
    const route = String(item.route || "").trim();
    const channel = String(item.channel || "").trim();
    if (route === "internal_activatable_view" || channel === "internal") return false;
    return ["offertalogica_partner", "switcho_provider", "provider_site"].includes(route)
      || ["bill_upload", "switcho", "provider_site", "partner_redirect"].includes(channel);
  }

  function analyticsInternalAlternativeChoice(item = {}) {
    if (!["activation_channel_choice_opened", "activation_channel_selected"].includes(String(item.eventType || ""))) return false;
    return String(item.route || "").trim() === "internal_activatable_view" || String(item.channel || "").trim() === "internal";
  }

  function analyticsAffiliateRoute(rows = []) {
    const ordered = Array.isArray(rows) ? rows : [];
    const isInternetPath = value => /\/internet-casa\.html(?:$|[?#])/i.test(String(value || ""));
    const isCasaSmartPath = value => /\/casa-smart\.html(?:$|[?#])/i.test(String(value || ""));
    const navigationEvent = [...ordered].reverse().find(item => {
      const type = String(item.eventType || "");
      if (!["home_discovery_clicked", "navigation_link_clicked", "site_action_clicked"].includes(type)) return false;
      return isInternetPath(item.destination) || isCasaSmartPath(item.destination);
    }) || null;
    const pageEvent = [...ordered].reverse().find(item => String(item.eventType || "") === "site_page_view" && (isInternetPath(item.page) || isCasaSmartPath(item.page))) || null;
    const partnerEvent = [...ordered].reverse().find(item => String(item.eventType || "") === "partner_funnel_opened" && (
      String(item.source || "") === "affiliate_direct" || isInternetPath(item.page) || isCasaSmartPath(item.page)
    )) || null;
    const pathValue = navigationEvent?.destination || pageEvent?.page || partnerEvent?.page || "";
    const service = isInternetPath(pathValue) ? "internet_casa" : isCasaSmartPath(pathValue) ? "casa_smart" : "";
    if (!service) return null;
    return { service, navigationEvent, pageEvent, partnerEvent };
  }

  function analyticsAffiliateServiceLabel(route = {}) {
    return route?.service === "internet_casa" ? "Internet casa" : route?.service === "casa_smart" ? "Casa smart" : "Servizio";
  }

  function analyticsVerificationChannel(rows = []) {
    const verificationTypes = new Set([
      "lead_modal_opened", "lead_modal_closed", "otp_request_started", "otp_sent", "otp_failed",
      "otp_failed_preview_fallback", "otp_verify_missing_code", "otp_verify_started", "otp_verified", "otp_verify_failed"
    ]);
    const values = [];
    (Array.isArray(rows) ? rows : []).forEach(item => {
      if (!verificationTypes.has(String(item?.eventType || ""))) return;
      const payload = item?.payload && typeof item.payload === "object" ? item.payload : {};
      values.push(
        item.verificationChannel, item.otpChannel, item.channel,
        payload.verificationChannel, payload.verification_channel, payload.otpChannel, payload.otp_channel, payload.channel
      );
    });
    for (const value of values) {
      const key = String(value || "").trim().toLowerCase();
      if (!key) continue;
      if (["email", "mail", "email_otp", "otp_email"].includes(key) || key.includes("email")) return "email";
      if (["sms", "phone", "mobile", "telefono", "cellulare", "sms_otp", "otp_sms"].includes(key) || key.includes("sms") || key.includes("phone")) return "phone";
    }
    return "";
  }

  function analyticsVerificationCopy(rows = []) {
    const channel = analyticsVerificationChannel(rows);
    if (channel === "email") return { channel, stage: "Verifica email", opened: "Ha aperto la verifica dell’email", requested: "Ha richiesto l’invio del codice via email", sent: "Codice inviato via email", started: "Verifica email avviata", verified: "Email verificata", failed: "Verifica email non riuscita" };
    if (channel === "phone") return { channel, stage: "Verifica numero", opened: "Ha aperto la verifica del numero", requested: "Ha richiesto l’invio del codice via SMS", sent: "Codice inviato via SMS", started: "Verifica numero avviata", verified: "Numero verificato", failed: "Verifica numero non riuscita" };
    return { channel: "", stage: "Verifica codice", opened: "Ha aperto la verifica tramite codice", requested: "Ha richiesto l’invio del codice", sent: "Codice inviato", started: "Verifica codice avviata", verified: "Codice verificato", failed: "Verifica codice non riuscita" };
  }

  function analyticsSessionOutcome(rows = []) {
    const types = analyticsSessionTypes(rows.filter(item=>item.dataOrigin!=="landing_average_profile" || !["comparison_started","comparison_completed","offers_rendered","offers_reached","offers_viewed"].includes(item.eventType)));
    const has = type => types.has(type);
    const hasAny = set => [...set].some(type => types.has(type));
    const hasCommercialActivationChoice = rows.some(analyticsCommercialActivationChoice);
    const hasInternalAlternativeChoice = rows.some(analyticsInternalAlternativeChoice);
    const ordered = (Array.isArray(rows) ? rows : []).slice().sort(compareAnalyticsEventOrder);
    const latestExternalResult = [...ordered].reverse().find(item => SESSION_COMMERCIAL_EVENTS.has(String(item.eventType || "")) || String(item.eventType || "") === "offer_request_failed");
    if (latestExternalResult && String(latestExternalResult.eventType || "") === "offer_request_failed") {
      const provider = String(latestExternalResult.provider || analyticsSelectedOfferEvent(rows)?.provider || "").trim();
      return {
        label: has("otp_verified")
          ? `Verifica completata; apertura funnel${provider ? ` ${provider}` : " fornitore"} non riuscita`
          : `Apertura funnel${provider ? ` ${provider}` : " fornitore"} non riuscita`,
        tone: "error"
      };
    }
    if (latestExternalResult && SESSION_COMMERCIAL_EVENTS.has(String(latestExternalResult.eventType || ""))) return { label: "Passaggio verso partner / Switcho avviato", tone: "ok" };
    if (has("offer_request_recorded") || has("assistance_callback_verified")) return { label: "Richiesta / assistenza registrata", tone: "ok" };
    if (has("offer_partner_consent_confirmed")) return { label: "Consenso partner confermato; redirect non registrato", tone: "info" };
    if (has("otp_verified")) return { label: `${analyticsVerificationCopy(rows).stage} completata, passaggio successivo non registrato`, tone: "ok" };
    if (hasCommercialActivationChoice || hasAny(SESSION_OFFER_ACTION_EVENTS)) return { label: "Offerta selezionata, passaggio esterno non completato", tone: "warn" };
    if (hasInternalAlternativeChoice) return { label: "Card non attivabile consultata, mostrate alternative attivabili", tone: "info" };
    if (has("offer_card_clicked")) return { label: "Card offerta consultata, nessun percorso commerciale avviato", tone: "info" };
    if (rows.some(e=>e.eventType==="offers_bill_prompt_clicked" && (e.pdfUploadSource||e.payload?.pdfUploadSource)==="offers_personalization") && !rows.some(e=>e.eventType==="offers_viewed" && e.journeyRoute && e.journeyRoute!=="average")) return {label:"Personalizzazione richiesta",tone:"info"};
    if (has("business_calculation_completed") && !has("offers_viewed")) return {label:"Calcolo business completato",tone:"info"};
    if (has("offers_viewed")) return { label: "Offerta vista, nessuna card cliccata", tone: "warn" };
    if (has("offers_reached")) return { label: "Classifica raggiunta", tone: "info" };
    if (rows.some(item => item.eventType === "offers_rendered" && item.payload?.offersMeasurementVersion !== "141" && item.dataOrigin !== "landing_average_profile")) return { label: "Arrivo offerte (criterio storico)", tone: "info" };
    if (rows.some(item=>item.eventType==="offers_rendered"&&item.dataOrigin!=="landing_average_profile")) return { label: "Confronto completato", tone: "info" };
    const latestPdfEvent = [...rows].reverse().find(item => ["pdf_analysis_completed", "pdf_analysis_interrupted"].includes(String(item.eventType || "")));
    const pdfStatus = String(latestPdfEvent?.analysisStatus || (latestPdfEvent?.eventType === "pdf_analysis_interrupted" ? "interrupted" : "")).toLowerCase();
    if (pdfStatus === "failed") return { label: "PDF: errore tecnico", tone: "warn" };
    if (pdfStatus === "unrecognized") return { label: "PDF: documento non riconosciuto", tone: "warn" };
    if (pdfStatus === "interrupted") return { label: "PDF: analisi interrotta / abbandonata", tone: "warn" };
    if (pdfStatus === "success_missing_data") return { label: "PDF: dati mancanti / da confermare", tone: "warn" };
    if (pdfStatus === "partial") return { label: "PDF: analisi parziale", tone: "warn" };
    if (has("comparison_completed")) return {label:"Confronto completato",tone:"info"};
    if (has("comparison_started")) return { label: "Confronto avviato", tone: "warn" };
    if (has("bill_photo_analysis_failed")) return {label:"Foto: lettura fallita",tone:"error"};
    if (has("bill_photo_analysis_completed")) return {label:"Foto: lettura conclusa",tone:"info"};
    if (has("bill_photo_analysis_started")) return {label:"Foto: lettura avviata",tone:"info"};
    if (has("guided_three_questions_completed")) return {label:"Tre domande completate",tone:"info"};
    if (has("guided_three_questions_started")) return {label:"Tre domande avviate",tone:"info"};
    if (has("landing_self_service_click") || has("landing_assisted_click")) return { label: "Percorso scelto, nessun avanzamento successivo", tone: "warn" };
    if (has("calculator_view")) return { label: "Calcolatore aperto, confronto non avviato", tone: "warn" };
    if (has("landing_view")) return { label: "Abbandono sulla landing", tone: "warn" };
    return { label: "Sessione senza avanzamento nel funnel", tone: "info" };
  }

  function analyticsSessionFunnel(rows = []) {
    const ordered = (Array.isArray(rows) ? rows : []).slice().sort(compareAnalyticsEventOrder);
    const types = analyticsSessionTypes(ordered.filter(item=>item.dataOrigin!=="landing_average_profile"||!["comparison_started","comparison_completed","offers_rendered","offers_reached","offers_viewed"].includes(item.eventType)));
    const has = type => types.has(type);
    const affiliate = analyticsAffiliateRoute(ordered);
    if (affiliate) {
      const siteReached = ordered.length > 0;
      const serviceReached = Boolean(affiliate.pageEvent);
      const provider = String(affiliate.partnerEvent?.provider || "").trim();
      const selected = Boolean(affiliate.partnerEvent && (provider || affiliate.partnerEvent?.offerName));
      const partnerOpened = Boolean(affiliate.partnerEvent);
      return [
        { label: "Sito", state: siteReached ? "done" : "skip", note: affiliate.navigationEvent ? "percorso dal sito registrato" : "sessione registrata" },
        { label: analyticsAffiliateServiceLabel(affiliate), state: serviceReached ? "done" : "idle", note: affiliate.pageEvent ? "pagina raggiunta" : affiliate.navigationEvent ? "clic navigazione registrato; arrivo non registrato" : partnerOpened ? "click partner registrato; arrivo non registrato" : "non registrata" },
        { label: provider || "Offerta", state: selected ? "done" : (serviceReached ? "miss" : "idle"), note: selected ? "selezionata" : "nessuna selezione" },
        { label: "Partner", state: partnerOpened ? "done" : (selected ? "miss" : "idle"), note: partnerOpened ? "redirect registrato" : "non registrato" },
      ];
    }

    const offerJourney = has("offer_card_clicked") || has("offer_click_locked") || has("lead_modal_opened") || has("otp_verified") || has("offer_verified_direct_redirect") || has("offer_request_started") || has("offer_request_failed");
    if (offerJourney) {
      const landing = has("landing_view");
      const selfService = has("landing_self_service_click");
      const assisted = has("landing_assisted_click");
      const pathEvent = [...ordered].reverse().find(item => String(item.eventType || "") === "comparison_path_selected");
      const comparison = has("comparison_started") || has("comparison_completed") || has("offers_rendered");
      const offers = has("offers_viewed");
      const reached = has("offers_reached");
      const legacy = ordered.some(item => item.eventType === "offers_rendered" && item.payload?.offersMeasurementVersion !== "141" && item.dataOrigin !== "landing_average_profile");
      const selectedEvent = analyticsCardClickedEvent(ordered) || analyticsSelectedOfferEvent(ordered);
      const provider = String(selectedEvent?.provider || [...ordered].reverse().find(item => item.provider)?.provider || "").trim();
      const verificationSeen = has("lead_modal_opened") || has("otp_request_started") || has("otp_sent") || has("otp_verify_started") || has("otp_verified");
      const verificationSent = has("otp_sent");
      const verified = has("otp_verified");
      const verification = analyticsVerificationCopy(ordered);
      const requestFailed = [...ordered].reverse().find(item => String(item.eventType || "") === "offer_request_failed");
      const commercialEvent = [...ordered].reverse().find(item => SESSION_COMMERCIAL_EVENTS.has(String(item.eventType || "")));
      const requestStarted = has("offer_verified_direct_redirect") || has("offer_request_started") || Boolean(commercialEvent) || Boolean(requestFailed);
      const lastExternal = [...ordered].reverse().find(item => String(item.eventType || "") === "offer_request_failed" || SESSION_COMMERCIAL_EVENTS.has(String(item.eventType || "")));
      const externalState = lastExternal && String(lastExternal.eventType || "") === "offer_request_failed" ? "error" : commercialEvent ? "done" : requestStarted ? "miss" : "idle";
      const externalNote = externalState === "error" ? "apertura non riuscita" : externalState === "done" ? "redirect registrato" : requestStarted ? "avvio registrato" : "non raggiunto";
      const pathLabel = journeyRouteName([...ordered].reverse().find(item=>item.journeyRoute)?.journeyRoute) || "Dati";
      const choiceLabel = selfService ? "Autonomia" : assisted ? "Guidato" : "Percorso";
      return [
        { label: "Landing", state: landing ? "done" : (comparison ? "skip" : "idle"), note: landing ? "raggiunta" : "non registrata" },
        { label: choiceLabel, state: (selfService || assisted) ? "done" : (landing ? "miss" : "idle"), note: selfService ? "continua da solo" : assisted ? "percorso guidato" : "scelta non registrata" },
        { label: pathLabel, state: pathEvent ? "done" : (comparison ? "skip" : "idle"), note: pathEvent ? (journeyRouteName(pathEvent.journeyRoute)||analyticsPathChoiceLabel(pathEvent.pathChoice)).toLowerCase() : comparison ? "modalità non distinta" : "non raggiunti" },
        { label: "Confronto", state: comparison ? "done" : (pathEvent ? "miss" : "idle"), note: comparison ? (has("comparison_completed")?"completato":"avviato") : "non raggiunto" },
        { label: "Classifica", state: reached || legacy ? "done" : "idle", note: reached ? "arrivo registrato" : legacy ? "criterio storico" : "arrivo non registrato" },
        { label: "Offerte viste", state: offers ? "done" : "idle", note: offers ? "visione registrata" : "nessun evento di visione" },
        { label: provider || "Offerta", state: selectedEvent ? "done" : (offers ? "miss" : "idle"), note: selectedEvent ? "card selezionata" : "nessuna selezione" },
        { label: verification.stage, state: verified ? "done" : (verificationSeen ? "miss" : "idle"), note: verified ? "completata" : verificationSent ? "codice inviato, in attesa di verifica" : verificationSeen ? "non completata" : "non richiesta" },
        { label: `Funnel ${provider || "fornitore"}`, state: externalState, note: externalNote },
      ];
    }

    const assistedOnly = has("landing_assisted_click") && !has("landing_self_service_click");
    const commercial = [...SESSION_COMMERCIAL_EVENTS].some(type => types.has(type));
    const landing = has("landing_view");
    const choice = has("landing_self_service_click") || has("landing_assisted_click");
    const comparison = has("comparison_started") || has("comparison_completed") || has("offers_rendered");
    const offers = has("offers_viewed");
      const reached = has("offers_reached");
      const legacy = ordered.some(item => item.eventType === "offers_rendered" && item.payload?.offersMeasurementVersion !== "141" && item.dataOrigin !== "landing_average_profile");
    return [
      { label: "Landing", state: landing ? "done" : (comparison || choice ? "skip" : "idle"), note: landing ? "raggiunta" : "non registrata" },
      { label: "CTA", state: choice ? "done" : (landing ? "miss" : "idle"), note: choice ? "scelta" : "nessuna scelta" },
      { label: "Confronto", state: comparison ? "done" : (assistedOnly ? "skip" : (choice || has("calculator_view") ? "miss" : "idle")), note: assistedOnly ? "non previsto" : (comparison ? "avviato" : "non raggiunto") },
      { label: "Classifica", state: reached || legacy ? "done" : assistedOnly ? "skip" : "idle", note: reached ? "arrivo registrato" : legacy ? "criterio storico" : "arrivo non registrato" },
      { label: "Offerte viste", state: offers ? "done" : assistedOnly ? "skip" : "idle", note: offers ? "visione registrata" : "nessun evento di visione" },
      { label: "Partner", state: commercial ? "done" : ((offers || assistedOnly) ? "miss" : "idle"), note: commercial ? "avviato" : ((offers || assistedOnly) ? "nessun passaggio" : "non raggiunto") },
    ];
  }

  function analyticsOfferDisplayName(item = {}) {
    const provider = String(item.provider || "").trim();
    const offerName = String(item.offerName || "").trim();
    const normalized = value => String(value || "").toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9à-ÿ]+/gi, " ").trim();
    if (provider && offerName && normalized(provider) === normalized(offerName)) return provider;
    if (offerName && provider && offerName.toLowerCase().startsWith(provider.toLowerCase())) return offerName;
    return [provider, offerName].filter(Boolean).join(" · ");
  }

  function analyticsOfferSelectionDetails(item = {}) {
    const rank = Number(item.displayRank ?? item.economyRank);
    const annualCost = Number(item.annualCost);
    const annualSaving = Number(item.annualDelta);
    return [
      Number.isFinite(rank) && rank > 0 ? `Posizione ${rank}` : "",
      Number.isFinite(annualCost) && annualCost > 0 ? `${formatMoney(annualCost)}/anno` : "",
      Number.isFinite(annualSaving) && Math.abs(annualSaving) > 0 ? `risparmio ${formatMoney(annualSaving)}/anno` : "",
    ].filter(Boolean).join(" · ");
  }

  function analyticsCardClickedEvent(rows = []) {
    return [...rows].reverse().find(item => String(item.eventType || "") === "offer_card_clicked" && (item.offerName || item.provider)) || null;
  }

  function analyticsSelectedOfferEvent(rows = []) {
    const priority = [
      "offer_switcho_redirect",
      "offer_redirect",
      "partner_funnel_opened",
      "offer_request_recorded",
      "offer_request_started",
      "offer_partner_consent_confirmed",
      "offer_consent_opened",
      "offer_click_locked",
      "switcho_landing_opened",
    ];
    const reversed = [...rows].reverse();
    for (const type of priority) {
      const match = reversed.find(item => String(item.eventType || "") === type && (item.offerName || item.provider));
      if (match) return match;
    }
    return null;
  }

  function analyticsRenderedOfferEvent(rows = []) {
    return [...rows].reverse().find(item => String(item.eventType || "") === "offers_rendered" && (item.offerName || item.provider)) || null;
  }

  function analyticsRenderedOfferDetails(item = {}) {
    const saving = Number(item.bestSaving);
    const annualCost = Number(item.annualCost);
    return [
      Number.isFinite(saving) && Math.abs(saving) > 0 ? `miglior risparmio ${formatMoney(saving)}` : "",
      Number.isFinite(annualCost) && annualCost > 0 ? `costo ${formatMoney(annualCost)}/anno` : "",
    ].filter(Boolean).join(" · ");
  }

  function analyticsSessionEventDescription(item = {}, sessionRows = []) {
    const type = String(item.eventType || "");
    if (OLI_EVENT_TYPES.has(type)) return oliEventDescription(item);
    const origin = item.dataOrigin ? staffDataOriginLabel(item) : "";
    const offers = Number(item.visibleOffersCount);
    const saving = Number(item.bestSaving);
    const providerOffer = analyticsOfferDisplayName(item);
    const offerSelectionDetails = analyticsOfferSelectionDetails(item);
    const pdfUploadSource = analyticsPdfUploadSourceLabel(item);
    const verification = analyticsVerificationCopy(Array.isArray(sessionRows) && sessionRows.length ? sessionRows : [item]);
    const descriptions = {
      landing_view: "Arrivo sul sito",
      landing_self_service_click: "Ha scelto il confronto in autonomia",
      landing_assisted_click: "Ha scelto il percorso guidato con Switcho",
      landing_free_app_click: "Ha scelto l’app gratuita",
      landing_premium_app_click: "Ha scelto l’app Premium",
      home_discovery_viewed: `Ha visualizzato l’area Scopri${item.placement ? ` · ${item.placement}` : ""}`,
      home_discovery_opened: `Ha aperto la sezione ${item.section || "Scopri"}`,
      home_discovery_clicked: `Ha selezionato ${item.item || "un collegamento"}${item.destination ? ` → ${item.destination}` : ""}`,
      navigation_link_clicked: `Ha usato la navigazione${item.item ? ` · ${item.item}` : ""}${item.destination ? ` → ${item.destination}` : ""}`,
      site_page_view: item.service === "internet_casa" ? "Ha aperto la pagina Internet casa" : item.service === "casa_smart" ? "Ha aperto la pagina Casa smart" : `Ha aperto ${item.page || "una pagina del sito"}`,
      site_action_clicked: `Ha selezionato ${item.item || "un’azione"}${item.destination ? ` → ${item.destination}` : ""}`,
      calculator_view: "Ha aperto il calcolatore",
      manual_known_consumption_selected: "Ha scelto di inserire consumi conosciuti",
      guided_three_questions_started: "Ha scelto ‘Rispondi a 3 domande’",
      guided_three_questions_completed: (() => {
        const people = Number(item.people);
        const applianceCount = Number(item.appliances);
        const heating = ({gas: "caldaia a gas", electric: "riscaldamento elettrico", central: "centralizzato", unknown: "altro / non conosciuto"})[String(item.heating || "")];
        const details = [
          Number.isInteger(people) && people >= 1 && people <= 5 ? `${people === 5 ? "5+" : people} persone` : "",
          item.appliances != null && Number.isInteger(applianceCount) && applianceCount >= 0 && applianceCount <= 3 ? `${applianceCount} apparecchi selezionati` : "",
          heating ? `riscaldamento ${heating}` : "",
          Number.isFinite(Number(item.estimatedKwh)) && item.estimatedKwh !== null && item.estimatedKwh !== undefined ? `${formatNumber(Number(item.estimatedKwh))} kWh/anno` : "",
          Number.isFinite(Number(item.estimatedSmc)) && item.estimatedSmc !== null && item.estimatedSmc !== undefined ? `${formatNumber(Number(item.estimatedSmc))} Smc/anno` : "",
        ].filter(Boolean);
        return `Ha completato le 3 domande${details.length ? `: ${details.join(" · ")}` : ""}`;
      })(),
      comparison_path_selected: `Ha scelto ${journeyRouteName(item.journeyRoute) || analyticsPathChoiceLabel(item.pathChoice)}`,
      comparison_started: origin ? `Confronto avviato con ${origin}` : "Confronto avviato",
      comparison_completed: Number.isFinite(saving) && Math.abs(saving) > 0 ? `Confronto completato · risparmio stimato ${formatMoney(saving)}` : "Confronto completato",
      offers_reached: "Classifica effettivamente entrata nel viewport",
      offers_viewed: `Nome e prezzo visibili per almeno 1 s ciascuno${providerOffer ? ` · ${providerOffer}` : ""}`,
      offers_rendered: `${Number.isFinite(offers) && offers > 0 ? `${offers} offerte generate` : "Classifica generata"}${providerOffer ? ` · migliore: ${providerOffer}` : ""}${Number.isFinite(saving) && Math.abs(saving) > 0 ? ` · miglior risparmio ${formatMoney(saving)}` : ""}`,
      assistance_prompt_shown: "Suggerimento automatico di assistenza mostrato",
      assistance_prompt_closed: "Suggerimento di assistenza chiuso",
      assistance_guide_opened: "Ha aperto la guida di assistenza",
      assistance_callback_started: "Ha avviato la richiesta di richiamata",
      assistance_callback_verified: "Richiamata verificata",
      offers_bill_prompt_shown: "Popup automatico effettivamente visualizzato",
      offers_bill_prompt_accepted: "Ha accettato il popup automatico",
      offers_bill_prompt_closed: "Ha chiuso il popup automatico",
      offers_bill_prompt_dismissed: "Ha chiuso l’invito alla personalizzazione",
      business_calculation_completed: `Calcolo business completato · ${formatNumber(item.rankingOffersCount || 0)} offerte generate (viewport non misurata)`,
      offers_bill_prompt_clicked: pdfUploadSource ? `Ha scelto di caricare la bolletta da ${pdfUploadSource}` : "Ha scelto di caricare la bolletta dalle offerte",
      pdf_picker_opened: `Ha aperto il selettore della bolletta${pdfUploadSource ? ` · da ${pdfUploadSource}` : ""}`,
      pdf_file_selected: `Ha selezionato ${Number(item.acceptedCount || item.selectedCount || 0) || "un"} file PDF${pdfUploadSource ? ` · da ${pdfUploadSource}` : ""}`,
      pdf_analysis_started: `Ha avviato la lettura della bolletta${pdfUploadSource ? ` · caricata da ${pdfUploadSource}` : ""}`,
      pdf_analysis_completed: item.analysisStatus
        ? `Lettura bolletta: ${pdfStatusLabel(item.analysisStatus)}${pdfEventDiagnosticReason(item) ? ` · ${pdfEventDiagnosticReason(item)}` : ""}${pdfUploadSource ? ` · origine ${pdfUploadSource}` : ""}`
        : `Lettura della bolletta completata${pdfUploadSource ? ` · origine ${pdfUploadSource}` : ""}`,
      pdf_analysis_interrupted: `Lettura bolletta interrotta${pdfEventDiagnosticReason(item) ? ` · ${pdfEventDiagnosticReason(item)}` : ""}${pdfUploadSource ? ` · origine ${pdfUploadSource}` : ""}`,
      bill_photo_camera_opened: "Ha aperto la fotocamera per leggere la bolletta",
      bill_photo_gallery_opened: "Ha aperto la galleria per scegliere una foto della bolletta",
      bill_photo_selected: `Ha selezionato una foto della bolletta${item.inputSource ? ` · ${item.inputSource === "camera" ? "fotocamera" : "galleria"}` : ""}`,
      bill_photo_analysis_started: "Ha avviato la lettura IA della foto",
      bill_photo_analysis_completed: item.analysisStatus === "success"
        ? "Foto letta: dati sufficienti per il confronto"
        : item.analysisStatus === "success_missing_data"
          ? `Foto letta: ${Number(item.missingFieldCount || 0) || "alcuni"} dati mancanti`
          : item.analysisStatus === "unreadable" ? "Foto non leggibile" : "Lettura foto completata",
      bill_photo_analysis_failed: "Lettura foto non riuscita",
      bill_photo_comparison_auto_started: "Dati foto completi: confronto avviato automaticamente",
      pdf_data_confirmed: "Ha confermato i dati letti dalla bolletta",
      article_view: item.articleTitle ? `Ha visualizzato l’articolo “${item.articleTitle}”${item.articleCategory ? ` · ${item.articleCategory}` : ""}` : `Ha visualizzato l’articolo ${item.articleSlug || ""}`.trim(),
      cookie_consent_choice: item.consentAction === "accept" ? "Ha accettato i cookie dal banner Iubenda" : item.consentAction === "reject" ? "Ha rifiutato i cookie dal banner Iubenda" : "Ha aperto le preferenze cookie Iubenda",
      lead_modal_opened: verification.opened,
      otp_request_started: verification.requested,
      otp_sent: verification.sent,
      otp_verify_started: verification.started,
      otp_verified: verification.verified,
      otp_verify_failed: verification.failed,
      offer_card_clicked: providerOffer ? `Ha cliccato la card ${providerOffer}` : "Ha cliccato una card offerta",
      offer_click_locked: providerOffer ? `Ha selezionato ${providerOffer}` : "Ha selezionato un’offerta",
      offer_consent_opened: providerOffer ? `Ha aperto il consenso per ${providerOffer}` : "Ha aperto il consenso dell’offerta",
      offer_partner_consent_confirmed: "Consenso partner confermato",
      offer_request_started: "Richiesta dell’offerta avviata",
      offer_verified_direct_redirect: providerOffer
        ? `Dopo la verifica ha avviato direttamente il percorso verso ${providerOffer}`
        : "Dopo la verifica ha avviato direttamente il percorso verso l’offerta scelta",
      offer_request_recorded: "Richiesta dell’offerta registrata",
      offer_request_failed: "Richiesta dell’offerta non riuscita",
      offer_switcho_redirect: providerOffer
        ? `Ha scelto ${providerOffer} → Switcho${offerSelectionDetails ? ` · ${offerSelectionDetails}` : ""}`
        : "Ha scelto un’offerta con destinazione Switcho",
      switcho_landing_opened: providerOffer
        ? `Landing Switcho aperta dopo la scelta di ${providerOffer}${offerSelectionDetails ? ` · ${offerSelectionDetails}` : ""}`
        : "Apertura della landing Switcho avviata",
      offer_redirect: providerOffer
        ? `Passaggio verso il partner per ${providerOffer}${offerSelectionDetails ? ` · ${offerSelectionDetails}` : ""}`
        : "Passaggio verso il partner avviato",
      partner_funnel_opened: providerOffer
        ? `Ha selezionato ${providerOffer} e aperto il partner`
        : "Percorso partner aperto",
      assistance_switcho_redirect: "Passaggio da assistenza verso Switcho avviato",
      business_switcho_requested: "Passaggio business verso Switcho avviato",
    };
    if (descriptions[type]) return descriptions[type];
    const values = analyticsEventValueText(item);
    return [origin, providerOffer, values !== "—" ? values : ""].filter(Boolean).join(" · ") || "Evento registrato";
  }

  function analyticsPathChoiceLabel(value = "") {
    const key = String(value || "").toLowerCase();
    return key === "pdf" ? "PDF" : key === "manual" ? "Inserimento manuale" : key === "average" ? "Profilo medio ARERA" : key || "Percorso";
  }

  function analyticsPathTriggerLabel(value = "") {
    const key = String(value || "").trim().toLowerCase();
    const labels = {
      desktop_choice: "scelta esplicita dal selettore desktop",
      mobile_fast_choice: "scelta esplicita dal selettore mobile",
      comparison_submit: "impostato al comando Vedi le offerte",
      pdf_picker: "apertura del selettore PDF",
      pdf_file_selected: "selezione del file PDF",
      offers_personalization: "personalizzazione delle offerte",
      offer_card: "card di una specifica offerta",
      optional_offer_card: "card per confrontare un’offerta specifica",
      pending_gas_followup: "richiesta della seconda bolletta gas",
      pending_luce_followup: "richiesta della seconda bolletta luce",
      mobile_pdf_followup: "passo successivo PDF mobile",
      guided_assistant: "assistente guidato",
    };
    return labels[key] || (key ? `trigger ${key}` : "");
  }

  function analyticsReadableSignature(item = {}) {
    return [
      item.eventType, item.pathChoice, item.dataOrigin, item.analysisStatus, item.diagnosticCode,
      item.offerId, item.articleSlug, item.consentAction, item.visibleOffersCount, item.bestSaving,
      item.destinationType, item.destination, item.item, item.section, item.service, item.actionKind, item.page, item.reason, item.trigger, item.pdfUploadSource, item.pdfUploadOfferId, item.context, item.placement,
    ].map(value => String(value ?? "")).join("|");
  }

  function analyticsReadableGenericActionRedundant(item = {}, rows = []) {
    if (String(item.eventType || "") !== "site_action_clicked") return false;
    const seq = analyticsEventSequence(item);
    if (seq === null) return false;
    return rows.some(other => {
      if (other === item || String(other.eventType || "") === "site_action_clicked") return false;
      if (!SESSION_MAIN_EVENT_TYPES.has(String(other.eventType || ""))) return false;
      const otherSeq = analyticsEventSequence(other);
      return otherSeq !== null && Math.abs(otherSeq - seq) <= 2;
    });
  }

  function analyticsReadableEventTone(item = {}) {
    const type = String(item.eventType || "");
    if (["offer_request_failed", "otp_verify_failed", "bill_photo_analysis_failed"].includes(type)) return "error";
    if (["pdf_analysis_interrupted", "offer_partner_consent_missing", "otp_failed", "otp_failed_preview_fallback"].includes(type)) return "warn";
    if ([
      "landing_view", "landing_self_service_click", "landing_assisted_click", "calculator_view", "comparison_path_selected",
      "manual_known_consumption_selected", "guided_three_questions_started", "guided_three_questions_completed",
      "comparison_started", "comparison_completed", "offers_rendered", "offers_reached", "offers_viewed", "pdf_analysis_completed", "pdf_data_confirmed",
      "offer_card_clicked", "offer_click_locked", "lead_modal_opened", "otp_request_started", "otp_sent", "otp_verified",
      "offer_verified_direct_redirect", "offers_unlocked", "offer_partner_consent_confirmed", "offer_request_recorded", "offer_switcho_redirect",
      "switcho_landing_opened", "provider_site_redirect", "offer_redirect", "partner_funnel_opened"
    ].includes(type)) return "ok";
    if (type.startsWith("assistance_prompt_")) return "warn";
    return "info";
  }

  function analyticsReadableSessionRows(rows = []) {
    const main = rows.filter(item => String(item.eventType || "") !== "session_engagement");
    const out = [];
    let previousPath = "";
    main.forEach(item => {
      let description = analyticsSessionEventDescription(item, rows);
      if (String(item.eventType || "") === "comparison_path_selected") {
        const currentPath = analyticsPathChoiceLabel(item.pathChoice);
        const trigger = analyticsPathTriggerLabel(item.trigger);
        if (previousPath && currentPath && previousPath !== currentPath) {
          description = `Passaggio percorso: ${previousPath} → ${currentPath}${trigger ? ` · ${trigger}` : ""}`;
        } else {
          description = `Percorso impostato: ${currentPath}${trigger ? ` · ${trigger}` : ""}`;
        }
        previousPath = currentPath || previousPath;
      }
      const signature = analyticsReadableSignature(item);
      const last = out[out.length - 1];
      if (last && last.signature === signature) {
        last.items.push(item);
        return;
      }
      out.push({ signature, item, items: [item], description });
    });
    return out;
  }

  function analyticsNarrativeGapText(rows = []) {
    const sequenced = rows
      .map(item => ({ seq: analyticsEventSequence(item), time: analyticsEventTime(item.clientTimestamp || item.createdAt) }))
      .filter(entry => entry.seq !== null)
      .sort((a, b) => a.seq - b.seq);
    if (sequenced.length < 2) return "";
    const unsequenced = rows
      .filter(item => analyticsEventSequence(item) === null)
      .map(item => analyticsEventTime(item.clientTimestamp || item.createdAt))
      .filter(value => value !== null);
    const missing = [];
    for (let i = 1; i < sequenced.length; i += 1) {
      const previous = sequenced[i - 1];
      const current = sequenced[i];
      if (current.seq <= previous.seq + 1) continue;
      const bridgedByLegacyEvent = previous.time !== null && current.time !== null
        && unsequenced.some(time => time >= previous.time && time <= current.time);
      if (bridgedByLegacyEvent) continue;
      for (let value = previous.seq + 1; value < current.seq && missing.length < 30; value += 1) missing.push(value);
      if (missing.length >= 30) break;
    }
    if (!missing.length) return "";
    const shown = missing.slice(0, 12).map(value => `#${value}`).join(", ");
    return `Nel tracciato disponibile non risultano le sequenze numerate ${shown}${missing.length > 12 ? " e altre" : ""}. Non è possibile dedurre quali azioni, se presenti, non siano state registrate.`;
  }

  function analyticsNarrativePdfQuality(rows = []) {
    const completed = [...rows].reverse().find(item => String(item.eventType || "") === "pdf_analysis_completed");
    if (!completed) return null;
    const diagnosticRow = [...rows].reverse().find(item => Array.isArray(item.pdfFieldDiagnostics) && item.pdfFieldDiagnostics.length);
    const fields = Array.isArray(diagnosticRow?.pdfFieldDiagnostics) ? diagnosticRow.pdfFieldDiagnostics : [];
    const privacyMissing = fields.filter(field => field.status === "mancante" && field.statusReason === "non_estratto_per_policy_privacy_lettore");
    const comparisonCritical = new Set([
      "consumo_luce_kwh", "consumo_gas_smc",
      "prezzo_luce_eur_kwh", "prezzo_gas_eur_smc",
      "quota_fissa_vendita_luce_eur_anno", "quota_fissa_vendita_gas_eur_anno",
    ]);
    const criticalProblems = fields.filter(field => comparisonCritical.has(String(field.field || "")) && ["mancante", "parziale", "da_verificare"].includes(String(field.status || "")));
    const otherProblems = fields.filter(field => ["mancante", "parziale", "da_verificare"].includes(String(field.status || "")) && !privacyMissing.includes(field) && !criticalProblems.includes(field));
    return { completed, fields, privacyMissing, criticalProblems, otherProblems };
  }

  function analyticsSessionNarrative(rows = []) {
    if (!Array.isArray(rows) || !rows.length) return [];
    const ordered = rows.slice().sort(compareAnalyticsEventOrder);
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const source = analyticsSourceLabel(first.trafficSource || "");
    const attribution = ordered.find(item => item.trafficCampaign || item.trafficTerm || item.trafficReferrer) || first;
    const paragraphs = [];
    const affiliate = analyticsAffiliateRoute(ordered);
    let intro = `La sessione entra da ${source || "provenienza non determinata"}`;
    if (attribution.trafficTerm) intro += ` con keyword “${attribution.trafficTerm}”`;
    else if (attribution.trafficReferrer) intro += ` con referrer ${attribution.trafficReferrer}`;
    intro += ` e registra ${ordered.length} eventi tra ${formatDate(first.clientTimestamp || first.createdAt)} e ${formatDate(last.clientTimestamp || last.createdAt)}.`;
    paragraphs.push({ text: intro, tone: "info" });

    const articles = ordered.filter(item => String(item.eventType || "") === "article_view");
    if (articles.length) {
      const titles = [...new Set(articles.map(item => item.articleTitle || item.articleSlug).filter(Boolean))];
      paragraphs.push({ text: `Prima o durante il percorso ha visualizzato ${articles.length} articolo${articles.length === 1 ? "" : "i"}${titles.length ? `: ${titles.map(title => `“${title}”`).join(", ")}` : ""}.`, tone: "info" });
    }

    const cookie = [...ordered].reverse().find(item => String(item.eventType || "") === "cookie_consent_choice");
    if (cookie) paragraphs.push({ text: `Scelta cookie Iubenda registrata: ${cookie.consentAction === "accept" ? "accetta" : cookie.consentAction === "reject" ? "rifiuta" : "apre le preferenze"}.`, tone: "info" });

    // Il vecchio percorso V125 può essere riconosciuto da dataOrigin, anche
    // se gli eventi specifici sono stati respinti prima dell'aggiornamento API.
    const guidedOrigin = ordered.some(item => ["comparison_started", "offers_rendered", "comparison_completed"].includes(String(item.eventType || "")) && String(item.dataOrigin || "") === "guided_three_questions");
    const guidedCompleted = ordered.some(item => String(item.eventType || "") === "guided_three_questions_completed");
    if (guidedOrigin && !guidedCompleted) paragraphs.push({ text: "Percorso 3 domande riconosciuto dai dati del confronto; le singole risposte non sono registrate in questa sessione.", tone: "info" });
    const pathRows = ordered.filter(item => String(item.eventType || "") === "comparison_path_selected");
    if (pathRows.length) {
      const pathLabels = pathRows.map(item => journeyRouteName(item.journeyRoute)||analyticsPathChoiceLabel(item.pathChoice)).filter(Boolean);
      const compactPaths = pathLabels.filter((label, index) => index === 0 || label !== pathLabels[index - 1]);
      if (compactPaths.length === 1) paragraphs.push({ text: `Percorso di confronto registrato: ${compactPaths[0]}.`, tone: "info" });
      else if (compactPaths.length > 1) paragraphs.push({ text: `Ha cambiato percorso durante la stessa sessione: ${compactPaths.join(" → ")}. Il cambio viene mantenuto nella cronologia e non viene interpretato come una nuova sessione.`, tone: "warn" });
    }

    const pdfSelections = ordered.filter(item => String(item.eventType || "") === "pdf_file_selected");
    if (pdfSelections.length) {
      const sources = [...new Set(pdfSelections.map(analyticsPdfUploadSourceLabel).filter(Boolean))];
      if (sources.length === 1) paragraphs.push({ text: `Il file PDF è stato selezionato da ${sources[0]}.`, tone: "info" });
      else if (sources.length > 1) paragraphs.push({ text: `Nella sessione i PDF sono stati caricati da ingressi diversi: ${sources.join(" → ")}.`, tone: "info" });
    }

    const pdfStart = ordered.find(item => String(item.eventType || "") === "pdf_analysis_started");
    const pdfQuality = analyticsNarrativePdfQuality(ordered);
    if (pdfStart && pdfQuality?.completed) {
      const end = pdfQuality.completed;
      const startMs = analyticsEventTime(pdfStart.clientTimestamp || pdfStart.createdAt);
      const endMs = analyticsEventTime(end.clientTimestamp || end.createdAt);
      const elapsed = startMs !== null && endMs !== null && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : null;
      let pdfText = `La lettura PDF termina come “${pdfStatusLabel(end.analysisStatus || "unknown")}"${elapsed !== null ? ` dopo circa ${formatDurationSeconds(elapsed)}` : ""}.`;
      if (pdfQuality.criticalProblems.length) {
        pdfText += ` Restano problematici per il confronto: ${pdfQuality.criticalProblems.map(field => field.field).join(", ")}.`;
      } else if (pdfQuality.fields.length) {
        pdfText += " I dati economici essenziali tracciati non risultano mancanti o da verificare.";
      }
      if (pdfQuality.privacyMissing.length) pdfText += ` ${pdfQuality.privacyMissing.length} campi personali risultano non estratti per policy privacy del lettore, non per errore di lettura.`;
      if (pdfQuality.otherProblems.length) pdfText += ` Altri ${pdfQuality.otherProblems.length} campi sono mancanti, parziali o da verificare.`;
      paragraphs.push({ text: pdfText, tone: pdfQuality.criticalProblems.length ? "warn" : "info" });

      const duringPdf = ordered.filter(item => {
        const type = String(item.eventType || "");
        if (!["comparison_started", "comparison_completed", "offers_rendered", "offers_reached", "offers_viewed", "comparison_path_selected"].includes(type)) return false;
        const at = analyticsEventTime(item.clientTimestamp || item.createdAt);
        return startMs !== null && endMs !== null && at !== null && at > startMs && at < endMs;
      });
      if (duringPdf.length) paragraphs.push({ text: `Durante l’attesa della lettura PDF risultano anche ${duringPdf.length} eventi di confronto/percorso: la sessione quindi non è rimasta ferma sull’analisi.`, tone: "warn" });

      const nextComparison = ordered.find(item => String(item.eventType || "") === "comparison_started" && compareAnalyticsEventOrder(item, end) > 0);
      const hasExplicitConfirmation = ordered.some(item => String(item.eventType || "") === "pdf_data_confirmed" && compareAnalyticsEventOrder(item, end) > 0 && (!nextComparison || compareAnalyticsEventOrder(item, nextComparison) < 0));
      if (nextComparison && String(end.analysisStatus || "") === "success_missing_data" && !hasExplicitConfirmation) {
        const nextMs = analyticsEventTime(nextComparison.clientTimestamp || nextComparison.createdAt);
        const gap = endMs !== null && nextMs !== null && nextMs >= endMs ? Math.round((nextMs - endMs) / 1000) : null;
        paragraphs.push({ text: `Dopo l’esito PDF con dati mancanti il confronto riparte${gap !== null ? ` circa ${formatDurationSeconds(gap)} dopo` : ""}, ma nel tracciato disponibile non compare un evento esplicito che spieghi come siano stati completati o sostituiti quei dati. Questo passaggio resta non determinabile.`, tone: "warn" });
      }
    }

    const offers = [...ordered].reverse().find(item => String(item.eventType || "") === "offers_rendered");
    if (offers) {
      const count = Number(offers.visibleOffersCount);
      const saving = Number(offers.bestSaving);
      const bestOffer = analyticsOfferDisplayName(offers);
      paragraphs.push({ text: `La classifica viene generata${Number.isFinite(count) && count > 0 ? `: ${count} offerte` : ""}${bestOffer ? `, migliore calcolata ${bestOffer}` : ""}${Number.isFinite(saving) && Math.abs(saving) > 0 ? `, miglior risparmio indicato ${formatMoney(saving)}` : ""}.`, tone: "info" });
    }

    if (ordered.some(item => item.eventType === "offers_viewed")) paragraphs.push({ text: "Nome e prezzo della stessa offerta sono risultati visibili ciascuno per almeno un secondo.", tone: "info" });
    else if (offers && offers.payload?.offersMeasurementVersion !== "141") paragraphs.push({ text: "Arrivo secondo il criterio storico: la viewport non era misurata.", tone: "info" });
    const verification = analyticsVerificationCopy(ordered);
    if (ordered.some(item => String(item.eventType || "") === "otp_verified")) {
      paragraphs.push({
        text: `${verification.verified}. ${verification.channel ? `Il canale registrato è ${verification.channel === "email" ? "email" : "SMS / numero"}.` : "Il vecchio evento non registra il canale, quindi il gestionale non lo deduce."}`,
        tone: "info"
      });
    }

    const requestFailed = [...ordered].reverse().find(item => String(item.eventType || "") === "offer_request_failed");
    if (requestFailed) {
      const failedProvider = String(requestFailed.provider || analyticsSelectedOfferEvent(ordered)?.provider || "").trim();
      paragraphs.push({ text: `Dopo i passaggi precedenti è registrato il tentativo di apertura del funnel${failedProvider ? ` ${failedProvider}` : " del fornitore"}, ma la richiesta non è riuscita${requestFailed.reason ? ` · ${String(requestFailed.reason).split(" · ")[0]}` : ""}.`, tone: "error" });
    }

    const commercial = ordered.find(item => SESSION_COMMERCIAL_EVENTS.has(String(item.eventType || "")));
    if (affiliate?.partnerEvent) {
      const serviceLabel = analyticsAffiliateServiceLabel(affiliate);
      const provider = String(affiliate.partnerEvent.provider || "").trim();
      if (!affiliate.navigationEvent && !affiliate.pageEvent) {
        paragraphs.push({ text: `Il click di ingresso verso ${serviceLabel} non era registrato nel tracking storico; il passaggio partner proviene però dalla pagina ${affiliate.partnerEvent.page || serviceLabel}, quindi quella pagina risulta certamente raggiunta.`, tone: "info" });
      } else {
        paragraphs.push({ text: `Percorso servizio registrato: ${serviceLabel} raggiunto${affiliate.navigationEvent ? " dal sito" : ""}.`, tone: "info" });
      }
      paragraphs.push({ text: `${provider ? `${provider} selezionato` : "Offerta selezionata"}: apertura del partner registrata correttamente.`, tone: "info" });
    } else if (commercial) paragraphs.push({ text: `È registrato un passaggio commerciale/partner: ${analyticsSessionEventDescription(commercial, ordered)}.`, tone: "info" });
    else if (!requestFailed && offers) paragraphs.push({ text: "Non risulta un passaggio finale verso partner/Switcho dopo le offerte nel tracciato disponibile.", tone: "warn" });

    const gapText = analyticsNarrativeGapText(ordered);
    if (gapText) paragraphs.push({ text: gapText, tone: "warn" });
    return paragraphs;
  }

  function renderAnalyticsSessionNarrative(rows = []) {
    const target = byId("analyticsSessionNarrative");
    if (!target) return;
    clear(target);
    const paragraphs = analyticsSessionNarrative(rows);
    target.append(
      node("strong", { text: "Sintesi automatica della sessione" }),
      node("small", { text: "Costruita solo dagli eventi registrati. Quando un passaggio non è dimostrabile, viene indicato esplicitamente come non determinabile." })
    );
    const body = node("div", { className: "analytics-session-narrative-body" });
    if (!paragraphs.length) body.append(node("p", { className: "info", text: "Dati insufficienti per costruire una sintesi affidabile." }));
    else paragraphs.forEach(item => body.append(node("p", { className: item.tone || "info", text: item.text })));
    target.append(body);
  }

  function analyticsCsvCell(value) {
    const normalized = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return `"${normalized.replace(/"/g, '""')}"`;
  }

  async function downloadAnalyticsMappedCsv(rows = [], filename = "offertalogica-eventi.csv", auditScope = "analytics_session") {
    const safeRows = Array.isArray(rows) ? rows.filter(Boolean) : [];
    if (!safeRows.length) {
      setMessage("info", "Nessun evento da esportare.");
      return;
    }
    const preferred = ["id", "eventType", "eventLabel", "createdAt", "clientTimestamp", "sessionEventSeq", "sessionId", "page", "trafficSource", "trafficCampaign", "trafficTerm", "dataOrigin", "leadId"];
    const keys = new Set();
    safeRows.forEach(row => Object.keys(row || {}).forEach(key => { if (key !== "payload") keys.add(key); }));
    const headers = [...preferred.filter(key => keys.has(key)), ...[...keys].filter(key => !preferred.includes(key)).sort(), "payload_json"];
    const lines = [headers.map(analyticsCsvCell).join(";")];
    safeRows.forEach(row => {
      const values = headers.map(key => key === "payload_json" ? row.payload || {} : row[key]);
      lines.push(values.map(analyticsCsvCell).join(";"));
    });
    if (typeof recordExportAudit === "function") await recordExportAudit(auditScope, { targetId: safeRows[0]?.sessionId || safeRows[0]?.id || null, metadata: { rows: safeRows.length } }).catch(() => {});
    const blob = new Blob(["\ufeff" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = node("a", { attrs: { href: url, download: filename } });
    document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    setMessage("success", `CSV generato: ${safeRows.length} eventi.`);
  }

  // Letture foto del calcolatore pubblico: esclusivamente eventi bill_photo_*,
  // separati dagli archivi PDF e da tutti i flussi Premium.
  const PUBLIC_PHOTO_MISSING_LABELS = Object.freeze({
    "in-gas-cons-att": "Consumo gas della tariffa attuale",
    "in-gas-prezzo-att": "Prezzo gas della tariffa attuale",
    "in-gas-fisso-att": "Quota fissa gas della tariffa attuale",
    "in-luce-cons-att": "Consumo luce della tariffa attuale",
    "in-luce-prezzo-att": "Prezzo luce della tariffa attuale",
    "in-luce-fisso-att": "Quota fissa luce della tariffa attuale",
  });

  function publicPhotoMissingFields(value) {
    let values = value;
    if (typeof value === "string") {
      try { values = JSON.parse(value); } catch { values = []; }
    }
    if (!Array.isArray(values)) return [];
    return [...new Set(values.filter(item => typeof item === "string").map(item => item.trim()).filter(item =>
      /^in-(?:gas|luce)-[a-z0-9-]{1,60}$/.test(item)
      && !/(?:pod|pdr|indirizz|codice|fiscale|intestatario|cliente|nome|cognome|iban|telefono|email)/i.test(item)
    ))].slice(0, 80);
  }

  function publicPhotoStatusLabel(value) {
    const key = String(value || "").toLowerCase();
    return ({
      success: "Lettura riuscita: nessun campo essenziale mancante segnalato",
      success_missing_data: "Lettura parziale: dati essenziali mancanti",
      unreadable: "Foto non leggibile",
      failed: "Lettura non riuscita",
    })[key] || "Esito non registrato";
  }

  function publicPhotoSourceLabel(source) {
    return source === "camera" ? "Fotocamera" : source === "gallery" ? "Galleria" : "Origine non registrata";
  }

  // I nomi fornitore possono arrivare da campi liberi; usare solo valori
  // riconosciuti per non riportare nominativi personali nella diagnostica.
  function publicPhotoSupplierLabel(value) {
    const key = String(value || "").trim().toLowerCase();
    const known = {
      hera: "Hera", enel: "Enel", "enel energia": "Enel Energia",
      eon: "E.ON", "e.on": "E.ON", "e.on energia": "E.ON Energia",
      a2a: "A2A", plenitude: "Plenitude", eni: "Eni",
      edison: "Edison", iren: "Iren", engie: "Engie",
      sorgenia: "Sorgenia", pulsee: "Pulsee", acea: "Acea",
      illumia: "Illumia", nen: "NeN", octopus: "Octopus Energy",
      "octopus energy": "Octopus Energy", wekiwi: "Wekiwi",
      "servizio elettrico nazionale": "Servizio Elettrico Nazionale",
    };
    return known[key] || (key ? "Fornitore non riconosciuto (testo libero omesso)" : "");
  }

  function analyticsPublicPhotoSessionModel(rows = []) {
    const ordered = [...rows].sort(compareAnalyticsEventOrder);
    const photo = ordered.filter(item => String(item.eventType || "").startsWith("bill_photo_"));
    if (!photo.length) return null;
    const serverDiagnostics = photo.filter(item => item.eventType === "bill_photo_server_diagnostic");
    const attemptIdOf = item => String(item?.photoAttemptId || item?.payload?.photoAttemptId || "").trim();
    const counts = { camera: 0, gallery: 0, selected: 0, started: 0, completed: 0, failed: 0 };
    const attempts = [];
    for (const item of photo) {
      switch (item.eventType) {
        case "bill_photo_camera_opened": counts.camera++; break;
        case "bill_photo_gallery_opened": counts.gallery++; break;
        case "bill_photo_selected": counts.selected++; break;
        case "bill_photo_analysis_started":
          counts.started++;
          attempts.push({ started: item, ended: null, source: item.inputSource || "", attemptId: attemptIdOf(item) });
          break;
        case "bill_photo_analysis_completed":
        case "bill_photo_analysis_failed": {
          if (item.eventType === "bill_photo_analysis_completed") counts.completed++;
          else counts.failed++;
          const id = attemptIdOf(item);
          const pending = id
            ? attempts.find(attempt => !attempt.ended && attempt.attemptId === id)
            : attempts.find(attempt => !attempt.ended);
          if (pending) {
            pending.ended = item;
            if (id) pending.attemptId = id;
            if (!pending.source) pending.source = item.inputSource || "";
          } else attempts.push({ started: null, ended: item, source: item.inputSource || "", attemptId: id });
          break;
        }
        default: break;
      }
    }
    for (const diagnostic of serverDiagnostics) {
      const id = attemptIdOf(diagnostic);
      const matching = id ? attempts.find(attempt => attempt.attemptId === id) : null;
      if (matching) matching.server = diagnostic;
      else attempts.push({ started: null, ended: null, server: diagnostic, source: diagnostic.payload?.inputSource || "", attemptId: id });
    }
    // Un confronto può partire dopo una lettura incompleta anche con dati manuali
    // o stimati: non attribuire automaticamente alla foto i valori registrati dopo.
    const comparisons = ordered.filter(item => item.eventType === "comparison_started" && item.journeyRoute === "photo");
    const completed = ordered.filter(item => item.eventType === "comparison_completed" && item.journeyRoute === "photo");
    const offers = ordered.filter(item => item.eventType === "offers_rendered" && item.journeyRoute === "photo");
    const latestInputs = comparisons[comparisons.length - 1] || null;
    const mostOffers = offers.reduce((max, item) => {
      const value = Number(item.visibleOffersCount ?? item.rankingOffersCount);
      return Number.isFinite(value) && value > max ? value : max;
    }, 0);
    return { attempts, counts, comparisons: comparisons.length, completed: completed.length,
      offerLegacy: offers.filter(item => item.payload?.offersMeasurementVersion !== "141").length, offerReached: ordered.filter(item => item.eventType === "offers_reached" && item.journeyRoute === "photo").length,
      offerViews: ordered.filter(item => item.eventType === "offers_viewed" && item.journeyRoute === "photo").length, mostOffers, latestInputs, economicRows: [...offers, ...completed] };
  }

  function renderAnalyticsSessionPhotoDiagnostics(rows = []) {
    const target = byId("analyticsSessionPhotoDiagnostics");
    if (!target) return;
    clear(target);
    const model = analyticsPublicPhotoSessionModel(rows);
    if (!model) { target.hidden = true; return; }
    target.hidden = false;
    const details = node("details", { className: "analytics-pdf-diagnostics-details" });
    const summary = node("summary", { className: "analytics-pdf-diagnostics-head" }, [
      node("span", {}, [
        node("strong", { text: `Letture foto bolletta · calcolatore pubblico — ${model.attempts.length} tentativ${model.attempts.length === 1 ? "o" : "i"}` }),
        node("small", { text: "Diagnostica separata da Premium e dagli archivi PDF; ogni tentativo compare una sola volta." }),
      ]),
    ]);
    const content = node("div", { className: "analytics-pdf-diagnostics-content" });
    details.append(summary, content);
    const fillDetails = () => {
      if (details.dataset.loaded === "1") return;
      details.dataset.loaded = "1";
      content.append(node("p", { text: `Fotocamera aperta ${model.counts.camera} volte · Galleria aperta ${model.counts.gallery} volte · Foto selezionate ${model.counts.selected} · Letture avviate ${model.counts.started} · Terminate ${model.counts.completed} · Fallite ${model.counts.failed}.` }));
      if (!model.attempts.length) content.append(node("p", { text: "Sono registrate aperture o selezioni, ma nessuna lettura avviata o terminata." }));
      model.attempts.forEach((attempt, index) => {
        const item = attempt.ended || attempt.started || attempt.server || {};
        const status = attempt.ended?.analysisStatus || attempt.server?.analysisStatus || (attempt.ended?.eventType === "bill_photo_analysis_failed" ? "failed" : "");
        const missing = publicPhotoMissingFields(attempt.ended?.missingFields);
        const reportedCount = Number(attempt.ended?.missingFieldCount);
        const missingCount = Number.isFinite(reportedCount) && reportedCount >= 0 ? reportedCount : missing.length;
        const startAt = Date.parse(attempt.started?.clientTimestamp || attempt.started?.createdAt || "");
        const endAt = Date.parse(attempt.ended?.clientTimestamp || attempt.ended?.createdAt || "");
        const seconds = Number.isFinite(startAt) && Number.isFinite(endAt) && endAt >= startAt ? (endAt - startAt) / 1000 : null;
        const block = node("div", { className: "analytics-session-event readable" }, [
          node("strong", { text: `Tentativo ${index + 1} · ${publicPhotoSourceLabel(attempt.source)}` }),
          node("small", { text: `Inizio: ${attempt.started ? formatDate(attempt.started.clientTimestamp || attempt.started.createdAt) : "non registrato"} · Fine: ${attempt.ended ? formatDate(attempt.ended.clientTimestamp || attempt.ended.createdAt) : "non registrata"}${seconds !== null ? ` · Durata lettura: ${Math.round(seconds)} s` : ""}` }),
          node("strong", { text: attempt.ended || attempt.server ? publicPhotoStatusLabel(status) : "Esito assente: lettura avviata senza evento di conclusione" }),
          node("small", { text: attempt.ended ? `Campi essenziali mancanti segnalati: ${missingCount}` : "Nessun dato sull'esito disponibile" }),
        ]);
        if (missing.length) {
          block.append(node("div", {}, [
            node("small", { text: "Campi mancanti:" }),
            ...missing.map(field => node("div", { text: `• ${PUBLIC_PHOTO_MISSING_LABELS[field] || field}` })),
          ]));
        } else if (missingCount > 0) {
          block.append(node("small", { text: "Campi mancanti non specificati nell'evento." }));
        }
        // Snapshot tecnico creato dal server senza OCR, immagini, POD/PDR o identità.
        const snapshot = attempt.server?.payload?.photoReader;
        const numericLabels = {
          total_amount_eur: ["Totale bolletta", "€"], consumo_luce_kwh: ["Consumo annuo luce", "kWh"],
          consumo_periodo_luce_kwh: ["Consumo periodo luce", "kWh"],
          consumo_luce_f1_kwh: ["F1", "kWh"], consumo_luce_f2_kwh: ["F2", "kWh"],
          consumo_luce_f3_kwh: ["F3", "kWh"], consumo_luce_f23_kwh: ["F23", "kWh"],
          consumo_gas_smc: ["Consumo annuo gas", "Smc"], consumo_periodo_gas_smc: ["Consumo periodo gas", "Smc"],
          consumo_gas_mc: ["Consumo gas", "mc"], consumo_periodo_gas_mc: ["Consumo periodo gas", "mc"],
          coefficiente_conversione_gas_c: ["Coefficiente C gas", ""], potenza_impegnata_kw: ["Potenza impegnata", "kW"],
          prezzo_luce_eur_kwh: ["Prezzo vendita luce", "€/kWh"], prezzo_gas_eur_smc: ["Prezzo vendita gas", "€/Smc"],
          quota_fissa_vendita_luce_eur_anno: ["Quota fissa vendita luce", "€/anno"],
          quota_fissa_vendita_gas_eur_anno: ["Quota fissa vendita gas", "€/anno"],
          prezzo_vendita_bolletta_luce_eur_kwh: ["Prezzo storico luce", "€/kWh"],
          prezzo_vendita_bolletta_gas_eur_smc: ["Prezzo storico gas", "€/Smc"],
        };
        const reasonLabels = {
          scontrino_vendita_non_estratto: "Scontrino non estratto: manca una riga di vendita verificabile",
          scontrino_vendita_non_riconciliato: "Scontrino estratto, ma la vendita non supera i controlli di riconciliazione",
          dato_assente_o_non_validato: "Dato assente oppure non validato",
        };
        const validNumber = value => typeof value === "number" && Number.isFinite(value);
        if (snapshot && typeof snapshot === "object") {
          const technical = node("div", { className: "analytics-session-event readable" }, [
            node("strong", { text: "Risultato tecnico originale della lettura IA (anonimizzato)" }),
            node("small", { text: `Documento: ${["bolletta", "offerta"].includes(snapshot.documentKind) ? snapshot.documentKind : "non determinato"} · Tentativi IA: ${Math.min(2, Math.max(0, Number(snapshot.openaiAttempts) || 0))} · Recupero: ${snapshot.recoveryAttempted === true ? "tentato" : "non tentato"} · Esito recupero: ${snapshot.recoveryAccepted === true ? "accettato" : "non confermato"}` }),
          ]);
          const table = node("table");
          const head = node("thead", {}, [node("tr", {}, ["Dato", "Valore letto"].map(label => node("th", { text: label })))]);
          const body = node("tbody");
          Object.entries(numericLabels).forEach(([field, [label, unit]]) => {
            const value = snapshot.numbers?.[field];
            body.append(node("tr", {}, [
              node("td", { text: label }),
              node("td", { text: validNumber(value) ? `${value} ${unit}`.trim() : "Non estratto" }),
            ]));
          });
          table.append(head, body);
          technical.append(node("div", { className: "table-wrap" }, [table]));
          const dateLabels = { billing_period_start: "Inizio periodo", billing_period_end: "Fine periodo", issue_date: "Emissione", due_date: "Scadenza" };
          Object.entries(dateLabels).forEach(([key, label]) => {
            const value = snapshot.dates?.[key];
            if (/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) technical.append(node("small", { text: `${label}: ${value}` }));
          });
          for (const item of (Array.isArray(snapshot.missingReasons) ? snapshot.missingReasons : []).slice(0, 6)) {
            const field = { annual_consumption: "Consumo annuo", unit_price: "Prezzo unitario", fixed_fee: "Quota fissa vendita" }[item.field] || "Campo essenziale";
            const supply = item.commodity === "gas" ? "gas" : item.commodity === "electricity" ? "luce" : "";
            if (!supply) continue;
            technical.append(node("div", { text: `${field} ${supply}: ${reasonLabels[item.reason] || "Non verificato"}` }));
          }
          for (const [commodity, note] of Object.entries(snapshot.comparisonReasons || {})) {
            if (!["gas", "luce"].includes(commodity) || !note || typeof note !== "object") continue;
            const codes = (Array.isArray(note.reasonCodes) ? note.reasonCodes : []).filter(code => /^[a-z0-9_:-]{1,65}$/i.test(code));
            if (codes.length) technical.append(node("small", { text: `Precisione ${commodity}: ${codes.join(", ")}` }));
          }
          const formatMissing = groups => (Array.isArray(groups) ? groups : [])
            .filter(group => ["gas", "electricity"].includes(group?.commodity))
            .flatMap(group => (Array.isArray(group.fields) ? group.fields : [])
              .filter(field => ["annual_consumption", "unit_price", "fixed_fee"].includes(field))
              .map(field => `${group.commodity === "gas" ? "gas" : "luce"}/${field}`));
          technical.append(node("small", { text: `Prima del recupero IA: ${formatMissing(snapshot.missingBefore).join(", ") || "nessun campo segnalato"}` }));
          technical.append(node("small", { text: `Dopo il recupero IA: ${formatMissing(snapshot.missingAfter).join(", ") || "nessun campo segnalato"}` }));
          if (snapshot.recoveryError && /^[a-z0-9_:-]{1,90}$/.test(snapshot.recoveryError))
            technical.append(node("small", { text: `Codice errore recupero: ${snapshot.recoveryError}` }));
          if (Array.isArray(snapshot.receiptRows) && snapshot.receiptRows.length) {
            const receiptTable = node("table");
            const receiptHeader = node("thead", {}, [node("tr", {}, ["Voce scontrino", "Vendita?", "Quantità", "Prezzo", "Importo", "Pagina"].map(label => node("th", { text: label })))]);
            const receiptBody = node("tbody");
            snapshot.receiptRows.slice(0, 32).forEach(row => receiptBody.append(node("tr", {}, [
              node("td", { text: `${["gas", "luce"].includes(row.commodity) ? row.commodity : "?"} / ${["consumi", "fissa_potenza", "altre_partite", "accise_iva", "totale_bolletta", "canone_tv", "totale_pagare"].includes(row.section) ? row.section : "altro"}` }),
              node("td", { text: row.salesSubitemDetected === true ? "Riconosciuta" : "No" }),
              node("td", { text: validNumber(row.quantityNumber) ? String(row.quantityNumber) : "—" }),
              node("td", { text: validNumber(row.unitPriceNumber) ? `${row.unitPriceNumber} (${["eur_month", "eur_year", "eur_kwh", "eur_volume", "eur_kw"].includes(row.priceUnit) ? row.priceUnit : "unità ignota"})` : "—" }),
              node("td", { text: validNumber(row.amountEur) ? `${row.amountEur} €` : "—" }),
              node("td", { text: validNumber(row.page) ? String(row.page) : "—" }),
            ])));
            receiptTable.append(receiptHeader, receiptBody);
            technical.append(node("strong", { text: "Scontrino: voci strutturate (senza testo sensibile)" }));
            technical.append(node("div", { className: "table-wrap" }, [receiptTable]));
          } else technical.append(node("small", { text: "Nessuna riga strutturata dello Scontrino acquisita." }));
          if (Array.isArray(snapshot.charges) && snapshot.charges.length) {
            technical.append(node("strong", { text: "Componenti economiche riconosciute" }));
            snapshot.charges.filter(row => ["gas", "luce"].includes(row.commodity) && validNumber(row.amount_eur)).slice(0, 64).forEach(row => {
              const category = /^[a-z0-9_:-]{1,50}$/.test(String(row.category || "")) ? row.category : "categoria";
              technical.append(node("small", { text: `${row.commodity} · ${category}: ${row.amount_eur} €` }));
            });
          }
          block.append(technical);
        } else {
          block.append(node("small", { text: "Dettaglio IA server non presente nei dati storici: non ricostruibile retroattivamente." }));
        }
        const corrected = attempt.ended?.payload?.photoComparisonFields;
        if (Array.isArray(corrected) && corrected.length) {
          block.append(node("strong", { text: "Valori presenti nel modulo dopo l'analisi (non equivalgono ai valori IA)" }));
          corrected.filter(item => PUBLIC_PHOTO_MISSING_LABELS[item.field]).slice(0, 6).forEach(item => {
            const number = validNumber(item.value) ? String(item.value) : "mancante";
            const source = { photo_ai: "foto IA", profile_estimate: "stima media", manual_or_previous: "manuale o precedente", missing: "mancante" }[item.source] || "da verificare";
            block.append(node("small", { text: `${PUBLIC_PHOTO_MISSING_LABELS[item.field]}: ${number} (${source})` }));
          });
        }
        if (attempt.ended) {
          const autoStarted = attempt.ended.comparisonAutoStarted === true || attempt.ended.comparisonAutoStarted === "true";
          block.append(node("small", { text: `Confronto automatico dalla foto: ${autoStarted ? "sì" : "no"}` }));
          const code = String(attempt.ended.diagnosticCode || "");
          if (/^[a-z0-9_-]{1,80}$/i.test(code)) block.append(node("small", { text: `Codice diagnostico: ${code}` }));
        }
        content.append(block);
      });
      content.append(node("h4", { text: "Cosa è successo dopo le letture" }));
      content.append(node("p", { text: `Confronti avviati: ${model.comparisons} · Confronti terminati negli eventi: ${model.completed} · Arrivi (storico): ${model.offerLegacy} · Arrivi misurati: ${model.offerReached} · Offerte viste: ${model.offerViews} · Massimo offerte generate in un confronto: ${model.mostOffers}.` }));
      const inputs = model.latestInputs;
      if (inputs) {
        const available = [
          publicPhotoSupplierLabel(inputs.fornitoreAttuale || inputs.fornitoreGasAttuale || inputs.fornitoreLuceAttuale)
            ? `Fornitore attuale: ${publicPhotoSupplierLabel(inputs.fornitoreAttuale || inputs.fornitoreGasAttuale || inputs.fornitoreLuceAttuale)}` : "",
          Number(inputs.gasConsumoSmc) > 0 ? `Consumo gas usato: ${Number(inputs.gasConsumoSmc)} Smc/anno` : "",
          Number(inputs.luceConsumoKwh) > 0 ? `Consumo luce usato: ${Number(inputs.luceConsumoKwh)} kWh/anno` : "",
          ["fisso", "variabile", "indicizzato", "index"].includes(String(inputs.tipoPrezzo || "").toLowerCase())
            ? `Tipo prezzo dichiarato: ${String(inputs.tipoPrezzo).toLowerCase()}` : "",
        ].filter(Boolean);
        content.append(node("small", { text: "Ultimi dati disponibili all'avvio del confronto (non necessariamente estratti dalla foto):" }));
        if (available.length) available.forEach(textValue => content.append(node("div", { text: textValue })));
        else content.append(node("p", { text: "I valori usati nel confronto non sono registrati in dettaglio." }));
      }
      const economicRows = model.economicRows.filter(item => {
        const cost = Number(item.annualCost);
        const delta = Number(item.annualDelta);
        return item.annualCost !== null && item.annualCost !== undefined
          && item.annualDelta !== null && item.annualDelta !== undefined
          && Number.isFinite(cost) && cost > 0 && Number.isFinite(delta);
      });
      content.append(node("p", { className: "warn", text: economicRows.length
        ? `Risultati economici con costo e differenza annuale registrati: ${economicRows.length}. Consultare gli eventi per i singoli valori; il confronto con il contratto attuale richiede comunque il costo base.`
        : "Risparmio personalizzato non verificabile: gli eventi non contengono un risultato economico valido. Un valore 0 o assente non dimostra un risparmio nullo." }));
      content.append(node("small", { text: "Le letture più vecchie potrebbero non contenere la diagnostica dettagliata. Le fotografie non vengono archiviate; il nuovo evento server salva soltanto valori tecnici anonimizzati, il modulo registra i valori dopo la lettura e l'evento confronto fotografa i campi usati. Premium resta separato." }));
    };
    details.addEventListener("toggle", () => { if (details.open) fillDetails(); });
    details.open = true;
    fillDetails();
    target.append(details);
  }

  function renderAnalyticsSessionPdfDiagnostics(rows = []) {
    const target = byId("analyticsSessionPdfDiagnostics");
    if (!target) return;
    clear(target);
    const pdfRows = rows.filter(item => String(item.eventType || "").startsWith("pdf_"));
    const analysisIds = [...new Set(pdfRows.flatMap(item => Array.isArray(item.pdfAnalysisIds) ? item.pdfAnalysisIds : []).map(String).filter(Boolean))];
    const diagnosticRow = [...pdfRows].reverse().find(item => Array.isArray(item.pdfFieldDiagnostics) && item.pdfFieldDiagnostics.length);
    const fields = Array.isArray(diagnosticRow?.pdfFieldDiagnostics) ? diagnosticRow.pdfFieldDiagnostics : [];
    if (!analysisIds.length && !fields.length) {
      target.hidden = true;
      return;
    }
    target.hidden = false;
    const details = node("details", { className: "analytics-pdf-diagnostics-details" });
    const summary = node("summary", { className: "analytics-pdf-diagnostics-head" }, [
      node("span", {}, [
        node("strong", { text: `Diagnostica PDF collegata alla sessione${fields.length ? ` — ${fields.length} campi` : ""}` }),
        node("small", { text: "Chiusa per impostazione predefinita. Aprila solo quando serve il dettaglio campo per campo." }),
      ]),
    ]);
    const content = node("div", { className: "analytics-pdf-diagnostics-content" });
    details.append(summary, content);
    details.addEventListener("toggle", () => {
      if (!details.open || details.dataset.loaded === "1") return;
      details.dataset.loaded = "1";
      if (fields.length) {
        const table = node("table");
        const thead = node("thead", {}, [node("tr", {}, ["Campo", "Stato", "Motivo", "Provenienza", "Confidenza", "Pagina", "Autofill"].map(label => node("th", { text: label }))) ]);
        const tbody = node("tbody");
        fields.forEach(field => tbody.append(node("tr", {}, [
          node("td", { text: field.field || "—" }),
          node("td", { text: field.status || "—" }),
          node("td", {}, [
            node("span", { text: pdfFieldReasonLabel(field.statusReason) }),
            ...(field.statusReason ? [node("small", { className: "analytics-session-narrative-code", text: field.statusReason })] : []),
          ]),
          node("td", { text: [field.source, field.method].filter(Boolean).join(" · ") || "—" }),
          node("td", { text: field.confidence || "—" }),
          node("td", { text: field.page == null ? "—" : String(field.page) }),
          node("td", { text: field.autofillAllowed === true ? "consentito" : field.autofillReason || "bloccato / da verificare" }),
        ])));
        table.append(thead, tbody);
        content.append(node("div", { className: "table-wrap" }, [table]));
      }
      if (analysisIds.length) {
        const links = node("div", { className: "pdf-archive-links" });
        analysisIds.forEach((analysisId, index) => links.append(node("a", { className: "button secondary compact", text: `Apri analisi PDF${analysisIds.length > 1 ? ` ${index + 1}` : ""}`, attrs: { href: `/staff-pdf.html?analysisId=${encodeURIComponent(analysisId)}`, target: "_blank", rel: "noopener" } })));
        content.append(links);
      }
    });
    target.append(details);
  }

  function analyticsSourceLabel(sourceKey = "") {
    const key = String(sourceKey || "");
    const item = (cache.journeySummary?.trafficSources || cache.analyticsSummary?.trafficSources || [])
      .find(entry => String(entry.key || "") === key);
    const known = {
      google_ads: "Google Ads", google_organic: "Google organico", instagram: "Instagram",
      facebook: "Facebook", tiktok: "TikTok", meta_other: "Meta non distinto",
      direct: "Diretto", referral_other: "Referral / altro"
    };
    return item?.label || known[key] || key || "Tutte le provenienze";
  }

  function formatAnalyticsEventTime(value) {
    if(!value)return "—"; const date=new Date(value); if(Number.isNaN(date.getTime()))return "—";
    return new Intl.DateTimeFormat("it-IT",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(date);
  }
  function renderAnalyticsSessionTechnicalRows(rows = []) {
    const technicalList = byId("analyticsSessionTechnicalEvents");
    if (!technicalList) return;
    clear(technicalList);
    rows.forEach(item => {
      const origin = [item.dataOrigin ? staffDataOriginLabel(item) : "", item.page].filter(Boolean).join(" · ") || "—";
      const offer = [item.provider, item.offerName].filter(Boolean).join(" · ");
      const detail = [origin, offer, analyticsEventValueText(item) !== "—" ? analyticsEventValueText(item) : ""].filter(Boolean).join(" · ") || "—";
      const sequenceLabel = item.sessionEventSeq != null ? ` · seq ${item.sessionEventSeq}` : "";
      const clientLabel = item.clientTimestamp ? ` · client ${formatAnalyticsEventTime(item.clientTimestamp)}` : "";
      const csvButton = node("button", { className: "button secondary compact", type: "button", text: "CSV evento" });
      csvButton.addEventListener("click", () => { void downloadAnalyticsMappedCsv([item], `offertalogica-evento-${item.id}-${new Date().toISOString().slice(0, 10)}.csv`, "analytics_event"); });
      const payloadDetails = node("details", { className: "analytics-raw-payload" }, [
        node("summary", { text: "Payload grezzo completo" }),
        node("pre", { text: JSON.stringify(item.payload || {}, null, 2) }),
      ]);
      technicalList.append(node("div", { className: "analytics-session-event technical" }, [
        node("time", { text: formatAnalyticsEventTime(item.createdAt) }),
        node("div", {}, [badge(staffEventLabel(item), "info"), node("small", { text: `#${item.id}${sequenceLabel}${clientLabel}` })]),
        node("div", {}, [
          node("strong", { text: staffEngagementReasonLabel(item.engagementReason) || item.reason || "Dettaglio tecnico" }),
          node("small", { text: detail }),
          node("div", { className: "analytics-event-actions" }, [csvButton]),
          payloadDetails,
        ])
      ]));
    });
  }

  function closeAnalyticsSession() {
    ++analyticsSessionSequence;
    analyticsSessionRows = [];
    const panel = byId("analyticsSessionPanel");
    if (panel) panel.hidden = true;
    clear(byId("analyticsSessionSummary"));
    clear(byId("analyticsSessionNarrative"));
    clear(byId("analyticsSessionFunnel"));
    clear(byId("analyticsSessionEvents"));
    clear(byId("analyticsSessionTechnicalEvents"));
    const technical = panel?.querySelector("details.analytics-session-technical");
    if (technical) {
      technical.ontoggle = null;
      technical.open = false;
      delete technical.dataset.loaded;
    }
    clear(byId("analyticsSessionPdfDiagnostics"));
    if (byId("analyticsSessionPdfDiagnostics")) byId("analyticsSessionPdfDiagnostics").hidden = true;
    clear(byId("analyticsSessionPhotoDiagnostics"));
    if (byId("analyticsSessionPhotoDiagnostics")) byId("analyticsSessionPhotoDiagnostics").hidden = true;
    text(byId("analyticsSessionTitle"), "Percorso sessione");
    text(byId("analyticsSessionMeta"), "");
  }

  function revealAnalyticsSessionPanel(panel) {
    if (!panel) return;
    let parent = panel.parentElement;
    while (parent) {
      if (parent.tagName === "DETAILS") parent.open = true;
      parent = parent.parentElement;
    }
    panel.hidden = false;
    const technical = panel.querySelector("details.analytics-session-technical");
    if (technical) technical.open = false;
    requestAnimationFrame(() => {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
      if (typeof panel.focus === "function") panel.focus({ preventScroll: true });
    });
  }

  async function openAnalyticsSession(event = {}) {
    const sessionId = String(event.sessionId || "");
    if (!sessionId) return;
    const sequence=++analyticsSessionSequence;
    let rows = cache.analytics
      .filter(item => String(item.sessionId || "") === sessionId)
      .slice()
      .sort(compareAnalyticsEventOrder);
    try {
      setMessage("info", "Caricamento storico completo della sessione…");
      const payload = await staffFetch(`/api/staff-analytics?sessionId=${encodeURIComponent(sessionId)}&limit=5000`);
      if(sequence!==analyticsSessionSequence)return;
      const completeRows = (Array.isArray(payload.events) ? payload.events : [])
        .filter(item => String(item.sessionId || "") === sessionId)
        .slice()
        .sort(compareAnalyticsEventOrder);
      if (completeRows.length) {
        rows = completeRows;
        setMessage("success", `Sessione completa caricata: ${rows.length} eventi.`);
      }
    } catch (error) {
      if(sequence!==analyticsSessionSequence)return;
      if (!rows.length) {
        setMessage("error", `Impossibile caricare la sessione: ${friendlyError(error)}`);
        return;
      }
      setMessage("info", "Storico completo non disponibile: mostro gli eventi già caricati per la sessione.");
    }
    if (!rows.length) {
      setMessage("info", "Nessun evento disponibile per questa sessione nel periodo analytics conservato.");
      return;
    }
    analyticsSessionRows = rows.slice();

    const panel = byId("analyticsSessionPanel");
    const summary = byId("analyticsSessionSummary");
    const funnel = byId("analyticsSessionFunnel");
    const list = byId("analyticsSessionEvents");
    const technicalList = byId("analyticsSessionTechnicalEvents");
    if (!panel || !summary || !funnel || !list || !technicalList) return;

    const first = rows[0];
    const last = rows[rows.length - 1];
    const attributionRow = rows.find(item => item.trafficCampaign || item.trafficTerm || item.trafficClickId || item.trafficCampaignId || item.trafficAdGroupId || item.trafficCreativeId) || first;
    const shortId = sessionId.length > 18 ? `${sessionId.slice(0, 9)}…${sessionId.slice(-6)}` : sessionId;
    const source = analyticsSourceLabel(attributionRow.trafficSource || first.trafficSource);
    const activeSeconds = analyticsSessionActiveSeconds(rows);
    const firstAction = rows.find(item => SESSION_USER_ACTION_EVENTS.has(String(item.eventType || "")));
    const offersCount = analyticsSessionLatestOffersCount(rows);
    const renderedOfferEvent = analyticsRenderedOfferEvent(rows);
    const cardClickedEvent = analyticsCardClickedEvent(rows);
    const selectedOfferEvent = analyticsSelectedOfferEvent(rows);
    const outcome = analyticsSessionOutcome(rows);
    const affiliateRoute = analyticsAffiliateRoute(rows);

    text(byId("analyticsSessionTitle"), `Percorso sessione ${shortId}`);
    text(byId("analyticsSessionMeta"), [
      source,
      first.visitorLabel || "",
      `${formatNumber(rows.length)} eventi`,
      `${formatDate(first.createdAt)} → ${formatDate(last.createdAt)}`
    ].filter(Boolean).join(" · "));

    const sessionFacts = [
      node("div", {}, [node("span", { text: "Provenienza" }), node("strong", { text: source || "—" })]),
    ];
    if (attributionRow.trafficCampaign) sessionFacts.push(node("div", {}, [node("span", { text: "Campagna" }), node("strong", { text: attributionRow.trafficCampaign })]));
    if (attributionRow.trafficTerm) sessionFacts.push(node("div", {}, [node("span", { text: "Keyword Ads" }), node("strong", { text: attributionRow.trafficTerm })]));
    if (attributionRow.trafficMatchType || attributionRow.trafficDevice) {
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Match / dispositivo" }),
        node("strong", { text: [attributionRow.trafficMatchType, attributionRow.trafficDevice].filter(Boolean).join(" · ") || "—" })
      ]));
    }
    if (attributionRow.trafficCampaignId || attributionRow.trafficAdGroupId || attributionRow.trafficCreativeId) {
      sessionFacts.push(node("div", {}, [
        node("span", { text: "ID Ads" }),
        node("strong", { text: [attributionRow.trafficCampaignId ? `C:${attributionRow.trafficCampaignId}` : "", attributionRow.trafficAdGroupId ? `G:${attributionRow.trafficAdGroupId}` : "", attributionRow.trafficCreativeId ? `A:${attributionRow.trafficCreativeId}` : ""].filter(Boolean).join(" · ") || "—" })
      ]));
    }
    sessionFacts.push(
      node("div", {}, [node("span", { text: "Tempo attivo" }), node("strong", { text: activeSeconds > 0 ? formatDurationSeconds(activeSeconds) : "—" })]),
      node("div", {}, [node("span", { text: "Prima azione" }), node("strong", { text: firstAction ? staffEventLabel(firstAction) : "Nessuna" })])
    );
    if (affiliateRoute) {
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Percorso servizio" }),
        node("strong", { text: analyticsAffiliateServiceLabel(affiliateRoute) }),
        node("small", { text: affiliateRoute.pageEvent ? "Pagina raggiunta registrata" : affiliateRoute.navigationEvent ? "Clic di navigazione registrato" : "Click partner registrato" })
      ]));
    } else {
      sessionFacts.push(node("div", {}, [node("span", { text: "Arrivo classifica" }), node("strong", { text: rows.some(item => item.eventType === "offers_reached") ? "Registrato (viewport)" : rows.some(item => item.eventType === "offers_rendered" && item.payload?.offersMeasurementVersion !== "141") ? "Criterio storico" : "Non registrato" })]));
      sessionFacts.push(node("div", {}, [node("span", { text: "Offerte viste" }), node("strong", { text: rows.some(item => item.eventType === "offers_viewed") ? "Registrate (viewport)" : "Nessun evento di visione" })]));
      sessionFacts.push(node("div", {}, [node("span", { text: "Offerte" }), node("strong", { text: offersCount != null ? `${offersCount} generate` : "Generazione non registrata" })]));
    }
    const sessionRouteNames = [...new Set(rows.map(item=>item.journeyRoute).filter(Boolean))];
    for(const route of sessionRouteNames){
      const subset=rows.filter(item=>item.journeyRoute===route);
      const has=type=>subset.some(item=>item.eventType===type);
      const steps=[has("comparison_started")?"avviato":"",has("comparison_completed")||has("business_calculation_completed")?"completato":"",subset.some(item=>item.eventType==="offers_rendered"&&item.payload?.offersMeasurementVersion!=="141")?"arrivo storico":"",has("offers_reached")?"classifica raggiunta":"",has("offers_viewed")?"offerta vista":"",has("offer_card_clicked")?"card cliccata":""].filter(Boolean);
      sessionFacts.push(node("div",{},[node("span",{text:journeyRouteName(route)||route}),node("strong",{text:steps.join(" → ")||"Percorso rilevato"})]));
    }
    if (rows.some(item=>OLI_EVENT_TYPES.has(item.eventType))) sessionFacts.push(node("div",{},[node("span",{text:"OLI"}),node("strong",{text:`${rows.filter(item=>item.eventType==="assistance_guide_opened").length} aperture · ${rows.filter(item=>item.eventType==="oli_action_clicked").length} scelte`})]));
    if (rows.some(item=>item.eventType==="offers_bill_prompt_shown")) sessionFacts.push(node("div",{},[node("span",{text:"Popup automatico"}),node("strong",{text:rows.some(item=>item.eventType==="offers_bill_prompt_accepted")?"Visualizzato · accettazione registrata":rows.some(item=>item.eventType==="offers_bill_prompt_closed")?"Visualizzato · chiusura registrata":"Visualizzato · nessuna azione rilevata"})]));
    if (rows.some(item=>item.eventType==="offers_bill_prompt_clicked" && (item.pdfUploadSource||item.payload?.pdfUploadSource)==="offers_personalization")) sessionFacts.push(node("div",{},[node("span",{text:"Invito personalizzazione"}),node("strong",{text:"Accettazione registrata"})]));
    if (renderedOfferEvent) {
      const renderedOfferName = analyticsOfferDisplayName(renderedOfferEvent);
      const renderedOfferDetails = analyticsRenderedOfferDetails(renderedOfferEvent);
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Migliore offerta generata" }),
        node("strong", { text: renderedOfferName || "Offerta registrata" }),
        ...(renderedOfferDetails ? [node("small", { text: renderedOfferDetails })] : []),
      ]));
    }
    if (cardClickedEvent) {
      const cardClickedName = analyticsOfferDisplayName(cardClickedEvent);
      const cardClickedDetails = analyticsOfferSelectionDetails(cardClickedEvent);
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Card cliccata" }),
        node("strong", { text: cardClickedName || "Card offerta" }),
        ...(cardClickedDetails ? [node("small", { text: cardClickedDetails })] : []),
      ]));
    }
    if (selectedOfferEvent) {
      const selectedOfferName = analyticsOfferDisplayName(selectedOfferEvent);
      const selectedOfferDetails = analyticsOfferSelectionDetails(selectedOfferEvent);
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Offerta selezionata" }),
        node("strong", { text: selectedOfferName || "Offerta registrata" }),
        ...(selectedOfferDetails ? [node("small", { text: selectedOfferDetails })] : []),
      ]));
    }
    const verificationCopy = analyticsVerificationCopy(rows);
    const verificationSeen = rows.some(item => ["lead_modal_opened", "otp_request_started", "otp_sent", "otp_verify_started", "otp_verified", "otp_verify_failed"].includes(String(item.eventType || "")));
    if (verificationSeen) {
      const verified = rows.some(item => String(item.eventType || "") === "otp_verified");
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Verifica contatto" }),
        node("strong", { text: verified ? verificationCopy.verified : `${verificationCopy.stage} non completata` }),
        node("small", { text: verificationCopy.channel ? `Canale registrato: ${verificationCopy.channel === "email" ? "email" : "SMS / numero"}` : "Canale non registrato nello storico: non viene dedotto." })
      ]));
    }
    const latestPdfEvent = [...rows].reverse().find(item => ["pdf_analysis_completed", "pdf_analysis_interrupted"].includes(String(item.eventType || "")));
    if (latestPdfEvent) {
      const pdfReason = pdfEventDiagnosticReason(latestPdfEvent);
      sessionFacts.push(node("div", {}, [
        node("span", { text: "Esito PDF" }),
        node("strong", { text: pdfStatusLabel(latestPdfEvent.analysisStatus || (latestPdfEvent.eventType === "pdf_analysis_interrupted" ? "interrupted" : "unknown")) }),
        node("small", { text: pdfReason || "Nessun motivo aggiuntivo registrato" })
      ]));
    }

    clear(summary);
    summary.append(
      node("div", { className: `analytics-session-outcome ${outcome.tone}` }, [
        node("span", { text: "Esito sessione" }),
        node("strong", { text: outcome.label }),
        node("small", { text: `${source} · ${activeSeconds > 0 ? `${formatDurationSeconds(activeSeconds)} attivi` : "tempo attivo non disponibile"} · ${firstAction ? "interazione registrata" : "nessuna interazione"}` }),
      ]),
      node("div", { className: "analytics-session-facts" }, sessionFacts)
    );
    renderAnalyticsSessionNarrative(rows);

    clear(funnel);
    const sessionFunnelSteps = analyticsSessionFunnel(rows);
    sessionFunnelSteps.forEach((step, index) => {
      const symbol = step.state === "done" ? "✓" : step.state === "error" ? "!" : step.state === "miss" ? "✕" : step.state === "skip" ? "—" : "·";
      const stageTone = analyticsSessionFunnelStageTone(step, index, sessionFunnelSteps);
      funnel.append(node("div", { className: `analytics-session-funnel-step ${step.state}${stageTone ? ` ${stageTone}` : ""}` }, [
        node("span", { className: "analytics-session-funnel-symbol", text: symbol }),
        node("strong", { text: step.label }),
        node("small", { text: step.note }),
      ]));
    });

    clear(list);
    const readableRows = analyticsReadableSessionRows(rows);
    if (!readableRows.length) {
      list.append(node("div", { className: "analytics-session-empty", text: "Nessuna azione leggibile registrata in questa sessione." }));
    } else {
      readableRows.forEach(group => {
        const item = group.item;
        const isAutomatic = String(item.eventType || "").startsWith("assistance_prompt_") || item.eventType === "oli_stage_changed" || (item.eventType === "assistance_guide_opened" && ["programmatic","landing_resume"].includes(item.item)) || (item.eventType === "oli_closed" && ["action","offers_focus"].includes(item.item));
        const readableTone = analyticsReadableEventTone(item);
        const displayTimestamp = item.clientTimestamp || item.createdAt;
        const orderNote = item.sessionEventSeq != null
          ? `Sequenza client #${item.sessionEventSeq}${item.clientTimestamp ? ` · client ${formatDate(item.clientTimestamp)}` : ""}`
          : item.clientTimestamp ? `Timestamp client ${formatDate(item.clientTimestamp)}` : "Ordine storico ricostruito dal timestamp server";
        const repeatNote = group.items.length > 1
          ? `Ripetuto ${group.items.length} volte · seq ${group.items.map(row => row.sessionEventSeq ?? `ID ${row.id}`).join(", ")}`
          : "";
        list.append(node("div", { className: `analytics-session-event readable ${readableTone}` }, [
          node("time", { text: formatAnalyticsEventTime(displayTimestamp) }),
          node("div", {}, [badge(staffEventLabel(item), readableTone === "error" ? "danger" : readableTone), ...(group.items.length > 1 ? [node("span", { className: "analytics-session-repeat", text: `×${group.items.length}` })] : [])]),
          node("div", {}, [node("strong", { text: group.description }), node("small", { text: [isAutomatic ? "Evento automatico: non conta come azione dell’utente" : "", repeatNote, orderNote].filter(Boolean).join(" · ") })])
        ]));
      });
    }

    renderAnalyticsSessionPdfDiagnostics(rows);
    renderAnalyticsSessionPhotoDiagnostics(rows);
    clear(technicalList);
    text(byId("analyticsSessionTechnicalSummary"), `Telemetria completa 1:1 — ${rows.length} eventi`);
    const technical = panel.querySelector("details.analytics-session-technical");
    if (technical) {
      technical.open = false;
      delete technical.dataset.loaded;
      technical.ontoggle = () => {
        if (!technical.open || technical.dataset.loaded === "1") return;
        technical.dataset.loaded = "1";
        renderAnalyticsSessionTechnicalRows(rows);
      };
    }


    revealAnalyticsSessionPanel(panel);
  }

  function switchoSourceLabel(source = "") {
    const labels = {
      google_ads: "Google Ads", google_organic: "Google organico", instagram: "Instagram",
      facebook: "Facebook", tiktok: "TikTok", meta_other: "Meta non distinto",
      direct: "Diretto", referral_other: "Referral / altro"
    };
    return labels[String(source || "")] || String(source || "") || "Diretto";
  }

  function switchoPathLabel(row = {}) {
    const source = String(row.switchoSource || "").toLowerCase();
    if (row.offerName || source === "offer_not_activatable") return "Card offerta";
    if (source === "landing_assisted" || source === "guided") return "Percorso guidato";
    if (source === "business") return "Business";
    if (source.startsWith("assistance_")) return "Assistenza";
    return source ? source.replaceAll("_", " ") : "Percorso guidato";
  }

  function switchoOriginLabel(origin = "") {
    return staffDataOriginLabel(origin);
  }

  function switchoStatusLabel(row = {}) {
    if (row.landingOpened) return "Landing Switcho avviata";
    if (row.redirectRecorded) return "Redirect registrato";
    if (row.choiceRecorded) return "Scelta registrata";
    return "Passaggio registrato";
  }

  const ANALYTICS_PAGE_SIZE = 10;
  const analyticsPages = { journeys: 1, pdf: 1, switcho: 1, events: 1 };

  function analyticsPageRows(rows = [], key = "events") {
    const totalPages = Math.max(1, Math.ceil(rows.length / ANALYTICS_PAGE_SIZE));
    analyticsPages[key] = Math.min(Math.max(1, Number(analyticsPages[key] || 1)), totalPages);
    const start = (analyticsPages[key] - 1) * ANALYTICS_PAGE_SIZE;
    return { rows: rows.slice(start, start + ANALYTICS_PAGE_SIZE), page: analyticsPages[key], totalPages };
  }

  function renderAnalyticsPagination(target, totalRows, key, rerender) {
    if (!target) return;
    clear(target);
    const totalPages = Math.max(1, Math.ceil(Number(totalRows || 0) / ANALYTICS_PAGE_SIZE));
    const current = Math.min(Math.max(1, Number(analyticsPages[key] || 1)), totalPages);
    analyticsPages[key] = current;
    if (totalPages <= 1) {
      target.append(node("span", { text: totalRows ? `Pagina 1 di 1 · ${formatNumber(totalRows)} risultati` : "Nessun risultato" }));
      return;
    }
    const addButton = (label, page, disabled = false, active = false) => {
      const button = node("button", { type: "button", text: label, className: active ? "active" : "" });
      button.disabled = disabled;
      if (!disabled && !active) button.addEventListener("click", () => { analyticsPages[key] = page; rerender(); });
      target.append(button);
    };
    addButton("←", current - 1, current <= 1);
    const pages = new Set([1, totalPages, current, current - 1, current + 1, current - 2, current + 2].filter(page => page >= 1 && page <= totalPages));
    let previous = 0;
    [...pages].sort((a, b) => a - b).forEach(page => {
      if (previous && page - previous > 1) target.append(node("span", { text: "…" }));
      addButton(String(page), page, false, page === current);
      previous = page;
    });
    addButton("→", current + 1, current >= totalPages);
    target.append(node("span", { text: `${formatNumber(totalRows)} risultati` }));
  }

  function journeySessionButton(sessionId) {
    const button = node("button", { className: "button secondary compact", type: "button", text: "Vedi" });
    button.disabled = !sessionId;
    button.addEventListener("click", () => {
      const event = cache.analytics.find(item => String(item.sessionId || "") === String(sessionId || ""));
      openAnalyticsSession(event || { sessionId });
    });
    return button;
  }

  function analyticsJourneyOutcomeTone(row = {}) {
    const outcome = String(row.esito_sessione || "").trim().toLowerCase();
    if (row.switcho || row.partner || outcome.includes("passaggio a switcho") || outcome.includes("passaggio partner")) return "journey-final";
    if (outcome.includes("errore tecnico") || outcome.includes("non riconosciuto") || outcome.includes("nessun avanzamento")) return "journey-none";
    if (outcome.includes("analisi interrotta") || outcome.includes("dati mancanti") || outcome.includes("analisi parziale") || outcome.includes("senza completamento")) return "journey-caution";
    if (row.otp_verificato || outcome.includes("email verificata") || outcome.includes("codice verificato") || outcome.includes("numero verificato")) return "journey-verified";
    if (row.otp_inviato || outcome.includes("codice email inviato") || outcome.includes("codice inviato via email") || outcome.includes("codice inviato via sms")) return "journey-verification-pending";
    if (outcome.includes("azione su offerta") || outcome.includes("card cliccata")) return "journey-offer-action";
    if (row.classifica_raggiunta || row.offerte_storico || row.offerte_visualizzate || outcome.includes("offerte visualizzate")) return "journey-offers";
    if (outcome.includes("confronto completato")) return "journey-comparison-done";
    if (outcome.includes("confronto avviato")) return "journey-comparison";
    if (outcome.includes("pdf:") || outcome.includes("percorso pdf")) return "journey-data";
    if (outcome.includes("percorso scelto")) return "journey-choice";
    if (outcome.includes("solo landing")) return "journey-landing";
    return "journey-neutral";
  }

  function analyticsSessionFunnelStageTone(step = {}, index = 0, steps = []) {
    const label = String(step.label || "").toLowerCase();
    const note = String(step.note || "").toLowerCase();
    const last = index === steps.length - 1;
    if (last && step.state === "done" && /funnel|partner|switcho|fornitore/.test(label)) return "stage-final";
    if (/verifica/.test(label)) {
      if (step.state === "done") return "stage-verification-done";
      if (step.state === "miss" && note.includes("codice inviato")) return "stage-verification-pending";
      return "";
    }
    if (step.state !== "done") return "";
    if (note.includes("card selezionata")) return "stage-offer-action";
    if (/offerte/.test(label)) return "stage-offers";
    if (/confronto/.test(label)) return "stage-comparison-done";
    if (/dati|pdf|profilo medio/.test(label)) return "stage-data";
    if (/autonomia|guidato|cta|percorso/.test(label)) return "stage-choice";
    if (/landing|sito/.test(label)) return "stage-landing";
    if (/offerta/.test(label)) return "stage-offer-action";
    return "stage-neutral";
  }

  byId("journeyFiltersReset")?.addEventListener("click",()=>{
    for(const [id,value] of [["journeyMeasurementFilter","all"],["journeyBehaviorFilter","all"],["journeyEventTypeFilter",""],["journeySearch",""]]) if(byId(id))byId(id).value=value;
    analyticsPages.journeys=1;requestFunnelPage();
  });
  document.addEventListener("change", event => {
    if (["journeyMeasurementFilter","journeyBehaviorFilter","journeyEventTypeFilter","journeySearch"].includes(event.target?.id)) { analyticsPages.journeys = 1; requestFunnelPage(); }
  });

  const STAFF_JOURNEY_ROUTES = {average:"Profilo medio ARERA",manual:"Manuale",pdf:"PDF",photo:"Foto",guided:"Tre domande (stima)",business:"Business",document_unknown:"Documento non attribuibile"};
  function journeyRouteName(route) { return STAFF_JOURNEY_ROUTES[route] || ""; }
  function renderJourneyRouteMetrics() {
    const body=byId("journeyRouteMetricsRows"); if(!body)return; clear(body);
    const source=String(byId("analyticsSourceFilter")?.value||"");
    const summary=cache.journeySummary||{};
    const metrics=source?(summary.sessionFunnelsBySource?.[source]?.routeMetrics||{}):(summary.routeMetrics||{});
    for(const [key,label] of Object.entries(STAFF_JOURNEY_ROUTES)){
      const row=metrics[key]||{};
      const cell=stage=>node("td",{text:key==="business"&&["started","legacy","reached","viewed"].includes(stage)&&!row[stage]?"Non misurato":row[stage]==null?"—":formatNumber(row[stage])});
      body.append(node("tr",{},[node("td",{text:label}),...["selected","started","completed","generated","legacy","reached","viewed","card","redirect","request"].map(cell)]));
    }
    text(byId("journeyRouteMetricsScope"),source?`Provenienza: ${analyticsSourceLabel(source)}`:"Tutte le provenienze · sessioni distinte per percorso");
  }
  function routeEvidenceText(row={}) {
    return Object.entries(row.percorsi_dettaglio||{}).filter(([,v])=>v.selected).map(([key,v])=>{
      const steps=[v.started?"confronto avviato":"",v.completed?"completato":"",v.generated?"classifica generata":"",v.legacy?"arrivo storico":"",v.reached?"classifica raggiunta":"",v.viewed?"offerta vista":"",v.card?"card cliccata":"",v.redirect?"redirect":"",v.request?"richiesta":""].filter(Boolean);
      return `${journeyRouteName(key)}: ${steps.join(" → ")||"percorso rilevato"}`;
    }).join(" · ");
  }
  function renderMonthlyEventFilter() {
    const select=byId("journeyEventTypeFilter"); if (!select) return;
    const previous=select.value;
    const counts=cache.journeySummary?.sessionFunnel?.eventCounts||[];
    // All channels' types remain selectable even when the selected channel has no matches.
    select.replaceChildren(node("option",{value:"",text:"Qualsiasi evento"}),...counts.map(item=>node("option",{value:item.type,text:`${staffEventLabel(item.type)} · ${formatNumber(item.sessions)} sessioni`})));
    if(previous && !counts.some(item=>item.type===previous)) select.append(node("option",{value:previous,text:`${staffEventLabel(previous)} · nessuna sessione`}));
    select.value=previous;
    const source=String(byId("analyticsSourceFilter")?.value||"");
    const items=(source?cache.journeySummary?.sessionFunnelsBySource?.[source]?.eventCounts:counts)||[];
    const body=byId("journeyEventInventoryRows"); clear(body);
    if(body) for(const item of items) body.append(node("tr",{},[node("td",{text:staffEventLabel(item.type)}),node("td",{text:formatNumber(item.events)}),node("td",{text:formatNumber(item.sessions)})]));
  }
  function renderJourneyAnalytics() {
    const allRows = Array.isArray(cache.journeys) ? cache.journeys : [];
    const mode = byId("journeyMeasurementFilter")?.value || "all";
    const behavior = byId("journeyBehaviorFilter")?.value || "all";
    const sourceFilter=String(byId("analyticsSourceFilter")?.value||"");
    const rows = cache.journeyPage ? allRows : allRows.filter(row => (!sourceFilter||row.source===sourceFilter) && (mode === "all" || row.misurazione_offerte === mode) && (behavior!=="oli" || row.oli?.events>0));
    renderJourneyRouteMetrics();
    renderMonthlyEventFilter();
    const body = byId("journeyRows");
    if (!body) return;
    if(cache.funnelLoading)return;
    clear(body);
    const pageData = cache.journeyPage ? {rows} : analyticsPageRows(rows, "journeys");
    if (!rows.length) body.append(node("tr", {}, [node("td", { text: "Nessuna sessione disponibile.", attrs: { colspan: "7" } })]));
    pageData.rows.forEach(row => {
      const source = analyticsSourceLabel(row.source || "direct");
      const intent = row.intento || "Intento non determinabile";
      const intentBasis = row.intento_base || "";
      const comparison = row.percorso_sequenza || row.percorso_confronto || "—";
      const comparisonBasis = row.percorso_base ? ` · ${row.percorso_base}` : "";
      const measuredSteps = [String(row.scelta_percorso || "").includes("autonomia") ? "Clic autonomia" : "", row.classifica_raggiunta ? "Classifica raggiunta" : "", row.offerte_storico ? "Arrivo (storico)" : "", row.offerte_visualizzate ? "Offerte viste" : "", row.card_cliccata ? "Card cliccata" : ""].filter(Boolean).join(" → ");
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: formatDate(row.first_at) }), node("small", { text: [({m:"Mobile",c:"Computer",t:"Tablet"})[row.device]||row.device, Number(row.tempo_attivo_secondi)>0?`${formatDurationSeconds(row.tempo_attivo_secondi)} attivi`:"tempo attivo non misurato"].filter(Boolean).join(" · ") })]),
        node("td", { className: "analytics-journey-intent" }, [node("strong", { text: intent }), node("small", { text: intentBasis })]),
        node("td", {}, [node("strong", { text: source }), node("small", { text: [row.campaign, row.term].filter(Boolean).join(" · ") })]),
        node("td", { text: row.scelta_percorso || "—" }),
        node("td", {}, [node("strong", { text: comparison }), node("small", { text: comparisonBasis.replace(/^ · /, "") })]),
        node("td", {}, [badge(row.esito_sessione || "—", analyticsJourneyOutcomeTone(row)), node("small", { text: [row.abbandono_fase ? `Ultima fase: ${row.abbandono_fase}` : "", row.misurazione_offerte ? `Tracking: ${row.misurazione_offerte}` : ""].filter(Boolean).join(" · ") }), node("small", { text: measuredSteps }), node("small", { text: routeEvidenceText(row) }), ...(row.oli?.events?[node("small",{text:`OLI · ${row.oli.opens} aperture · ${row.oli.actions} scelte`})]:[])]),
        node("td", {}, [node("div", { className: "row-actions" }, [journeySessionButton(row.session_id)])])
      ]));
    });
    renderAnalyticsPagination(byId("journeyPagination"), cache.journeyPage?.total ?? rows.length, "journeys", () => requestFunnelPage());
  }

  function analyticsCellDetails(label, tone, title, lines = []) {
    const details = node("details", { className: "analytics-cell-details" });
    const summary = node("summary", { className: tone || "info", text: label || "Dettaglio" });
    const body = node("div", { className: "analytics-cell-detail-body" });
    if (title) body.append(node("strong", { text: title }));
    (Array.isArray(lines) ? lines : [lines]).filter(Boolean).forEach(line => body.append(node("small", { text: String(line) })));
    details.append(summary, body);
    return details;
  }

  function pdfSessionTone(row = {}) {
    const status = String(row.pdf_esito || "").toLowerCase();
    const errors = Number(row.pdf_error_count || 0);
    const unreadable = Number(row.pdf_unrecognized_count || 0);
    if (errors > 0 || unreadable > 0 || status.includes("interrott") || status.includes("errore") || status.includes("non riconosciuto")) return "danger";
    if (Number(row.pdf_missing_field_count || 0) > 0 || status.includes("mancant") || status.includes("confermare")) return "warn";
    if (row.pdf_analisi_completata || status.includes("success") || status.includes("riuscit")) return "ok";
    return "info";
  }

  function pdfProgressTone(row = {}) {
    if (row.pdf_analisi_completata) return "ok";
    if (row.pdf_analisi_interrotta) return "danger";
    if (row.pdf_analisi_avviata || row.pdf_file_selezionato) return "warn";
    return "info";
  }

  function offerOutcomeTone(row = {}) {
    const pdf = row.percorsi_dettaglio?.pdf || {};
    if (pdf.redirect || pdf.request || pdf.card) return "ok";
    if (pdf.viewed || pdf.reached || pdf.legacy) return "info";
    return "warn";
  }

  function renderPdfServerDiagnostics() {
    const target = byId("pdfServerDiagnostics");
    if (!target) return;
    clear(target);
    const model = cache.pdfServerDiagnostics;
    if (!model) { target.append(node("p",{text:"Diagnostica server non ancora disponibile."})); return; }
    const labels = {success:"Dati essenziali presenti",success_missing_data:"Dati mancanti",unreadable:"Non riconosciuta",failed:"Fallita"};
    for (const scope of ["public","staff"]) {
      const c = model.counts?.[scope] || {};
      target.append(node("p",{text:`${scope === "public" ? "Sito pubblico" : "Verifica staff"}: ${c.total || 0} letture · ${c.success || 0} complete · ${c.success_missing_data || 0} incomplete · ${c.unreadable || 0} non riconosciute · ${c.failed || 0} fallite · ${c.coverageWarnings || 0} periodi anomali.`}));
    }
    if (!model.total) { target.append(node("p",{text:"Nessun esito server registrato nel mese selezionato. I dati precedenti alla patch non sono ricostruibili."})); return; }
    const table = node("table",{className:"data-table analytics-compact-table"});
    const thead = node("thead",{},[node("tr",{},["Data / origine","Esito","Dati tecnici letti","Periodo del consumo","Sessione"].map(label=>node("th",{text:label})))]);
    const body = node("tbody");
    const fields = {consumo_luce_kwh:"Luce annuo (kWh)",consumo_periodo_luce_kwh:"Luce periodo (kWh)",consumo_gas_smc:"Gas annuo (Smc)",consumo_periodo_gas_smc:"Gas periodo (Smc)",prezzo_luce_eur_kwh:"Luce (€/kWh)",prezzo_gas_eur_smc:"Gas (€/Smc)",quota_fissa_vendita_luce_eur_anno:"Fisso luce (€/anno)",quota_fissa_vendita_gas_eur_anno:"Fisso gas (€/anno)",total_amount_eur:"Totale (€)"};
    const coverageLabels = {shorter_than_year:"Periodo inferiore a un anno",longer_than_year:"Periodo superiore a un anno",approximately_year:"Circa un anno",unknown:"Periodo non verificabile"};
    for (const item of model.attempts || []) {
      const reader = item.reader || {};
      const values = Object.entries(fields).filter(([key])=>reader.numbers?.[key] != null).map(([key,label])=>`${label}: ${reader.numbers[key]}`);
      const missing = (reader.missingFinal || []).flatMap(group=>group.fields.map(field=>`${group.commodity}: ${({annual_consumption:"consumo annuo",unit_price:"prezzo unitario",fixed_fee:"quota fissa"})[field] || field}`));
      const coverage = (reader.annualCoverage || []).map(c=>`${c.field === "consumo_luce_kwh" ? "Luce" : "Gas"}: ${coverageLabels[c.status] || "Non verificabile"}${c.from ? " · "+c.from+" → "+c.to+" ("+c.days+" giorni)" : ""}`);
      body.append(node("tr",{},[
        node("td",{},[node("strong",{text:formatDate(item.createdAt)}),node("small",{text:item.scope === "staff" ? "Verifica staff" : "Sito pubblico"})]),
        node("td",{},[node("strong",{text:labels[item.status] || item.status}),node("small",{text:[item.code,item.stage,reader.commodity,reader.documentKind,reader.parserVersion,reader.elapsedMs != null ? Math.round(reader.elapsedMs/1000)+" s" : ""].filter(Boolean).join(" · ")})]),
        node("td",{},[node("span",{text:values.join(" · ") || "—"}),node("small",{text:missing.length ? "Mancanti: "+missing.join(", ") : ""})]),
        node("td",{text:coverage.join(" · ") || "—"}),
        node("td",{},item.sessionId ? [journeySessionButton(item.sessionId)] : [node("span",{text:"—"})])
      ]));
    }
    table.append(thead,body); target.append(node("div",{className:"table-wrap"},[table]));
    if(model.total>model.attempts.length)target.append(node("small",{text:"Mostrate le ultime "+model.attempts.length+" letture su "+model.total+"; i conteggi includono tutto il mese."}));
  }

  function renderPdfJourneyAnalytics() {
    const allRows = Array.isArray(cache.journeys) ? cache.journeys : [];
    const rows = cache.pdfPage?.rows || [];
    const summary = cache.journeySummary || {};
    text(byId("pdfJourneySelected"), formatNumber(summary.pdf || 0));
    text(byId("pdfJourneyPicker"), formatNumber(summary.pdfPickerOpened || 0));
    text(byId("pdfJourneyFile"), formatNumber(summary.pdfFileSelected || 0));
    text(byId("pdfJourneyStarted"), formatNumber(summary.pdfStarted || 0));
    text(byId("pdfJourneyCompleted"), formatNumber(summary.pdfCompleted || 0));
    text(byId("pdfJourneyInterrupted"), formatNumber(summary.pdfInterrupted || 0));
    text(byId("pdfJourneyMissing"), formatNumber(summary.pdfWithMissingFields || 0));
    text(byId("pdfJourneyExplicit"), formatNumber(summary.pdfSelectedRecorded || 0));
    const body = byId("pdfJourneyRows");
    if (!body) return;
    clear(body);
    const pageData = {rows};
    if (!rows.length) body.append(node("tr", {}, [node("td", { text: "Nessuna sessione PDF disponibile.", attrs: { colspan: "7" } })]));
    pageData.rows.forEach(row => {
      const steps = [
        row.pdf_scelto ? "scelto ✓" : "",
        row.pdf_picker_aperto ? "selettore ✓" : "",
        row.pdf_file_selezionato ? "file ✓" : "",
        row.pdf_analisi_avviata ? "analisi ✓" : "",
        row.pdf_analisi_completata ? "completata ✓" : row.pdf_analisi_interrotta ? "interrotta" : "",
        row.pdf_dati_confermati ? "dati confermati ✓" : "",
      ].filter(Boolean).join(" · ") || "PDF inferito dallo storico";
      const readableReason = row.pdf_diagnostic_reason || pdfDiagnosticReason({
        status: String(row.pdf_esito || "").includes("non riconosciuto") ? "unrecognized" : String(row.pdf_esito || "").includes("interrott") ? "interrupted" : "",
        codes: row.pdf_diagnostic_codes,
        missingFieldCount: row.pdf_missing_field_count,
        mixedDocuments: row.pdf_mixed_documents,
        mergeBlocked: row.pdf_merge_blocked,
      });
      const diagnostics = [readableReason ? `Motivo: ${readableReason}` : "", row.pdf_missing_fields ? `Mancanti: ${row.pdf_missing_fields}` : "", row.pdf_diagnostic_codes ? `Codici: ${row.pdf_diagnostic_codes}` : "", row.pdf_analysis_stages ? `Fase: ${row.pdf_analysis_stages}` : ""].filter(Boolean).join(" · ") || "Nessuna diagnostica registrata";
      const pdf = row.percorsi_dettaglio?.pdf || {};
      const afterPdf = pdf.redirect ? "Redirect registrato dal PDF" : pdf.request ? "Richiesta registrata dal PDF" : pdf.card ? "Card cliccata dal PDF" : pdf.viewed ? "Offerte viste" : pdf.reached ? "Classifica raggiunta" : pdf.legacy ? "Arrivo offerte (criterio storico)" : pdf.completed ? "Confronto completato" : pdf.started ? "Confronto avviato" : "Nessun esito attribuito al PDF";
      const analysisTone = pdfSessionTone(row);
      const pdfTone = pdfProgressTone(row);
      const offerTone = offerOutcomeTone(row);
      const analysisMeta = [
        row.pdf_file_count ? `${row.pdf_file_count} file` : "",
        row.pdf_success_count !== "" ? `${row.pdf_success_count} riusciti` : "",
        row.pdf_unrecognized_count !== "" ? `${row.pdf_unrecognized_count} non riconosciuti` : "",
        row.pdf_error_count !== "" ? `${row.pdf_error_count} errori` : "",
      ].filter(Boolean).join(" · ");
      body.append(node("tr", { className: `analytics-session-tone-${analysisTone}` }, [
        node("td", {}, [node("strong", { text: formatDate(row.first_at) }), node("small", { text: row.device || "" })]),
        node("td", {}, [node("strong", { text: analyticsSourceLabel(row.source || "direct") }), node("small", { text: row.intento || "Intento non determinabile" })]),
        node("td", {}, [analyticsCellDetails("PDF", pdfTone, "Passaggi PDF", [steps])]),
        node("td", { className: "analytics-pdf-status" }, [analyticsCellDetails("Analisi", analysisTone, row.pdf_esito || "Esito non disponibile", [analysisMeta])]),
        node("td", {}, [analyticsCellDetails(row.pdf_missing_field_count ? `${row.pdf_missing_field_count} mancanti` : "Diagnostica", row.pdf_missing_field_count ? "warn" : analysisTone === "danger" ? "danger" : "info", row.pdf_missing_field_count ? `${row.pdf_missing_field_count} dati mancanti` : "Diagnostica PDF", [diagnostics])]),
        node("td", {}, [analyticsCellDetails(pdf.viewed || pdf.reached || pdf.legacy || pdf.card || pdf.redirect || pdf.request ? "Offerte" : "Dopo PDF", offerTone, afterPdf, [])]),
        node("td", {}, [node("div", { className: "row-actions" }, [journeySessionButton(row.session_id)])])
      ]));
    });
    renderAnalyticsPagination(byId("pdfJourneyPagination"), cache.pdfPage?.total ?? rows.length, "pdf", () => requestFunnelPage());
  }

  function renderPhotoJourneyAnalytics() {
    const summary = cache.photoJourneySummary || {};
    text(byId("photoJourneySessions"), formatNumber(summary.sessions || 0));
    text(byId("photoJourneyCamera"), formatNumber(summary.cameraSessions || 0));
    text(byId("photoJourneyGallery"), formatNumber(summary.gallerySessions || 0));
    text(byId("photoJourneyStarted"), formatNumber(summary.startedSessions || 0));
    text(byId("photoJourneyCompleted"), formatNumber(summary.completedSessions || 0));
    text(byId("photoJourneyComplete"), formatNumber(summary.completeSessions || 0));
    text(byId("photoJourneyMissing"), formatNumber(summary.missingDataSessions || 0));
    text(byId("photoJourneyUnreadable"), formatNumber(summary.unreadableSessions || 0));
    text(byId("photoJourneyAutoCompare"), formatNumber(summary.autoCompareSessions || 0));
    text(byId("photoJourneyOffersLegacy"), formatNumber(summary.offersLegacySessions || 0));
    text(byId("photoJourneyOffersReached"), formatNumber(summary.offersReachedSessions || 0));
    text(byId("photoJourneyOffers"), formatNumber(summary.offersViewedSessions || 0));
    const sessions = Number(summary.sessions || 0);
    const offers = Number(summary.offersViewedSessions || 0);
    const status = byId("photoJourneyStatus");
    if (status) status.textContent = sessions
      ? `${formatNumber(summary.offersLegacySessions || 0)} arrivi secondo il criterio storico; ${formatNumber(summary.offersReachedSessions || 0)} arrivi misurati; ${formatNumber(offers)} visioni registrate. Totale sessioni foto: ${formatNumber(sessions)}. Classifiche attribuite alla foto solo con evidenza di confronto da foto; le origini ambigue restano separate.`
      : "Nessuna sessione foto registrata nel mese visualizzato.";
  }

  function switchoRangeStart(range = "30d") {
    const days = range === "7d" ? 7 : range === "30d" ? 30 : 0;
    if (!days) return 0;
    const month = analyticsSelectedMonth();
    const [year, monthNumber] = month.split("-").map(Number);
    const start = new Date(year, monthNumber - 1, 1, 0, 0, 0).getTime();
    const end = new Date(year, monthNumber, 1, 0, 0, 0).getTime();
    const anchor = month === analyticsCurrentMonthKey() ? Date.now() : end;
    return Math.max(start, anchor - days * 86400000);
  }

  function filteredSwitchoRows() {
    const rows = Array.isArray(cache.switcho?.rows) ? cache.switcho.rows : [];
    const range = String(byId("switchoRange")?.value || "30d");
    const source = String(byId("switchoSourceFilter")?.value || "");
    const from = switchoRangeStart(range);
    return rows.filter(row => {
      const created = new Date(row.createdAt || row.firstAt || 0).getTime();
      const rangeMatch = !from || (Number.isFinite(created) && created >= from);
      const sourceMatch = !source || String(row.trafficSource || "direct") === source;
      return rangeMatch && sourceMatch;
    });
  }

  function populateSwitchoSourceFilter() {
    const select = byId("switchoSourceFilter");
    if (!select) return;
    const selected = select.value;
    const rows = Array.isArray(cache.switcho?.rows) ? cache.switcho.rows : [];
    const counts = new Map();
    rows.forEach(row => {
      const key = String(row.trafficSource || "direct");
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    select.replaceChildren(
      node("option", { value: "", text: "Tutte le provenienze" }),
      ...entries.map(([key, count]) => node("option", { value: key, text: `${switchoSourceLabel(key)} (${formatNumber(count)})` }))
    );
    select.value = counts.has(selected) ? selected : "";
  }

  function renderSwitchoAnalytics() {
    populateSwitchoSourceFilter();
    const rows = filteredSwitchoRows();
    const offerSelections = rows.filter(row => row.choiceRecorded || row.offerName).length;
    const guided = rows.filter(row => !row.offerName).length;
    const redirects = rows.filter(row => row.redirectRecorded || row.landingOpened).length;
    text(byId("switchoSessions"), formatNumber(rows.length));
    text(byId("switchoOfferSelections"), formatNumber(offerSelections));
    text(byId("switchoGuided"), formatNumber(guided));
    text(byId("switchoRedirects"), formatNumber(redirects));
    const rangeLabel = ({ month: "mese visualizzato", "7d": "ultimi 7 giorni", "30d": "ultimi 30 giorni", all: "tutto il mese" })[String(byId("switchoRange")?.value || "30d")] || "periodo selezionato";
    const source = String(byId("switchoSourceFilter")?.value || "");
    text(byId("switchoFilterInfo"), rows.length
      ? `${formatNumber(rows.length)} sessioni verso Switcho · ${rangeLabel}${source ? ` · ${switchoSourceLabel(source)}` : ""}. Redirect avviato da OffertaLogica; non certifica il completamento sul sito partner.`
      : `Nessun passaggio Switcho · ${rangeLabel}${source ? ` · ${switchoSourceLabel(source)}` : ""}.`);

    const body = byId("switchoRows");
    if (!body) return;
    clear(body);
    const pageData = analyticsPageRows(rows, "switcho");
    if (!rows.length) body.append(node("tr", {}, [node("td", { text: "Nessun passaggio Switcho nel periodo selezionato.", attrs: { colspan: "8" } })]));
    pageData.rows.forEach(row => {
      const sessionId = String(row.sessionId || "");
      const displayId = sessionId.length > 18 ? `${sessionId.slice(0, 9)}…${sessionId.slice(-6)}` : sessionId || "—";
      const ranking = [row.economyRank != null ? `economica ${row.economyRank}` : "", row.displayRank != null ? `vista ${row.displayRank}` : ""].filter(Boolean).join(" · ") || "—";
      const values = [row.annualCost != null ? `costo ${formatMoney(row.annualCost)}` : "", row.annualSaving != null ? `risparmio ${formatMoney(row.annualSaving)}` : ""].filter(Boolean).join(" · ") || "—";
      const offer = [row.provider, row.offerName].filter(Boolean).join(" · ") || "Percorso guidato senza offerta associata";
      const path = `${switchoPathLabel(row)} · ${switchoOriginLabel(row.dataOrigin)}`;
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: formatDate(row.createdAt || row.firstAt) })]),
        node("td", {}, [node("strong", { text: switchoSourceLabel(row.trafficSource) }), node("small", { text: [row.trafficCampaign, row.trafficTerm].filter(Boolean).join(" · ") })]),
        node("td", { text: path }), node("td", { text: offer }), node("td", { text: ranking }), node("td", { text: values }),
        node("td", {}, [badge(switchoStatusLabel(row), row.landingOpened || row.redirectRecorded ? "ok" : "warn")]),
        node("td", {}, [node("span", { className: "switcho-session", text: displayId, attrs: { title: sessionId || "" } }), journeySessionButton(sessionId)])
      ]));
    });
    renderAnalyticsPagination(byId("switchoPagination"), rows.length, "switcho", renderSwitchoAnalytics);
  }

  async function exportSwitchoCsv() {
    const rows = filteredSwitchoRows();
    if (!rows.length) {
      setMessage("info", "Nessun passaggio Switcho da esportare con i filtri selezionati.");
      return;
    }
    try {
      if (typeof recordExportAudit === "function") {
        await recordExportAudit("switcho", { metadata: { rows: rows.length, range: byId("switchoRange")?.value || "30d", source: byId("switchoSourceFilter")?.value || "all" } }).catch(() => {});
      }
      const moneyCell = value => value == null || !Number.isFinite(Number(value)) ? "" : Number(value).toFixed(2).replace(".", ",");
      const csvRows = [[
        "Data", "Session ID", "Provenienza", "Campagna", "Medium", "Termine", "Content", "Campaign ID", "Ad group ID", "Creative ID", "Match type", "Device", "Rete Ads", "Referrer", "Landing", "Click ID tipo", "Click ID", "Percorso Switcho", "Origine dati",
        "Fornitore", "Offerta", "Posizione economica", "Posizione visualizzata", "Costo annuo stimato EUR", "Risparmio annuo stimato EUR",
        "Scelta card registrata", "Redirect registrato", "Landing Switcho avviata", "Lead ID"
      ], ...rows.map(row => [
        row.createdAt || row.firstAt || "", row.sessionId || "", switchoSourceLabel(row.trafficSource), row.trafficCampaign || "", row.trafficMedium || "", row.trafficTerm || "",
        row.trafficContent || "", row.trafficCampaignId || "", row.trafficAdGroupId || "", row.trafficCreativeId || "", row.trafficMatchType || "", row.trafficDevice || "", row.trafficNetwork || "",
        row.trafficReferrer || "", row.trafficLandingPage || "", row.trafficClickIdType || "", row.trafficClickId || "",
        switchoPathLabel(row), switchoOriginLabel(row.dataOrigin), row.provider || "", row.offerName || "", row.economyRank ?? "", row.displayRank ?? "",
        moneyCell(row.annualCost), moneyCell(row.annualSaving), row.choiceRecorded ? "SI" : "NO", row.redirectRecorded ? "SI" : "NO", row.landingOpened ? "SI" : "NO", row.leadId || ""
      ])];
      const cell = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      const content = "\ufeff" + csvRows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
      const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = node("a", { attrs: { href: url, download: `offertalogica-switcho-${new Date().toISOString().slice(0, 10)}.csv` } });
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("success", `CSV Switcho generato: ${rows.length} sessioni.`);
    } catch (error) {
      setMessage("error", friendlyError(error));
    }
  }


  function offerRouteProviderText(items = []) {
    const rows = Array.isArray(items) ? items : [];
    if (!rows.length) return "";
    return rows.slice(0, 3).map(item => `${item.key} ${formatNumber(item.count)}`).join(" · ");
  }

  function renderOfferRouteAnalytics() {
    const payload = cache.offerRoutes && typeof cache.offerRoutes === "object" ? cache.offerRoutes : {};
    const summary = payload.summary && typeof payload.summary === "object" ? payload.summary : {};
    const ol = summary.offertalogicaPartner || {};
    const switcho = summary.switchoProvider || {};
    const external = summary.externalProvider || {};
    const noRoute = summary.noRoute || {};

    text(byId("offerRouteOlSessions"), formatNumber(ol.sessions || 0));
    text(byId("offerRouteSwitchoSessions"), formatNumber(switcho.sessions || 0));
    text(byId("offerRouteExternalSessions"), formatNumber(external.sessions || 0));

    const olParts = [
      ol.opens ? `${formatNumber(ol.opens)} aperture` : "",
      ol.billUploads ? `${formatNumber(ol.billUploads)} bollette` : "",
      ol.switchoChoices ? `${formatNumber(ol.switchoChoices)} verso Switcho` : "",
      ol.partnerRedirects ? `${formatNumber(ol.partnerRedirects)} redirect partner` : "",
    ].filter(Boolean);
    const switchoParts = [
      switcho.opens ? `${formatNumber(switcho.opens)} aperture` : "",
      switcho.switchoChoices ? `${formatNumber(switcho.switchoChoices)} passaggi Switcho` : "",
    ].filter(Boolean);
    const externalParts = [
      external.opens ? `${formatNumber(external.opens)} aperture` : "",
      external.providerRedirects ? `${formatNumber(external.providerRedirects)} uscite al fornitore` : "",
    ].filter(Boolean);

    text(byId("offerRouteOlMeta"), olParts.join(" · ") || "Nessun percorso registrato");
    text(byId("offerRouteSwitchoMeta"), switchoParts.join(" · ") || "Nessun percorso registrato");
    text(byId("offerRouteExternalMeta"), externalParts.join(" · ") || "Nessun percorso registrato");

    const providerParts = [
      offerRouteProviderText(ol.topProviders) ? `OffertaLogica: ${offerRouteProviderText(ol.topProviders)}` : "",
      offerRouteProviderText(switcho.topProviders) ? `Switcho: ${offerRouteProviderText(switcho.topProviders)}` : "",
      offerRouteProviderText(external.topProviders) ? `Esterni: ${offerRouteProviderText(external.topProviders)}` : "",
    ].filter(Boolean);
    const extra = Number(noRoute.sessions || 0) > 0 ? ` · Senza percorso verificato: ${formatNumber(noRoute.sessions)}` : "";
    text(byId("offerRouteStatus"), Number(summary.classifiedSessions || 0) > 0
      ? `${formatNumber(summary.classifiedSessions)} sessioni classificate dal nuovo routing. ${providerParts.join(" · ") || "Nessun fornitore ancora disponibile."}${extra}`
      : `Nessuna sessione ancora classificata dal nuovo routing.${extra}`);
  }

  function renderAnalytics() {
    const summary = cache.analyticsSummary || {};
    const fullSummary = cache.journeySummary || {};
    const activityFunnel = fullSummary.activity || summary.funnel || {};

    populateAnalyticsFilters();
    const sourceFilter = String(byId("analyticsSourceFilter")?.value || "");
    const baseSessionFunnel = fullSummary.sessionFunnel || summary.sessionFunnel || {};
    const sourceFunnels = fullSummary.sessionFunnelsBySource || summary.sessionFunnelsBySource || {};
    const sessionFunnel = sourceFilter ? (sourceFunnels[sourceFilter] || {}) : baseSessionFunnel;

    text(byId("analyticsEvents"), formatNumber(fullSummary.events ?? summary.recentEvents ?? 0));
    text(byId("analyticsSessions"), formatNumber(summary.attributedSessions || baseSessionFunnel.entries || 0));
    text(byId("analyticsLinkedLeads"), formatNumber(summary.linkedLeads || 0));
    text(byId("analyticsOtpRate"), sessionFunnel.otpSent ? `${Math.round((Number(sessionFunnel.otpVerifiedAfterSent || 0) / Number(sessionFunnel.otpSent)) * 100)}%` : "—");
    renderCompactAnalyticsFunnel(byId("analyticsFunnel"), sessionFunnel, sourceFilter ? cache.funnelTimings?.bySource?.[sourceFilter] : cache.funnelTimings?.all);
    renderOliSummary(byId("analyticsOliSummary"), sessionFunnel.oli);
    if (byId("analyticsDiagnostics")?.open && cache.diagnosticsLoaded) {
    renderActivityFunnel(byId("analyticsActivity"), activityFunnel);
    renderOfferRoutingRankList(byId("analyticsProviders"), fullSummary.topProviders || summary.topProviders || [], "Nessun provider cliccato");
    renderOfferRoutingRankList(byId("analyticsOffers"), fullSummary.topOffers || summary.topOffers || [], "Nessuna offerta cliccata");
    }
    renderTrafficComparison(byId("analyticsTrafficSources"), fullSummary.trafficSources || summary.trafficSources || [], sourceFunnels);
    const baseline = cache.analyticsBaseline || {};
    const period = cache.analyticsPeriod && typeof cache.analyticsPeriod === "object" ? cache.analyticsPeriod : {};
    text(byId("analyticsBaseline"), period.month
      ? `Periodo Funnel e traffico: ${period.label || analyticsMonthLabel(period.month)}${period.partial ? " · mese in corso" : ""}`
      : (baseline.label ? `Punto zero campagna: ${baseline.label}` : "Punto zero campagna"));
    text(byId("analyticsFunnelNote"), sourceFilter
      ? `Provenienza selezionata: ${analyticsSourceLabel(sourceFilter)}. Le percentuali sono rispetto agli ingressi della stessa provenienza; medio, manuale, foto, PDF, tre domande e business sono percorsi distinti.`
      : "Tutte le provenienze. Le percentuali sono rispetto agli ingressi; medio, manuale, foto, PDF, tre domande e business sono percorsi distinti e non vengono più sommati in un unico numero.");
    const journeyScope = byId("analyticsJourneyScope");
    if (journeyScope) {
      const loaded = Number(cache.journeyWindow?.loadedEvents || 0);
      journeyScope.textContent = cache.analyticsAggregationMode === "monthly_paged" ? `Vista mensile: ${formatNumber(loaded)} eventi analizzati; 10 sessioni per pagina. Dettaglio completo su richiesta.` : cache.analyticsAggregationMode === "monthly_single_scan"
        ? `Vista mensile: KPI e sessioni sono calcolati sul mese selezionato (${formatNumber(loaded)} eventi), con una sola lettura server del periodo per ridurre il carico.`
        : ["database","full_journey_scan"].includes(cache.analyticsAggregationMode)
          ? `KPI calcolati sull’intero archivio. La tabella carica solo le sessioni recenti (${formatNumber(loaded)} eventi al massimo) per restare veloce; il CSV esporta il periodo completo.`
          : `Modalità compatibilità: KPI e tabella usano i dati recenti caricati (${formatNumber(loaded || cache.analytics.length)} eventi).`;
    }
    renderJourneyAnalytics();
    if (byId("analyticsDiagnostics")?.open && cache.diagnosticsLoaded) {
      renderLandingTraffic();
      renderPdfServerDiagnostics();
      if (byId("analyticsPdfDetails")?.open && cache.pdfPage) renderPdfJourneyAnalytics();
      renderPhotoJourneyAnalytics();
      renderSwitchoAnalytics();
      renderOfferRouteAnalytics();
    }
    if (!byId("analyticsArchiveDetails")?.open || !cache.archiveLoaded) return;
    const filteredEvents = filteredAnalyticsEvents();
    const body = byId("analyticsRows");
    clear(body);
    const selectedEventCount = selectedAnalyticsEventFilters.size;
    const filterModeLabel = selectedEventCount > 1 ? ` · filtro ${analyticsEventFilterMode === "all" ? "AND per sessione" : "OR"}` : "";
    text(byId("analyticsFilterInfo"), `${formatNumber(filteredEvents.length)} risultati nei ${formatNumber(cache.analytics.length)} eventi recenti caricati${filterModeLabel} · CSV = archivio completo`);
    const pageData = analyticsPageRows(filteredEvents, "events");
    if (!filteredEvents.length) body.append(node("tr", {}, [node("td", { text: "Nessun evento corrisponde ai filtri selezionati.", attrs: { colspan: "7" } })]));
    pageData.rows.forEach(event => {
      const values = analyticsEventValueText(event);
      const sessionButton = node("button", { className: "button secondary compact", type: "button", text: "Vedi sessione" });
      sessionButton.disabled = !event.sessionId;
      sessionButton.addEventListener("click", () => openAnalyticsSession(event));
      const eventCsvButton = node("button", { className: "button secondary compact", type: "button", text: "CSV evento" });
      eventCsvButton.addEventListener("click", () => { void downloadAnalyticsMappedCsv([event], `offertalogica-evento-${event.id}-${new Date().toISOString().slice(0, 10)}.csv`, "analytics_event"); });
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: formatDate(event.createdAt) }), node("small", { text: `#${event.id}` })]),
        node("td", {}, [badge(staffEventLabel(event), "info"), node("small", { text: event.eventType === "session_engagement" ? staffEngagementReasonLabel(event.engagementReason) : (event.reason || "") })]),
        node("td", {}, [node("strong", { text: event.trafficSource ? analyticsSourceLabel(event.trafficSource) : (event.dataOrigin ? staffDataOriginLabel(event) : (event.source || "—")) }), node("small", { text: [event.trafficCampaign, event.trafficTerm, event.dataOrigin ? staffDataOriginLabel(event) : "", event.page].filter(Boolean).join(" · ") })]),
        node("td", {}, [node("strong", { text: [event.provider, event.offerName].filter(Boolean).join(" · ") || "—" }), node("small", { text: event.destinationStatus || "" })]),
        node("td", { text: values }),
        node("td", {}, [badge(event.leadId ? "collegato" : "anonimo", event.leadId ? "ok" : "warn"), node("small", { text: event.leadId || "" })]),
        node("td", {}, [node("div", { className: "row-actions" }, [sessionButton, eventCsvButton])])
      ]));
    });
    renderAnalyticsPagination(byId("analyticsEventsPagination"), filteredEvents.length, "events", renderAnalytics);
  }

  async function deleteAnalyticsEvent(event) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina evento", message: `Eliminare l’evento analytics #${event.id}?`, confirmLabel: "ELIMINA" }))) return;
    await runDestructiveAction(async () => {
      await staffFetch(`/api/staff-analytics?id=${encodeURIComponent(event.id)}`, {
        method: "DELETE",
        headers: { "X-Staff-Confirmation": "ELIMINA_EVENTO" },
      });
      await loadAnalytics({ silent: true });
    }, "Evento analytics eliminato.");
  }





  async function exportAnalyticsCsv(scope = "events") {
    const range = String(byId("analyticsExportRange")?.value || "month");
    const month = analyticsSelectedMonth();
    const labels = {
      events: "analytics completo", sessions: "sessioni", paths: "percorsi", pdf: "percorso PDF",
      switcho: "percorso Switcho", traffic: "provenienza e intento", offers: "offerte", landing: "landing"
    };
    const filenames = {
      events: "analytics-completo", sessions: "funnel-sessioni", paths: "percorsi", pdf: "percorso-pdf",
      switcho: "percorso-switcho", traffic: "provenienza-intento", offers: "offerte", landing: "landing"
    };
    const label = labels[scope] || "analytics";
    try {
      setMessage("info", `Preparazione CSV ${label}…`);
      if (typeof recordExportAudit === "function") await recordExportAudit(`analytics_${scope}`, { metadata: { range, scope } }).catch(() => {});
      const monthQuery = range === "month" ? `&month=${encodeURIComponent(month)}` : "";
      const blob = await staffFetch(`/api/staff-analytics?format=csv&scope=${encodeURIComponent(scope)}&range=${encodeURIComponent(range)}${monthQuery}`, { expectBlob: true });
      const url = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const link = node("a", { attrs: { href: url, download: `offertalogica-${filenames[scope] || "analytics"}-${range}-${date}.csv` } });
      document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setMessage("success", `CSV ${label} generato con tutti i dati del periodo selezionato.`);
    } catch (error) {
      setMessage("error", `Esportazione analytics bloccata: ${friendlyError(error)}`);
    }
  }


  function usageVisitorLabel(hash) {
    const value = String(hash || "");
    return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-6)}` : (value || "—");
  }

  function renderUsageExclusions(usage) {
    const body = byId("usageExclusionRows");
    if (!body) return;
    clear(body);
    const exclusions = Array.isArray(usage?.exclusions) ? usage.exclusions : [];
    if (!exclusions.length) {
      body.append(node("tr", {}, [node("td", { text: "Nessuna esclusione attiva.", attrs: { colspan: "5" } })]));
      return;
    }
    exclusions.forEach((entry) => {
      const typeLabel = entry.subjectType === "ip_hash" ? "IP" : entry.subjectType === "visitor_hash" ? "Visitor" : entry.subjectType || "—";
      const action = node("td");
      if (isAdmin()) {
        const revoke = node("button", { className: "button danger compact", type: "button", text: "REVOCA" });
        revoke.addEventListener("click", () => revokeUsageExclusion(entry).catch(error => setMessage("error", friendlyError(error))));
        action.append(revoke);
      } else {
        action.textContent = "—";
      }
      body.append(node("tr", {}, [
        node("td", { text: typeLabel }),
        node("td", { text: entry.label || "—" }),
        node("td", {}, [node("strong", { text: usageVisitorLabel(entry.subjectHash), attrs: { title: String(entry.subjectHash || "") } })]),
        node("td", { text: formatDate(entry.createdAt) }),
        action,
      ]));
    });
  }

  async function usageExclusionAction(action, payload = {}) {
    return staffFetch("/api/staff-analytics?mode=usage-exclusion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
  }

  async function excludeCurrentUsageIp() {
    if (!isAdmin() || busy) return;
    const confirmed = await confirmAction({
      title: "Escludi IP corrente",
      message: "Escludere dai conteggi Usage Control l'indirizzo IP pubblico con cui stai usando ora la Staff? Tutti gli utenti che condividono lo stesso IP pubblico saranno esclusi finché l'esclusione resta attiva.",
      confirmLabel: "ESCLUDI",
    });
    if (!confirmed) return;
    const label = String(byId("usageExclusionLabel")?.value || "IP personale Staff").trim().slice(0, 120);
    setBusy(true);
    try {
      const result = await usageExclusionAction("exclude_current_ip", { label, reason: "Esclusione manuale Usage Control" });
      await loadUsage({ silent: true });
      setMessage("success", result.created === false ? "Questo IP era già escluso." : "IP corrente escluso dai conteggi Usage Control.");
    } finally {
      setBusy(false);
    }
  }

  async function excludeUsageIp() {
    if (!isAdmin() || busy) return;
    const ip = String(byId("usageExclusionIp")?.value || "").trim();
    if (!ip) {
      setMessage("error", "Indica l'indirizzo IP da escludere.");
      return;
    }
    const label = String(byId("usageExclusionLabel")?.value || "IP escluso").trim().slice(0, 120);
    setBusy(true);
    try {
      const result = await usageExclusionAction("exclude_ip", { ip, label, reason: "Esclusione manuale Usage Control" });
      if (byId("usageExclusionIp")) byId("usageExclusionIp").value = "";
      await loadUsage({ silent: true });
      setMessage("success", result.created === false ? "Questo IP era già escluso." : "IP escluso dai conteggi Usage Control.");
    } finally {
      setBusy(false);
    }
  }

  async function excludeUsageVisitor(row) {
    if (!isAdmin() || busy || !row?.visitorHash) return;
    const visitorLabel = usageVisitorLabel(row.visitorHash);
    const confirmed = await confirmAction({
      title: "Escludi visitor",
      message: `Escludere ${visitorLabel} dai conteggi Usage Control? L'esclusione riguarda questo identificatore browser e resta attiva finché non viene revocata.`,
      confirmLabel: "ESCLUDI",
    });
    if (!confirmed) return;
    const label = String(byId("usageExclusionLabel")?.value || `Visitor ${visitorLabel}`).trim().slice(0, 120);
    setBusy(true);
    try {
      const result = await usageExclusionAction("exclude_visitor", { visitorHash: row.visitorHash, label, reason: "Esclusione manuale Usage Control" });
      await loadUsage({ silent: true });
      setMessage("success", result.created === false ? "Questo visitor era già escluso." : "Visitor escluso dai conteggi Usage Control.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeUsageExclusion(entry) {
    if (!isAdmin() || busy || !entry?.id) return;
    const confirmed = await confirmAction({
      title: "Revoca esclusione",
      message: `Revocare l'esclusione ${entry.label || usageVisitorLabel(entry.subjectHash)}? Gli utilizzi successivi torneranno a entrare nei conteggi.`,
      confirmLabel: "REVOCA",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await usageExclusionAction("revoke", { id: entry.id });
      await loadUsage({ silent: true });
      setMessage("success", "Esclusione revocata.");
    } finally {
      setBusy(false);
    }
  }

  function usageWindowLabel(days = 7) {
    const value = Number(days || 7);
    if (value === 1) return "24 ore";
    if (value === 30) return "30 giorni";
    return "7 giorni";
  }

  function usageToolLabel(tool = "all") {
    if (tool === "domestic") return "Domestico";
    if (tool === "business") return "Business";
    return "Tutti gli strumenti";
  }

  function usageSortedRows(rows = []) {
    const sorted = [...rows];
    if (usageUi.sort === "recent") {
      return sorted.sort((a, b) => String(b.lastAt || "").localeCompare(String(a.lastAt || "")));
    }
    if (usageUi.sort === "profiles") {
      return sorted.sort((a, b) => (
        Number(b.distinctProfiles || 0) - Number(a.distinctProfiles || 0)
        || Number(b.activeDays || 0) - Number(a.activeDays || 0)
        || String(b.lastAt || "").localeCompare(String(a.lastAt || ""))
      ));
    }
    if (usageUi.sort === "days") {
      return sorted.sort((a, b) => (
        Number(b.activeDays || 0) - Number(a.activeDays || 0)
        || Number(b.distinctProfiles || 0) - Number(a.distinctProfiles || 0)
        || String(b.lastAt || "").localeCompare(String(a.lastAt || ""))
      ));
    }
    return sorted.sort((a, b) => (
      Number(b.peak24h || 0) - Number(a.peak24h || 0)
      || Number(b.activeDays || 0) - Number(a.activeDays || 0)
      || Number(b.distinctProfiles || 0) - Number(a.distinctProfiles || 0)
      || String(b.lastAt || "").localeCompare(String(a.lastAt || ""))
    ));
  }

  function usageVisibleRows(usage = {}) {
    const rows = Array.isArray(usage.rows) ? usage.rows : [];
    const filtered = usageUi.view === "watch"
      ? rows.filter((row) => row?.watchCandidate === true)
      : rows;
    return usageSortedRows(filtered);
  }

  function renderUsagePagination(totalRows) {
    const target = byId("usagePagination");
    if (!target) return;
    clear(target);
    const totalPages = Math.max(1, Math.ceil(Number(totalRows || 0) / USAGE_PAGE_SIZE));
    usageUi.page = Math.min(Math.max(1, Number(usageUi.page || 1)), totalPages);
    const current = usageUi.page;
    if (totalPages <= 1) {
      target.append(node("span", { text: totalRows ? `Pagina 1 di 1 · ${formatNumber(totalRows)} risultati` : "Nessun risultato" }));
      return;
    }
    const addButton = (label, page, disabled = false, active = false) => {
      const button = node("button", { type: "button", text: label, className: active ? "active" : "" });
      button.disabled = disabled;
      if (!disabled && !active) button.addEventListener("click", () => { usageUi.page = page; renderUsage(); });
      target.append(button);
    };
    addButton("←", current - 1, current <= 1);
    const pages = new Set([1, totalPages, current, current - 1, current + 1, current - 2, current + 2].filter((page) => page >= 1 && page <= totalPages));
    let previous = 0;
    [...pages].sort((a, b) => a - b).forEach((page) => {
      if (previous && page - previous > 1) target.append(node("span", { text: "…" }));
      addButton(String(page), page, false, page === current);
      previous = page;
    });
    addButton("→", current + 1, current >= totalPages);
    target.append(node("span", { text: `${formatNumber(totalRows)} risultati · ${USAGE_PAGE_SIZE} per pagina` }));
  }

  function updateUsageControls(usage = {}) {
    document.querySelectorAll("[data-usage-view]").forEach((button) => {
      button.classList.toggle("active", String(button.dataset.usageView || "") === usageUi.view);
    });
    const period = byId("usagePeriod");
    if (period) period.value = String(usageUi.periodDays);
    const tool = byId("usageTool");
    if (tool) tool.value = usageUi.tool;
    const sort = byId("usageSort");
    if (sort) sort.value = usageUi.sort;

    const exclusionsPanel = byId("usageExclusionsPanel");
    const densityPanel = byId("usageDensityPanel");
    if (exclusionsPanel) exclusionsPanel.hidden = usageUi.view !== "excluded";
    if (densityPanel) densityPanel.hidden = usageUi.view === "excluded";

    const windowLabel = usageWindowLabel(usage.windowDays || usageUi.periodDays);
    text(byId("usageWindowHeader"), windowLabel);
    text(byId("usageWindowCopy"), `${windowLabel} · ${usageToolLabel(usage.tool || usageUi.tool)}`);
  }

  function renderUsage() {
    const usage = cache.usage && typeof cache.usage === "object" ? cache.usage : { summary: {}, rows: [], exclusions: [] };
    const summary = usage.summary || {};
    const windowLabel = usageWindowLabel(usage.windowDays || usageUi.periodDays);
    text(byId("usageVisitors"), summary.visitors || 0);
    text(byId("usageVisitorsMeta"), `${summary.watchVisitors || 0} da osservare · ${summary.occasionalVisitors || 0} occasionali`);
    text(byId("usageAnalyses"), summary.meaningfulAnalyses || 0);
    text(byId("usageBreakdown"), `Domestico ${summary.domesticAnalyses || 0} · Business ${summary.businessAnalyses || 0}`);
    text(byId("usageMultiDay"), summary.multiDayVisitors || 0);
    text(byId("usageMaxPeak24h"), summary.maxPeak24h || 0);
    text(byId("usageDistribution"), `P50 ${summary.p50Peak24h || 0} · P90 ${summary.p90Peak24h || 0}`);
    const adminControls = byId("usageExclusionAdminControls");
    if (adminControls) adminControls.hidden = !isAdmin();
    const currentIpButton = byId("usageExcludeCurrentIp");
    if (currentIpButton) currentIpButton.hidden = !isAdmin();
    renderUsageExclusions(usage);
    updateUsageControls(usage);

    const body = byId("usageRows");
    if (!body || usageUi.view === "excluded") return;
    clear(body);

    const visibleRows = usageVisibleRows(usage);
    const occasionalCount = Number(summary.occasionalVisitors || 0);
    const filterInfo = byId("usageFilterInfo");
    if (filterInfo) {
      filterInfo.textContent = usageUi.view === "watch"
        ? `${formatNumber(visibleRows.length)} visitor da osservare · ${formatNumber(occasionalCount)} occasionali raggruppati e nascosti`
        : `${formatNumber(visibleRows.length)} visitor nel periodo selezionato`;
    }

    if (!visibleRows.length) {
      const message = usageUi.view === "watch"
        ? `Nessun visitor con utilizzo ripetuto nel periodo ${windowLabel}. Gli utilizzi occasionali restano conteggiati nel riepilogo.`
        : `Nessun utilizzo conteggiabile nel periodo ${windowLabel}.`;
      body.append(node("tr", {}, [node("td", { text: message, attrs: { colspan: "11" } })]));
      renderUsagePagination(0);
      return;
    }

    const totalPages = Math.max(1, Math.ceil(visibleRows.length / USAGE_PAGE_SIZE));
    usageUi.page = Math.min(Math.max(1, Number(usageUi.page || 1)), totalPages);
    const start = (usageUi.page - 1) * USAGE_PAGE_SIZE;
    visibleRows.slice(start, start + USAGE_PAGE_SIZE).forEach((row) => {
      const action = node("td");
      if (isAdmin()) {
        const exclude = node("button", { className: "button secondary compact", type: "button", text: "ESCLUDI" });
        exclude.addEventListener("click", () => excludeUsageVisitor(row).catch((error) => setMessage("error", friendlyError(error))));
        action.append(exclude);
      } else {
        action.textContent = "—";
      }
      body.append(node("tr", {}, [
        node("td", {}, [node("strong", { text: usageVisitorLabel(row.visitorHash), attrs: { title: String(row.visitorHash || "") } })]),
        node("td", { text: row.analysesWindow ?? row.analyses7d ?? 0 }),
        node("td", { text: row.domesticAnalysesWindow ?? row.domesticAnalyses7d ?? 0 }),
        node("td", { text: row.businessAnalysesWindow ?? row.businessAnalyses7d ?? 0 }),
        node("td", { text: row.peak2h || 0 }),
        node("td", { text: row.peak24h || 0 }),
        node("td", { text: row.activeDays || 0 }),
        node("td", { text: row.sessions || 0 }),
        node("td", { text: row.distinctProfiles || 0 }),
        node("td", { text: formatDate(row.lastAt) }),
        action,
      ]));
    });
    renderUsagePagination(visibleRows.length);
  }

  async function loadUsage({ silent = false } = {}) {
    if (!silent) setMessage("info", "Aggiornamento utilizzo strumenti…");
    const params = new URLSearchParams({
      mode: "usage",
      days: String(usageUi.periodDays),
      tool: usageUi.tool,
    });
    const payload = await staffFetch(`/api/staff-analytics?${params.toString()}`);
    cache.usage = payload.usage && typeof payload.usage === "object"
      ? payload.usage
      : { mode: "shadow", summary: {}, rows: [], exclusions: [], windowDays: usageUi.periodDays, tool: usageUi.tool };
    usageUi.page = 1;
    renderUsage();
    if (!silent) setMessage("success", "Utilizzo strumenti aggiornato.");
  }

  let analyticsArchiveSequence = 0;
  let analyticsArchiveInFlight = false;
  async function loadAnalyticsArchive() {
    if (!byId("analyticsArchiveDetails")?.open || cache.archiveLoaded || analyticsArchiveInFlight) return;
    const sequence=++analyticsArchiveSequence, month=analyticsSelectedMonth();
    analyticsArchiveInFlight=true;
    text(byId("analyticsFilterInfo"),"Caricamento archivio eventi…");
    try {
      const payload=await staffFetch(`/api/staff-analytics?mode=funnel-events&month=${encodeURIComponent(month)}`);
      if(sequence!==analyticsArchiveSequence || month!==analyticsSelectedMonth())return;
      cache.analytics=Array.isArray(payload.events)?payload.events:[];
      cache.archiveLoaded=true;
      if(!cache.funnelLoading)renderAnalytics();
    } catch(error) { if(sequence===analyticsArchiveSequence)text(byId("analyticsFilterInfo"),`Archivio non disponibile: ${friendlyError(error)}`); }
    finally { if(sequence===analyticsArchiveSequence)analyticsArchiveInFlight=false; }
  }

  let funnelRequest = null;
  async function requestFunnelPage({refresh=false,silent=true} = {}) {
    const month=analyticsSelectedMonth(), landingRange=String(byId("landingPathRange")?.value||"30d");
    const source=String(byId("analyticsSourceFilter")?.value||""), measurement=String(byId("journeyMeasurementFilter")?.value||"all");
    const diagnostics=Boolean(byId("analyticsDiagnostics")?.open), pdf=diagnostics&&Boolean(byId("analyticsPdfDetails")?.open);
    const query=new URLSearchParams({mode:"funnel",month,landingRange,source,measurement,behavior:byId("journeyBehaviorFilter")?.value||"all",eventType:byId("journeyEventTypeFilter")?.value||"",search:byId("journeySearch")?.value?.trim()||"",page:String(analyticsPages.journeys),pdfPage:String(analyticsPages.pdf),snapshot:cache.funnelSnapshot,snapshotTo:cache.funnelSnapshot?String(cache.analyticsPeriod?.to||""):"",refresh:refresh?"1":"0",diagnostics:diagnostics?"1":"0",pdf:pdf?"1":"0"});
    const key=`${staffContextKey}:${query}`;
    if (funnelRequest?.key===key) return funnelRequest.promise;
    const sequence=++analyticsLoadSequence;
    cache.funnelLoading=true;
    const preserve=Boolean(cache.funnelSnapshot && cache.funnelContext===staffContextKey && cache.analyticsPeriod?.month===month);
    if (!preserve) {
      const loadingBody=byId("journeyRows");
      if(loadingBody){clear(loadingBody);loadingBody.append(node("tr",{},[node("td",{text:"Caricamento sessioni…",attrs:{colspan:"7"}})]));}
      clear(byId("journeyPagination"));
    }
    text(byId("analyticsJourneyScope"),"Aggiornamento in corso…");
    if(!silent)setMessage("info","Aggiornamento analytics…");
    const promise=(async()=>{
    try {
      const payload=await staffFetch(`/api/staff-analytics?${query}`);
      if(sequence!==analyticsLoadSequence || month!==analyticsSelectedMonth() || key!==`${staffContextKey}:${query}`)return;
      if(!payload.page || !Array.isArray(payload.page.rows))throw new Error("Risposta paginata analytics non disponibile");
      const changed=cache.funnelSnapshot!==payload.snapshot;
      cache.funnelSnapshot=payload.snapshot||"";
      cache.funnelContext=staffContextKey;
      if(payload.summary)cache.analyticsSummary=payload.summary;
      if(payload.journeySummary){cache.journeySummary=payload.journeySummary;cache.analyticsSummary=payload.journeySummary;}
      if(payload.timings)cache.funnelTimings=payload.timings;
      if(payload.landingPath)cache.landingPath=payload.landingPath;
      if(payload.journeyWindow)cache.journeyWindow=payload.journeyWindow;
      cache.analyticsAggregationMode=payload.aggregationMode;
      cache.analyticsPeriod=payload.period;
      cache.journeyPage=payload.page;cache.journeys=payload.page.rows;analyticsPages.journeys=payload.page.page;
      if(changed){cache.diagnosticsLoaded=false;cache.pdfPage=null;if(refresh){cache.analytics=[];cache.archiveLoaded=false;}}
      if(payload.diagnostics){
        cache.diagnosticsLoaded=true;cache.switcho=payload.diagnostics.switcho;cache.offerRoutes=payload.diagnostics.offerRoutes;cache.photoJourneySummary=payload.diagnostics.photoJourneySummary;cache.pdfServerDiagnostics=payload.diagnostics.pdfServerDiagnostics;
        cache.journeySummary.topProviders=payload.diagnostics.topProviders;cache.journeySummary.topOffers=payload.diagnostics.topOffers;
      }
      if(payload.pdfPage){cache.pdfPage=payload.pdfPage;analyticsPages.pdf=payload.pdfPage.page;}
      // If a previous month's selected channel no longer exists, re-read the same snapshot unfiltered.
      const sources=cache.journeySummary?.trafficSources||[];
      if(source && !sources.some(item=>item.key===source)){
        if(byId("analyticsSourceFilter"))byId("analyticsSourceFilter").value="";
        analyticsPages.journeys=1;
        return requestFunnelPage({silent});
      }
      cache.funnelLoading=false;
      renderAnalytics();
      if(!silent)setMessage("success","Analytics aggiornati.");
      return true;
    } catch(error){if(sequence===analyticsLoadSequence && key===`${staffContextKey}:${query}`){
      cache.funnelLoading=false;setMessage("error",friendlyError(error));
      if(preserve){
        const scope=byId("analyticsJourneyScope");
        if(scope)scope.textContent="Aggiornamento non riuscito: restano visibili i dati precedenti al "+new Date(cache.analyticsPeriod?.to).toLocaleString("it-IT",{timeZone:"Europe/Rome"})+". Premi Aggiorna per riprovare.";
        return false;
      }
      const body=byId("journeyRows");if(body){clear(body);body.append(node("tr",{},[node("td",{text:"Dati non disponibili. Premi Aggiorna per riprovare.",attrs:{colspan:"7"}})]));}
      text(byId("analyticsFunnel"),"Dati non aggiornati. Premi Aggiorna per riprovare.");
      text(byId("analyticsOliSummary"),"Dati OLI non aggiornati."); clear(byId("journeyEventInventoryRows"));
    }
      return false;
    }
    })();
    funnelRequest={key,promise};
    try { return await promise; } finally { if(funnelRequest?.promise===promise)funnelRequest=null; }
  }

  let analyticsRefreshRequest=null;
  async function loadAnalytics({ silent = false } = {}) {
    const month=analyticsSelectedMonth(), range=String(byId("landingPathRange")?.value||"30d");
    const key=`${staffContextKey}:${month}:${range}`;
    if(analyticsRefreshRequest?.key===key)return analyticsRefreshRequest.promise;
    const promise=(async()=>{
    ++analyticsArchiveSequence;analyticsArchiveInFlight=false;
    const preserve=Boolean(cache.funnelSnapshot && cache.funnelContext===staffContextKey && cache.analyticsPeriod?.month===month && cache.landingPath?.range===range);
    if(!preserve){
    for(const id of ["analyticsEvents","analyticsSessions","analyticsLinkedLeads","analyticsOtpRate"])text(byId(id),"—");
    cache.analytics=[];cache.archiveLoaded=false;cache.diagnosticsLoaded=false;cache.pdfPage=null;cache.funnelSnapshot="";
    cache.journeyPage=null;cache.journeys=[];cache.journeySummary={};cache.analyticsSummary={};cache.funnelTimings={};
    cache.landingPath=null;cache.switcho={rows:[],summary:{}};cache.offerRoutes={summary:{}};cache.photoJourneySummary={};cache.pdfServerDiagnostics=null;
    clear(byId("analyticsTimingRows"));clear(byId("journeyRouteMetricsRows"));clear(byId("analyticsTrafficSources"));clear(byId("journeyEventInventoryRows"));text(byId("analyticsOliSummary"),"Caricamento dati OLI…");
    text(byId("analyticsFunnel"),"Caricamento del mese selezionato…");clear(byId("journeyRows"));clear(byId("journeyPagination"));
    }
    Object.keys(analyticsPages).forEach(key=>{analyticsPages[key]=1;});
    const refreshed = await requestFunnelPage({refresh:true,silent});
    if(refreshed===true && month===analyticsSelectedMonth() && key===`${staffContextKey}:${month}:${String(byId("landingPathRange")?.value||"30d")}`){
      cache.analytics=[];cache.archiveLoaded=false;
      if(byId("analyticsArchiveDetails")?.open)await loadAnalyticsArchive();
    }
    return refreshed;
    })();
    analyticsRefreshRequest={key,promise};
    try{return await promise;}finally{if(analyticsRefreshRequest?.promise===promise)analyticsRefreshRequest=null;}
  }

  function renderOverviewAnalytics() {
    const target = byId("overviewFunnel");
    if (overviewAnalyticsState === "ready") {
      renderSessionFunnel(target, cache.overviewAnalyticsSummary.sessionFunnel || {});
    } else {
      text(target, overviewAnalyticsState === "loading" ? "Caricamento riepilogo storico…" :
        overviewAnalyticsState === "error" ? "Riepilogo storico non aggiornato. Premi Aggiorna per riprovare." : "Riepilogo storico da caricare.");
    }
  }

  let overviewAnalyticsRequest=null;
  async function loadAnalyticsSummary() {
    const key=staffContextKey;
    if(overviewAnalyticsRequest?.key===key)return overviewAnalyticsRequest.promise;
    const sequence = ++analyticsSummarySequence;
    const promise=(async()=>{
    overviewAnalyticsState = "loading";
    renderOverviewAnalytics();
    try {
      const payload = await staffFetch("/api/staff-analytics?mode=overview&limit=2000");
      if (sequence !== analyticsSummarySequence || key!==staffContextKey) return;
      if (!payload.summary || typeof payload.summary !== "object") throw new Error("Riepilogo analytics non valido");
      cache.overviewAnalyticsSummary = payload.summary;
      overviewAnalyticsState = "ready";
      renderOverviewAnalytics();
    } catch (error) {
      if (sequence === analyticsSummarySequence && key===staffContextKey) {
        overviewAnalyticsState = "error";
        renderOverviewAnalytics();
      }
      throw error;
    }
    })();
    overviewAnalyticsRequest={key,promise};
    try{return await promise;}finally{if(overviewAnalyticsRequest?.promise===promise)overviewAnalyticsRequest=null;}
  }

  // Use the same authenticated client as every other Staff operation. A blocked
  // popup must never prevent access to the signed, fail-closed public bootstrap.
  async function openStaffSitePreview(button) {
    if (!button || button.disabled) return;
    const target = String(button.dataset.staffPreviewTarget || "/").trim() || "/";
    let popup = null;
    try { popup = window.open("about:blank", "_blank"); } catch (_) {}
    button.disabled = true;
    setMessage("info", "Attivazione modalità Staff…");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const payload = await staffFetch("/api/staff-preview", {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({action: "issue", target})
      });
      const url = new URL(String(payload.url || ""));
      if (payload.ok !== true || url.origin !== "https://offertalogica.it" || url.pathname !== "/api/staff-preview" ||
          !new URLSearchParams(url.hash.slice(1)).get("staffPreview") || url.searchParams.get("target") !== target) {
        throw new Error("Ticket di verifica sito non valido. Nessuna pagina pubblica aperta.");
      }
      let opened = false;
      try { if (popup && !popup.closed) { popup.location.replace(url.href); opened = true; } } catch (_) {}
      if (opened) {
        setMessage("success", "Verifica sito aperta. Controlla nella nuova scheda che la modalità Staff sia attiva.");
      } else {
        // Same-tab fallback preserves the signed bootstrap, never opens the ordinary landing.
        try { if (popup && !popup.closed) popup.close(); } catch (_) {}
        window.location.assign(url.href);
      }
    } catch (error) {
      try { if (popup && !popup.closed) popup.close(); } catch (_) {}
      const message = error?.name === "AbortError" ? "Tempo di attesa della verifica Staff scaduto. Riprova." : friendlyError(error);
      setMessage("error", `Verifica sito non riuscita: ${message}`);
    } finally {
      clearTimeout(timeout);
      button.disabled = false;
    }
  }

  function addressLabel(address) {
    if (!address || typeof address !== "object") return "—";
    return address.formatted || [address.street, address.city, address.province].filter(Boolean).join(", ") || "—";
  }

  function customerSearchText(customer) {
    return [customer.profile.full_name, customer.profile.email, customer.profile.phone,
      ...customer.utilities.flatMap(item => [item.label, item.provider_name, item.pod, item.pdr]),
      ...customer.contracts.flatMap(item => [item.provider_name, item.offer_name]),
      ...customer.bills.flatMap(item => [item.original_file_name, item.commodity])]
      .filter(Boolean).join(" ").toLowerCase();
  }

  function filteredCustomers() {
    const query = String(byId("customerSearch")?.value || "").trim().toLowerCase();
    const status = String(byId("customerStatus")?.value || "");
    return cache.customers.filter(customer => {
      if (query && !customerSearchText(customer).includes(query)) return false;
      if (status && customer.profile.account_status !== status) return false;
      return true;
    });
  }

  function complimentaryIsActive(subscription) {
    if (!subscription || subscription.plan_code !== "premium-complimentary" || subscription.status !== "active") return false;
    if (!subscription.current_period_end) return true;
    const end = new Date(subscription.current_period_end);
    return !Number.isNaN(end.getTime()) && end > new Date();
  }

  function paidSubscriptionConflicts(subscription) {
    return Boolean(subscription?.provider === "stripe"
      && subscription?.provider_subscription_id
      && ["trialing", "active", "past_due", "paused"].includes(subscription.status));
  }

  function subscriptionSummary(subscription) {
    if (!subscription) return isAdmin() ? "Non presente" : "Visibile agli admin";
    if (subscription.plan_code === "premium-complimentary") {
      if (complimentaryIsActive(subscription)) {
        return subscription.current_period_end
          ? `Premium omaggio · fino al ${formatDate(subscription.current_period_end, false)}`
          : "Premium omaggio · senza scadenza";
      }
      return subscription.complimentary_revoked_at
        ? `Premium omaggio revocato · sola lettura${subscription.archive_access_until ? ` fino al ${formatDate(subscription.archive_access_until, false)}` : ""}`
        : `Premium omaggio scaduto · sola lettura${subscription.archive_access_until ? ` fino al ${formatDate(subscription.archive_access_until, false)}` : ""}`;
    }
    if (subscription.plan_code === "premium-beta") {
      if (subscription.status === "trialing") {
        return `${subscription.complimentary_revoked_at ? "Prova gratuita ripristinata" : "Prova gratuita"}${subscription.current_period_end ? ` · fino al ${formatDate(subscription.current_period_end, false)}` : ""}`;
      }
      if (subscription.status === "expired") {
        return `Prova terminata · sola lettura${subscription.archive_access_until ? ` fino al ${formatDate(subscription.archive_access_until, false)}` : ""}`;
      }
    }
    if (subscription.plan_code === "premium-casa-annual") {
      if (subscription.status === "active") return "Premium annuale attivo";
      if (subscription.status === "past_due") return "Premium annuale · pagamento da verificare";
      if (subscription.status === "canceled") return "Premium annuale · rinnovo disattivato";
    }
    return `${subscription.status} · ${subscription.plan_code}`;
  }

  function subscriptionBadgeDescriptor(subscription) {
    if (!subscription) return null;
    if (subscription.plan_code === "premium-complimentary") {
      if (complimentaryIsActive(subscription)) return { label: "Premium omaggio", kind: "ok" };
      return {
        label: subscription.complimentary_revoked_at
          ? "Omaggio revocato · sola lettura"
          : "Omaggio scaduto · sola lettura",
        kind: "warn",
      };
    }
    if (subscription.plan_code === "premium-beta") {
      if (subscription.status === "trialing") {
        return {
          label: subscription.complimentary_revoked_at ? "Prova ripristinata" : "Prova gratuita",
          kind: "ok",
        };
      }
      if (subscription.status === "expired") return { label: "Prova terminata · sola lettura", kind: "warn" };
    }
    if (subscription.plan_code === "premium-casa-annual") {
      if (subscription.status === "active") return { label: "Premium attivo", kind: "ok" };
      if (subscription.status === "past_due") return { label: "Pagamento da verificare", kind: "danger" };
      if (subscription.status === "canceled") return { label: "Rinnovo disattivato", kind: "warn" };
    }
    return null;
  }

  function setComplimentaryStatus(kind, message) {
    const element = byId("staffComplimentaryStatus");
    if (!element) return;
    element.className = `complimentary-status${kind ? ` ${kind}` : ""}`;
    element.textContent = message || "";
    element.hidden = !message;
  }

  function setComplimentaryBusy(value) {
    ["staffComplimentaryCancel", "staffComplimentaryRevoke", "staffComplimentaryApply"].forEach(id => {
      const element = byId(id);
      if (element) element.disabled = Boolean(value);
    });
    const form = byId("staffComplimentaryForm");
    form?.querySelectorAll("select, textarea").forEach(element => { element.disabled = Boolean(value); });
  }

  function closeComplimentary() {
    if (busy) return;
    const layer = byId("staffComplimentaryLayer");
    if (layer) layer.hidden = true;
    complimentaryCustomer = null;
    setComplimentaryStatus("", "");
    window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
  }

  function openComplimentary(customer) {
    if (!isAdmin() || !customer) return;
    complimentaryCustomer = customer;
    const subscription = customer.subscription;
    const active = complimentaryIsActive(subscription);
    const label = customer.profile.full_name || customer.profile.email || customer.profile.id;
    text(byId("staffComplimentaryTarget"), `${label} · ${customer.profile.email || "email non indicata"}`);
    text(byId("staffComplimentaryCurrent"), active
      ? (subscription.current_period_end
        ? `Premium omaggio attivo fino al ${formatDate(subscription.current_period_end, false)}. Nessun rinnovo automatico.`
        : "Premium omaggio attivo senza scadenza. Nessun rinnovo automatico.")
      : (paidSubscriptionConflicts(subscription)
        ? "Il cliente ha un abbonamento Stripe attivo o da regolarizzare. Non può essere sostituito da un omaggio."
        : "Nessun piano Premium omaggio attivo."));
    const form = byId("staffComplimentaryForm");
    if (form) {
      form.elements.duration.value = "12_months";
      form.elements.reason.value = subscription?.complimentary_reason || "";
    }
    const apply = byId("staffComplimentaryApply");
    const revoke = byId("staffComplimentaryRevoke");
    if (apply) {
      apply.textContent = active ? "PROROGA O MODIFICA" : "CONCEDI PREMIUM";
      apply.disabled = paidSubscriptionConflicts(subscription);
    }
    if (revoke) revoke.hidden = !active;
    setComplimentaryStatus("", "");
    const layer = byId("staffComplimentaryLayer");
    if (layer) layer.hidden = false;
    form?.elements.duration?.focus();
  }

  async function applyComplimentary() {
    if (!isAdmin() || !complimentaryCustomer || busy) return;
    const form = byId("staffComplimentaryForm");
    const duration = String(form?.elements.duration?.value || "");
    const reason = String(form?.elements.reason?.value || "").trim();
    setComplimentaryBusy(true);
    setComplimentaryStatus("info", "Salvataggio del Premium omaggio…");
    try {
      const { error } = await client.rpc("premium_admin_set_complimentary", {
        p_user_id: complimentaryCustomer.profile.id,
        p_duration_code: duration,
        p_reason: reason,
      });
      if (error) throw error;
      const label = complimentaryCustomer.profile.full_name || complimentaryCustomer.profile.email || "Cliente";
      await loadCustomers({ silent: true });
      closeComplimentary();
      setMessage("success", `Premium omaggio attivato per ${label}.`);
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
    } catch (error) {
      setComplimentaryStatus("error", friendlyError(error));
    } finally {
      setComplimentaryBusy(false);
    }
  }

  async function revokeComplimentary() {
    if (!isAdmin() || !complimentaryCustomer || busy) return;
    const label = complimentaryCustomer.profile.full_name || complimentaryCustomer.profile.email || "cliente";
    const confirmed = await confirmAction({
      title: "Revoca Premium omaggio",
      message: `Revocare il Premium omaggio di ${label}? Se prima dell’omaggio era disponibile una prova ancora valida, verranno ripristinati i giorni residui. Altrimenti l’archivio passerà in sola lettura per 90 giorni.`,
      confirmLabel: "REVOCA"
    });
    if (!confirmed) return;
    const reason = String(byId("staffComplimentaryForm")?.elements.reason?.value || "").trim();
    setComplimentaryBusy(true);
    setComplimentaryStatus("info", "Revoca in corso…");
    try {
      const { data, error } = await client.rpc("premium_admin_revoke_complimentary", {
        p_user_id: complimentaryCustomer.profile.id,
        p_reason: reason,
      });
      if (error) throw error;
      await loadCustomers({ silent: true });
      closeComplimentary();
      setMessage("success", data?.restored_trial
        ? `Premium omaggio revocato per ${label}. La prova gratuita residua è stata ripristinata.`
        : `Premium omaggio revocato per ${label}. L’archivio è ora in sola lettura.`);
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
    } catch (error) {
      setComplimentaryStatus("error", friendlyError(error));
    } finally {
      setComplimentaryBusy(false);
    }
  }

  function resourceDeleteButton(label, handler) {
    const button = node("button", { className: "button danger compact", type: "button", text: label });
    button.hidden = !isAdmin();
    button.addEventListener("click", handler);
    return button;
  }

  function renderCustomerBill(customer, bill) {
    const label = bill.original_file_name || `Bolletta ${bill.commodity || ""}`.trim();
    const actions = node("div", { className: "row-actions" }, [
      reportingExclusionButton("premium_bill", bill.id, label),
      resourceDeleteButton("Elimina bolletta", () => deleteCustomerBill(customer, bill)),
    ]);
    return node("div", { className: "resource-row" }, [
      node("div", { className: "resource-row-copy" }, [
        node("strong", { text: label }),
        node("small", { text: `${bill.commodity || "—"} · ${formatDate(bill.created_at, false)} · ${bill.processing_status || "—"} · ${bill.customer_status || "—"}` })
      ]),
      actions
    ]);
  }

  function renderCustomerContract(customer, contract) {
    return node("div", { className: "resource-row" }, [
      node("div", { className: "resource-row-copy" }, [
        node("strong", { text: `${contract.provider_name || "Fornitore"} · ${contract.offer_name || "Offerta provvisoria"}` }),
        node("small", { text: `${contract.pricing_type || "—"} · ${contract.verification_status || "—"} · ${contract.customer_confirmation_status || "—"}` })
      ]),
      resourceDeleteButton("Elimina contratto", () => deleteCustomerContract(customer, contract))
    ]);
  }

  function renderCustomerUtility(customer, utility) {
    const bills = customer.bills.filter(item => item.utility_id === utility.id);
    const contracts = customer.contracts.filter(item => item.utility_id === utility.id);
    const details = node("div", { className: "resource-list" });
    if (!bills.length && !contracts.length) {
      details.append(node("div", { className: "resource-row-copy" }, [node("small", { text: "Nessuna bolletta o contratto collegato." })]));
    } else {
      contracts.forEach(contract => details.append(renderCustomerContract(customer, contract)));
      bills.forEach(bill => details.append(renderCustomerBill(customer, bill)));
    }
    return node("article", { className: "resource-card" }, [
      node("div", { className: "resource-head" }, [
        node("div", {}, [
          node("strong", { text: `${utility.label || "Utenza"} · ${utility.provider_name || "fornitore non indicato"}` }),
          node("small", { text: `${utility.supply_type || "—"} · ${addressLabel(utility.address)}` })
        ]),
        resourceDeleteButton("Elimina blocco utenza", () => deleteCustomerUtility(customer, utility))
      ]),
      details
    ]);
  }

  function premiumPaymentStatusLabel(status) {
    if (status === "active") return "attivo";
    if (status === "past_due") return "pagamento da regolarizzare";
    if (status === "paused") return "in pausa";
    if (status === "canceled") return "cancellato";
    if (status === "pending") return "in attesa";
    return status || "non disponibile";
  }

  async function syncCustomerStripeSubscription(customer) {
    if (!isAdmin() || busy) return;
    const subscription = customer?.subscription;
    if (subscription?.provider !== "stripe" || !subscription?.provider_subscription_id) {
      setMessage("error", "Questo cliente non ha un abbonamento Stripe collegato da sincronizzare.");
      return;
    }
    setBusy(true);
    setMessage("info", "Lettura dello stato direttamente da Stripe…");
    try {
      const result = await staffFetch(PREMIUM_STAFF_BILLING_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_subscription", user_id: customer.profile.id }),
      });
      await loadCases({ silent: true });
      const before = premiumPaymentStatusLabel(result?.before?.status);
      const after = premiumPaymentStatusLabel(result?.after?.status);
      if (["past_due", "paused"].includes(result?.after?.status)) {
        setMessage("info", `Stripe conferma: ${after}. Il cliente deve regolarizzare il pagamento dal Portale Premium. Nessuno sblocco manuale eseguito.`);
      } else if (result?.changed) {
        setMessage("success", `Stato Stripe riallineato: ${before} → ${after}.`);
      } else {
        setMessage("success", `Stato già allineato a Stripe: ${after}.`);
      }
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  function renderCustomers() {
    const target = byId("customerList");
    clear(target);
    const filtered = filteredCustomers();
    text(byId("navCustomerCount"), cache.customers.length);
    if (!filtered.length) {
      target.append(node("div", { className: "empty", text: cache.customers.length ? "Nessun cliente corrisponde ai filtri." : "Nessun profilo Premium disponibile." }));
      return;
    }
    filtered.forEach(customer => {
      const profile = customer.profile;
      const subscription = customer.subscription;
      const activeContracts = customer.contracts.filter(item => item.is_current);
      const title = profile.full_name || profile.email || "Cliente Premium";
      const statusKind = profile.account_status === "active" ? "ok" : profile.account_status === "deletion_requested" ? "warn" : "danger";
      const actions = node("div", { className: "customer-actions" }, [badge(profile.account_status || "—", statusKind)]);
      const planBadge = subscriptionBadgeDescriptor(subscription);
      if (planBadge) actions.append(badge(planBadge.label, planBadge.kind));
      if (isAdmin() && subscription?.provider === "stripe" && subscription?.provider_subscription_id) {
        const stripeSyncButton = node("button", { className: "button secondary compact", type: "button", text: "AGGIORNA DA STRIPE" });
        stripeSyncButton.title = "Rilegge lo stato da Stripe e aggiorna solo i dati locali. Non effettua addebiti e non modifica l’abbonamento su Stripe.";
        stripeSyncButton.addEventListener("click", () => syncCustomerStripeSubscription(customer));
        actions.append(stripeSyncButton);
      }
      if (isAdmin()) {
        const complimentaryButton = node("button", {
          className: "button secondary compact",
          type: "button",
          text: complimentaryIsActive(subscription) ? "GESTISCI OMAGGIO" : "REGALA PREMIUM"
        });
        complimentaryButton.disabled = paidSubscriptionConflicts(subscription);
        complimentaryButton.title = complimentaryButton.disabled ? "Abbonamento Stripe attivo o da regolarizzare" : "";
        complimentaryButton.addEventListener("click", () => openComplimentary(customer));
        actions.append(complimentaryButton);
        if (profile.account_status === "deletion_requested") actions.append(resourceDeleteButton("Elimina account completo", () => completeAccountDeletion(customer)));
        actions.append(resourceDeleteButton("Elimina blocco cliente", () => deleteCustomerBlock(customer)));
      }

      const resources = node("div", { className: "customer-resources" });
      customer.utilities.forEach(utility => resources.append(renderCustomerUtility(customer, utility)));
      const utilityIds = new Set(customer.utilities.map(item => item.id));
      const orphanContracts = customer.contracts.filter(item => !utilityIds.has(item.utility_id));
      const orphanBills = customer.bills.filter(item => !utilityIds.has(item.utility_id));
      if (orphanContracts.length || orphanBills.length) {
        const orphanList = node("div", { className: "resource-list" });
        orphanContracts.forEach(contract => orphanList.append(renderCustomerContract(customer, contract)));
        orphanBills.forEach(bill => orphanList.append(renderCustomerBill(customer, bill)));
        resources.append(node("article", { className: "resource-card" }, [
          node("div", { className: "resource-head" }, [node("div", {}, [node("strong", { text: "Elementi senza utenza corrente" }), node("small", { text: "Record storici o collegamento utenza rimosso." })])]),
          orphanList
        ]));
      }
      if (!customer.utilities.length && !orphanContracts.length && !orphanBills.length) {
        resources.append(node("div", { className: "bulk-note", text: "Nessuna utenza, bolletta o contratto collegato." }));
      }

      target.append(node("article", { className: "customer-card" }, [
        node("div", { className: "customer-head" }, [
          node("div", {}, [node("h3", { text: title }), node("p", { text: `${profile.email || "email non indicata"} · ${profile.phone || "telefono non indicato"}` })]),
          actions
        ]),
        ...(profile.account_status === "deletion_requested" ? [node("div", { className: "request-note", text: `Cancellazione richiesta${profile.deletion_requested_at ? ` il ${formatDate(profile.deletion_requested_at)}` : ""}${profile.deletion_request_reason ? ` · Motivo: ${profile.deletion_request_reason}` : ""}` })] : []),
        node("div", { className: "customer-meta" }, [
          node("div", { className: "mini" }, [node("span", { text: "Abbonamento" }), node("strong", { text: subscriptionSummary(subscription) })]),
          node("div", { className: "mini" }, [node("span", { text: "Utenze" }), node("strong", { text: customer.utilities.length })]),
          node("div", { className: "mini" }, [node("span", { text: "Bollette" }), node("strong", { text: customer.bills.length })]),
          node("div", { className: "mini" }, [node("span", { text: "Contratti correnti" }), node("strong", { text: activeContracts.length })]),
          node("div", { className: "mini" }, [node("span", { text: "Registrazione" }), node("strong", { text: formatDate(profile.created_at, false) }), node("small", { text: profile.id })])
        ]),
        resources
      ]));
    });
  }

  async function refreshCustomerDependencies() {
    await Promise.allSettled([
      loadCustomers({ silent: true }),
      loadChecks({ silent: true }),
      loadCosts({ silent: true }),
    ]);
  }

  async function deleteCustomerBill(customer, bill) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina bolletta", message: `Eliminare “${bill.original_file_name || bill.id}” e tutti i dati collegati?`, confirmLabel: "ELIMINA" }))) return;
    await runDestructiveAction(async () => {
      await removePremiumStorage([bill.storage_path]);
      await deletePremiumRecords("bills", [bill.id]);
      await refreshCustomerDependencies();
    }, "Bolletta e dati collegati eliminati.");
  }

  async function deleteCustomerContract(customer, contract) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina contratto", message: `Eliminare “${contract.offer_name || contract.id}”? Le bollette resteranno presenti.`, confirmLabel: "ELIMINA" }))) return;
    await runDestructiveAction(async () => {
      await deletePremiumRecords("contracts", [contract.id]);
      await loadCustomers({ silent: true });
    }, "Contratto eliminato.");
  }

  async function deleteCustomerUtility(customer, utility) {
    if (!isAdmin() || busy) return;
    const bills = customer.bills.filter(item => item.utility_id === utility.id);
    const contracts = customer.contracts.filter(item => item.utility_id === utility.id);
    if (!(await requireTypedConfirmation(`Eliminare il blocco utenza “${utility.label || utility.id}”? Saranno rimossi ${bills.length} bollette, ${contracts.length} contratti e tutti i controlli collegati.`, "ELIMINA"))) return;
    await runDestructiveAction(async () => {
      await removePremiumStorage(bills.map(item => item.storage_path));
      await deletePremiumRecords("utilities", [utility.id]);
      await refreshCustomerDependencies();
    }, "Blocco utenza eliminato.");
  }

  async function deleteCustomerBlock(customer) {
    if (!isAdmin() || busy) return;
    const label = customer.profile.full_name || customer.profile.email || customer.profile.id;
    if (!(await requireTypedConfirmation(`Eliminare tutto il blocco Premium di “${label}”? Saranno rimossi profilo Premium, abbonamenti, utenze, bollette, contratti, controlli, analisi e costi collegati. L’account Auth non viene cancellato.`, "ELIMINA"))) return;
    await runDestructiveAction(async () => {
      await removePremiumStorage(customer.bills.map(item => item.storage_path));
      await deletePremiumRecords("customers", [customer.profile.id]);
      await refreshCustomerDependencies();
    }, "Blocco cliente Premium eliminato.");
  }

  async function completeAccountDeletion(customer) {
    if (!isAdmin() || busy) return;
    const profile = customer.profile;
    const label = profile.full_name || profile.email || profile.id;
    if (profile.account_status !== "deletion_requested") {
      setMessage("error", "L’account non ha una richiesta di cancellazione attiva.");
      return;
    }
    if (!(await requireTypedConfirmation(`Eliminare definitivamente account Auth, credenziali e tutti i dati Premium di “${label}”?`, "CANCELLA ACCOUNT"))) return;
    await runDestructiveAction(async () => {
      await removePremiumStorage(customer.bills.map(item => item.storage_path));
      const { error } = await client.rpc("premium_staff_complete_account_deletion", {
        p_user_id: profile.id,
        p_confirmation: "CANCELLA_ACCOUNT",
      });
      if (error) throw error;
      await refreshCustomerDependencies();
    }, "Account e dati Premium eliminati definitivamente.");
  }

  async function deleteVisibleCustomers() {
    if (!isAdmin() || busy) return;
    const customers = filteredCustomers();
    if (!customers.length) {
      setMessage("error", "Nessun cliente visibile da eliminare.");
      return;
    }
    if (!(await requireTypedConfirmation(`Eliminare definitivamente ${customers.length} blocchi cliente visibili con tutte le risorse Premium collegate? Gli account Auth non vengono cancellati.`, "ELIMINA"))) return;
    await runDestructiveAction(async () => {
      await removePremiumStorage(customers.flatMap(customer => customer.bills.map(item => item.storage_path)));
      await deletePremiumRecords("customers", customers.map(customer => customer.profile.id));
      await refreshCustomerDependencies();
    }, `${customers.length} blocchi cliente eliminati.`);
  }

  async function loadCustomers({ silent = false } = {}) {
    if (!silent) setMessage("info", "Aggiornamento clienti e utenze…");
    const limit = Math.max(1, Math.min(500, Number(byId("customerLimit")?.value || 250)));
    const profilesResult = await client.from("premium_profiles")
      .select("id,full_name,email,phone,account_status,deletion_requested_at,deletion_request_reason,created_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (profilesResult.error) throw profilesResult.error;
    const profiles = profilesResult.data || [];
    const ids = profiles.map(item => item.id);
    let utilities = [], contracts = [], bills = [], subscriptions = [];
    if (ids.length) {
      const queries = [
        client.from("premium_utilities").select("id,user_id,label,supply_type,provider_name,pod,pdr,address,status,created_at").in("user_id", ids).order("created_at", { ascending: false }),
        client.from("premium_contracts").select("id,user_id,utility_id,provider_name,offer_name,pricing_type,verification_status,automatic_match_status,automatic_match_confidence,customer_confirmation_status,is_current,updated_at").in("user_id", ids).order("updated_at", { ascending: false }),
        client.from("premium_bills").select("id,user_id,utility_id,contract_id,commodity,original_file_name,storage_path,file_size,total_amount_eur,processing_status,customer_status,created_at,deleted_at").in("user_id", ids).is("deleted_at", null).order("created_at", { ascending: false }),
      ];
      if (isAdmin()) {
        queries.push(client.from("premium_subscriptions").select("id,user_id,status,plan_code,provider,provider_subscription_id,included_utilities,included_bills_per_year,current_period_start,current_period_end,archive_access_until,cancel_at_period_end,complimentary_granted_at,complimentary_reason,complimentary_revoked_at,created_at").in("user_id", ids).order("created_at", { ascending: false }));
      }
      const results = await Promise.all(queries);
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      if (results[2].error) throw results[2].error;
      utilities = results[0].data || [];
      contracts = results[1].data || [];
      bills = results[2].data || [];
      if (results[3]) {
        if (results[3].error) throw results[3].error;
        subscriptions = results[3].data || [];
      }
    }
    cache.customers = profiles.map(profile => ({
      profile,
      utilities: utilities.filter(item => item.user_id === profile.id && item.status !== "archived"),
      contracts: contracts.filter(item => item.user_id === profile.id),
      bills: bills.filter(item => item.user_id === profile.id),
      subscription: subscriptions.find(item => item.user_id === profile.id) || null,
    }));
    renderCustomers();
    text(byId("navCustomerCount"), cache.customers.length);
    if (!silent) setMessage("success", "Clienti e utenze aggiornati.");
  }

  async function loadChecks({ silent = false } = {}) {
    const result = await client.from("premium_checks")
      .select("id,user_id,bill_id,status,outcome,human_seconds,created_at,completed_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (result.error) throw result.error;
    cache.checks = result.data || [];
    const open = cache.checks.filter(item => !["completed", "canceled"].includes(item.status)).length;
    text(byId("navCheckCount"), open);
    if (!silent && activeTab === "checks") {
      const frame = byId("checksFrame");
      if (frame?.contentWindow) frame.contentWindow.location.reload();
    }
  }

  async function loadSupportRequests({ silent = false } = {}) {
    const result = await client.from("premium_communications")
      .select("id,user_id,direction,channel,subject,body,read_at,resolved_at,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (result.error) throw result.error;
    cache.communications = result.data || [];
    if (!silent && activeTab === "cases") renderCases();
  }


  function casePriorityDescriptor(priority) {
    if (priority === "high") return { label: "ALTA", kind: "danger" };
    if (priority === "medium") return { label: "MEDIA", kind: "warn" };
    return { label: "BASSA", kind: "info" };
  }

  function caseTypeLabel(type) {
    return ({
      bill_check: "Verifica bolletta",
      account_deletion: "Cancellazione account",
      payment: "Pagamento",
      ai_failure: "Analisi IA",
      support_request: "Assistenza rossa",
    })[type] || "Altra pratica";
  }

  function customerByUserId(userId) {
    return cache.customers.find(customer => customer.profile?.id === userId) || null;
  }

  function customerCaseLabel(userId) {
    const customer = customerByUserId(userId);
    const profile = customer?.profile || {};
    return {
      name: profile.full_name || profile.email || "Cliente Premium",
      email: profile.email || "",
    };
  }

  function supportSubject(subject = "") {
    const raw = String(subject || "").trim();
    const labels = {
      account: "Account e accesso",
      payment: "Abbonamento e pagamento",
      utilities: "Utenze",
      bills: "Bollette e analisi",
      installation: "Installazione e aggiornamento app",
      other: "Altro",
    };
    const red = raw.match(/^\[support:red:([a-z_]+):([a-z0-9-]+)\]\s*(.*)$/i);
    if (red) {
      const category = red[1].toLowerCase();
      return {
        raw,
        severity: "red",
        category,
        caseId: red[2],
        label: labels[category] || red[3].trim() || "Assistenza",
      };
    }
    const legacy = raw.match(/^\[support:([a-z_]+)\]\s*(.*)$/i);
    const category = legacy?.[1]?.toLowerCase() || "other";
    const fallback = legacy?.[2]?.trim() || raw || "Richiesta assistenza";
    return { raw, severity: "legacy", category, caseId: "legacy", label: labels[category] || fallback || "Altro" };
  }

  function supportPriority(subject) {
    if (subject?.severity === "red") return "high";
    if (["account", "payment"].includes(subject?.category)) return "high";
    if (["utilities", "bills", "other"].includes(subject?.category)) return "medium";
    return "low";
  }

  function supportDetail(body = "") {
    const raw = String(body || "").trim();
    const match = raw.match(/Descrizione cliente:\s*([\s\S]*)$/i);
    return (match?.[1] || raw || "Nessun dettaglio").trim();
  }

  function injectSupportDialogStyles() {
    if (byId("staffSupportDialogStyles")) return;
    const style = document.createElement("style");
    style.id = "staffSupportDialogStyles";
    style.textContent = `
      .support-dialog-layer{position:fixed;inset:0;z-index:1450;display:grid;place-items:center;padding:18px;background:rgba(10,31,27,.66);backdrop-filter:blur(5px)}
      .confirm-layer{z-index:1650!important}
      .support-dialog-layer[hidden]{display:none}.support-dialog{width:min(720px,100%);max-height:min(90vh,820px);overflow:auto;border:1px solid var(--line);border-radius:20px;padding:18px;background:#fff;box-shadow:0 30px 80px rgba(10,31,27,.30)}
      .support-dialog-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.support-dialog-head h3{margin:0;font-size:20px}.support-dialog-head p{margin:4px 0 0;color:var(--muted);font-size:11px}.support-dialog-close{border:0;border-radius:10px;width:38px;height:38px;background:#eef2f0;color:#344840;font-size:20px}
      .support-dialog-meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}.support-thread{display:grid;gap:8px;margin-top:14px;padding:12px;border:1px solid #e0e9e5;border-radius:14px;background:#f8fbf9;max-height:360px;overflow:auto}
      .support-thread-message{max-width:88%;padding:10px 11px;border-radius:13px;font-size:12px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}.support-thread-message.user{justify-self:start;background:#fff0f0;color:#612b2b;border-bottom-left-radius:4px}.support-thread-message.staff{justify-self:end;background:#eaf4ff;color:#15345d;border-bottom-right-radius:4px}.support-thread-message small{display:block;margin-top:4px;opacity:.68;font-size:9px}
      .support-dialog-form{display:grid;gap:8px;margin-top:13px}.support-dialog-form textarea{min-height:92px;resize:vertical}.support-dialog-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:13px}.support-dialog-actions .button{flex:1 1 150px}.support-dialog-note{margin-top:9px;color:var(--muted);font-size:10px;line-height:1.4}
      .support-account-tools{margin-top:14px;padding:13px;border:1px solid #dce9e3;border-radius:14px;background:#f8fbf9}.support-account-tools[hidden]{display:none}.support-account-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.support-account-head strong{font-size:13px}.support-account-head small{display:block;margin-top:3px;color:var(--muted);font-size:10px;line-height:1.35}.support-account-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:10px}.support-account-mini{padding:8px 9px;border:1px solid #e1ebe6;border-radius:10px;background:#fff}.support-account-mini span{display:block;color:var(--muted);font-size:9px;font-weight:800;text-transform:uppercase}.support-account-mini strong{display:block;margin-top:3px;font-size:11px;overflow-wrap:anywhere}.support-account-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.support-account-actions .button{flex:1 1 155px}.support-account-status{margin-top:9px;padding:9px 10px;border-radius:10px;background:#eef4f8;color:#31576e;font-size:10.5px;line-height:1.4}.support-account-status.warn{background:#fff8e5;color:#7a5712}.support-account-status.ok{background:#e9f8ed;color:#087c39}.support-account-status.error{background:#fff0f0;color:#9a2525}.support-account-status[hidden]{display:none}
      @media(max-width:620px){.support-dialog-layer{align-items:end;padding:8px}.support-dialog{border-radius:18px 18px 10px 10px}.support-dialog-actions,.support-account-grid{display:grid}.support-dialog-actions .button,.support-account-actions .button{width:100%}}
    `;
    document.head.append(style);
  }

  let activeSupportCase = null;
  let activeSupportAccountSnapshot = null;
  let supportReplyInFlight = false;

  function setSupportReplyInFlight(value) {
    supportReplyInFlight = Boolean(value);
    const replyForm = byId("staffSupportReplyForm");
    replyForm?.querySelectorAll("button,textarea").forEach(element => { element.disabled = supportReplyInFlight; });
    const closeButton = byId("staffSupportCloseCase");
    if (closeButton) closeButton.disabled = supportReplyInFlight || Boolean(activeSupportCase?.closed);
    const deleteButton = byId("staffSupportDeleteCase");
    if (deleteButton) deleteButton.disabled = supportReplyInFlight;
    const dialogClose = byId("staffSupportDialogClose");
    if (dialogClose) dialogClose.disabled = supportReplyInFlight;
  }

  function ensureSupportDialog() {
    let layer = byId("staffSupportDialogLayer");
    if (layer) return layer;
    injectSupportDialogStyles();
    layer = node("div", { className: "support-dialog-layer", attrs: { id: "staffSupportDialogLayer", role: "dialog", "aria-modal": "true", "aria-labelledby": "staffSupportDialogTitle", hidden: "" } });
    const dialog = node("section", { className: "support-dialog" });
    const head = node("div", { className: "support-dialog-head" }, [
      node("div", {}, [node("h3", { text: "Pratica assistenza", attrs: { id: "staffSupportDialogTitle" } }), node("p", { text: "Conversazione cliente ↔ staff" , attrs: { id: "staffSupportDialogCustomer" } })]),
      node("button", { className: "support-dialog-close", type: "button", text: "×", attrs: { id: "staffSupportDialogClose", "aria-label": "Chiudi" } }),
    ]);
    const meta = node("div", { className: "support-dialog-meta", attrs: { id: "staffSupportDialogMeta" } });
    const accountTools = node("section", { className: "support-account-tools", attrs: { id: "staffSupportAccountTools", hidden: "" } }, [
      node("div", { className: "support-account-head" }, [
        node("div", {}, [
          node("strong", { text: "Strumenti account" }),
          node("small", { text: "Verifica lo stato Auth e invia le email necessarie senza conoscere la password del cliente." }),
        ]),
        node("button", { className: "button secondary compact", type: "button", text: "AGGIORNA", attrs: { id: "staffSupportAccountRefresh" } }),
      ]),
      node("div", { className: "support-account-grid" }, [
        node("div", { className: "support-account-mini" }, [node("span", { text: "Email Auth" }), node("strong", { text: "—", attrs: { id: "staffSupportAuthEmail" } })]),
        node("div", { className: "support-account-mini" }, [node("span", { text: "Email confermata" }), node("strong", { text: "—", attrs: { id: "staffSupportEmailConfirmed" } })]),
        node("div", { className: "support-account-mini" }, [node("span", { text: "Profilo Premium" }), node("strong", { text: "—", attrs: { id: "staffSupportProfileStatus" } })]),
        node("div", { className: "support-account-mini" }, [node("span", { text: "Abbonamento" }), node("strong", { text: "—", attrs: { id: "staffSupportSubscriptionStatus" } })]),
        node("div", { className: "support-account-mini" }, [node("span", { text: "Ultimo accesso" }), node("strong", { text: "—", attrs: { id: "staffSupportLastSignIn" } })]),
        node("div", { className: "support-account-mini" }, [node("span", { text: "Account creato" }), node("strong", { text: "—", attrs: { id: "staffSupportAuthCreated" } })]),
      ]),
      node("div", { className: "support-account-actions" }, [
        node("button", { className: "button secondary", type: "button", text: "INVIA CONFERMA ACCOUNT", attrs: { id: "staffSupportResendConfirmation" } }),
        node("button", { className: "button primary", type: "button", text: "INVIA RECUPERO PASSWORD", attrs: { id: "staffSupportSendRecovery" } }),
      ]),
      node("div", { className: "support-account-status", attrs: { id: "staffSupportAccountStatus", hidden: "" } }),
    ]);
    const thread = node("div", { className: "support-thread", attrs: { id: "staffSupportThread" } });
    const form = node("form", { className: "support-dialog-form", attrs: { id: "staffSupportReplyForm" } }, [
      node("textarea", { attrs: { id: "staffSupportReply", maxlength: "1500", placeholder: "Scrivi la risposta al cliente…", required: "" } }),
      node("button", { className: "button primary", type: "submit", text: "INVIA RISPOSTA" }),
    ]);
    const actions = node("div", { className: "support-dialog-actions" }, [
      node("button", { className: "button secondary", type: "button", text: "VEDI CLIENTE", attrs: { id: "staffSupportViewCustomer" } }),
      node("button", { className: "button secondary", type: "button", text: "CHIUDI PRATICA", attrs: { id: "staffSupportCloseCase" } }),
      node("button", { className: "button danger", type: "button", text: "ELIMINA PRATICA", attrs: { id: "staffSupportDeleteCase" } }),
    ]);
    const note = node("div", { className: "support-dialog-note", text: "CHIUDI conserva la conversazione. ELIMINA cancella definitivamente tutti i messaggi della pratica." });
    dialog.append(head, meta, accountTools, thread, form, actions, note);
    layer.append(dialog);
    document.body.append(layer);
    byId("staffSupportDialogClose").addEventListener("click", closeSupportDialog);
    layer.addEventListener("click", event => { if (event.target === layer) closeSupportDialog(); });
    byId("staffSupportReplyForm").addEventListener("submit", sendSupportReply);
    byId("staffSupportViewCustomer").addEventListener("click", viewSupportCustomer);
    byId("staffSupportCloseCase").addEventListener("click", closeSupportCase);
    byId("staffSupportDeleteCase").addEventListener("click", deleteSupportCase);
    byId("staffSupportAccountRefresh").addEventListener("click", () => loadSupportAccountSnapshot().catch(error => setSupportAccountStatus("error", friendlyError(error))));
    byId("staffSupportResendConfirmation").addEventListener("click", sendSupportConfirmationEmail);
    byId("staffSupportSendRecovery").addEventListener("click", sendSupportPasswordRecoveryEmail);
    return layer;
  }

  function closeSupportDialog() {
    if (supportReplyInFlight) {
      setMessage("info", "Attendi la conferma dell’invio della risposta prima di chiudere la pratica.");
      return;
    }
    const layer = byId("staffSupportDialogLayer");
    if (layer) layer.hidden = true;
    activeSupportCase = null;
    activeSupportAccountSnapshot = null;
    if (byId("staffSupportAccountTools")) byId("staffSupportAccountTools").hidden = true;
    setSupportAccountStatus("", "");
    window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
  }

  function setSupportAccountStatus(kind, message) {
    const target = byId("staffSupportAccountStatus");
    if (!target) return;
    target.className = `support-account-status${kind ? ` ${kind}` : ""}`;
    target.textContent = message || "";
    target.hidden = !message;
  }

  function setSupportAccountField(id, value) {
    text(byId(id), value == null || value === "" ? "—" : value);
  }

  function supportAccountEmail() {
    return String(activeSupportAccountSnapshot?.email || activeSupportCase?.customer?.email || "").trim().toLowerCase();
  }

  async function loadSupportAccountSnapshot({ silent = false } = {}) {
    const panel = byId("staffSupportAccountTools");
    if (!panel) return null;
    const accountCase = activeSupportCase?.supportCategory === "account";
    panel.hidden = !accountCase;
    activeSupportAccountSnapshot = null;
    if (!accountCase) return null;

    if (!silent) setSupportAccountStatus("", "Verifica dello stato account…");
    const { data, error } = await client.rpc("premium_staff_account_support_snapshot", {
      p_user_id: activeSupportCase.userId,
    });
    if (error) throw error;
    const snapshot = data || {};
    activeSupportAccountSnapshot = snapshot;

    setSupportAccountField("staffSupportAuthEmail", snapshot.email);
    setSupportAccountField("staffSupportEmailConfirmed", snapshot.email_confirmed ? "Sì" : "No");
    setSupportAccountField("staffSupportProfileStatus", snapshot.profile_status || "Profilo non trovato");
    setSupportAccountField("staffSupportSubscriptionStatus", snapshot.subscription_status
      ? `${snapshot.subscription_status}${snapshot.subscription_plan ? ` · ${snapshot.subscription_plan}` : ""}`
      : "Nessun piano");
    setSupportAccountField("staffSupportLastSignIn", snapshot.last_sign_in_at ? formatDate(snapshot.last_sign_in_at) : "Mai");
    setSupportAccountField("staffSupportAuthCreated", snapshot.auth_created_at ? formatDate(snapshot.auth_created_at) : "—");

    const confirmButton = byId("staffSupportResendConfirmation");
    const recoveryButton = byId("staffSupportSendRecovery");
    if (confirmButton) {
      confirmButton.hidden = Boolean(snapshot.email_confirmed);
      confirmButton.disabled = !snapshot.email || Boolean(snapshot.email_confirmed);
    }
    if (recoveryButton) recoveryButton.disabled = !snapshot.email;

    if (!snapshot.email_confirmed) {
      setSupportAccountStatus("warn", "L’email non risulta confermata. Invia una nuova conferma account e ricorda al cliente di controllare anche Spam/Posta indesiderata.");
    } else if (snapshot.profile_status && snapshot.profile_status !== "active") {
      setSupportAccountStatus("warn", `Email confermata, ma il profilo Premium risulta “${snapshot.profile_status}”. Verifica la scheda cliente prima di chiudere la pratica.`);
    } else {
      setSupportAccountStatus("ok", "Email confermata e profilo attivo. Se il cliente non riesce ad accedere, invia un nuovo link di recupero password.");
    }
    return snapshot;
  }

  async function appendSupportActionMessage(body) {
    if (!activeSupportCase || !body) return;
    const { error } = await client.from("premium_communications").insert({
      user_id: activeSupportCase.userId,
      direction: "staff_to_user",
      channel: "in_app",
      subject: activeSupportCase.supportSubjectRaw,
      body: String(body).slice(0, 1500),
      created_by_staff_id: currentSession.user.id,
    });
    if (error) throw error;
    renderSupportThread(await loadSupportThread(activeSupportCase));
  }

  async function sendSupportConfirmationEmail() {
    if (!activeSupportCase || activeSupportCase.supportCategory !== "account") return;
    try {
      const snapshot = activeSupportAccountSnapshot || await loadSupportAccountSnapshot({ silent: true });
      const email = String(snapshot?.email || "").trim().toLowerCase();
      if (!email) throw new Error("Email account non disponibile.");
      if (snapshot?.email_confirmed) {
        setSupportAccountStatus("ok", "L’email risulta già confermata. Non serve inviare un’altra conferma account.");
        return;
      }
      const confirmed = await confirmAction({
        title: "Inviare una nuova conferma account?",
        message: `Inviare una nuova email di conferma a ${email}?`,
        confirmLabel: "INVIA EMAIL",
      });
      if (!confirmed) return;
      setSupportAccountStatus("", "Invio email di conferma…");
      const { error } = await client.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${PREMIUM_APP_URL}?auth=confirm#profile`,
        },
      });
      if (error) throw error;
      await appendSupportActionMessage("Ho inviato una nuova email di conferma account. Controlla la Posta in arrivo e anche Spam/Posta indesiderata.");
      setSupportAccountStatus("ok", "Email di conferma inviata. Attendi che il cliente confermi l’indirizzo, poi aggiorna lo stato account.");
    } catch (error) {
      setSupportAccountStatus("error", friendlyError(error));
    }
  }

  async function sendSupportPasswordRecoveryEmail() {
    if (!activeSupportCase || activeSupportCase.supportCategory !== "account") return;
    try {
      const snapshot = activeSupportAccountSnapshot || await loadSupportAccountSnapshot({ silent: true });
      const email = String(snapshot?.email || "").trim().toLowerCase();
      if (!email) throw new Error("Email account non disponibile.");
      const confirmed = await confirmAction({
        title: "Inviare recupero password?",
        message: `Inviare un nuovo link di recupero password a ${email}? Lo staff non vedrà e non imposterà la password del cliente.`,
        confirmLabel: "INVIA LINK",
      });
      if (!confirmed) return;
      setSupportAccountStatus("", "Invio link di recupero password…");
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${PREMIUM_APP_URL}?auth=recovery#profile`,
      });
      if (error) throw error;
      await appendSupportActionMessage("Ho inviato un nuovo link per reimpostare la password. Controlla la Posta in arrivo e anche Spam/Posta indesiderata.");
      setSupportAccountStatus("ok", "Link di recupero password inviato. Attendi la prova del cliente; se riesce ad accedere puoi chiudere la pratica.");
    } catch (error) {
      setSupportAccountStatus("error", friendlyError(error));
    }
  }

  function renderSupportThread(messages = []) {
    const thread = byId("staffSupportThread");
    if (!thread) return;
    clear(thread);
    if (!messages.length) {
      thread.append(node("div", { className: "empty", text: "Nessun messaggio disponibile." }));
      return;
    }
    messages.forEach(message => {
      const isStaff = message.direction === "staff_to_user";
      const item = node("div", { className: `support-thread-message ${isStaff ? "staff" : "user"}` }, [
        node("div", { text: message.body || "—" }),
        node("small", { text: `${isStaff ? "Staff" : "Cliente"} · ${formatDate(message.created_at)}` }),
      ]);
      thread.append(item);
    });
    thread.scrollTop = thread.scrollHeight;
  }

  async function loadSupportThread(item) {
    const parsed = supportSubject(item.supportSubjectRaw || "");
    const result = await client.from("premium_communications")
      .select("id,user_id,direction,subject,body,read_at,resolved_at,created_at")
      .eq("user_id", item.userId)
      .order("created_at", { ascending: true })
      .limit(250);
    if (result.error) throw result.error;
    return (result.data || []).filter(message => {
      const subject = supportSubject(message.subject);
      if (parsed.severity === "red") return subject.severity === "red" && subject.caseId === parsed.caseId && subject.category === parsed.category;
      return message.subject === item.supportSubjectRaw;
    });
  }

  async function openSupportCase(item) {
    if (!item?.userId) return;
    const layer = ensureSupportDialog();
    activeSupportCase = item;
    text(byId("staffSupportDialogCustomer"), `${item.customer?.name || "Cliente Premium"}${item.customer?.email ? ` · ${item.customer.email}` : ""}`);
    const meta = byId("staffSupportDialogMeta");
    clear(meta);
    meta.append(badge(item.closed ? "CHIUSA" : "ROSSO", item.closed ? "ok" : "danger"), badge(item.supportLabel || "Assistenza", "info"), badge(formatDate(item.createdAt), ""));
    const closeButton = byId("staffSupportCloseCase");
    if (closeButton) {
      closeButton.disabled = Boolean(item.closed);
      closeButton.textContent = item.closed ? "PRATICA CHIUSA" : "CHIUDI PRATICA";
    }
    clear(byId("staffSupportThread"));
    byId("staffSupportThread").append(node("div", { className: "empty", text: "Caricamento conversazione…" }));
    byId("staffSupportReply").value = "";
    activeSupportAccountSnapshot = null;
    if (byId("staffSupportAccountTools")) byId("staffSupportAccountTools").hidden = item.supportCategory !== "account";
    setSupportAccountStatus("", "");
    layer.hidden = false;
    try {
      const messages = await loadSupportThread(item);
      renderSupportThread(messages);
      if (item.supportCategory === "account") {
        loadSupportAccountSnapshot().catch(error => setSupportAccountStatus("error", friendlyError(error)));
      }
      window.setTimeout(() => byId("staffSupportReply")?.focus(), 0);
    } catch (error) {
      renderSupportThread([]);
      setMessage("error", friendlyError(error));
    }
  }

  async function sendSupportReply(event) {
    event.preventDefault();
    const target = activeSupportCase;
    if (!target || busy || supportReplyInFlight) return;
    const textarea = byId("staffSupportReply");
    const body = String(textarea?.value || "").trim();
    if (body.length < 2) {
      setMessage("error", "Scrivi la risposta al cliente.");
      textarea?.focus();
      return;
    }
    setSupportReplyInFlight(true);
    try {
      const liveMessages = await loadSupportThread(target);
      if (!liveMessages.length) {
        setSupportReplyInFlight(false);
        closeSupportDialog();
        await loadSupportRequests({ silent: true });
        renderCases();
        setMessage("error", "La pratica non esiste più: potrebbe essere stata eliminata dal cliente.");
        return;
      }
      const { data: insertedMessage, error } = await client.from("premium_communications").insert({
        user_id: target.userId,
        direction: "staff_to_user",
        channel: "in_app",
        subject: target.supportSubjectRaw,
        body: body.slice(0, 1500),
        created_by_staff_id: currentSession.user.id,
      }).select("id").single();
      if (error) throw error;
      const verifiedMessages = await loadSupportThread(target);
      if (!insertedMessage?.id || !verifiedMessages.some(message => message.id === insertedMessage.id)) {
        throw new Error("La risposta non è stata confermata dal database. Riprova prima di chiudere la pratica.");
      }
      textarea.value = "";
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      renderSupportThread(verifiedMessages);
      await loadSupportRequests({ silent: true });
      renderCases();
      setMessage("success", target.closed
        ? "Messaggio inviato al cliente. La pratica resta chiusa e disponibile nello storico."
        : "Risposta inviata e confermata. Ora puoi chiudere la pratica.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setSupportReplyInFlight(false);
    }
  }

  function viewSupportCustomer() {
    if (!activeSupportCase) return;
    const email = activeSupportCase.customer?.email || "";
    closeSupportDialog();
    if (email && byId("customerSearch")) byId("customerSearch").value = email;
    setTab("customers");
  }

  async function closeSupportCase() {
    if (!activeSupportCase || busy) return;
    if (supportReplyInFlight) {
      setMessage("info", "Attendi la conferma dell’invio della risposta prima di chiudere la pratica.");
      return;
    }
    if (activeSupportCase.closed) {
      setMessage("info", "La pratica è già chiusa. Puoi continuare a inviare messaggi oppure eliminarla definitivamente.");
      return;
    }
    try {
      const beforeConfirmMessages = await loadSupportThread(activeSupportCase);
      const beforeConfirmLatest = beforeConfirmMessages[beforeConfirmMessages.length - 1];
      if (!beforeConfirmLatest) {
        throw new Error("La pratica non contiene più messaggi. Aggiorna l’elenco e riprova.");
      }
      if (beforeConfirmLatest.direction !== "staff_to_user") {
        setMessage("error", "Non puoi chiudere la pratica: l’ultimo messaggio è del cliente. Invia prima una risposta Staff.");
        return;
      }

      const confirmed = await confirmAction({
        title: "Chiudere la pratica?",
        message: "La pratica uscirà dai conteggi delle attività aperte, ma resterà nell’elenco e la conversazione continuerà a essere disponibile.",
        confirmLabel: "CHIUDI PRATICA",
      });
      if (!confirmed) return;
      if (supportReplyInFlight) {
        setMessage("error", "Pratica non chiusa: è ancora in corso l’invio di una risposta Staff.");
        return;
      }

      // Ricontrolla dopo la conferma: il cliente potrebbe avere risposto mentre il dialog era aperto.
      const liveMessages = await loadSupportThread(activeSupportCase);
      const latest = liveMessages[liveMessages.length - 1];
      if (!latest) {
        throw new Error("La pratica non contiene più messaggi. Aggiorna l’elenco e riprova.");
      }
      if (latest.direction !== "staff_to_user") {
        setMessage("error", "Pratica non chiusa: nel frattempo è arrivato un nuovo messaggio del cliente. Rispondi prima di chiudere.");
        return;
      }

      const openUserMessageIds = liveMessages
        .filter(message => message.direction === "user_to_staff" && !message.resolved_at)
        .map(message => message.id)
        .filter(Boolean);
      if (!openUserMessageIds.length) {
        throw new Error("La pratica non risulta più aperta. Aggiorna l’elenco e riprova.");
      }

      const { data: closedRows, error } = await client.from("premium_communications")
        .update({ resolved_at: new Date().toISOString() })
        .eq("user_id", activeSupportCase.userId)
        .eq("direction", "user_to_staff")
        .in("id", openUserMessageIds)
        .is("resolved_at", null)
        .select("id");
      if (error) throw error;
      if (!closedRows?.length) throw new Error("La pratica non risulta più aperta. Aggiorna l’elenco e riprova.");
      closeSupportDialog();
      await loadSupportRequests({ silent: true });
      renderCases();
      setMessage("success", "Pratica chiusa. Resta nell’elenco e puoi continuare a inviare messaggi.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    }
  }

  async function deleteSupportCase() {
    if (!activeSupportCase || busy) return;
    if (supportReplyInFlight) {
      setMessage("info", "Attendi la conferma dell’invio della risposta prima di eliminare la pratica.");
      return;
    }
    const confirmed = await confirmAction({
      title: "Eliminare definitivamente la pratica?",
      message: "Verranno cancellati tutti i messaggi di questa richiesta, sia del cliente sia dello staff. L’operazione non è reversibile.",
      confirmLabel: "ELIMINA PRATICA",
    });
    if (!confirmed) return;
    try {
      const target = activeSupportCase;
      const { data: deletedRows, error } = await client.from("premium_communications")
        .delete()
        .eq("user_id", target.userId)
        .eq("subject", target.supportSubjectRaw)
        .select("id");
      if (error) throw error;
      if (!deletedRows?.length) throw new Error("La pratica non esiste più o è già stata eliminata.");
      closeSupportDialog();
      await loadSupportRequests({ silent: true });
      renderCases();
      setMessage("success", "Pratica eliminata definitivamente.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    }
  }

  function buildOperationalCases() {
    const cases = [];

    cache.checks.forEach(check => {
      if (["completed", "canceled"].includes(check.status)) return;
      const customer = customerCaseLabel(check.user_id);
      const priority = check.status === "more_info_required" ? "medium" : (check.status === "pending" ? "medium" : "low");
      cases.push({
        id: `check:${check.id}`,
        type: "bill_check",
        priority,
        userId: check.user_id || "",
        customer,
        status: check.status || "pending",
        createdAt: check.created_at,
        detail: check.status === "more_info_required" ? "In attesa di integrazione cliente" : "Verifica bolletta non conclusa",
        targetTab: "checks",
      });
    });

    cache.customers.forEach(customer => {
      const profile = customer.profile || {};
      if (profile.account_status === "deletion_requested") {
        cases.push({
          id: `deletion:${profile.id}`,
          type: "account_deletion",
          priority: "high",
          userId: profile.id,
          customer: { name: profile.full_name || profile.email || "Cliente Premium", email: profile.email || "" },
          status: "deletion_requested",
          createdAt: profile.deletion_requested_at || profile.updated_at || profile.created_at,
          detail: profile.deletion_request_reason || "Richiesta di cancellazione account e dati",
          targetTab: "customers",
        });
      }
      const subscription = customer.subscription;
      if (subscription && ["past_due", "paused"].includes(subscription.status)) {
        cases.push({
          id: `payment:${subscription.id}`,
          type: "payment",
          priority: "high",
          userId: profile.id,
          customer: { name: profile.full_name || profile.email || "Cliente Premium", email: profile.email || "" },
          status: subscription.status,
          createdAt: subscription.current_period_end || subscription.created_at,
          detail: subscription.status === "past_due" ? "Pagamento Premium da verificare" : "Abbonamento Premium sospeso",
          targetTab: "customers",
        });
      }
    });

    cache.runs.forEach(run => {
      if (run.status !== "failed") return;
      const customer = customerCaseLabel(run.user_id);
      cases.push({
        id: `analysis:${run.id}`,
        type: "ai_failure",
        priority: "medium",
        userId: run.user_id || "",
        customer,
        status: "failed",
        createdAt: run.created_at,
        detail: run.error_code ? `Errore IA: ${run.error_code}` : "Analisi IA non completata",
        targetTab: "costs",
      });
    });

    const supportGroups = new Map();
    cache.communications.forEach(communication => {
      const subject = supportSubject(communication.subject);
      const caseKey = subject.severity === "red"
        ? `${communication.user_id}:red:${subject.category}:${subject.caseId}`
        : `${communication.user_id}:legacy:${subject.raw}`;
      if (!supportGroups.has(caseKey)) supportGroups.set(caseKey, { subject, messages: [] });
      supportGroups.get(caseKey).messages.push(communication);
    });

    supportGroups.forEach(({ subject, messages }) => {
      const ordered = messages.slice().sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
      const userMessages = ordered.filter(message => message.direction === "user_to_staff");
      if (!userMessages.length) return;
      const latestUser = userMessages[userMessages.length - 1];
      const latestMessage = ordered[ordered.length - 1] || latestUser;
      const closed = !userMessages.some(message => !message.resolved_at);
      const customer = customerCaseLabel(latestUser.user_id);
      const detail = supportDetail(latestUser.body);
      cases.push({
        id: `support:${latestUser.id}`,
        type: "support_request",
        priority: closed ? "low" : supportPriority(subject),
        userId: latestUser.user_id || "",
        customer,
        status: closed ? "chiusa" : "aperta",
        closed,
        createdAt: latestMessage.created_at || latestUser.created_at,
        detail: `${subject.label}: ${detail || "Nessun dettaglio"}`,
        communicationId: latestUser.id,
        supportCategory: subject.category,
        supportCaseId: subject.caseId,
        supportSeverity: subject.severity,
        supportLabel: subject.label,
        supportSubjectRaw: subject.raw,
      });
    });

    cache.cases = cases.sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      const priorityDiff = (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
      if (priorityDiff) return priorityDiff;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    return cache.cases;
  }

  function filteredCases() {
    const query = String(byId("caseSearch")?.value || "").trim().toLowerCase();
    const type = String(byId("caseType")?.value || "");
    const priority = String(byId("casePriority")?.value || "");
    return cache.cases.filter(item => {
      if (type && item.type !== type) return false;
      if (priority && item.priority !== priority) return false;
      if (!query) return true;
      const haystack = [item.customer?.name, item.customer?.email, caseTypeLabel(item.type), item.status, item.detail]
        .filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(query);
    });
  }

  function openOperationalCase(item) {
    if (!item) return;
    if (item.type === "support_request") {
      openSupportCase(item).catch(error => setMessage("error", friendlyError(error)));
      return;
    }
    if (item.targetTab === "customers" && item.customer?.email) {
      const search = byId("customerSearch");
      if (search) search.value = item.customer.email;
    }
    setTab(item.targetTab || "overview");
  }

  function renderCases() {
    buildOperationalCases();
    const rows = filteredCases();
    const activeCases = cache.cases.filter(item => !item.closed);
    text(byId("navCaseCount"), activeCases.length);
    text(byId("caseMetricTotal"), activeCases.length);
    text(byId("caseMetricHigh"), activeCases.filter(item => item.priority === "high").length);
    text(byId("caseMetricCustomers"), new Set(activeCases.map(item => item.userId).filter(Boolean)).size);
    text(byId("caseMetricTypes"), new Set(activeCases.map(item => item.type)).size);
    const body = byId("caseRows");
    if (!body) return;
    clear(body);
    if (!rows.length) {
      body.append(node("tr", {}, [node("td", { text: cache.cases.length ? "Nessuna pratica corrisponde ai filtri." : "Nessuna pratica disponibile.", attrs: { colspan: "7" } })]));
      return;
    }
    rows.forEach(item => {
      const descriptor = casePriorityDescriptor(item.priority);
      const action = node("button", { className: "button secondary compact", type: "button", text: item.type === "support_request" ? "GESTISCI" : "APRI" });
      action.addEventListener("click", () => openOperationalCase(item));
      const actions = node("div", { className: "row-actions" }, [action]);
      if (item.type === "bill_check" && item.id?.startsWith("check:")) {
        const checkId = item.id.slice("check:".length);
        const exclude = reportingExclusionButton("premium_check", checkId, `Verifica ${checkId}`);
        if (exclude) actions.append(exclude);
      }
      const statusKind = item.closed ? "ok" : item.priority === "high" ? "danger" : item.priority === "medium" ? "warn" : "info";
      body.append(node("tr", {}, [
        node("td", {}, [badge(descriptor.label, descriptor.kind)]),
        node("td", {}, [node("strong", { text: caseTypeLabel(item.type) })]),
        node("td", {}, [node("strong", { text: item.customer?.name || "Cliente Premium" }), node("small", { text: item.customer?.email || item.userId || "—" })]),
        node("td", {}, [badge(item.status || "—", statusKind)]),
        node("td", { text: formatDate(item.createdAt) }),
        node("td", { text: item.detail || "—" }),
        node("td", {}, [actions]),
      ]));
    });
  }

  async function loadCases({ silent = false } = {}) {
    if (!silent) setMessage("info", "Aggiornamento pratiche…");
    const results = await Promise.allSettled([
      loadChecks({ silent: true }),
      loadCustomers({ silent: true }),
      loadCosts({ silent: true }),
      loadSupportRequests({ silent: true }),
    ]);
    renderCases();
    const failures = results.filter(result => result.status === "rejected");
    if (!silent) setMessage(failures.length ? "info" : "success", failures.length
      ? `Pratiche aggiornate parzialmente: ${failures.length} sorgente/i non disponibili.`
      : "Pratiche aggiornate.");
  }

  function runHasVerifiedEurPricing(run) {
    const usage = run?.usage_details && typeof run.usage_details === "object" ? run.usage_details : {};
    return usage.pricing_verified_eur === true && VERIFIED_COST_PRICING_VERSIONS.has(usage.pricing_version);
  }

  function verifiedRunCost(run) {
    if (!runHasVerifiedEurPricing(run)) return null;
    const amount = Number(run?.estimated_cost_eur);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }

  function humanCostEur(seconds) {
    const value = Number(seconds || 0);
    return Number.isFinite(value) && value > 0 ? (value / 3600) * HUMAN_COST_EUR_PER_HOUR : 0;
  }

  function renderCostRuns() {
    const body = byId("costRunRows");
    clear(body);
    if (!cache.runs.length) {
      body.append(node("tr", {}, [node("td", { text: "Nessuna analisi IA registrata.", attrs: { colspan: "7" } })]));
      return;
    }
    cache.runs.slice(0, 100).forEach(run => {
      const tokens = Number(run.input_tokens || 0) + Number(run.output_tokens || 0);
      const remove = resourceDeleteButton("Elimina", () => deleteCostRun(run));
      const exclude = reportingExclusionButton("premium_analysis_run", run.id, `Analisi ${run.id}`);
      const actions = node("div", { className: "row-actions" }, [exclude, remove]);
      body.append(node("tr", {}, [
        node("td", { text: formatDate(run.created_at) }),
        node("td", { text: run.origin || "—" }),
        node("td", {}, [badge(run.status || "—", run.status === "failed" ? "danger" : run.status === "completed" ? "ok" : "warn")]),
        node("td", { text: run.model || "—" }),
        node("td", { text: formatNumber(tokens) }),
        node("td", { text: verifiedRunCost(run) != null
          ? formatMoney(verifiedRunCost(run))
          : run.estimated_cost_eur == null ? "Tariffa EUR non configurata" : "Storico non verificato" }),
        node("td", {}, [actions])
      ]));
    });
  }

  function renderCostEvents() {
    const body = byId("costEventRows");
    clear(body);
    if (!isAdmin()) {
      body.append(node("tr", {}, [node("td", { text: "Il registro economico completo è riservato agli amministratori.", attrs: { colspan: "6" } })]));
      return;
    }
    if (!cache.costEvents.length) {
      body.append(node("tr", {}, [node("td", { text: "Nessun evento di costo registrato.", attrs: { colspan: "6" } })]));
      return;
    }
    const verifiedRunIds = new Set(cache.runs.filter(runHasVerifiedEurPricing).map(run => run.id));
    cache.costEvents.slice(0, 250).forEach(event => {
      const remove = resourceDeleteButton("Elimina", () => deleteCostEvent(event));
      const exclude = reportingExclusionButton("cost_event", event.id, `Costo ${event.event_type || event.id}`);
      const actions = node("div", { className: "row-actions" }, [exclude, remove]);
      const aiVerified = event.event_type !== "ai_analysis" || verifiedRunIds.has(event.analysis_run_id);
      body.append(node("tr", {}, [
        node("td", { text: formatDate(event.occurred_at) }),
        node("td", { text: event.event_type || "—" }),
        node("td", { text: event.provider || "—" }),
        node("td", { text: `${formatNumber(event.quantity, 3)} ${event.unit || "event"}` }),
        node("td", { text: aiVerified ? formatMoney(event.cost_eur) : "Storico non verificato" }),
        node("td", {}, [actions])
      ]));
    });
  }

  async function deleteCostRun(run) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina analisi", message: `Eliminare l’analisi ${run.id} e il costo collegato?`, confirmLabel: "ELIMINA" }))) return;
    await runDestructiveAction(async () => {
      await deletePremiumRecords("analysis_runs", [run.id]);
      await Promise.allSettled([loadCosts({ silent: true }), loadCustomers({ silent: true }), loadChecks({ silent: true })]);
    }, "Analisi IA eliminata.");
  }



  async function deleteCostEvent(event) {
    if (!isAdmin() || busy) return;
    if (!(await confirmAction({ title: "Elimina costo", message: `Eliminare l’evento “${event.event_type || event.id}”?`, confirmLabel: "ELIMINA" }))) return;
    await runDestructiveAction(async () => {
      await deletePremiumRecords("cost_events", [event.id]);
      await loadCosts({ silent: true });
    }, "Evento di costo eliminato.");
  }



  function configCard(label, value, note = "") {
    return node("div", { className: "config-card" }, [
      node("span", { text: label }),
      node("strong", { text: value }),
      note ? node("small", { text: note }) : null,
    ]);
  }

  function renderSystemConfig() {
    const target = byId("systemConfigGrid");
    clear(target);
    if (!isAdmin()) {
      byId("systemConfigPanel").hidden = true;
      return;
    }
    byId("systemConfigPanel").hidden = false;
    const config = cache.systemConfig;
    if (!config) {
      target.append(node("div", { className: "empty", text: "Configurazione non disponibile." }));
      text(byId("systemConfigOverall"), "NON DISPONIBILE");
      return;
    }
    const rate = config.rateLimits || {};
    const pricing = config.pricing || {};
    const pricingValue = (value, field, unit = "€/1M") => {
      if (value === null || value === undefined || value === "") return "Mancante";
      const amount = Number(value);
      return Number.isFinite(amount) ? `${formatNumber(amount, 4)} ${unit}` : "Mancante";
    };
    const pricingSource = field => {
      const source = pricing.sources?.[field];
      if (source === "openai_usd_x_ecb") return "Listino OpenAI USD × cambio BCE";
      if (source === "environment") return "Tariffa EUR legacy da Vercel";
      if (source === "model_default") return "Fallback legacy escluso dai nuovi costi";
      return "Fonte non disponibile";
    };
    const fx = pricing.fx || {};
    const fxDate = fx.referenceDate ? formatDate(`${fx.referenceDate}T12:00:00Z`, false) : "—";
    const fxRate = Number(fx.usdToEur);
    const fxLabel = Number.isFinite(fxRate) ? `1 USD = ${formatNumber(fxRate, 6)} €` : "Non disponibile";
    const fxNote = fx.referenceDate
      ? `BCE · ${fxDate}${fx.stale ? " · ultimo cambio valido in cache" : " · aggiornamento automatico"}`
      : "Cambio BCE non disponibile";
    const pricingNote = pricing.complete
      ? `Listino OpenAI in USD convertito automaticamente con il cambio BCE (${fxLabel}).`
      : `Costo automatico non disponibile: ${(pricing.missing || []).join(", ") || "listino o cambio mancanti"}.`;
    const complete = Boolean(
      config.supabaseConfigured
      && config.databaseOperational
      && config.storageBucketOperational
      && config.openAiConfigured
      && config.offerHistoryOperational
      && config.persistentRateLimitConfigured
      && config.persistentRateLimitOperational
      && pricing.complete
    );
    const overall = byId("systemConfigOverall");
    text(overall, complete ? "PRONTA PER BETA" : "DA COMPLETARE");
    overall.className = `badge ${complete ? "ok" : "warn"}`;
    target.append(
      configCard("Supabase backend", config.supabaseConfigured ? "Configurato" : "Mancante"),
      configCard("Schema e database", config.databaseOperational ? "Operativi" : "Non verificati", "Profili, bollette e controlli"),
      configCard("Bucket bollette", config.storageBucketOperational ? "Operativo" : "Non disponibile", config.storageBucket || "premium-bills"),
      configCard("OpenAI API", config.openAiConfigured ? "Configurata" : "Mancante", config.model || "—"),
      configCard("Storico offerte ARERA", config.offerHistoryOperational ? "Disponibile" : "Non disponibile", config.offerHistoryOperational ? `${formatNumber(config.offerHistoryOffers || 0)} offerte${config.offerHistoryVersion ? ` · ${config.offerHistoryVersion}` : ""}` : "Riconoscimento offerta provvisorio"),
      configCard("Rate limit persistente", config.persistentRateLimitConfigured && config.persistentRateLimitOperational ? "Operativo" : (config.persistentRateLimitConfigured ? "Errore collegamento" : "Solo memoria"), "Per la beta serve Redis/KV persistente"),
      configCard("Tariffe IA", pricing.complete ? "Automatiche" : "Non disponibili", pricingNote),
      configCard("Cambio USD → EUR", fxLabel, fxNote),
      configCard("Tariffa input IA", pricingValue(pricing.inputPerMillion, "inputPerMillion"), pricingSource("inputPerMillion")),
      configCard("Tariffa cache IA", pricingValue(pricing.cachedInputPerMillion, "cachedInputPerMillion"), pricingSource("cachedInputPerMillion")),
      configCard("Tariffa output IA", pricingValue(pricing.outputPerMillion, "outputPerMillion"), pricingSource("outputPerMillion")),
      configCard("Tariffa ricerca web IA", pricingValue(pricing.webSearchPerThousand, "webSearchPerThousand", "€/1.000 ricerche"), pricingSource("webSearchPerThousand")),
      configCard("Limite PDF", `${formatNumber(Number(config.maxPdfBytes || 0) / 1_000_000, 1)} MB`),
      configCard("Deadline IA", `${formatNumber(Number(config.deadlineMs || 0) / 1000, 1)} s`),
      configCard("Analisi cliente", `${rate.customerAnalysis?.limit || 0} / ${Math.round(Number(rate.customerAnalysis?.windowSeconds || 0) / 60)} min`),
      configCard("Analisi staff", `${rate.staffAnalysis?.limit || 0} / ${Math.round(Number(rate.staffAnalysis?.windowSeconds || 0) / 60)} min`),
      configCard("Conferme offerta", `${rate.offerConfirmation?.limit || 0} / ${Math.round(Number(rate.offerConfirmation?.windowSeconds || 0) / 60)} min`)
    );
  }

  function collaboratorRoleDescriptor(role) {
    const normalized = String(role || "").trim().toLowerCase();
    if (normalized === "owner") return { label: "Proprietario", kind: "ok" };
    if (normalized === "admin") return { label: "Amministratore", kind: "info" };
    if (normalized === "technician") return { label: "Tecnico", kind: "warn" };
    if (normalized === "reviewer") return { label: "Revisore legacy", kind: "warn" };
    if (normalized === "support") return { label: "Supporto legacy", kind: "" };
    return { label: role || "Staff", kind: "" };
  }

  function collaboratorEditableRole(role) {
    const normalized = String(role || "").trim().toLowerCase();
    return ["admin", "technician"].includes(normalized) ? normalized : "technician";
  }

  async function addCollaborator(event) {
    event?.preventDefault?.();
    if (!isOwner() || busy) return;
    const form = byId("collaboratorAddForm");
    const email = String(form?.elements?.email?.value || "").trim().toLowerCase();
    const role = String(form?.elements?.role?.value || "technician").trim().toLowerCase();
    if (!email) {
      setMessage("error", "Inserisci l’email dell’account Auth da aggiungere.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_add_staff", { p_email: email, p_role: role });
      if (error) throw error;
      form?.reset();
      if (form?.elements?.role) form.elements.role.value = "technician";
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      await loadCollaborators({ silent: true });
      setMessage("success", `${email} aggiunto come ${roleLabel(role)}.`);
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function inviteCollaborator() {
    if (!isOwner() || busy) return;
    const form = byId("collaboratorAddForm");
    const email = String(form?.elements?.email?.value || "").trim().toLowerCase();
    const role = String(form?.elements?.role?.value || "technician").trim().toLowerCase();
    if (!email) {
      setMessage("error", "Inserisci l’email del nuovo collaboratore.");
      return;
    }
    if (!(await confirmAction({
      title: "Invita nuovo collaboratore",
      message: `Inviare a ${email} un invito Staff come ${roleLabel(role)}?`,
      confirmLabel: "INVIA INVITO",
    }))) return;
    setBusy(true);
    try {
      const token = await accessToken();
      const response = await fetch(PREMIUM_STAFF_INVITE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "invite",
          email,
          role,
          redirect_origin: window.location.origin,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.ok === false) throw new Error(payload?.error || `Errore HTTP ${response.status}`);
      form?.reset();
      if (form?.elements?.role) form.elements.role.value = "technician";
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      await loadCollaborators({ silent: true });
      setMessage("success", `Invito inviato a ${email}. Il collaboratore deve aprire l’email e impostare la password.`);
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveCollaboratorRole(item, role) {
    if (!isOwner() || busy || item?.role === "owner") return;
    const nextRole = collaboratorEditableRole(role);
    if (!(await confirmAction({
      title: "Modifica ruolo collaboratore",
      message: `Impostare ${item.email || item.user_id} come ${roleLabel(nextRole)}?`,
      confirmLabel: "SALVA RUOLO",
    }))) return;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_update_staff", {
        p_user_id: item.user_id,
        p_role: nextRole,
        p_active: Boolean(item.active),
      });
      if (error) throw error;
      await loadCollaborators({ silent: true });
      setMessage("success", "Ruolo collaboratore aggiornato.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCollaboratorActive(item) {
    if (!isOwner() || busy || item?.role === "owner") return;
    const nextActive = !Boolean(item.active);
    const nextRole = collaboratorEditableRole(item.role);
    if (!(await confirmAction({
      title: nextActive ? "Riattiva collaboratore" : "Disattiva collaboratore",
      message: nextActive
        ? `Riattivare l’accesso Staff per ${item.email || item.user_id}?`
        : `Disattivare l’accesso Staff per ${item.email || item.user_id}?`,
      confirmLabel: nextActive ? "RIATTIVA" : "DISATTIVA",
    }))) return;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_update_staff", {
        p_user_id: item.user_id,
        p_role: nextRole,
        p_active: nextActive,
      });
      if (error) throw error;
      await loadCollaborators({ silent: true });
      setMessage("success", nextActive ? "Collaboratore riattivato." : "Collaboratore disattivato.");
    } catch (error) {
      setMessage("error", friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeCollaborator(item) {
    if (!isOwner() || busy || item?.role === "owner" || item?.removed_at) return false;
    const pendingInvite = String(item.activation_status || "") === "invited_pending";
    const label = item.email || item.user_id || "collaboratore";
    const confirmed = await confirmAction({
      title: pendingInvite ? "Annulla invito" : "Rimuovi collaboratore",
      message: pendingInvite
        ? `Annullare l’invito Staff inviato a ${label}? L’account non avrà accesso al Control Center.`
        : `Rimuovere ${label} dal Control Center? Lo storico delle operazioni resterà conservato.`,
      keyword: pendingInvite ? "ANNULLA" : "RIMUOVI",
      confirmLabel: pendingInvite ? "ANNULLA INVITO" : "RIMUOVI",
    });
    if (!confirmed) return false;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_remove_staff", {
        p_user_id: item.user_id,
        p_reason: pendingInvite
          ? "Invito annullato dal Proprietario prima dell’attivazione"
          : "Accesso Staff rimosso dal Proprietario nel Control Center",
      });
      if (error) throw error;
      await loadCollaborators({ silent: true });
      setMessage("success", pendingInvite ? "Invito annullato." : "Collaboratore rimosso. Lo storico resta conservato.");
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      return true;
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function purgeCollaborator(item) {
    if (!isOwner() || busy || item?.role === "owner" || !item?.removed_at) return false;
    const label = item.email || item.user_id || "collaboratore";
    const confirmed = await confirmAction({
      title: "Elimina definitivamente collaboratore",
      message: `Eliminare definitivamente ${label} dall’elenco Staff? Questa azione è ammessa solo per collaboratori già rimossi e senza attività storica reale. L’account Auth resta conservato ma non avrà alcun accesso Staff.`,
      keyword: "ELIMINA DEFINITIVAMENTE",
      confirmLabel: "ELIMINA DEFINITIVAMENTE",
    });
    if (!confirmed) return false;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_purge_removed_staff", {
        p_user_id: item.user_id,
        p_confirmation: "ELIMINA DEFINITIVAMENTE",
        p_reason: "Profilo Staff di prova eliminato definitivamente dal Proprietario",
      });
      if (error) throw error;
      await loadCollaborators({ silent: true });
      setMessage("success", `${label} eliminato definitivamente dallo Staff. Account Auth conservato, accesso Staff assente.`);
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      return true;
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function restoreCollaborator(item) {
    if (!isOwner() || busy || item?.role === "owner" || !item?.removed_at) return false;
    const role = collaboratorEditableRole(item.role);
    const label = item.email || item.user_id || "collaboratore";
    const confirmed = await confirmAction({
      title: "Ripristina collaboratore",
      message: `Ripristinare ${label} come ${roleLabel(role)}? Per un Amministratore i permessi specifici dovranno essere assegnati nuovamente.`,
      confirmLabel: "RIPRISTINA",
    });
    if (!confirmed) return false;
    setBusy(true);
    try {
      const { error } = await client.rpc("premium_owner_restore_staff", {
        p_user_id: item.user_id,
        p_role: role,
        p_reason: "Collaboratore ripristinato dal Proprietario nel Control Center",
      });
      if (error) throw error;
      await loadCollaborators({ silent: true });
      setMessage("success", "Collaboratore ripristinato.");
      window.dispatchEvent(new Event("offertalogica:staff-save-complete"));
      return true;
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function collaboratorStatusNode(item) {
    if (item?.removed_at) return badge("Rimosso", "danger");
    if (!item?.active) return badge("Disattivato", "danger");
    const activationStatus = String(item?.activation_status || "");
    if (activationStatus === "invited_pending") return badge("Invito inviato", "warn");
    if (activationStatus === "email_unconfirmed") return badge("Email non confermata", "warn");
    if (activationStatus === "auth_missing") return badge("Account non disponibile", "danger");
    return badge("Attivo", "ok");
  }

  function renderCollaborators() {
    const restricted = !isOwner();
    const restrictedBox = byId("collaboratorRestricted");
    const content = byId("collaboratorContent");
    if (restrictedBox) restrictedBox.hidden = !restricted;
    if (content) content.hidden = restricted;
    if (restricted) return;

    const rows = Array.isArray(cache.collaborators) ? cache.collaborators : [];
    const currentRows = rows.filter(item => !item.removed_at);
    text(byId("navCollaboratorCount"), currentRows.length);
    text(byId("collaboratorMetricTotal"), currentRows.length);
    text(byId("collaboratorMetricActive"), currentRows.filter(item => item.active).length);
    text(byId("collaboratorMetricAdmins"), currentRows.filter(item => item.role === "admin").length);
    text(byId("collaboratorMetricTechnicians"), currentRows.filter(item => item.role === "technician").length);
    text(byId("collaboratorShowRemoved"), includeRemovedCollaborators ? "Nascondi rimossi" : "Mostra rimossi");

    const body = byId("collaboratorRows");
    clear(body);
    if (!rows.length) {
      body.append(node("tr", {}, [node("td", { text: "Nessun collaboratore Staff disponibile.", attrs: { colspan: "6" } })]));
      return;
    }
    rows.forEach(item => {
      const descriptor = collaboratorRoleDescriptor(item.role);
      let actions;
      if (item.role === "owner") {
        actions = node("div", { className: "row-actions" }, [badge("Protetto", "ok")]);
      } else if (item.removed_at) {
        const restore = node("button", { className: "button primary compact", type: "button", text: "Ripristina" });
        restore.addEventListener("click", () => restoreCollaborator(item));
        const purge = node("button", {
          className: "button danger compact",
          type: "button",
          text: "Elimina definitivamente",
          attrs: { title: "Disponibile solo se non esiste attività storica reale" },
        });
        purge.addEventListener("click", () => purgeCollaborator(item));
        actions = node("div", { className: "row-actions" }, [restore, purge]);
      } else {
        const roleSelect = node("select", { attrs: { "aria-label": `Ruolo ${item.email || item.user_id}` } }, [
          node("option", { value: "technician", text: "Tecnico" }),
          node("option", { value: "admin", text: "Amministratore" }),
        ]);
        roleSelect.value = collaboratorEditableRole(item.role);
        const saveRole = node("button", { className: "button secondary compact", type: "button", text: "Salva ruolo" });
        saveRole.addEventListener("click", () => saveCollaboratorRole(item, roleSelect.value));
        const toggleActive = node("button", {
          className: `button ${item.active ? "danger" : "primary"} compact`,
          type: "button",
          text: item.active ? "Disattiva" : "Riattiva",
        });
        toggleActive.addEventListener("click", () => toggleCollaboratorActive(item));
        const pendingInvite = String(item.activation_status || "") === "invited_pending";
        const remove = node("button", {
          className: "button danger compact",
          type: "button",
          text: pendingInvite ? "Annulla invito" : "Rimuovi",
        });
        remove.addEventListener("click", () => removeCollaborator(item));
        actions = node("div", { className: "row-actions" }, [roleSelect, saveRole, toggleActive, remove]);
      }
      const row = node("tr", {}, [
        node("td", {}, [node("strong", { text: item.email || item.user_id || "Account Staff" }), node("small", { text: item.user_id || "" })]),
        node("td", {}, [badge(descriptor.label, descriptor.kind)]),
        node("td", {}, [collaboratorStatusNode(item)]),
        node("td", { text: formatDate(item.created_at) }),
        node("td", { text: item.removed_at ? formatDate(item.removed_at) : formatDate(item.updated_at) }),
        node("td", {}, [actions]),
      ]);
      row.dataset.staffRemoved = item.removed_at ? "true" : "false";
      body.append(row);
    });
  }

  async function loadCollaborators({ silent = false } = {}) {
    if (!isOwner()) {
      collaboratorsLoaded = false;
      auditLoaded = false;
      cache.collaborators = [];
      cache.audit = [];
      renderCollaborators();
      return;
    }
    if (!silent) setMessage("info", "Aggiornamento collaboratori…");
    const { data, error } = await client.rpc("premium_owner_list_staff_v2", {
      p_include_removed: includeRemovedCollaborators,
    });
    if (error) throw error;
    cache.collaborators = Array.isArray(data) ? data : [];
    collaboratorsLoaded = true;
    renderCollaborators();
    window.dispatchEvent(new CustomEvent("offertalogica:collaborators-refreshed", {
      detail: { includeRemoved: includeRemovedCollaborators },
    }));
    if (activeTab === "collaborators") {
      try {
        await loadOwnerAudit({ silent: true });
      } catch (error) {
        setAuditStatus(`Audit non disponibile: ${friendlyError(error)}`);
      }
    }
    if (!silent) setMessage("success", "Collaboratori aggiornati.");
  }

  async function collaboratorActionTarget(userId, { includeRemoved = false } = {}) {
    if (!isOwner()) throw new Error("premium_owner_required");
    const id = String(userId || "").trim();
    if (!id) throw new Error("premium_staff_member_not_found");

    if (includeRemoved && !includeRemovedCollaborators) {
      includeRemovedCollaborators = true;
      await loadCollaborators({ silent: true });
    } else if (!collaboratorsLoaded) {
      await loadCollaborators({ silent: true });
    }

    let item = cache.collaborators.find(row => String(row?.user_id || "") === id) || null;
    if (!item && !includeRemovedCollaborators) {
      includeRemovedCollaborators = true;
      await loadCollaborators({ silent: true });
      item = cache.collaborators.find(row => String(row?.user_id || "") === id) || null;
    }
    if (!item) throw new Error("premium_staff_member_not_found");
    return item;
  }

  function focusCollaboratorFromManagement({ userId = "", email = "" } = {}) {
    if (!isOwner()) return false;
    setTab("collaborators");
    const query = String(email || userId || "").trim();
    window.setTimeout(() => {
      const search = byId("p7CollaboratorSearch");
      if (!search || !query) return;
      search.value = query;
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }, 0);
    return true;
  }

  async function removeCollaboratorFromManagement(userId) {
    try {
      const item = await collaboratorActionTarget(userId, { includeRemoved: false });
      return await removeCollaborator(item);
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    }
  }

  async function restoreCollaboratorFromManagement(userId) {
    try {
      const item = await collaboratorActionTarget(userId, { includeRemoved: true });
      return await restoreCollaborator(item);
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    }
  }

  async function purgeCollaboratorFromManagement(userId) {
    try {
      const item = await collaboratorActionTarget(userId, { includeRemoved: true });
      return await purgeCollaborator(item);
    } catch (error) {
      setMessage("error", friendlyError(error));
      return false;
    }
  }

  window.OffertaLogicaStaffCollaboratorActions = Object.freeze({
    focus: focusCollaboratorFromManagement,
    remove: removeCollaboratorFromManagement,
    restore: restoreCollaboratorFromManagement,
    purge: purgeCollaboratorFromManagement,
  });

  function auditCategory(action) {
    const value = String(action || "").trim().toLowerCase();
    if (value.includes("export")) return "EXPORT";
    if (/delete|deleted|purge|purged|remove|removed|revoke|revoked|cancel|exclude|excluded|rectif|annull/.test(value)) return "DELETE-RECTIFY";
    if (/permission|role|assign|assigned|access_deactivated|access_reactivated/.test(value)) return "ASSIGN";
    if (/create|created|add|added|invite|invited|grant|granted/.test(value)) return "CREATE";
    if (/update|updated|modify|modified|change|changed|edit|edited|restore|restored|extend|extended|reopen|correct/.test(value)) return "MODIFY";
    return "VIEW";
  }

  function auditCategoryKind(category) {
    if (category === "DELETE-RECTIFY") return "danger";
    if (category === "ASSIGN" || category === "MODIFY") return "warn";
    if (category === "CREATE" || category === "EXPORT") return "ok";
    return "";
  }

  function auditCategoryLabel(category) {
    return ({
      VIEW: "Visualizzazione",
      CREATE: "Creazione",
      MODIFY: "Modifica",
      "DELETE-RECTIFY": "Eliminazione / Rettifica",
      EXPORT: "Esportazione",
      ASSIGN: "Assegnazione",
    })[String(category || "").trim().toUpperCase()] || String(category || "—");
  }

  function auditResultLabel(result) {
    const value = String(result || "").trim().toLowerCase();
    return ({ success: "Riuscito", error: "Errore", failed: "Fallito", denied: "Negato", blocked: "Bloccato" })[value] || (result || "—");
  }

  function setAuditStatus(message) {
    const target = byId("collaboratorAuditStatus");
    if (!target) return;
    target.textContent = String(message || "");
    target.hidden = !message;
  }

  function auditFilteredRows() {
    const selected = String(byId("collaboratorAuditCategory")?.value || "ALL").trim().toUpperCase();
    const rows = Array.isArray(cache.audit) ? cache.audit : [];
    if (selected === "ALL") return rows;
    return rows.filter(row => auditCategory(row?.action) === selected);
  }

  function renderAudit() {
    const body = byId("collaboratorAuditRows");
    if (!body) return;
    clear(body);
    const rows = auditFilteredRows();
    if (!rows.length) {
      body.append(node("tr", {}, [node("td", { text: auditLoaded ? "Nessun evento Audit per il filtro selezionato." : "Audit non ancora caricato.", attrs: { colspan: "7" } })]));
      return;
    }
    rows.forEach(item => {
      const category = auditCategory(item?.action);
      const target = [item?.target_type, item?.target_id].filter(Boolean).join(" · ") || "—";
      body.append(node("tr", {}, [
        node("td", { text: formatDate(item?.event_created_at) }),
        node("td", {}, [badge(auditCategoryLabel(category), auditCategoryKind(category))]),
        node("td", { text: item?.action || "—" }),
        node("td", {}, [node("strong", { text: item?.staff_email || item?.staff_user_id || "Staff" }), node("small", { text: roleLabel(item?.staff_role) })]),
        node("td", { text: target }),
        node("td", {}, [badge(auditResultLabel(item?.result), String(item?.result || "").toLowerCase() === "success" ? "ok" : "warn")]),
        node("td", { text: item?.reason || "—" }),
      ]));
    });
  }

  async function loadOwnerAudit({ silent = false } = {}) {
    if (!isOwner()) {
      cache.audit = [];
      auditLoaded = false;
      renderAudit();
      return;
    }
    if (!silent) setAuditStatus("Aggiornamento Audit…");
    const { data, error } = await client.rpc("premium_owner_list_audit", { p_limit: 500, p_offset: 0 });
    if (error) throw error;
    cache.audit = Array.isArray(data) ? data : [];
    auditLoaded = true;
    renderAudit();
    setAuditStatus(`Ultimi ${cache.audit.length} eventi Audit caricati.`);
  }

  async function recordExportAudit(scope, { targetId = null, metadata = {} } = {}) {
    if (!client) throw new Error("premium_staff_audit_unavailable");
    const { data, error } = await client.rpc("premium_staff_record_export", {
      p_scope: String(scope || "").trim().toLowerCase(),
      p_target_id: targetId == null ? null : String(targetId),
      p_metadata: metadata && typeof metadata === "object" ? metadata : {},
    });
    if (error) throw error;
    return data;
  }

  async function exportAuditCsv() {
    if (!isOwner() || busy) return;
    const rows = auditFilteredRows();
    if (!rows.length) {
      setMessage("info", "Nessun evento Audit da esportare con il filtro selezionato.");
      return;
    }
    const category = String(byId("collaboratorAuditCategory")?.value || "ALL");
    setBusy(true);
    try {
      await recordExportAudit("audit", { targetId: category, metadata: { category, rows: rows.length } });
      const csvRows = [["Data", "Categoria", "Azione", "Email Staff", "Ruolo", "Risorsa", "ID risorsa", "Esito", "Motivo", "Origine"], ...rows.map(item => [
        item?.event_created_at || "", auditCategoryLabel(auditCategory(item?.action)), item?.action || "", item?.staff_email || "", item?.staff_role || "", item?.target_type || "", item?.target_id || "", auditResultLabel(item?.result), item?.reason || "", item?.source || "",
      ])];
      const cell = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      const content = "\ufeff" + csvRows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
      const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = node("a", { attrs: { href: url, download: `offertalogica-audit-${new Date().toISOString().slice(0, 10)}.csv` } });
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      await loadOwnerAudit({ silent: true });
      setMessage("success", "Registro Audit esportato e operazione registrata.");
    } catch (error) {
      setMessage("error", `Esportazione bloccata: ${friendlyError(error)}`);
    } finally {
      setBusy(false);
    }
  }

  window.OffertaLogicaStaffAudit = Object.freeze({
    recordExport: recordExportAudit,
    refresh: () => loadOwnerAudit({ silent: true }),
  });

  async function loadSystemConfig() {
    if (!isAdmin()) {
      cache.systemConfig = null;
      renderSystemConfig();
      return;
    }
    const payload = await staffFetch("/api/premium-ai-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "config_status" }),
    });
    cache.systemConfig = payload.configuration || null;
    renderSystemConfig();
  }

  async function loadAllCostMetricRows(table, selectColumns) {
    const rows = [];
    let from = 0;
    while (true) {
      const { data, error } = await client
        .from(table)
        .select(selectColumns)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + COST_METRICS_PAGE_SIZE - 1);
      if (error) throw error;
      const page = Array.isArray(data) ? data : [];
      rows.push(...page);
      if (page.length < COST_METRICS_PAGE_SIZE) break;
      from += COST_METRICS_PAGE_SIZE;
    }
    return rows;
  }

  async function loadCosts({ silent = false } = {}) {
    if (!silent) setMessage("info", "Aggiornamento costi e tempi…");
    const [runs, checks] = await Promise.all([
      loadAllCostMetricRows("premium_analysis_runs", "id,user_id,bill_id,status,model,origin,error_code,input_tokens,output_tokens,estimated_cost_eur,duration_ms,usage_details,created_at"),
      loadAllCostMetricRows("premium_checks", "id,user_id,bill_id,status,outcome,human_seconds,completed_at,created_at"),
    ]);
    cache.runs = runs;
    cache.checks = checks;
    cache.costEvents = [];
    if (isAdmin()) {
      const eventsResult = await client.from("premium_cost_events").select("id,analysis_run_id,bill_id,event_type,provider,quantity,unit,cost_eur,currency,metadata,occurred_at").order("occurred_at", { ascending: false }).limit(1000);
      if (eventsResult.error) throw eventsResult.error;
      cache.costEvents = eventsResult.data || [];
      await loadSystemConfig().catch(() => { cache.systemConfig = null; renderSystemConfig(); });
    } else {
      cache.systemConfig = null;
      renderSystemConfig();
    }
    const tokens = cache.runs.reduce((sum, run) => sum + Number(run.input_tokens || 0) + Number(run.output_tokens || 0), 0);
    const verifiedCostRuns = cache.runs.map(run => ({ run, cost: verifiedRunCost(run) })).filter(item => item.cost != null);
    const aiCost = verifiedCostRuns.reduce((sum, item) => sum + item.cost, 0);
    const pricedCustomers = new Set(verifiedCostRuns.map(item => String(item.run?.user_id || "").trim()).filter(Boolean));
    const averageAiCostPerAnalysis = verifiedCostRuns.length ? aiCost / verifiedCostRuns.length : 0;
    const averageAiCostPerCustomer = pricedCustomers.size ? aiCost / pricedCustomers.size : 0;
    const humanSeconds = cache.checks.reduce((sum, check) => sum + Number(check.human_seconds || 0), 0);
    const humanCost = humanCostEur(humanSeconds);
    cache.costSummary = {
      runs: cache.runs.length, tokens, aiCost, pricedRuns: verifiedCostRuns.length,
      pricedCustomers: pricedCustomers.size, averageAiCostPerAnalysis, averageAiCostPerCustomer,
      humanSeconds, humanCost,
    };
    text(byId("costRuns"), cache.runs.length);
    text(byId("costTokens"), formatNumber(tokens));
    text(byId("costAi"), verifiedCostRuns.length
      ? formatMoney(aiCost)
      : cache.runs.length ? "Storico non verificato" : formatMoney(0));
    text(byId("costAiCoverage"), cache.runs.length
      ? `${formatNumber(verifiedCostRuns.length)} / ${formatNumber(cache.runs.length)} analisi con costo verificato`
      : "Nessuna analisi registrata");
    text(byId("costAverageAnalysis"), verifiedCostRuns.length ? formatMoney(averageAiCostPerAnalysis) : formatMoney(0));
    text(byId("costAverageAnalysisMeta"), verifiedCostRuns.length
      ? `Su ${formatNumber(verifiedCostRuns.length)} analisi contabilizzate`
      : "Nessuna analisi contabilizzata");
    text(byId("costAverageCustomer"), pricedCustomers.size ? formatMoney(averageAiCostPerCustomer) : formatMoney(0));
    text(byId("costAverageCustomerMeta"), pricedCustomers.size
      ? `Su ${formatNumber(pricedCustomers.size)} clienti con costi IA`
      : "Nessun cliente contabilizzato");
    const humanDuration = humanSeconds >= 3600 ? `${formatNumber(humanSeconds / 3600, 1)} h` : `${Math.round(humanSeconds / 60)} min`;
    text(byId("costHuman"), `${humanDuration} · ${formatMoney(humanCost)}`);
    const humanMetric = byId("costHuman")?.closest(".metric");
    if (humanMetric) {
      text(humanMetric.querySelector("span"), "Tempo / costo operatore");
      text(humanMetric.querySelector("small"), `Tariffa standard: ${HUMAN_COST_EUR_PER_HOUR} €/h`);
    }
    renderCostRuns();
    renderCostEvents();
    if (!silent) setMessage("success", "Costi e tempi aggiornati.");
  }

  function renderOverview() {
    const leadSummary = cache.leadSummary || {};
    buildOperationalCases();
    const activeCases = cache.cases.filter(item => !item.closed);
    text(byId("overviewLeads"), isAdmin() ? leadSummary.recentRows || 0 : "Riservato");
    text(byId("overviewLeadsMeta"), isAdmin() ? `${leadSummary.verifiedRows || 0} verificati OTP` : "Solo amministratori");
    text(byId("overviewCases"), activeCases.length);
    text(byId("overviewCustomers"), cache.customers.length);
    text(byId("overviewAiCost"), cache.costSummary.pricedRuns
      ? formatMoney(cache.costSummary.aiCost)
      : cache.costSummary.runs ? "Storico non verificato" : formatMoney(0));
    text(byId("navCaseCount"), activeCases.length);

    const target = byId("overviewTasks");
    clear(target);
    const grouped = [
      ["support_request", "richieste assistenza", "cases"],
      ["account_deletion", "cancellazioni account", "customers"],
      ["payment", "pagamenti da verificare", "customers"],
      ["bill_check", "verifiche bollette aperte", "checks"],
      ["ai_failure", "analisi IA fallite", "costs"],
    ];
    const list = node("div", { className: "rank-list" });
    grouped.forEach(([type, label, tab]) => {
      const count = activeCases.filter(item => item.type === type).length;
      const button = node("button", { className: "rank-row", type: "button" }, [node("strong", { text: label }), node("span", { text: count })]);
      button.addEventListener("click", () => count ? setTab("cases") : setTab(tab));
      list.append(button);
    });
    if (isAdmin()) {
      const leadButton = node("button", { className: "rank-row", type: "button" }, [node("strong", { text: "lead con offerta scelta" }), node("span", { text: leadSummary.withSelectedOffer || 0 })]);
      leadButton.addEventListener("click", () => setTab("leads"));
      list.append(leadButton);
      const callbackTask = node("button", { className: "rank-row", type: "button" }, [node("strong", { text: "ricontatti da contattare" }), node("span", { text: cache.callbacks.filter(item => (item.callback?.workflow?.status || "new") === "new").length })]);
      callbackTask.addEventListener("click", () => setTab("callbacks")); list.append(callbackTask);
    }
    target.append(list);
    renderOverviewAnalytics();
  }

  async function loadOverview({ silent = false, includeAnalytics = true } = {}) {
    if (!silent) setMessage("info", "Aggiornamento riepilogo…");
    const tasks = [loadChecks({ silent: true }), loadCustomers({ silent: true }), loadCosts({ silent: true }), loadSupportRequests({ silent: true })];
    const taskNames = ["bollette e verifiche", "clienti e utenze", "costi e tempi", "richieste di supporto"];
    // The historical funnel is only needed by the overview, not other tabs.
    if (includeAnalytics) { tasks.push(loadAnalyticsSummary()); taskNames.push("funnel e traffico"); }
    if (isAdmin()) {
      tasks.push(loadProtection({ silent: true }));
      taskNames.push("Protezione OL");
      tasks.push(loadLeads({ silent: true }));
      taskNames.push("lead e attivazioni");
      tasks.push(loadCallbacks({ silent: true }));
      taskNames.push("ricontatti");
    }
    if (isOwner()) tasks.push(loadCollaborators({ silent: true }));
    if (isOwner()) taskNames.push("collaboratori");
    const results = await Promise.allSettled(tasks);
    const failures = results
      .map((result, index) => ({ ...result, name: taskNames[index] || `modulo ${index + 1}` }))
      .filter(result => result.status === "rejected");
    failures.forEach(failure => console.warn(`[staff-overview] ${failure.name}`, failure.reason));
    renderOverview();
    if (failures.length) {
      setMessage("info", `Riepilogo parziale: non disponibili ${failures.map(item => item.name).join(", ")}. Gli altri dati restano operativi.`);
    } else if (!silent) {
      setMessage("success", "Riepilogo aggiornato.");
    }
    return { failures: failures.map(item => item.name) };
  }

  async function refreshTab(tab, { silent = false } = {}) {
    if (!currentStaff || busy) return;
    if (tab === "overview") return loadOverview({ silent });
    if (tab === "cases") return loadCases({ silent });
    if (tab === "protection") return loadProtection({ silent });
    if (tab === "leads") return loadLeads({ silent });
    if (tab === "callbacks") return loadCallbacks({ silent });
    if (tab === "checks") return loadChecks({ silent });
    if (tab === "customers") return loadCustomers({ silent });
    if (tab === "analytics") return loadAnalytics({ silent });
    if (tab === "usage") return loadUsage({ silent });
    if (tab === "collaborators") {
      if (silent && collaboratorsLoaded) return;
      return loadCollaborators({ silent });
    }
    if (tab === "costs") return loadCosts({ silent });
    if (tab === "pdf") {
      ensureFrame("pdfFrame");
      if (!silent) byId("pdfFrame")?.contentWindow?.location.reload();
    }
  }

  function staffContextDescriptor(session, staff) {
    const userId = String(session?.user?.id || "");
    const email = String(session?.user?.email || "").trim().toLowerCase();
    const role = String(staff?.role || "").trim().toLowerCase();
    const active = staff?.active === true ? "1" : "0";
    return `${userId}|${email}|${role}|${active}`;
  }

  function dispatchStaffContextChanged(session, staff) {
    window.dispatchEvent(new CustomEvent("offertalogica:staff-context-changed", {
      detail: {
        userId: String(session?.user?.id || ""),
        email: String(session?.user?.email || ""),
        role: String(staff?.role || ""),
        active: staff?.active === true,
      },
    }));
  }

  async function requireStaffMfa() {
    if (mfaRedirectInProgress) return false;

    const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    if (data?.currentLevel === "aal2") return true;

    // La membership Staff è valida, ma la sessione non ha ancora completato
    // il secondo fattore. Non mostriamo il Control Center: instradiamo al
    // flusso TOTP che condivide la stessa sessione Supabase.
    mfaRedirectInProgress = true;
    currentStaff = null;
    staffContextKey = "";
    collaboratorsLoaded = false;
    auditLoaded = false;
    cache.audit = [];
    setView("auth");
    setAuthMessage("info", "Verifica di sicurezza richiesta…");
    window.location.replace("/staff-mfa.html");
    return false;
  }

  async function verifyStaff(session, { refreshOverview = true } = {}) {
    currentSession = session;

    if (!session?.user) {
      const hadContext = Boolean(currentStaff || staffContextKey);
      currentStaff = null;
      staffContextKey = "";
      collaboratorsLoaded = false;
      auditLoaded = false;
      cache.audit = [];
      cache.callbacks = []; callbackOffset = 0; callbackHasMore = false; clear(byId("callbackRows"));
      setView("auth");
      setAuthMessage("", "");
      if (hadContext) dispatchStaffContextChanged(null, null);
      return;
    }

    if (staffVerificationRequest) return staffVerificationRequest;

    staffVerificationRequest = (async () => {
      const result = await client.from("premium_staff_members")
        .select("user_id,role,active")
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (result.error || !result.data?.active || !ALLOWED_ROLES.has(result.data.role)) {
        const deniedKey = `denied|${session.user.id}`;
        const changed = staffContextKey !== deniedKey || currentStaff !== null;
        currentStaff = null;
        staffContextKey = deniedKey;
        setView("denied");
        if (changed) dispatchStaffContextChanged(session, null);
        return;
      }

      if (!(await requireStaffMfa())) return;

      const nextStaff = result.data;
      const nextKey = staffContextDescriptor(session, nextStaff);
      const contextChanged = staffContextKey !== nextKey;
      const appAlreadyVisible = byId("staffApp")?.hidden === false;

      if (contextChanged) {
        collaboratorsLoaded = false;
        auditLoaded = false;
        cache.audit = [];
        cache.callbacks = []; callbackOffset = 0; callbackHasMore = false; clear(byId("callbackRows"));
      }
      currentStaff = nextStaff;
      currentSession = session;

      // TOKEN_REFRESHED / SIGNED_IN ripetuti e sessioni identiche non devono
      // riscrivere il DOM, cambiare tab o ricaricare i dati del Control Center.
      if (!contextChanged && appAlreadyVisible) return;

      staffContextKey = nextKey;
      text(byId("staffIdentity"), `${roleLabel(currentStaff.role)} · ${session.user.email || "account staff"}`);

      const ownerOnlyVisible = isOwner();
      setHidden(byId("staffProtectionTab"), !isAdmin());
      setHidden(byId("staffCallbackTab"), !isAdmin());
      setHidden(byId("staffManagementGroup"), !ownerOnlyVisible);
      setHidden(byId("staffCollaboratorsTab"), !ownerOnlyVisible);
      [
        "leadCsv", "leadDeleteVisible", "leadReset", "customerDeleteVisible"
      ].forEach(id => setHidden(byId(id), !isAdmin()));

      setView("app");
      const requestedTab = VALID_TABS.has(location.hash.slice(1)) ? location.hash.slice(1) : "overview";
      const nextTab = (requestedTab === "collaborators" && !isOwner()) || (["protection", "callbacks"].includes(requestedTab) && !isAdmin()) ? "overview" : requestedTab;
      if (activeTab !== nextTab || contextChanged || !appAlreadyVisible) {
        activeTab = nextTab;
        setTab(activeTab, { updateHash: false, refresh: false });
      }

      if (refreshOverview && (contextChanged || !appAlreadyVisible)) {
        try {
          await loadOverview({ silent: true, includeAnalytics: activeTab === "overview" });
          renderOverview();
          if (activeTab !== "overview") {
            const refreshed = await refreshTab(activeTab, { silent: true });
            if (refreshed !== false) setMessage("", "");
          }
        } catch (error) {
          setMessage("error", friendlyError(error));
        }
      }

      if (contextChanged) dispatchStaffContextChanged(session, currentStaff);
    })().finally(() => {
      staffVerificationRequest = null;
    });

    return staffVerificationRequest;
  }

  function handleAuthStateChange(event, session) {
    currentSession = session;

    // Supabase può emettere SIGNED_IN/TOKEN_REFRESHED anche con lo stesso utente.
    // Verifichiamo comunque la membership, ma l'operazione è idempotente e
    // non ridisegna nulla se identità/ruolo/stato sono invariati.
    const refreshOverview = !["TOKEN_REFRESHED", "INITIAL_SESSION"].includes(String(event || ""));
    window.setTimeout(() => verifyStaff(session, { refreshOverview }).catch(error => {
      setView("auth");
      setAuthMessage("error", friendlyError(error));
    }), 0);
  }

  async function handleLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(form.elements.email?.value || "").trim().toLowerCase();
    const password = String(form.elements.password?.value || "");
    if (!email || !password) {
      setAuthMessage("error", "Inserisci email e password.");
      return;
    }
    setBusy(true);
    setAuthMessage("info", "Accesso in corso…");
    const { error } = await client.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setAuthMessage("error", friendlyError(error));
      return;
    }
    form.reset();
    setAuthMessage("", "");
  }

  async function logout() {
    if (!client || busy) return;
    setBusy(true);
    byId("checksFrame").removeAttribute("src");
    byId("pdfFrame").removeAttribute("src");
    await client.auth.signOut();
    setBusy(false);
  }

  function bindEvents() {
    byId("staffLoginForm").addEventListener("submit", handleLogin);
    byId("staffLogout").addEventListener("click", logout);
    byId("staffDeniedLogout").addEventListener("click", logout);
    byId("staffRefresh").addEventListener("click", () => refreshTab(activeTab).catch(error => setMessage("error", friendlyError(error))));
    document.querySelectorAll("[data-staff-preview-target]").forEach(button => button.addEventListener("click", () => void openStaffSitePreview(button)));
    document.querySelectorAll("[data-staff-tab]").forEach(button => button.addEventListener("click", () => setTab(button.dataset.staffTab)));
    byId("caseRefresh").addEventListener("click", () => loadCases().catch(error => setMessage("error", friendlyError(error))));
    byId("caseSearch").addEventListener("input", renderCases);
    byId("caseType").addEventListener("change", renderCases);
    byId("casePriority").addEventListener("change", renderCases);
    byId("caseApplyFilters").addEventListener("click", renderCases);
    byId("protectionRefresh")?.addEventListener("click", () => loadProtection().catch(error => setMessage("error", friendlyError(error))));
    byId("protectionApply")?.addEventListener("click", () => loadProtection().catch(error => setMessage("error", friendlyError(error))));
    byId("protectionSearch")?.addEventListener("input", renderProtection);
    byId("protectionSearch")?.addEventListener("keydown", event => { if (event.key === "Enter") loadProtection().catch(error => setMessage("error", friendlyError(error))); });
    byId("protectionLimit")?.addEventListener("change", () => loadProtection().catch(error => setMessage("error", friendlyError(error))));
    byId("protectionTimelineClose")?.addEventListener("click", () => { if (byId("protectionTimelinePanel")) byId("protectionTimelinePanel").hidden = true; });
    byId("supplierRegistryRefresh")?.addEventListener("click", () => loadProtectionSuppliers().catch(error => setMessage("error", friendlyError(error))));
    byId("supplierRegistryNew")?.addEventListener("click", () => openSupplierRegistryEditor());
    byId("supplierRegistryJump")?.addEventListener("input", event => jumpSupplierRegistry(event.currentTarget.value));
    byId("supplierRegistryJump")?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        if (jumpSupplierRegistry(event.currentTarget.value, { open: true })) event.preventDefault();
      } else if (event.key === "Escape") {
        event.currentTarget.value = "";
        event.preventDefault();
      }
    });
    byId("supplierRegistrySearch")?.addEventListener("input", () => { supplierRegistryActiveIndex = 0; supplierRegistryVisibleCount = SUPPLIER_REGISTRY_PAGE_SIZE; renderSupplierRegistry(); });
    byId("supplierRegistryMore")?.addEventListener("click", () => { supplierRegistryVisibleCount += SUPPLIER_REGISTRY_PAGE_SIZE; renderSupplierRegistryDirectory(); });
    byId("supplierRegistrySearch")?.addEventListener("keydown", event => { if (event.key === "Enter" && chooseSupplierRegistryActive()) event.preventDefault(); });
    byId("supplierRegistryResults")?.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") { event.preventDefault(); moveSupplierRegistryActive(1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); moveSupplierRegistryActive(-1); }
      else if (event.key === "Enter" || event.key === " ") { if (chooseSupplierRegistryActive()) event.preventDefault(); }
      else if (event.key === "Home") { supplierRegistryActiveIndex = 0; renderSupplierRegistryDirectory(); byId("supplierRegistryOption-0")?.scrollIntoView({ block: "nearest" }); event.preventDefault(); }
      else if (event.key === "End") { const items = supplierRegistryItems(); supplierRegistryActiveIndex = Math.max(0, items.length - 1); supplierRegistryVisibleCount = Math.max(supplierRegistryVisibleCount, items.length); renderSupplierRegistryDirectory(); byId(`supplierRegistryOption-${supplierRegistryActiveIndex}`)?.scrollIntoView({ block: "nearest" }); event.preventDefault(); }
    });
    byId("supplierRegistryEditorClose")?.addEventListener("click", closeSupplierRegistryEditor);
    byId("supplierRegistryCancel")?.addEventListener("click", closeSupplierRegistryEditor);
    byId("supplierRegistryForm")?.addEventListener("submit", event => saveSupplierRegistry(event).catch(error => setMessage("error", friendlyError(error))));
    byId("supplierPartnerEditorClose")?.addEventListener("click", closeSupplierPartnerEditor);
    byId("supplierPartnerCancel")?.addEventListener("click", closeSupplierPartnerEditor);
    byId("supplierPartnerForm")?.addEventListener("submit", event => saveSupplierPartner(event).catch(error => setMessage("error", friendlyError(error))));
    byId("supplierNumberRefresh")?.addEventListener("click", () => loadSupplierNumbers().catch(error => setMessage("error", friendlyError(error))));
    byId("supplierNumberSupplierResults")?.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") { event.preventDefault(); moveSupplierPickerActive(1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); moveSupplierPickerActive(-1); }
      else if (event.key === "Enter" || event.key === " ") { if (chooseSupplierPickerActive()) event.preventDefault(); }
      else if (event.key === "Home") { supplierPickerActiveIndex = 0; renderSupplierDirectory(); byId("supplierNumberSupplierOption-0")?.scrollIntoView({ block: "nearest" }); event.preventDefault(); }
      else if (event.key === "End") { const items = supplierDirectoryItems(); supplierPickerActiveIndex = Math.max(0, items.length - 1); renderSupplierDirectory(); byId(`supplierNumberSupplierOption-${supplierPickerActiveIndex}`)?.scrollIntoView({ block: "nearest" }); event.preventDefault(); }
    });
    byId("supplierNumberNew")?.addEventListener("click", () => openSupplierNumberEditor());
    byId("supplierNumberEditorClose")?.addEventListener("click", closeSupplierNumberEditor);
    byId("supplierNumberCancel")?.addEventListener("click", closeSupplierNumberEditor);
    byId("supplierNumberForm")?.addEventListener("submit", event => saveSupplierNumber(event).catch(error => setMessage("error", friendlyError(error))));
    byId("callbackPrev").addEventListener("click", () => { if (callbackOffset >= 200) { callbackOffset -= 200; loadCallbacks().catch(error => setMessage("error", friendlyError(error))); } });
    byId("callbackNext").addEventListener("click", () => { if (callbackHasMore) { callbackOffset += 200; loadCallbacks().catch(error => setMessage("error", friendlyError(error))); } });
    byId("callbackRefresh").addEventListener("click", () => loadCallbacks().catch(error => setMessage("error", friendlyError(error))));
    byId("callbackSearch").addEventListener("input", renderCallbacks);
    byId("callbackStatus").addEventListener("change", renderCallbacks);
    byId("callbackRelationship").addEventListener("change", renderCallbacks);
    byId("leadRefresh").addEventListener("click", () => loadLeads().catch(error => setMessage("error", friendlyError(error))));
    byId("leadSearch").addEventListener("input", renderLeads);
    byId("leadLimit").addEventListener("change", () => loadLeads().catch(error => setMessage("error", friendlyError(error))));
    byId("leadCsv").addEventListener("click", downloadLeadCsv);
    byId("leadDeleteVisible").addEventListener("click", deleteVisibleLeads);
    byId("leadReset").addEventListener("click", resetLeads);
    byId("customerDeleteVisible").addEventListener("click", deleteVisibleCustomers);
    byId("customerRefresh").addEventListener("click", () => loadCustomers().catch(error => setMessage("error", friendlyError(error))));
    byId("customerSearch").addEventListener("input", renderCustomers);
    byId("customerStatus").addEventListener("change", renderCustomers);
    byId("customerLimit").addEventListener("change", () => loadCustomers().catch(error => setMessage("error", friendlyError(error))));
    byId("staffComplimentaryCancel").addEventListener("click", closeComplimentary);
    byId("staffComplimentaryApply").addEventListener("click", applyComplimentary);
    byId("staffComplimentaryRevoke").addEventListener("click", revokeComplimentary);
    byId("staffComplimentaryLayer").addEventListener("click", event => { if (event.target === byId("staffComplimentaryLayer")) closeComplimentary(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !byId("staffComplimentaryLayer")?.hidden) closeComplimentary(); });
    byId("analyticsRefresh")?.addEventListener("click", () => loadAnalytics().catch(error => setMessage("error", friendlyError(error))));
    byId("usageRefresh")?.addEventListener("click", () => loadUsage().catch(error => setMessage("error", friendlyError(error))));
    document.querySelectorAll("[data-usage-view]").forEach((button) => button.addEventListener("click", () => {
      usageUi.view = ["watch", "all", "excluded"].includes(String(button.dataset.usageView || ""))
        ? String(button.dataset.usageView)
        : "watch";
      usageUi.page = 1;
      renderUsage();
    }));
    byId("usagePeriod")?.addEventListener("change", () => {
      const value = Number(byId("usagePeriod")?.value || 7);
      usageUi.periodDays = [1, 7, 30].includes(value) ? value : 7;
      usageUi.page = 1;
      loadUsage({ silent: true }).catch(error => setMessage("error", friendlyError(error)));
    });
    byId("usageTool")?.addEventListener("change", () => {
      const value = String(byId("usageTool")?.value || "all");
      usageUi.tool = ["all", "domestic", "business"].includes(value) ? value : "all";
      usageUi.page = 1;
      loadUsage({ silent: true }).catch(error => setMessage("error", friendlyError(error)));
    });
    byId("usageSort")?.addEventListener("change", () => {
      const value = String(byId("usageSort")?.value || "density");
      usageUi.sort = ["density", "recent", "profiles", "days"].includes(value) ? value : "density";
      usageUi.page = 1;
      renderUsage();
    });
    byId("usageExcludeCurrentIp")?.addEventListener("click", () => excludeCurrentUsageIp().catch(error => setMessage("error", friendlyError(error))));
    byId("usageExcludeIp")?.addEventListener("click", () => excludeUsageIp().catch(error => setMessage("error", friendlyError(error))));
    document.querySelectorAll("[data-analytics-refresh]").forEach(button => button.addEventListener("click", () => loadAnalytics().catch(error => setMessage("error", friendlyError(error)))));
    document.querySelectorAll("[data-analytics-export]").forEach(button => button.addEventListener("click", () => { void exportAnalyticsCsv(String(button.dataset.analyticsExport || "events")); }));
    byId("analyticsExportAll")?.addEventListener("click", () => { void exportAnalyticsCsv("events"); });
    byId("analyticsExportSessions")?.addEventListener("click", () => { void exportAnalyticsCsv("sessions"); });
    byId("analyticsMonth")?.addEventListener("focus", () => { byId("analyticsMonth").max=analyticsCurrentMonthKey(); });
    byId("analyticsMonth")?.addEventListener("change", () => {
      const selected = storeAnalyticsMonth(byId("analyticsMonth")?.value);
      if (byId("analyticsMonth")) byId("analyticsMonth").value = selected;
      closeAnalyticsSession();
      Object.keys(analyticsPages).forEach(key => { analyticsPages[key] = 1; });
      loadAnalytics({ silent: true }).catch(error => setMessage("error", friendlyError(error)));
    });
    byId("landingPathRange")?.addEventListener("change", () => loadAnalytics({ silent: true }).catch(error => setMessage("error", friendlyError(error))));
    byId("analyticsDiagnostics")?.addEventListener("toggle", () => {if(byId("analyticsDiagnostics")?.open && !cache.diagnosticsLoaded)requestFunnelPage();});
    byId("analyticsPdfDetails")?.addEventListener("toggle", () => {if(byId("analyticsDiagnostics")?.open && byId("analyticsPdfDetails")?.open && !cache.pdfPage)requestFunnelPage();});
    byId("analyticsArchiveDetails")?.addEventListener("toggle", () => {if(byId("analyticsArchiveDetails")?.open){if(cache.archiveLoaded&&!cache.funnelLoading)renderAnalytics();else loadAnalyticsArchive();}});
    byId("switchoRange")?.addEventListener("change", () => { analyticsPages.switcho = 1; renderSwitchoAnalytics(); });
    byId("switchoSourceFilter")?.addEventListener("change", () => { analyticsPages.switcho = 1; renderSwitchoAnalytics(); });
    byId("analyticsEventFilter")?.addEventListener("change", () => { analyticsPages.events = 1; renderAnalytics(); });
    byId("analyticsEventModeAny")?.addEventListener("click", () => { analyticsEventFilterMode = "any"; updateAnalyticsEventFilterUi(); analyticsPages.events = 1; renderAnalytics(); });
    byId("analyticsEventModeAll")?.addEventListener("click", () => { analyticsEventFilterMode = "all"; updateAnalyticsEventFilterUi(); analyticsPages.events = 1; renderAnalytics(); });
    byId("analyticsOriginFilter")?.addEventListener("change", () => { analyticsPages.events = 1; renderAnalytics(); });
    byId("analyticsSourceFilter")?.addEventListener("change", () => {
      closeAnalyticsSession();
      analyticsPages.events = 1;
      analyticsPages.journeys = 1;
      requestFunnelPage();
    });
    byId("analyticsSessionCsv")?.addEventListener("click", () => {
      if (!analyticsSessionRows.length) return;
      const sessionId = String(analyticsSessionRows[0]?.sessionId || "sessione").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 80);
      void downloadAnalyticsMappedCsv(analyticsSessionRows, `offertalogica-sessione-${sessionId}-${new Date().toISOString().slice(0, 10)}.csv`, "analytics_session");
    });
    byId("analyticsSessionClose")?.addEventListener("click", closeAnalyticsSession);
    byId("analyticsFilterReset")?.addEventListener("click", () => {
      if (byId("analyticsEventFilter")) byId("analyticsEventFilter").value = "";
      selectedAnalyticsEventFilters.clear();
      analyticsEventFilterMode = "any";
      byId("analyticsEventFilterPanel")?.removeAttribute("open");
      byId("analyticsEventFilterOptions")?.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
      updateAnalyticsEventFilterUi();
      if (byId("analyticsOriginFilter")) byId("analyticsOriginFilter").value = "";
      if (byId("analyticsSourceFilter")) byId("analyticsSourceFilter").value = "";
      closeAnalyticsSession();
      analyticsPages.events = 1;
      analyticsPages.journeys = 1;
      requestFunnelPage();
    });
    byId("collaboratorRefresh").addEventListener("click", () => loadCollaborators().catch(error => setMessage("error", friendlyError(error))));
    byId("collaboratorShowRemoved").addEventListener("click", () => {
      includeRemovedCollaborators = !includeRemovedCollaborators;
      loadCollaborators().catch(error => setMessage("error", friendlyError(error)));
    });
    byId("collaboratorAddForm").addEventListener("submit", addCollaborator);
    byId("collaboratorInvite").addEventListener("click", inviteCollaborator);
    byId("collaboratorAuditRefresh")?.addEventListener("click", () => loadOwnerAudit().catch(error => setAuditStatus(`Audit non disponibile: ${friendlyError(error)}`)));
    byId("collaboratorAuditCategory")?.addEventListener("change", renderAudit);
    byId("collaboratorAuditExport")?.addEventListener("click", () => { void exportAuditCsv(); });
    byId("costRefresh").addEventListener("click", () => loadCosts().catch(error => setMessage("error", friendlyError(error))));
    window.addEventListener("hashchange", () => setTab(location.hash.slice(1), { updateHash: false }));
  }

  async function init() {
    if (!window.supabase?.createClient) {
      setView("auth");
      setAuthMessage("error", "Il collegamento a Supabase non è disponibile.");
      return;
    }
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { storageKey: STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    if (byId("analyticsMonth")) {
      byId("analyticsMonth").max = analyticsCurrentMonthKey();
      byId("analyticsMonth").value = analyticsStoredMonth();
    }
    bindEvents();
    const { data, error } = await client.auth.getSession();
    if (error) {
      setView("auth");
      setAuthMessage("error", friendlyError(error));
      return;
    }
    await verifyStaff(data.session);
    authSubscription = client.auth.onAuthStateChange(handleAuthStateChange);
    window.addEventListener("pagehide", () => authSubscription?.data?.subscription?.unsubscribe?.(), { once: true });
  }

  document.addEventListener("DOMContentLoaded", () => init().catch(error => {
    setView("auth");
    setAuthMessage("error", friendlyError(error));
  }));
})();