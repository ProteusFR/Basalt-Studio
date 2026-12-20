import { useEffect, useRef } from "react";
import { Btn, IconBtn, Icon } from "./strata/ui";
import mark from "../build/mark.svg";
export { Btn, Icon, IconBtn, mark };
export const gib = (n) =>
  Number.isFinite(n) ? (n / 2 ** 30).toFixed(1) + " GiB" : "—";
export const bytes = (n) =>
  n >= 2 ** 30 ? gib(n) : Math.round(n / 2 ** 20) + " MiB";
export const running = (e) => !["idle", "error"].includes(e.phase);
export const phases = {
  idle: "No model loaded",
  starting: "Starting server",
  loading: "Loading model",
  ready: "Model loaded",
  standby: "API ready",
  error: "Start failed",
  reconnecting: "Reconnecting",
};
export function modelName(row) {
  return (
    row?.file
      ?.split(/[\\/]/)
      .pop()
      .replace(/\.basalt$/i, "") || row?.id
  );
}
export function liveModel(engine) {
  const id = engine.loadingId ?? engine.residentId;
  return engine.models?.find((row) => row.id === id);
}
export const modelLabels = {
  starting: "Checking",
  loaded: "Loaded",
  loading: "Loading",
  unloading: "Unloading",
  unloaded: "On demand",
  asleep: "Sleeping",
  failed: "Failed",
  unknown: "Unknown",
};
export function ModelStatus({ model }) {
  return (
    <span
      className="modelStatus"
      data-state={model.status}
      title={
        model.error ||
        (model.status === "unloaded"
          ? "Unloaded. The first request loads this model."
          : undefined)
      }
    >
      {modelLabels[model.status] || "Unknown"}
    </span>
  );
}
export function StartApi({ s, prefs, run, go }) {
  const count = s.library.items.filter((m) =>
    prefs.apiModels.includes(m.file),
  ).length;
  return (
    <Btn
      variant="primary"
      icon="play"
      size="sm"
      disabled={
        !s.ready || s.library.scanning || !count || (!!s.job && !s.job.model)
      }
      title={
        !count
          ? "Check API beside at least one model"
          : "Serve the selected models without loading weights"
      }
      onClick={async () => {
        if ((await run("startApi", { prefs })) !== false) go("Monitor");
      }}
    >
      Start API
    </Btn>
  );
}
export function Dialog({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="row">
        <h2 className="grow">{title}</h2>
        <IconBtn name="x" title="Close" onClick={close} />
      </div>
      {children}
    </dialog>
  );
}
export function Status({ engine }) {
  const phase = engine.phase;
  return (
    <span
      className="st-pill"
      data-state={
        phase === "ready" || phase === "standby"
          ? "generating"
          : running(engine)
            ? "reading"
            : "idle"
      }
    >
      <span className="st-pill__dot" />
      {phases[phase]}
      {phase === "loading" && engine.percent != null
        ? " · " + Math.round(engine.percent) + "%"
        : ""}
    </span>
  );
}
export function Progress({ job, run }) {
  const value = job.total ? (100 * job.done) / job.total : null;
  return (
    <div className="progress">
      <div className="row">
        <strong className="crop grow">{job.step}</strong>
        {value != null && (
          <span>
            {bytes(job.done)} / {bytes(job.total)} · {value.toFixed(1)}%
          </span>
        )}
        <Btn size="sm" onClick={() => run("cancel")}>
          {job.step.startsWith("Downloading") ? "Pause" : "Cancel"}
        </Btn>
      </div>
      <div className="st-progress">
        <div
          className={
            "st-progress__bar " + (value == null ? "indeterminate" : "")
          }
          style={{ width: value == null ? "35%" : value + "%" }}
        />
      </div>
    </div>
  );
}
// Adapted from Strata's OnboardingArt welcome illustration.
export function Artwork() {
  return (
    <div className="onboard-art" aria-hidden="true">
      <div className="onboard-orbit" />
      <div className="onboard-orbit onboard-orbit--two" />
      <div className="onboard-art-grid" />
      <div className="onboard-local-machine">
        <div className="onboard-machine-screen">
          <img src={mark} height="41" />
          <div className="onboard-machine-line" />
          <div className="onboard-machine-line short" />
          <div className="onboard-machine-answer">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="onboard-machine-base" />
        <span className="onboard-local-badge">
          <span />
          Local inference
        </span>
      </div>
      <div className="onboard-float onboard-float--chat">
        <Icon name="chat" />
        <span>
          Private chats
          <br />
          <strong>On your PC</strong>
        </span>
      </div>
      <div className="onboard-float onboard-float--file">
        <Icon name="model-file" />
        <span>
          <strong>model.basalt</strong>
          <small>Local model file</small>
        </span>
      </div>
      <div className="onboard-float onboard-float--spark">
        <Icon name="bolt" />
      </div>
    </div>
  );
}
export function Hardware({ s, run }) {
  const gpu = s.device?.gpus.find((g) => g.supported) || s.device?.gpus[0];
  const ok = gpu?.supported || s.checks?.ok;
  return (
    <div className="hardware">
      <div className="row">
        <Icon name="gpu" size={22} />
        <div className="grow">
          <strong>
            {gpu?.name ||
              s.checks?.gpus?.[0]?.name ||
              (s.device ? "No NVIDIA GPU detected" : "Checking your PC…")}
          </strong>
          <div className="small">
            {gpu
              ? [
                  gpu.vram ? gib(gpu.vram * 2 ** 20) + " VRAM" : "",
                  "Compute " + gpu.arch,
                  "Driver " + gpu.driver,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Requires NVIDIA Blackwell (compute 12.0) and driver 580 or newer."}
          </div>
        </div>
        <IconBtn
          name="refresh"
          title="Check hardware again"
          onClick={() => run("refresh")}
        />
      </div>
      {s.device && !ok && (
        <div className="warning">
          Studio couldn’t confirm a compatible GPU and driver. Check your
          hardware before downloading models.{" "}
          <button className="link" onClick={() => run("docs", "driver")}>
            NVIDIA drivers
          </button>
        </div>
      )}
    </div>
  );
}
export function Checks({ checks }) {
  if (!checks) return null;
  return (
    <div className="checklist">
      {checks.checks.map((c, i) => (
        <div className={"check " + c.status} key={i}>
          <Icon name={c.status === "ok" ? "check" : "warning"} size={16} />
          <span>{c.message}</span>
        </div>
      ))}
    </div>
  );
}
