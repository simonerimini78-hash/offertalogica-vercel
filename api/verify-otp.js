import { callbackRecipient } from "../lib/callbackDelivery.js";
import { createLeadSessionToken, json, method, readJson, requireAllowedBrowserOrigin, setLeadSessionCookie } from "../lib/http.js";
import { persistLeadSnapshot, reserveCallbackReference } from "../lib/customerDb.js";
import { notifyLeadVerified } from "../lib/notify.js";
import {
  maskPhone,
  protectionActivate,
  protectionRecordContactRequest,
  protectionRecordVerifiedPhone,
  protectionIsActive,
  protectionUserFromRequest,
} from "../lib/protectionAuth.js";
import { checkTwilioVerify, otpHashMatches } from "../lib/otp.js";
import { enforceRateLimit, rateLimitConfig } from "../lib/rateLimit.js";
import { del, getJson, setJson, takeRateLimit } from "../lib/store.js";

async function recordOlContactRequestIfActive(req, res, payload) {
  try {
    const auth = await protectionUserFromRequest(req, res);
    if (!auth?.user?.id) return false;
    if (!(await protectionIsActive(auth.user.id))) return false;
    await protectionRecordContactRequest({ userId: auth.user.id, ...payload });
    return true;
  } catch (error) {
    console.warn("protection_contact_request_record_failed", {
      source: String(payload?.source || "").slice(0, 80),
      message: String(error?.message || "record_failed").slice(0, 240),
    });
    return false;
  }
}

function protectionContactRequestFromVerifiedLead(lead, leadId) {
  const requestType = String(lead?.calculation?.requestType || "").trim().toLowerCase();
  const customerType = String(lead?.calculation?.customerType || "").trim().toLowerCase();
  const assistanceReason = String(lead?.calculation?.assistanceReason || "").trim();

  if (requestType === "photovoltaic_consulting") {
    return {
      requestType: "photovoltaic",
      serviceKey: "fotovoltaico",
      serviceName: "Fotovoltaico",
      source: "photovoltaic_consulting",
      sourceReference: leadId,
      contactActor: "offertalogica",
    };
  }

  if (requestType !== "assistance_callback") return null;

  if (assistanceReason === "business_general_consulting") {
    return {
      requestType: "consultant",
      serviceKey: "business_energy_consulting",
      serviceName: "Consulenza energia business",
      source: "business_consulting",
      sourceReference: leadId,
      contactActor: "offertalogica",
    };
  }

  if (/^Business\s*\|/i.test(assistanceReason)) {
    const parts = assistanceReason.split("|").map((value) => value.trim()).filter(Boolean);
    const provider = parts[1] || "fornitore";
    const offerName = parts[2] || "offerta selezionata";
    return {
      requestType: "consultant",
      serviceKey: "business_offer_consulting",
      serviceName: `Consulenza business · ${provider} · ${offerName}`.slice(0, 180),
      source: "business_offer_consulting",
      sourceReference: leadId,
      contactActor: "offertalogica",
    };
  }

  if (/^Offerta:/i.test(assistanceReason)) {
    const readable = assistanceReason.replace(/^Offerta:\s*/i, "").trim();
    return {
      requestType: "assistance",
      serviceKey: "offer_support",
      serviceName: `Assistenza Offerta Logica · ${readable || "offerta selezionata"}`.slice(0, 180),
      source: "offer_support",
      sourceReference: leadId,
      contactActor: "offertalogica",
    };
  }

  return {
    requestType: customerType === "business" ? "consultant" : "assistance",
    serviceKey: customerType === "business" ? "business_energy_consulting" : "offertalogica_assistance",
    serviceName: customerType === "business" ? "Consulenza energia business" : "Assistenza Offerta Logica",
    source: customerType === "business" ? "business_consulting" : "assistance_callback",
    sourceReference: leadId,
    contactActor: "offertalogica",
  };
}

