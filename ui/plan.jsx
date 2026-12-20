import { useState } from "react";
import { Btn, Dialog, gib } from "./common";
export function ModelPlan({ model, s, run, prefs, setPrefs, active, notice }) {
  const [open, show] = useState(false),
    [result, setResult] = useState(null),
    [loading, wait] = useState(false);
  const saved = prefs.profiles?.[model.file],
    selected = saved || prefs;
  const devices = prefs.gpu
    .split(",")
    .map((id) => s.device?.gpus.find((g) => String(g.index) === id));
  const memory = result?.memory;
  const [error, setError] = useState("");
  function save(enabled) {
    const profiles = { ...prefs.profiles };
    const { context, kv, ramGuard, apiDefaults } = prefs;
    if (enabled) profiles[model.file] = { context, kv, ramGuard, apiDefaults };
    else delete profiles[model.file];
    setPrefs({ profiles });
    setResult(null);
    setError("");
    notice(enabled ? "Profile saved" : "Using shared settings");
  }
  async function estimate() {
    wait(true);
    setError("");
    setResult(null);
    try {
      setResult(await run("estimate", { file: model.file, prefs }, true));
    } catch (e) {
      setError(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Btn
        size="sm"
        onClick={() => {
          show(true);
          setResult(null);
          setError("");
        }}
        title="Check compatibility and configure this model"
      >
        {saved ? "Profile" : "Check fit"}
      </Btn>
      {open && (
        <Dialog title="Model fit and profile" close={() => show(false)}>
          <div className="fitPanel">
            <strong>{model.name}</strong>
            <div className="small">
              {gib(model.bytes)} on disk ·{" "}
              {selected.context === "auto"
                ? "Auto context"
                : selected.context + " tokens"}{" "}
              · KV {selected.kv} · {selected.ramGuard ?? 2048} MiB RAM guard
            </div>
            {devices.map((g, i) => (
              <div key={i}>
                {g
                  ? g.name +
                    " · driver " +
                    g.driver +
                    " · compute " +
                    g.arch +
                    " · " +
                    gib((g.vram - g.used) * 1048576) +
                    " free"
                  : "GPU " + prefs.gpu.split(",")[i] + " unavailable"}
                {!g?.supported && (
                  <p role="alert">
                    Check GPU selection. Requires compute capability 12.0 and
                    driver 580 or newer.
                  </p>
                )}
              </div>
            ))}
            <div className="row wrap">
              <Btn disabled={loading || !s.ready} onClick={estimate}>
                {loading ? "Checking…" : "Estimate RAM and VRAM"}
              </Btn>
              <span className="small">
                {s.ready
                  ? "Uses Basalt’s planner without loading weights."
                  : "Install the engine first."}
              </span>
            </div>
            {error && <div role="alert">{error}</div>}
            {memory && (
              <div className="fitReport">
                <strong>
                  {{
                    fits: "Fits in VRAM",
                    ram: "Needs system RAM",
                    no: "Does not fit",
                  }[memory.verdict] || "Planner result"}{" "}
                  · {memory.context} tokens · KV {memory.kv}
                </strong>
                <div>
                  {result.parts === 1
                    ? "Pack header checked"
                    : result.parts + " pack headers checked"}{" "}
                  {memory.why}
                </div>
                {memory.cards.map((c) => (
                  <div key={c.device}>
                    GPU {c.device} VRAM · {gib(c.used)} estimated /{" "}
                    {gib(c.free)} free
                  </div>
                ))}
                <div>
                  Host RAM · {gib(memory.host.total)} planned /{" "}
                  {gib(memory.host.available)} available
                </div>
                {memory.host.total + result.guard * 1048576 >
                  memory.host.available && (
                  <strong>
                    Low RAM headroom. Close other apps before loading.
                  </strong>
                )}
                <div className="small">
                  Estimates reflect current free memory and Vision as configured
                  for a primary model. Actual allocations can vary.
                </div>
              </div>
            )}
            <strong>
              {saved
                ? "Saved profile overrides shared settings"
                : "Using shared settings"}
            </strong>
            <div className="small">
              Set Context, KV cache, RAM guard and API defaults, then save them
              for this file. Profiles apply on Load and Start API, including
              model switches. Stop the API to edit a profile. Vision remains a
              primary model setting.
            </div>
            <div className="row wrap">
              <Btn disabled={active || loading} onClick={() => save(true)}>
                {saved
                  ? "Replace with shared settings"
                  : "Save current settings"}
              </Btn>
              {saved && (
                <Btn disabled={active || loading} onClick={() => save(false)}>
                  Remove profile
                </Btn>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
