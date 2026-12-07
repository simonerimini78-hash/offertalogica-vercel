(() => {
  "use strict";
  const root = document.getElementById("editorial-image-lab");
  if (!root) return;
  const get = name => root.querySelector("#eil-" + name);
  const model = get("model"), quality = get("quality");
  const role = get("role"), article = get("article"), message = get("message"), notes = get("notes"),
    previous = get("previous"), prompt = get("prompt"), plan = get("plan"), generate = get("generate"),
    clear = get("clear"), status = get("status"), direction = get("direction"), output = get("output"),
    image = get("image"), meta = get("meta"), download = get("download");
  const qa = get("qa"), qaFile = get("qa-file"), qaResult = get("qa-result"), qaDestination = get("qa-destination"), qaDestinationWrap = get("qa-destination-wrap");
  const workspace = document.querySelector("[data-review-workspace]");
  const controls = [role, article, message, notes, previous, prompt, clear, model, quality, qaFile, qaDestination];
  const token = () => {
    try { return JSON.parse(sessionStorage.getItem("offertalogica.editorial.session.v1") || "null")?.access_token || ""; }
    catch { return ""; }
  };
  let busy = false, revision = 0, concept = "";
  function refresh() {
    controls.forEach(el => { el.disabled = busy; });
    const sunburst = model.value === "gpt-image-2.6-sunburst";
    quality.querySelector('option[value="xhigh"]').disabled = !sunburst;
    if (!sunburst) quality.value = "high";
    quality.disabled = busy || !sunburst;
    plan.disabled = busy || !article.value.trim();
    generate.disabled = busy || !prompt.value.trim();
    qaDestinationWrap.hidden = role.value !== "related";
    qa.disabled = busy || !article.value.trim() || (!qaFile.files?.length && output.hidden) || (role.value === "related" && !qaDestination.value.trim());
  }
  function hideImage() {
    output.hidden = true;
    image.removeAttribute("src");
    download.removeAttribute("href");
    meta.textContent = "";
    qaResult.hidden = true; qaResult.textContent = "";
  }
  function reset() {
    revision++;
    busy = false;
    qaFile.value = ""; qaDestination.value = "";
    [article, message, notes, previous, prompt].forEach(el => { el.value = ""; });
    role.value = "hero";
    model.value = "gpt-image-2.6-sunburst";
    quality.value = "xhigh";
    direction.hidden = true;
    direction.textContent = "";
    status.textContent = "";
    concept = "";
    hideImage();
    refresh();
  }
  function stale() {
    prompt.value = "";
    concept = "";
    direction.hidden = true;
    hideImage();
    status.textContent = "";
    refresh();
  }
  [role, article, message, notes, previous].forEach(el => el.addEventListener("input", stale));
  prompt.addEventListener("input", () => { concept = ""; direction.hidden = true; hideImage(); refresh(); });
  model.addEventListener("change", () => { refresh(); });
  quality.addEventListener("change", refresh);
  clear.addEventListener("click", reset);
  async function run(action, payload, pending, success) {
    if (busy) return;
    const accessToken = token(), id = ++revision;
    if (!accessToken) { status.textContent = "Accedi nuovamente alla Redazione."; return; }
    busy = true;
    status.textContent = pending;
    refresh();
    try {
      const response = await fetch("/api/staff-analytics?action=" + encodeURIComponent(action), {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      if (id !== revision || accessToken !== token() || workspace?.hidden) return;
      if (!response.ok || !body?.ok) {
        throw new Error(response.status === 429 ? "Limite orario raggiunto: riprova più tardi." :
          response.status === 401 ? "Accesso amministratore richiesto." :
          response.status === 503 ? "Servizio temporaneamente non disponibile." :
          "Prova non riuscita. Non verrà ripetuta automaticamente.");
      }
      success(body.result);
    } catch (err) {
      if (id === revision && accessToken === token() && !workspace?.hidden)
        status.textContent = err.message || "Prova non riuscita.";
    } finally {
      if (id === revision) { busy = false; refresh(); }
    }
  }
  plan.addEventListener("click", () => {
    if (!article.value.trim()) return;
    hideImage();
    prompt.value = "";
    concept = "";
    direction.hidden = true;
    run("editorial-image-lab-plan", { role: role.value, article: article.value, message: message.value,
      notes: notes.value, previous: previous.value, model_choice: model.value }, "Preparazione della regia…", result => {
      concept = result.concept;
      prompt.value = result.prompt;
      direction.textContent = "Messaggio: " + result.message + " · Concept: " + concept +
        (result.first_glance ? "\nA colpo d’occhio: " + result.first_glance : "") +
        (result.visual_reason ? "\nPerché funziona: " + result.visual_reason : "") +
        "\nFormato regia: " + result.size +
        " · Storico editoriale: " + result.history_count + " descrizioni" +
        (result.history_complete ? "." : " (lettura parziale o non disponibile).");
      direction.style.whiteSpace = "pre-line";
      direction.hidden = false;
      status.textContent = "Regia pronta. Controlla il prompt prima di generare.";
    });
  });
  generate.addEventListener("click", () => {
    if (!prompt.value.trim()) return;
    hideImage();
    const selectedRole = role.value;
    run("editorial-image-lab-generate", { role: selectedRole, prompt: prompt.value, model_choice: model.value, quality: quality.value },
      "Generazione di una foto HD in corso…", result => {
        if (typeof result.image_base64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(result.image_base64))
          throw new Error("Anteprima non valida.");
        const src = "data:image/jpeg;base64," + result.image_base64;
        image.style.aspectRatio = selectedRole === "hero" ? "3/2" : "7/3";
        image.src = src;
        download.href = src;
        download.download = "offertalogica-prova-" + selectedRole + "-" + result.model + "-" + result.quality + ".jpg";
        meta.textContent = "Modello: " + result.model + " · Qualità: " + result.quality + " · Originale: " + result.size + " · " +
          Math.round(result.bytes / 1024) + " KB" +
          (Number.isFinite(result.estimated_usd) ? " · Costo stimato: $" + result.estimated_usd.toFixed(4) : " · Costo non disponibile") +
          (result.accounted ? " · Contabilizzato" : " · Contabilizzazione non confermata") + (selectedRole !== "hero" && result.size !== "1456x624" ? " · Anteprima ritagliata a 7:3." : "");
        output.hidden = false;
        const entry = selectedRole + ": " + (concept || prompt.value).slice(0, 800);
        previous.value = (previous.value + "\n" + entry).trim().slice(-4000);
        status.textContent = "Foto pronta per la valutazione. Nessuna pubblicazione o archiviazione.";
      });
  });
  [qaFile, qaDestination].forEach(el => el.addEventListener("input", () => {
    qaResult.hidden = true; refresh();
  }));
  qa.addEventListener("click", async () => {
    if (busy || qa.disabled) return;
    const file = qaFile.files?.[0], id = revision, access = token();
    let src = image.getAttribute("src") || "";
    if (file) {
      if (file.size > 2000000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        status.textContent = "Scegli JPEG, PNG o WebP fino a 2 MB."; return;
      }
      try {
        busy = true; refresh();
        src = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
      } catch { status.textContent = "File non leggibile."; return; }
      finally { if (id === revision) { busy = false; refresh(); } }
      if (id !== revision || access !== token() || workspace?.hidden) return;
    }
    qaResult.hidden = true;
    run("editorial-image-lab-qa", { role: role.value, article: article.value, message: message.value, destination: qaDestination.value, image: src },
      "Verifica visiva in corso…", result => {
        const verdict = result.status === "passed" ? "QA SUPERATA" : "QA NON SUPERATA";
        qaResult.textContent = [verdict, "A colpo d’occhio: " + (result.first_glance || "—"),
          "Messaggio visibile: " + (result.message_visible ? "sì" : "no"), "Regia funzionale al messaggio: " + (result.art_direction_meaningful ? "sì" : "no"),
          "Motivo: " + result.reason, result.regeneration_guidance ? "Correzione: " + result.regeneration_guidance : "",
          result.comparison_limit || ""].filter(Boolean).join("\n");
        qaResult.hidden = false;
        status.textContent = "Verifica completata. Nessuna immagine rigenerata o pubblicata.";
      });
  });
  if (workspace) new MutationObserver(() => { if (workspace.hidden) reset(); })
    .observe(workspace, { attributes: true, attributeFilter: ["hidden"] });
  refresh();
})();
