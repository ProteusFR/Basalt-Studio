import { ReferenceSpark } from "./strata/chart";
import {
  Btn,
  Icon,
  Status,
  gib,
  running,
  Hardware,
  Checks,
  activeModel,
} from "./common";
export function Settings({ s, run, prefs, setPrefs }) {
  const disabled = !!s.job || running(s.engine);
  return (
    <div className="page">
      <div className="content narrow">
        <h1>Settings</h1>
        <section className="st-card">
          <div className="row">
            <Icon name="engine" />
            <h2 className="grow">Basalt {s.version}</h2>
            <span className="small">
              {s.ready ? "Installed" : "Setup required"}
            </span>
          </div>
          <Hardware s={s} run={run} />
          <Checks checks={s.checks} />
          <div className="row wrap">
            <Btn
              icon="download"
              size="sm"
              disabled={disabled}
              onClick={() => run("setup", prefs.port)}
            >
              {s.ready ? "Repair installation" : "Install engine"}
            </Btn>
            {s.ready && (
              <Btn
                size="sm"
                icon="check"
                disabled={disabled}
                onClick={() => run("doctor", prefs.port)}
              >
                Run diagnostics
              </Btn>
            )}
            <Btn size="sm" icon="folder" onClick={() => run("dataFolder")}>
              App data
            </Btn>
          </div>
        </section>
        <section className="st-card">
          <h2>Local server</h2>
          <div className="formrow">
            <div>
              <strong>GPU IDs</strong>
              <p>
                Use NVIDIA device numbers, such as 0 or 0,1. The first is
                primary.
              </p>
            </div>
            <input
              className="st-input"
              aria-label="GPU IDs"
              value={prefs.gpu}
              disabled={disabled}
              onChange={(e) => setPrefs({ gpu: e.target.value })}
            />
          </div>
          <div className="formrow">
            <div>
              <strong>API port</strong>
              <p>
                Listens on 127.0.0.1. Find the API key in Monitor after loading
                a model.
              </p>
            </div>
            <input
              className="st-input"
              aria-label="API port"
              min="1024"
              max="65535"
              type="number"
              disabled={disabled}
              value={prefs.port || ""}
              onChange={(e) => setPrefs({ port: Number(e.target.value) })}
            />
          </div>
        </section>
        <section className="st-card">
          <h2>Chat</h2>
          <div className="formrow">
            <div>
              <strong>Appearance</strong>
              <p>Choose a light or dark interface.</p>
            </div>
            <select
              aria-label="Theme"
              value={prefs.theme}
              onChange={(e) => setPrefs({ theme: e.target.value })}
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
          <div className="formrow">
            <div>
              <strong>Maximum output tokens</strong>
              <p>
                Includes reasoning. Basalt limits replies to the available
                context.
              </p>
            </div>
            <input
              aria-label="Maximum output tokens"
              className="st-input"
              type="number"
              min="1"
              value={prefs.maxTokens || ""}
              onChange={(e) => setPrefs({ maxTokens: Number(e.target.value) })}
            />
          </div>
          <div className="formrow">
            <div>
              <strong>Temperature</strong>
              <p>Leave blank to use the model default.</p>
            </div>
            <input
              aria-label="Temperature"
              className="st-input"
              placeholder="Auto"
              type="number"
              min="0"
              max="2"
              step="0.1"
              value={prefs.temperature ?? ""}
              onChange={(e) =>
                setPrefs({
                  temperature:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
            />
          </div>
          <label className="prompt">
            System prompt
            <textarea
              rows={3}
              value={prefs.prompt}
              placeholder="Optional instructions for the model"
              onChange={(e) => setPrefs({ prompt: e.target.value })}
            />
          </label>
        </section>
        <div className="row small about">
          Basalt Studio 1.0.1 · Independent desktop app using{" "}
          <button className="link" onClick={() => run("docs", "basalt")}>
            Basalt
          </button>{" "}
          and{" "}
          <button className="link" onClick={() => run("docs", "strata")}>
            Strata
          </button>
        </div>
      </div>
    </div>
  );
}
function Metric({ label, unit, values, timestamps, max }) {
  const value = values.at(-1);
  return (
    <div className="st-card st-metric">
      <span className="st-metric__label">{label}</span>
      <div className="st-metric__value">
        {Number.isFinite(value) ? +value.toFixed(1) : "—"}
        <span className="st-metric__unit">{unit}</span>
      </div>
      <ReferenceSpark
        data={values}
        maximum={max}
        label={label}
        unit={unit}
        timestamps={timestamps}
      />
    </div>
  );
}
export function Monitor({ s, run, samples, notice }) {
  const e = s.engine,
    d = s.device,
    times = samples.map((v) => v.time);
  const card = (label, unit, get, max) => (
    <Metric
      label={label}
      unit={unit}
      values={samples.map(get)}
      timestamps={times}
      max={max}
    />
  );
  return (
    <div className="page">
      <div className="content">
        <div className="row heading">
          <h1 className="grow">Monitor</h1>
          <Status engine={e} />
          {running(e) && (
            <Btn size="sm" icon="stop" onClick={() => run("stop")}>
              Stop model
            </Btn>
          )}
        </div>
        <div className="st-card">
          <div className="row">
            <Icon name="models" />
            <h2 className="crop">{activeModel(s)?.name || "Local server"}</h2>
          </div>
          {e.phase === "ready" ? (
            <>
              <p>
                OpenAI-compatible endpoint · Model ID <code>basalt</code> ·{" "}
                {e.context?.toLocaleString()} tokens
              </p>
              <div className="row wrap">
                <code>http://127.0.0.1:{e.port}/v1</code>
                <div className="grow" />
                <Btn
                  size="sm"
                  icon="copy"
                  onClick={async () => {
                    await navigator.clipboard.writeText(
                      "http://127.0.0.1:" + e.port + "/v1",
                    );
                    notice("Endpoint copied");
                  }}
                >
                  Copy URL
                </Btn>
                <Btn
                  size="sm"
                  icon="shield"
                  onClick={async () => {
                    await run("copyKey");
                    notice("Session key copied");
                  }}
                >
                  Copy API key
                </Btn>
              </div>
            </>
          ) : (
            <p>
              {running(e)
                ? "Waiting for Basalt to load the model."
                : "Load a model to start the local API."}
            </p>
          )}
        </div>
        <h3>System · Last 60 seconds</h3>
        <div className="metrics">
          {card(
            "RAM used",
            "GiB",
            (v) => (v.total - v.free) / 2 ** 30,
            d?.total / 2 ** 30,
          )}
          {card(
            "RAM available",
            "GiB",
            (v) => v.free / 2 ** 30,
            d?.total / 2 ** 30,
          )}
          <div className="st-card st-metric">
            <span className="st-metric__label">Free model storage</span>
            <div className="st-metric__value">{gib(s.free)}</div>
            <span className="small crop" title={s.library.dir}>
              {s.library.dir}
            </span>
          </div>
        </div>
        {!d?.gpus.length && <p>No GPU readings from NVIDIA.</p>}
        {d?.gpus.map((g) => {
          const gpu = (v) => v.gpus.find((x) => x.index === g.index);
          return (
            <div key={g.index}>
              <h3>
                GPU {g.index} · {g.name}
              </h3>
              <div className="metrics">
                {card("GPU utilization", "%", (v) => gpu(v)?.load, 100)}
                {card(
                  "VRAM used",
                  "GiB",
                  (v) => gpu(v)?.used / 1024,
                  g.vram / 1024,
                )}
                {card("Temperature", "°C", (v) => gpu(v)?.temp, 100)}
              </div>
            </div>
          );
        })}
        <div className="row">
          <h3 className="grow">Engine log</h3>
          <Btn
            icon="copy"
            size="sm"
            disabled={!s.logs.length}
            onClick={async () => {
              await navigator.clipboard.writeText(s.logs.join("\n"));
              notice("Log copied");
            }}
          >
            Copy log
          </Btn>
        </div>
        <pre className="log">
          {s.logs.join("\n") || "No server activity yet."}
        </pre>
      </div>
    </div>
  );
}
