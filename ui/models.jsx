import { useState } from "react";
import {
  Btn,
  Icon,
  IconBtn,
  Dialog,
  gib,
  running,
  Artwork,
  Hardware,
  Checks,
} from "./common";
export function Setup({ s, go, run, prefs }) {
  const ok = s.ready && s.checks?.ok !== false;
  return (
    <div className="page center">
      <section className="st-card setup">
        <Artwork />
        <div className="intro">
          <h1>
            {ok
              ? "Your engine is ready"
              : s.ready
                ? "Check your setup"
                : "Set up Basalt Studio"}
          </h1>
          <p>
            {ok
              ? "Choose a model to start chatting on this PC."
              : s.ready
                ? "Review the checks below before starting a model."
                : "Run language models on your own NVIDIA GPU. Studio installs Basalt " +
                  s.version +
                  ", cuBLAS and a private copy of Python for you."}
          </p>
        </div>
        <Hardware s={s} run={run} />
        <Checks checks={s.checks} />
        {!s.ready && (
          <p className="small">
            Allow about 600 MB of downloads and 2 GiB of free space. Models
            download separately.{" "}
            <button className="link" onClick={() => run("docs", "cuda")}>
              NVIDIA license
            </button>
          </p>
        )}
        <div className="row actions">
          <Btn onClick={() => go("Models")} icon="models">
            {ok ? "Open library" : "Browse models"}
          </Btn>
          <div className="grow" />
          {ok ? (
            <Btn
              variant="primary"
              icon="folder-plus"
              onClick={async () => {
                if (await run("import")) go("Models");
              }}
            >
              Import .basalt
            </Btn>
          ) : (
            <Btn
              variant="primary"
              icon={s.ready ? "refresh" : "download"}
              disabled={!!s.job || running(s.engine)}
              onClick={() => run(s.ready ? "doctor" : "setup", prefs.port)}
            >
              {s.ready ? "Run checks again" : "Install engine"}
            </Btn>
          )}
        </div>
      </section>
    </div>
  );
}
function PackIcon({ name }) {
  const type = name.split(/[-0-9]/)[0];
  return (
    <div className={"packIcon " + type}>
      <Icon name={type === "Qwen" ? "family-qwen" : "layers"} size={22} />
    </div>
  );
}
function Folder({ s, run }) {
  return (
    <div className="row folder">
      <Icon name="folder" size={19} />
      <div className="grow">
        <div className="crop" title={s.library.dir}>
          {s.library.dir}
        </div>
        <span className="small">
          {s.free == null ? "Storage unavailable" : gib(s.free) + " free"}
        </span>
      </div>
      <Btn size="sm" disabled={!!s.job} onClick={() => run("directory")}>
        Change folder
      </Btn>
      <IconBtn
        name="expand"
        title="Open models folder"
        onClick={() => run("modelsFolder")}
      />
    </div>
  );
}
export function Models({ s, packs, run, go, prefs, setPrefs }) {
  const [tab, setTab] = useState(
    s.library.items.length ? "Library" : "Discover",
  );
  const [query, search] = useState(""),
    [choice, choose] = useState(),
    [remove, forget] = useState();
  const owned = (p) =>
    s.library.items.some(
      (m) => m.name + ".basalt" === p.file && p.bytes === m.bytes,
    );
  const list = (tab === "Library" ? s.library.items : packs).filter((m) =>
    (m.name || m.file).toLowerCase().includes(query.toLowerCase()),
  );
  const active = running(s.engine),
    busy = active || !!s.job;
  const actions = (model) =>
    model.file === s.engine.file && active ? (
      <Btn icon="stop" size="sm" onClick={() => run("stop")}>
        Stop
      </Btn>
    ) : !s.ready ? (
      <Btn size="sm" icon="engine" onClick={() => go("Setup")}>
        Set up
      </Btn>
    ) : (
      <Btn
        variant="primary"
        size="sm"
        icon="play"
        disabled={busy}
        onClick={async () => {
          if ((await run("start", { file: model.file, prefs })) !== false)
            go("Chat");
        }}
      >
        Load
      </Btn>
    );
  return (
    <div className="page">
      <div className="content">
        <div className="row heading">
          <div className="grow">
            <h1>Models</h1>
            <p>Choose a Basalt pack or use a file you already have.</p>
          </div>
          <Btn
            icon="folder-plus"
            onClick={async () => {
              if (await run("import")) {
                setTab("Library");
                search("");
              }
            }}
          >
            Import .basalt
          </Btn>
        </div>
        <div className="row wrap filters">
          <div className="st-tabs">
            {["Library", "Discover"].map((t, i) => (
              <button
                className="st-tab"
                aria-selected={tab === t}
                key={t}
                onClick={() => {
                  setTab(t);
                  search("");
                }}
              >
                {t} · {i ? packs.length : s.library.items.length}
              </button>
            ))}
          </div>
          <div className="grow" />
          <label className="search">
            <Icon name="search" size={17} />
            <input
              aria-label="Find models"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Find models…"
            />
          </label>
        </div>
        {tab === "Discover" && !s.ready && (
          <div className="row">
            <div className="grow small">
              Install Basalt before loading a model.
            </div>
            <Btn size="sm" icon="engine" onClick={() => go("Setup")}>
              Set up engine
            </Btn>
          </div>
        )}
        {tab === "Library" ? (
          <div className="row wrap launch">
            <label>
              Context{" "}
              <select
                disabled={active}
                value={prefs.context}
                onChange={(e) => setPrefs({ context: +e.target.value })}
              >
                {[2, 4, 8, 16, 32, 64, 128, 256, 512, 1024].map((n) => (
                  <option key={n} value={n * 1024}>
                    {n}K
                  </option>
                ))}
              </select>
            </label>
            <label>
              KV cache{" "}
              <select
                disabled={active}
                value={prefs.kv}
                onChange={(e) => setPrefs({ kv: e.target.value })}
              >
                {[
                  "auto",
                  "fp16",
                  "int8",
                  "fp8",
                  "nvfp4",
                  "f32",
                  "k8v4",
                  "k8v5",
                ].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={active}
                checked={prefs.vision}
                onChange={(e) => setPrefs({ vision: e.target.checked })}
              />{" "}
              Vision
            </label>
            <div className="grow" />
            <button className="link row" onClick={() => go("Settings")}>
              <Icon name="sliders" size={15} /> GPU {prefs.gpu}
            </button>
          </div>
        ) : (
          <Folder s={s} run={run} />
        )}
        {active && (
          <p className="small row">
            Stop the running model to switch models or start a download.
            <Btn size="sm" onClick={() => run("stop")}>
              Stop model
            </Btn>
          </p>
        )}
        <section className="st-card collection">
          {list.length === 0 && (
            <div className="empty">
              <Icon name="models" size={36} />
              <h2>{query ? "No matches" : "Your library is empty"}</h2>
              <Btn
                onClick={() => {
                  search("");
                  setTab("Discover");
                }}
              >
                Browse models
              </Btn>
            </div>
          )}
          {list.map((m) =>
            tab === "Library" ? (
              <div key={m.file} className="pack row">
                <PackIcon name={m.name} />
                <div className="grow">
                  <strong className="crop" title={m.name}>
                    {m.name}
                  </strong>
                  <div className="small crop" title={m.file}>
                    {m.file}
                  </div>
                </div>
                <b>{gib(m.bytes)}</b>
                {actions(m)}
                <IconBtn
                  name="trash"
                  title="Remove from library"
                  disabled={active && m.file === s.engine.file}
                  onClick={() => forget(m)}
                />
              </div>
            ) : (
              <div key={m.file} className="pack row">
                <PackIcon name={m.file} />
                <div className="grow">
                  <strong title={m.file}>
                    {m.file.replace(/\.basalt$/, "")}
                  </strong>
                  <div className="small">
                    {m.repo.split("/")[0]} ·{" "}
                    {m.license === "other"
                      ? "Custom license"
                      : m.license.toUpperCase()}
                  </div>
                </div>
                <b>{gib(m.bytes)}</b>
                {owned(m) ? (
                  <Btn
                    size="sm"
                    icon="check"
                    onClick={() => {
                      setTab("Library");
                      search("");
                    }}
                  >
                    In library
                  </Btn>
                ) : (
                  <Btn
                    size="sm"
                    icon="download"
                    disabled={busy}
                    onClick={() => choose(m)}
                  >
                    Download
                  </Btn>
                )}
              </div>
            ),
          )}
        </section>
        <div className="small note">
          Model fit depends on VRAM, RAM, context and architecture.{" "}
          <button className="link" onClick={() => run("docs", "models")}>
            Read the Basalt model guide
          </button>
        </div>
        {choice && (
          <Dialog title="Download model" close={() => choose(null)}>
            <h3>{choice.file}</h3>
            <p>
              This pack needs {gib(choice.bytes)} of disk space. Check the
              hardware requirements and license on its model card before
              downloading.
            </p>
            <button
              className="link row"
              onClick={() => run("card", choice.file)}
            >
              <Icon name="link" size={16} />
              {choice.repo}
            </button>
            <div className="pack-summary">
              System RAM · {gib(s.device?.total)}
              {s.device?.gpus.map((g) => (
                <div key={g.index}>
                  {g.name} · {gib(g.vram * 2 ** 20)} VRAM
                </div>
              ))}
            </div>
            {s.device &&
              !s.device.gpus.some((g) => g.supported) &&
              !s.checks?.ok && (
                <div className="warning">
                  No compatible GPU was detected. Basalt needs an NVIDIA
                  Blackwell GPU with compute capability 12.0 and driver 580 or
                  newer.
                </div>
              )}
            <Folder s={s} run={run} />
            <div className="row actions">
              <Btn onClick={() => choose(null)}>Cancel</Btn>
              <div className="grow" />
              <Btn
                icon="download"
                variant="primary"
                onClick={() => {
                  run("download", choice.file);
                  choose(null);
                }}
              >
                Download {gib(choice.bytes)}
              </Btn>
            </div>
          </Dialog>
        )}
        {remove && (
          <Dialog title="Remove from library?" close={() => forget(null)}>
            <p>
              {remove.name} will stay on disk. You can import the file again.
            </p>
            <div className="row actions">
              <Btn onClick={() => forget(null)}>Cancel</Btn>
              <div className="grow" />
              <Btn
                variant="danger"
                onClick={() => {
                  run("forget", remove.file);
                  forget(null);
                }}
              >
                Remove
              </Btn>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  );
}
