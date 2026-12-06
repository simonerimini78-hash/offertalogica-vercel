import crypto from "node:crypto";

export const CALLBACK_REFERENCE_PATTERN = /^OL-(?:[A-HJ-NP-Z2-9]{5}|[A-F0-9]{16})$/;

function validAddress(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

export function callbackRecipient() {
  const email = String(process.env.MANDATE_CONSULTANT_EMAIL || "ac.conenergia@gmail.com").trim();
  if (!validAddress(email)) throw new Error("Destinatario ricontatto non valido");
  return email;
}

export function callbackOfficeRecipient() {
  const email = String(process.env.CALLBACK_OFFERTALOGICA_EMAIL || "offertalogica@gmail.com").trim();
  if (!validAddress(email)) throw new Error("Destinatario OffertaLogica non valido");
  return email;
}

// Routing limitato al catalogo telefonia: non modifica le richieste energia.
export function isTelecomCallback(lead) {
  return lead?.calculation?.requestType === "assistance_callback"
    && lead.calculation.dataOrigin === "telecom_consulting"
    && String(lead.calculation.requestedOffer?.id || "").startsWith("telecom-");
}

export async function sendCallbackEmails(lead, { only = null, previous = lead.notification?.contactDelivery || {} } = {}) {
  const consultant = lead.contactRecipient?.email || callbackRecipient();
  const office = callbackOfficeRecipient();
  const reference = lead.contactReference;
  if (!CALLBACK_REFERENCE_PATTERN.test(reference || "") || !validAddress(lead.email) || !validAddress(consultant)) {
    throw new Error("Riferimento ricontatto non valido");
  }
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const from = String(process.env.LEAD_NOTIFICATION_FROM || "").trim();
  const offer = lead.selectedOffer || lead.calculation?.requestedOffer || {};
  const requestType = String(lead.calculation?.requestType || "");
  const telecom = isTelecomCallback(lead);
  const reason = lead.calculation?.callbackContext?.reason || (telecom ? "Consulenza telefonia" : "Assistenza sul confronto luce e gas");
  const hasOffer = Boolean(offer.id && offer.name);
  const offerTitle = hasOffer ? `${offer.provider || "Fornitore"} – ${offer.name}` : telecom ? "la telefonia" : "il confronto luce e gas";
  const delivery = {
    user: { recipient: lead.email, status: "pending", ...previous.user },
    consultant: { recipient: consultant, status: "pending", ...previous.consultant },
    offertalogica: { recipient: office, status: "pending", ...previous.offertalogica },
  };
  const idempotencyPrefix = requestType === "mandate_consulting" ? "mandate_consulting_request" : "assistance_callback_request";
  const send = async (key, to, subject, body) => {
    if ((only && only !== key) || delivery[key].status === "accepted") return;
    const startedAt = new Date().toISOString();
    const attempt = { recipient: to, startedAt };
    try {
      if (!apiKey || !from) throw Object.assign(new Error("Configurazione email incompleta"), { definite: true });
      const suffix = key === "user" ? "user" : `${key}-${crypto.createHash("sha256").update(to).digest("hex").slice(0, 16)}`;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `${idempotencyPrefix}/${lead.id}/${suffix}`,
        },
        body: JSON.stringify({ from, to: [to], subject, text: body }),
      });
      if (!response.ok) throw Object.assign(new Error(`Servizio email HTTP ${response.status}`), {
        definite: response.status >= 400 && response.status < 500 && response.status !== 409 && response.status !== 408,
      });
      let messageId = null;
      try { messageId = String((await response.json()).id || "").slice(0, 120) || null; } catch {}
      Object.assign(attempt, { status: "accepted", sentAt: new Date().toISOString(), messageId });
    } catch (error) {
      Object.assign(attempt, {
        status: error.definite ? "failed" : "uncertain",
        failedAt: new Date().toISOString(),
        error: String(error.message || "Invio fallito").slice(0, 180),
      });
    }
    delivery[key] = {
      ...attempt,
      attempts: [...(delivery[key].attempts || []), attempt].slice(-30),
    };
  };
  const details = [
    `Riferimento: ${reference} (comunicalo tu per primo, non chiedere OTP).`,
    `ID richiesta: ${lead.id}`,
    `Motivo: ${reason}`,
    `Email: ${lead.email}`,
    `Telefono: ${lead.phone || "Non fornito"}`,
    `Nome: ${lead.name || "Non fornito"}`,
    `Fornitore: ${hasOffer ? offer.provider || "Non indicato" : "Nessuna offerta selezionata"}`,
    `Offerta: ${hasOffer ? offer.name : "Assistenza generale sulla classifica"}`,
    `ID offerta: ${hasOffer ? offer.id : "Non presente"}`,
    ...(telecom ? [
      `Segmento: ${lead.calculation?.customerType === "business" ? "Business" : "Privati"}`,
      `Servizio: ${offer.fornitura || "Telefonia"}`,
      "Verificare disponibilità, copertura e condizioni aggiornate del piano con il cliente.",
    ] : [
      `Tipo confronto: ${offer.comparisonMode || lead.calculation?.dataOrigin || "Non specificato"}`,
      `Consumi luce/gas: ${lead.calculation?.comparisonProfile?.luceConsumoKwh ?? "n.d."} kWh / ${lead.calculation?.comparisonProfile?.gasConsumoSmc ?? "n.d."} Smc (verificare se profilo medio)`,
    ]),
    "Gestire solo l'assistenza richiesta. Non inviare dati a fornitori o partner senza un consenso separato.",
  ].join("\n");
  const userMessage = [
    `Hai richiesto assistenza per ${offerTitle}.`,
    `Il tuo codice pratica è ${reference}.`,
    "Il consulente dovrà comunicarti per primo questo riferimento. Non comunicarlo tu e non condividere OTP, password o dati di pagamento.",
    `Il consulente incaricato ti contatterà all'indirizzo email confermato, da ${consultant}. Se hai lasciato il telefono potrà usarlo per questa richiesta.`,
    "Controlla anche Spam o Posta indesiderata. Non hai attivato alcun contratto né autorizzato comunicazioni promozionali.",
  ].join("\n\n");
  await Promise.all([
    send("user", lead.email, "OffertaLogica – conferma e codice di ricontatto", userMessage),
    send("consultant", consultant, "[OffertaLogica] Richiesta di ricontatto verificata", details),
    send("offertalogica", office, "[OffertaLogica] Copia richiesta di ricontatto verificata", `${details}\nConsulente incaricato: ${consultant}`),
  ]);
  return {
    ok: ["user", "consultant", "offertalogica"].every(key => delivery[key].status === "accepted"),
    skipped: false,
    provider: "resend",
    contactDelivery: delivery,
  };
}