async function handleProtectionVerifyOtp(req, res, body) {
  if (!(await enforceRateLimit(req, res, {
    label: "verify-protection-otp",
    ...rateLimitConfig("PROTECTION_VERIFY_OTP", 30, 3600),
  }))) return;

  const auth = await protectionUserFromRequest(req, res);
  if (!auth) return json(res, 401, { ok: false, error: "Accedi per verificare il numero" });
  if (body.accepted !== true) {
    return json(res, 400, { ok: false, error: "Conferma l'attivazione di Protezione OL" });
  }

  const normalizedCode = String(body.code || "").trim();
  if (!/^\d{4,10}$/.test(normalizedCode)) {
    return json(res, 400, { ok: false, error: "Codice non corretto" });
  }

  const otpKey = `protection:otp:${auth.user.id}`;
  const otp = await getJson(otpKey);
  if (!otp || otp.userId !== auth.user.id) return json(res, 404, { ok: false, error: "Codice scaduto" });
  if (otp.expiresAt < Date.now()) return json(res, 400, { ok: false, error: "Codice scaduto" });
  if (otp.attempts >= 5) return json(res, 429, { ok: false, error: "Troppi tentativi" });

  let valid = Boolean(otp.phoneRecordedAt);
  if (!valid && otp.provider === "twilio-verify") {
    const twilioResult = await checkTwilioVerify(otp.phone, normalizedCode);
    valid = twilioResult.approved;
  } else if (!valid) {
    valid = otpHashMatches(otp.phone, normalizedCode, otp.hash);
  }

  if (!valid) {
    await setJson(otpKey, { ...otp, attempts: Number(otp.attempts || 0) + 1 }, 300);
    return json(res, 400, { ok: false, error: "Codice non corretto" });
  }

  let currentOtp = otp;
  if (!otp.phoneRecordedAt) {
    await protectionRecordVerifiedPhone({ userId: auth.user.id, phone: otp.phone, method: "otp" });
    currentOtp = { ...otp, phoneRecordedAt: new Date().toISOString() };
    await setJson(otpKey, currentOtp, 300);
  }

  await protectionActivate(auth.accessToken);
  await del(otpKey);
  return json(res, 200, {
    ok: true,
    status: "active",
    protectionActive: true,
    phoneVerified: true,
    phoneMasked: maskPhone(currentOtp.phone),
  });
}

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!requireAllowedBrowserOrigin(req, res)) return;

  try {
    const body = await readJson(req);
    if (String(body?.mode || "").trim().toLowerCase() === "protection") {
      return await handleProtectionVerifyOtp(req, res, body);
    }

    if (!(await enforceRateLimit(req, res, { label: "verify-otp", ...rateLimitConfig("VERIFY_OTP", 60) }))) return;
    const { leadId, code } = body;
    const normalizedLeadId = String(leadId || "").trim().slice(0, 100);
    const normalizedCode = String(code || "").trim();
    if (!normalizedLeadId || !/^[A-Za-z0-9_-]+$/.test(normalizedLeadId) || !/^\d{4,10}$/.test(normalizedCode)) {
      return json(res, 400, { ok: false, error: "Codice non corretto" });
    }

    createLeadSessionToken(normalizedLeadId);

    const lead = await getJson(`lead:${normalizedLeadId}`);
    const otp = await getJson(`otp:${normalizedLeadId}`);
    if (!lead || !otp) return json(res, 404, { ok: false, error: "Codice scaduto o lead non trovato" });
    if (otp.expiresAt < Date.now()) return json(res, 400, { ok: false, error: "Codice scaduto" });
    if (otp.attempts >= 5) return json(res, 429, { ok: false, error: "Troppi tentativi" });

    // Se il numero era già stato verificato ma la consegna della lead era fallita,
    // non chiediamo al provider OTP di approvare nuovamente lo stesso codice.
    // Questo è importante soprattutto con Twilio Verify, dove una verifica già
    // approvata può non essere riutilizzabile in un secondo VerificationCheck.
    const verificationChannel = otp.channel === "email" || otp.provider === "resend-email" ? "email" : "sms";
    const otpIdentifier = verificationChannel === "email"
      ? String(lead.email || "").trim().toLowerCase()
      : String(lead.phone || "").trim();
    let valid = lead.status === "verified" && Boolean(lead.verifiedAt);
    if (valid && ["mandate_consulting", "assistance_callback"].includes(lead.calculation?.requestType)) valid = otpHashMatches(otpIdentifier, normalizedCode, otp.hash);
    if (!valid && otp.provider === "twilio-verify") {
      const twilioResult = await checkTwilioVerify(lead.phone, normalizedCode);
      valid = twilioResult.approved;
    } else if (!valid) {
      valid = otpHashMatches(otpIdentifier, normalizedCode, otp.hash);
    }
    if (!valid) {
      await setJson(`otp:${normalizedLeadId}`, { ...otp, attempts: otp.attempts + 1 }, 300);
      return json(res, 400, { ok: false, error: "Codice non corretto" });
    }

    const updatedLead = {
      ...lead,
      status: "verified",
      verifiedAt: lead.verifiedAt || new Date().toISOString(),
      verificationChannel,
    };
    const isMandate = updatedLead.calculation?.requestType === "mandate_consulting";
    const isCallback = isMandate || updatedLead.calculation?.requestType === "assistance_callback";
    if (isCallback) {
      if (verificationChannel !== "email") return json(res, 400, { ok: false, error: "Verifica email necessaria" });
      const deliveryGate = await takeRateLimit(`callback:delivery:${normalizedLeadId}`, 1, 60);
      if (!deliveryGate.allowed) return json(res, 429, { ok: false, error: "Richiesta in elaborazione. Riprova tra un minuto." });
      updatedLead.contactRecipient = lead.contactRecipient || { email: callbackRecipient(), role: "consultant" };
      updatedLead.notification = {
        ...lead.notification,
        contactDelivery: lead.notification?.contactDelivery || {
          user: { recipient: updatedLead.email, status: "pending" },
          consultant: { recipient: updatedLead.contactRecipient.email, status: "pending" },
        },
      };
      // Salva il riferimento prima della consegna; riutilizza lo stesso nei retry.
      try { await reserveCallbackReference(updatedLead); }
      catch (error) {
        console.warn("callback_reference_reservation_failed", String(error?.message || "").slice(0, 160));
        return json(res, 503, { ok: false, error: "Non siamo riusciti a registrare la richiesta. Riprova con lo stesso codice." });
      }
      await setJson(`lead:${normalizedLeadId}`, updatedLead, Number(process.env.LEAD_RETENTION_DAYS || 30) * 24 * 3600);
    }
    const notificationEvent = isCallback ? (isMandate ? "mandate_consulting_request" : "assistance_callback_request") : updatedLead.calculation?.requestType === "alternative_offer"
      ? "alternative_offer_request"
      : updatedLead.calculation?.requestType === "photovoltaic_consulting"
      ? "photovoltaic_consulting_request"
      : updatedLead.calculation?.customerType === "business"
        ? "business_consulting_request"
        : "";
    let notificationFailed = false;
    if (notificationEvent) {
      try {
        const notification = await notifyLeadVerified(updatedLead, notificationEvent);
        updatedLead.notification = {
          emailSent: Boolean(notification.emailSent),
          webhookSent: Boolean(notification.webhookSent),
          sentAt: notification.skipped ? null : new Date().toISOString(),
          event: notificationEvent,
          warnings: Array.isArray(notification.warnings) ? notification.warnings.slice(0, 5) : [],
          ...(isCallback ? { contactDelivery: notification.contactDelivery || updatedLead.notification?.contactDelivery } : {}),
        };
      } catch (notificationError) {
        notificationFailed = true;
        updatedLead.notification = {
          emailSent: false,
          webhookSent: false,
          ...(isCallback ? { contactDelivery: updatedLead.notification?.contactDelivery } : {}),
          error: notificationError.message || "Errore invio notifica lead",
          failedAt: new Date().toISOString(),
          event: notificationEvent,
        };
      }
    }
    await setJson(`lead:${normalizedLeadId}`, updatedLead, Number(process.env.LEAD_RETENTION_DAYS || 30) * 24 * 3600);
    const customerDb = await persistLeadSnapshot(updatedLead, "lead_verified");
    if (!customerDb.ok && !customerDb.skipped) {
      console.warn("customer_db_lead_verified_failed", customerDb.error);
    }

    if (isCallback && (!updatedLead.notification?.emailSent || notificationFailed || !customerDb.ok || customerDb.skipped)) {
      return json(res, 503, { ok: false, error: "Email verificata, ma la consegna della richiesta non è riuscita. Riprova con lo stesso codice." });
    }

    if (notificationEvent === "alternative_offer_request"
      && (customerDb.skipped || !customerDb.ok)
      && !updatedLead.notification?.emailSent && !updatedLead.notification?.webhookSent) {
      // Non confermiamo una richiesta manuale che non sia arrivata né al CRM
      // né a un recapito operativo. Il codice resta riutilizzabile per il retry.
      return json(res, 503, {
        ok: false,
        error: "Email verificata, ma non siamo riusciti a registrare la richiesta. Riprova tra poco.",
      });
    }

    if (notificationEvent === "photovoltaic_consulting_request" && notificationFailed) {
      return json(res, 503, {
        ok: false,
        error: "Recapito verificato, ma l'invio della richiesta non e' riuscito. Premi di nuovo Verifica tra poco.",
      });
    }

    const protectionContactRequest = protectionContactRequestFromVerifiedLead(updatedLead, normalizedLeadId);
    if (protectionContactRequest) {
      await recordOlContactRequestIfActive(req, res, protectionContactRequest);
    }

    await del(`otp:${normalizedLeadId}`);
    setLeadSessionCookie(res, normalizedLeadId);
    json(res, 200, { ok: true, status: "verified", channel: verificationChannel });
  } catch (error) {
    const message = String(error?.message || "verify_otp_error");
    console.error("verify_otp_failed", {
      message: message.slice(0, 240),
    });
    if (message === "lead_session_secret_not_configured") {
      return json(res, 503, { ok: false, error: "Servizio di verifica temporaneamente non disponibile. Riprova." });
    }
    return json(res, 400, { ok: false, error: "Impossibile verificare il codice. Riprova." });
  }
}
