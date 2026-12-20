// /v1/status includes both the router's current model and the complete list.
// Basalt also returns the first configured name when nothing is resident.
function serverStatus(configured, snapshot) {
  if (snapshot.service !== "basalt" || !Array.isArray(snapshot.models))
    throw Error("Unexpected Basalt status response.");
  const byId = new Map(snapshot.models.map((row) => [row.id, row]));
  const { model, swap, loaded_models: residents } = snapshot;
  const models = configured.map(({ id, file }) => {
    const row = byId.get(id);
    const raw = row?.status;
    let status = raw?.value ?? (typeof raw === "string" ? raw : "starting");
    if (swap?.to === id || (snapshot.loading && id === model))
      status = "loading";
    else if (swap?.phase === "unloading" && swap.from?.split(", ").includes(id))
      status = "unloading";
    else if (status !== "failed" && status !== "starting") {
      if (Array.isArray(residents))
        status = residents.includes(id) ? "loaded" : "unloaded";
      else if (
        !swap &&
        !snapshot.loading &&
        snapshot.loaded === true &&
        model
      ) {
        // Studio uses the default one-resident router. The current model
        // takes precedence if a row still describes the previous turn.
        status = id === model ? "loaded" : "unloaded";
      } else if (
        id === model &&
        snapshot.loaded === false &&
        status === "loaded"
      )
        status = "unloaded";
      if (row?.asleep && status === "loaded") status = "asleep";
    }
    return {
      file,
      id,
      status,
      error: raw?.error || raw?.message,
      context: row?.context_length || row?.meta?.n_ctx || undefined,
      reasoning: row?.reasoning,
      images: row?.architecture?.input_modalities?.includes("image") ?? false,
    };
  });
  const loading = models.find((m) => m.status === "loading");
  const current =
    models.find((m) => m.id === model && m.status === "loaded") ??
    models.find((m) => m.status === "loaded");
  const starting =
    snapshot.startup?.state === "starting" ||
    models.every((m) => m.status === "starting");
  return {
    models,
    online: true,
    busy: !!(
      snapshot.activity?.in_flight ||
      snapshot.swap ||
      snapshot.models.some((m) => m.running || m.queued)
    ),
    paused: !!(snapshot.paused || snapshot.external_sleep),
    residentId: current?.id ?? null,
    loadingId: loading?.id ?? null,
    percent: loading ? snapshot.load?.percent : null,
    phase: loading
      ? "loading"
      : current
        ? "ready"
        : starting
          ? "starting"
          : "standby",
  };
}

// A conversation must not silently follow another client's model selection.
function chatTarget(models, id) {
  const info = models.find((m) => m.id === id);
  return {
    modelId: info?.id ?? null,
    file: info?.file ?? null,
    info,
    images: info?.images,
    context: info?.context,
  };
}
module.exports = { serverStatus, chatTarget };
