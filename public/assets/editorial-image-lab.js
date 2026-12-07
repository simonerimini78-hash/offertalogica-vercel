(() => {
  "use strict";
  const root = document.getElementById("editorial-image-lab");
  if (!root) return;
  const get = name => root.querySelector("#eil-" + name);
  const role = get("role"), article = get("article"), message = get("message"), notes = get("notes"),
    previous = get("previous"), prompt = get("prompt"), plan = get("plan"), generate = get("generate"),
    clear = get("clear"), status = get("status"), direction = get("direction"), output = get("output"),
    image = get("image"), meta = get("meta"), download = get("download");
  const workspace = document.querySelector("[data-review-workspace]");
  const controls = [role, article, message, notes, previous, prompt, clear];
  const token = () => {
    try { return JSON.parse(sessionStorage.getItem("offertalogica.editorial.session.v1") || "null")?.access_token || ""; }
    catch { return ""; }
  };
  let busy = false, revision = 0, concept = "";
  function refresh() {
    controls.forEach(el => { el.disabled = busy; });
    plan.disabled = busy || !article.value.trim();
    generate.disabled = busy || !prompt.value.trim();
  }
  function hideImage() {
    output.hidden = true;
    image.removeAttribute("src");
    download.removeAttribute("href");
    meta.textContent = "";
  }
  function reset() {
    revision++;
    busy = false;
    [article, message, notes, previous, prompt].forEach(el => { el.value = ""; });
    role.value = "hero";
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
      notes: notes.value, previous: previous.value }, "Preparazione della regia…", result => {
      concept = result.concept;
      prompt.value = result.prompt;
      direction.textContent = "Messaggio: " + result.message + " · Concept: " + concept +
        (result.first_glance ? "\nA colpo d’occhio: " + result.first_glance : "") +
        (result.visual_reason ? "\nPerché funziona: " + result.visual_reason : "") +
        " · Modello immagini: " + result.image_model + " · Formato: " + result.size +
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
    run("editorial-image-lab-generate", { role: selectedRole, prompt: prompt.value },
      "Generazione di una foto HD in corso…", result => {
        if (typeof result.image_base64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(result.image_base64))
          throw new Error("Anteprima non valida.");
        const src = "data:image/jpeg;base64," + result.image_base64;
        image.style.aspectRatio = selectedRole === "hero" ? "3/2" : "7/3";
        image.src = src;
        download.href = src;
        download.download = "offertalogica-prova-" + selectedRole + ".jpg";
        meta.textContent = "Modello: " + result.model + " · Originale: " + result.size + " · " +
          Math.round(result.bytes / 1024) + " KB" + (selectedRole !== "hero" && result.size !== "1456x624" ? " · Anteprima ritagliata a 7:3." : "");
        output.hidden = false;
        const entry = selectedRole + ": " + (concept || prompt.value).slice(0, 800);
        previous.value = (previous.value + "\n" + entry).trim().slice(-4000);
        status.textContent = "Foto pronta per la valutazione. Nessuna pubblicazione o archiviazione.";
      });
  });
  if (workspace) new MutationObserver(() => { if (workspace.hidden) reset(); })
    .observe(workspace, { attributes: true, attributeFilter: ["hidden"] });
  refresh();
})();
