import crypto from "node:crypto";

export const CALLBACK_REFERENCE_PATTERN = /^OL-(?:[A-HJ-NP-Z2-9]{5}|[A-F0-9]{16})$/;

export function callbackRecipient() {
  const email = String(process.env.MANDATE_CONSULTANT_EMAIL || "ac.conenergia@gmail.com").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Destinatario ricontatto non valido");
  return email;
}

export async function sendCallbackEmails(lead, { only = null, previous = lead.notification?.contactDelivery || {} } = {}) {
  const recipient = lead.contactRecipient?.email || callbackRecipient();
  const reference = lead.contactReference;
  if (!CALLBACK_REFERENCE_PATTERN.test(reference || "") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email || "")) throw new Error("Riferimento ricontatto non valido");
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const from = String(process.env.LEAD_NOTIFICATION_FROM || "").trim();
  const offer = lead.selectedOffer || lead.calculation?.requestedOffer || {};
  const delivery = {
    user: { recipient: lead.email, status: "pending", ...previous.user },
    consultant: { recipient, status: "pending", ...previous.consultant },
  };
  const send = async (key, to, subject, text, suffix) => {
    if ((only && only !== key) || delivery[key].status === "accepted") return;
    const startedAt = new Date().toISOString();
    const attempt = { recipient: to, startedAt };
    try {
      if (!apiKey || !from) throw Object.assign(new Error("Configurazione email incompleta"), { definite: true });
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `mandate_consulting_request/${lead.id}/${suffix === "consultant" ? `consultant-${crypto.createHash("sha256").update(to).digest("hex").slice(0,16)}` : suffix}` },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!response.ok) throw Object.assign(new Error(`Servizio email HTTP ${response.status}`), { definite: response.status >= 400 && response.status < 500 && response.status !== 409 && response.status !== 408 });
      let messageId = null;
      try { messageId = String((await response.json()).id || "").slice(0,120) || null; } catch {}
      Object.assign(attempt, { status: "accepted", sentAt: new Date().toISOString(), messageId });
    } catch (error) {
      Object.assign(attempt, { status: error.definite ? "failed" : "uncertain", failedAt: new Date().toISOString(), error: String(error.message || "Invio fallito").slice(0,180) });
    }
    delivery[key] = { ...attempt, attempts: [...(delivery[key].attempts || []), attempt].slice(-30) };
  };
    const user = () => send("user", lead.email, "OffertaLogica – conferma e codice di ricontatto", [
      `Hai richiesto assistenza per ${offer.provider} – ${offer.name}.`,
      `Il tuo riferimento di ricontatto è ${reference}.`,
      "Il consulente dovrà comunicarti per primo questo riferimento. Non comunicarlo tu, né condividere codici OTP, password o dati di pagamento. Il riferimento non garantisce da solo l’identità del chiamante: in caso di dubbio interrompi il contatto e verifica tramite OffertaLogica.",
      `Verrai contattato via email dal consulente, da questo indirizzo: ${recipient}.`,
      "Controlla anche la cartella Spam o Posta indesiderata.",
      "Non hai attivato un contratto né autorizzato la trasmissione a fornitori o comunicazioni promozionali. Se non hai richiesto assistenza, ignora questa email.",
    ].join("\n\n"), "user");
    const profile = lead.calculation?.comparisonProfile || {};
    const consultant = () => send("consultant", recipient, "[OffertaLogica] Ricontatto verificato", [
      `Riferimento: ${reference} (comunicalo tu per primo, non chiedere OTP).`,
      `ID: ${lead.id}`, `Email: ${lead.email}`, `Telefono: ${lead.phone || "Non fornito"}`, `Nome: ${lead.name || "Non fornito"}`,
      `Fornitore: ${offer.provider}`, `Offerta: ${offer.name}`, `ID offerta: ${offer.id}`, `Profilo: ${offer.comparisonMode}`,
      `Consumi luce/gas: ${profile.luceConsumoKwh ?? "n.d."} kWh / ${profile.gasConsumoSmc ?? "n.d."} Smc (verificare dati se profilo standard)`,
      "Ricontattare solo per la richiesta autorizzata; nessuna attivazione automatica o invio a fornitori.",
    ].join("\n"), "consultant");
  await Promise.all([user(), consultant()]);
  return { ok: delivery.user.status === "accepted" && delivery.consultant.status === "accepted", skipped: false, provider: "resend", contactDelivery: delivery };
}
