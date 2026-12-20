import { ModelPlan } from "./plan";
import { useState, useEffect } from "react";
import {
  Btn,
  Icon,
  IconBtn,
  Dialog,
  gib,
  bytes,
  running,
  Artwork,
  Hardware,
  StartApi,
  ModelStatus,
  modelName,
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
          <Btn
            onClick={() =>
              go(s.library.items.length ? "Models" : "Download models")
            }
            icon="models"
          >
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
function Folder({ s, run, changed }) {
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
      <Btn
        size="sm"
        disabled={!!s.job}
        onClick={async () => {
          if (await run("directory")) changed?.();
        }}
      >
        Change folder
      </Btn>
      {changed && (
        <IconBtn
          name="refresh"
          title="Rescan model folder"
          disabled={s.library.scanning}
          onClick={async () => {
            await run("scan");
            changed();
          }}
        />
      )}
      <IconBtn
        name="expand"
        title="Open models folder"
        onClick={() => run("modelsFolder")}
      />
    </div>
  );
}
export function Models({
  s,
  packs,
  run,
  go,
  prefs,
  setPrefs,
  downloads,
  streaming,
  notice,
}) {
  const tab = downloads ? "Discover" : "Library";
  const [query, search] = useState(""),
    [choice, choose] = useState(),
    [remove, forget] = useState();
  const [link, setLink] = useState(""),
    [remote, setRemote] = useState(null),
    [looking, busyLookup] = useState(false);
  const [cache, setCache] = useState(null);
  const catalog = remote ?? packs;
  const id = (p) => (remote ? p : p.file);
  const choiceId = choice && id(choice);
  const modelDir = s.library.dir;
  const checkingCache =
    choice && (cache?.choice !== choice || cache.dir !== modelDir);
  const hasCache = !checkingCache && cache?.found;
  useEffect(() => {
    if (!choice) {
      setCache(null);
      return;
    }
    let current = true;
    run("checkCache", choiceId).then((found) => {
      if (current) setCache({ choice, dir: modelDir, found });
    });
    return () => {
      current = false;
    };
  }, [choice, choiceId, modelDir]);
  const owned = (p) =>
    s.library.items.some(
      (m) =>
        (m.name + ".basalt").toLowerCase() === p.file.toLowerCase() &&
        p.bytes === m.bytes,
    );
  const partial = (p) => s.library.partials?.[p.file] || 0;
  const remaining = (p) => Math.max(0, p.bytes - partial(p));
  const tooLarge = (p) =>
    s.free != null && remaining(p) > 0 && s.free < remaining(p) + 64 * 2 ** 20;
  const needsSpace = choice && !owned(choice) && !hasCache && tooLarge(choice);
  const showLibrary = () => {
    search("");
    if (downloads) go("Models");
  };
  const list = (tab === "Library" ? s.library.items : catalog).filter((m) =>
    (m.name || m.file).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const active = running(s.engine),
    busy = !!s.job;
  async function lookup(event) {
    event.preventDefault();
    if (!link.trim() || looking) return;
    busyLookup(true);
    const result = await run("lookup", link.trim());
    busyLookup(false);
    if (result) {
      setRemote(result);
      search("");
      if (result.length === 1) choose(result[0]);
    }
  }
  const { applied, refreshing } = s.engine;
  const { context, kv, vision } = prefs;
  const ramGuard = prefs.ramGuard ?? 2048;
  const [hideGuardHelp, setHideGuardHelp] = useState(false);
  const dirty =
    active &&
    applied &&
    (applied.context !== context ||
      applied.kv !== kv ||
      applied.vision !== vision ||
      applied.ramGuard !== ramGuard);
  const apiBusy = streaming || s.engine.busy;
  const canRefresh =
    active &&
    !refreshing &&
    !apiBusy &&
    !s.engine.paused &&
    s.engine.online &&
    ["ready", "standby"].includes(s.engine.phase);
  async function refreshApi() {
    notice("");
    if (await run("refreshApi", { context, kv, vision, ramGuard }))
      notice("API refreshed");
  }
  const apiFiles = s.library.items.filter((m) =>
    prefs.apiModels.includes(m.file),
  );
  const served = (file) => s.engine.models?.find((m) => m.file === file);
  const actions = (model) => {
    const row = served(model.file);
    if (active) {
      if (!row) return <span className="small">Off API</span>;
      return (
        <>
          <ModelStatus model={row} />
          <Btn
            icon="chat"
            size="sm"
            disabled={
              streaming ||
              !s.engine.online ||
              refreshing ||
              ["starting", "failed", "unloading"].includes(row.status)
            }
            onClick={async () => {
              if (await run("selectChat", row.id)) go("Chat");
            }}
          >
            Chat
          </Btn>
        </>
      );
    }
    return !s.ready ? (
      <Btn size="sm" icon="engine" onClick={() => go("Setup")}>
        Set up
      </Btn>
    ) : (
      <Btn
        variant="primary"
        size="sm"
        icon="play"
        disabled={active || (busy && !s.job?.model)}
        onClick={async () => {
          if ((await run("start", { file: model.file, prefs })) !== false)
            go("Chat");
        }}
      >
        Load
      </Btn>
    );
  };
  return (
    <div className="page">
      <div className="content">
        <div className="row heading">
          <div className="grow">
            <h1>{tab === "Library" ? "Model library" : "Download models"}</h1>
            <p>Choose a Basalt pack or use a file you already have.</p>
          </div>
          <Btn
            icon="folder-plus"
            onClick={async () => {
              if (await run("import")) {
                showLibrary();
              }
            }}
          >
            Import .basalt
          </Btn>
        </div>
        {!!s.queue?.length && (
          <section className="st-card">
            <div className="row wrap">
              <strong className="grow">
                {s.paused ? "Paused" : "Waiting"} · {s.queue.length}
              </strong>
              {s.paused && (
                <Btn
                  size="sm"
                  onClick={() => run("queue", { action: "resume" })}
                >
                  Resume queue
                </Btn>
              )}
              <button
                className="link"
                onClick={() => run("queue", { action: "clear" })}
              >
                Clear waiting
              </button>
            </div>
            {s.queue.map((file, i) => (
              <div className="row" key={file}>
                <span className="crop grow" title={file}>
                  {i + 1}. {file}
                </span>
                {i > 0 && (
                  <button
                    className="link"
                    onClick={() => run("queue", { action: "first", file })}
                  >
                    Move first
                  </button>
                )}
                <button
                  className="link"
                  onClick={() => run("queue", { action: "remove", file })}
                >
                  Remove
                </button>
              </div>
            ))}
            <div className="small">
              Downloads run one at a time. Closing Studio clears this list.
              Partial files can be resumed later.
            </div>
          </section>
        )}
        <div className="row wrap filters">
          <div className="st-tabs">
            {["Library", "Discover"].map((t, i) => (
              <button
                className="st-tab"
                aria-selected={tab === t}
                key={t}
                onClick={() => {
                  if (t === "Library") showLibrary();
                  else go("Download models");
                  search("");
                }}
              >
                {t} · {i ? catalog.length : s.library.items.length}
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
        <Folder s={s} run={run} changed={showLibrary} />
        {s.library.scanning && (
          <div className="small" role="status">
            Scanning for Basalt packs…
          </div>
        )}
        {s.library.unavailable && (
          <div className="warning">
            This folder is unavailable. Reconnect the drive or choose another
            folder.
          </div>
        )}
        {!!s.library.skipped && (
          <div className="small">
            Skipped {s.library.skipped} missing, unreadable or incomplete items.
          </div>
        )}
        {tab === "Discover" && (
          <form className="row hf" onSubmit={lookup}>
            <Icon name="link" size={17} />
            <input
              className="grow"
              aria-label="Hugging Face model link"
              placeholder="Hugging Face link or owner/repository"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            {remote && (
              <Btn
                size="sm"
                onClick={() => {
                  setRemote(null);
                  setLink("");
                  search("");
                }}
              >
                Show catalog
              </Btn>
            )}
            <Btn
              type="submit"
              size="sm"
              variant="primary"
              disabled={!link.trim() || looking}
            >
              {looking ? "Checking…" : "Find packs"}
            </Btn>
          </form>
        )}
        {tab === "Discover" && remote && (
          <div className="small">
            Public .basalt files from {remote[0]?.repo}. Only download packs
            from publishers you trust.
          </div>
        )}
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
                disabled={!!refreshing}
                title="Auto checks GPU memory for each model and uses 8K if the planner is unavailable."
                aria-label="Context"
                value={prefs.context}
                onChange={(e) =>
                  setPrefs({
                    context:
                      e.target.value === "auto" ? "auto" : +e.target.value,
                  })
                }
              >
                <option value="auto">Auto</option>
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
                disabled={!!refreshing}
                aria-label="KV cache"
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
            <label
              className="guardSetting"
              onMouseEnter={() => setHideGuardHelp(false)}
              onFocus={() => setHideGuardHelp(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setHideGuardHelp(true);
              }}
            >
              <span className="guardLabel">RAM guard</span>
              <input
                className="st-input ramGuard"
                aria-label="RAM guard (MiB)"
                aria-describedby="ramGuardHelp"
                inputMode="numeric"
                placeholder="2048"
                disabled={!!refreshing}
                value={prefs.ramGuard ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  if (/^[0-9]*$/.test(value) && Number(value) <= 1048576)
                    setPrefs({ ramGuard: value === "" ? null : Number(value) });
                }}
                onBlur={() => {
                  if (prefs.ramGuard == null) setPrefs({ ramGuard: 2048 });
                }}
              />
              MiB
              <span role="tooltip" id="ramGuardHelp" hidden={hideGuardHelp}>
                How much system RAM Basalt tries to keep free for Windows and
                other apps. If free RAM falls below this value, Basalt can warn
                you or stop a request. Lower values leave less room for Windows.
                The default is 2048 MiB. Set 0 to disable the guard.
              </span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!!refreshing}
                checked={prefs.vision}
                onChange={(e) => setPrefs({ vision: e.target.checked })}
              />{" "}
              Vision
            </label>
            <Btn
              size="sm"
              icon="refresh"
              variant={dirty ? "primary" : "secondary"}
              title={
                active
                  ? "Apply these settings by restarting the local API on the same port"
                  : "Start the API or load a model first"
              }
              disabled={!canRefresh}
              onClick={refreshApi}
            >
              {refreshing ? "Refreshing…" : "Refresh API"}
            </Btn>
            <div className="grow" />
            <button className="link row" onClick={() => go("Settings")}>
              <Icon name="sliders" size={15} /> GPU {prefs.gpu}
            </button>
          </div>
        ) : null}
        {tab === "Library" && ramGuard !== 2048 && (
          <div className="small" role="status">
            {ramGuard === 0
              ? "RAM guard disabled. Windows may freeze if memory runs out."
              : ramGuard < 2048
                ? "A lower guard leaves less RAM for Windows and may cause slowdowns."
                : "A higher guard leaves less RAM available to Basalt."}{" "}
            <button
              className="link"
              disabled={!!refreshing}
              onClick={() => setPrefs({ ramGuard: 2048 })}
            >
              Reset to 2048 MiB
            </button>
          </div>
        )}
        {tab === "Library" && !active && s.library.items.length > 0 && (
          <div className="apiHint row">
            <Icon name="layers" size={18} />
            <div className="grow">
              <strong>Local API · {apiFiles.length} selected</strong>
              <div className="small">
                {apiFiles.length
                  ? "Start API loads each model on its first request. Use Load below to start chatting immediately."
                  : "Check API beside the models you want available. Start API waits for the first request to load weights."}
                {prefs.vision &&
                  apiFiles.length > 0 &&
                  " Vision applies to " +
                    apiFiles[0].name +
                    " when starting the API."}
              </div>
            </div>
            <Btn
              size="sm"
              onClick={() =>
                setPrefs({
                  apiModels:
                    apiFiles.length === s.library.items.length
                      ? []
                      : s.library.items.map((m) => m.file),
                })
              }
            >
              {apiFiles.length === s.library.items.length
                ? "Clear all"
                : "Select all"}
            </Btn>
            {s.ready ? (
              <StartApi s={s} prefs={prefs} run={run} go={go} />
            ) : (
              <Btn size="sm" onClick={() => go("Setup")}>
                Set up engine
              </Btn>
            )}
          </div>
        )}
        {active && (
          <div className="apiHint row">
            <Icon name="engine" size={18} />
            <div className="grow">
              <strong>
                {refreshing
                  ? "Refreshing API…"
                  : dirty
                    ? "Changes pending"
                    : "Local API"}
              </strong>
              <div className="small" role="status">
                {refreshing
                  ? s.engine.waiting
                    ? "Waiting for active requests to finish…"
                    : "Restarting Basalt with the same API key and port…"
                  : apiBusy
                    ? "Wait for active requests to finish before refreshing."
                    : s.engine.paused
                      ? "Resume the paused API before refreshing."
                      : dirty
                        ? "Refresh API to apply these settings. The server will restart briefly."
                        : "Refresh API restarts Basalt on the same port with the same key."}
                {vision &&
                  s.engine.models?.length > 1 &&
                  !refreshing &&
                  " Vision applies to " + modelName(s.engine.models[0]) + "."}
                {dirty && !refreshing && (
                  <>
                    {" "}
                    <button className="link" onClick={() => setPrefs(applied)}>
                      Undo changes
                    </button>
                  </>
                )}
              </div>
            </div>
            <Btn size="sm" onClick={() => go("Monitor")}>
              Monitor
            </Btn>
            <Btn icon="stop" size="sm" onClick={() => run("stop")}>
              Stop API
            </Btn>
          </div>
        )}
        <section className="st-card collection">
          {list.length === 0 && (
            <div className="empty">
              <Icon name="models" size={36} />
              <h2>{query ? "No matches" : "Your library is empty"}</h2>
              <Btn
                onClick={() => {
                  search("");
                  go("Download models");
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
                    {m.external ? "Imported · " : ""}
                    {m.file}
                  </div>
                </div>
                <b>{gib(m.bytes)}</b>
                {!active && (
                  <label className="apiCheck">
                    <input
                      type="checkbox"
                      aria-label={"Include " + m.name + " in API"}
                      checked={prefs.apiModels.includes(m.file)}
                      onChange={(ev) =>
                        setPrefs({
                          apiModels: ev.target.checked
                            ? [...prefs.apiModels, m.file]
                            : prefs.apiModels.filter((f) => f !== m.file),
                        })
                      }
                    />
                    API
                  </label>
                )}
                <ModelPlan
                  {...{ s, run, prefs, setPrefs, active, notice }}
                  model={m}
                />
                {actions(m)}
                <IconBtn
                  name="trash"
                  title="Remove from library"
                  disabled={active && !!served(m.file)}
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
                      showLibrary();
                    }}
                  >
                    In library
                  </Btn>
                ) : (
                  <Btn
                    size="sm"
                    icon="download"
                    disabled={
                      (busy && !s.job?.model) ||
                      s.job?.label === m.file ||
                      s.queue?.includes(m.file)
                    }
                    onClick={() => choose(m)}
                  >
                    {s.queue?.includes(m.file)
                      ? "Queued"
                      : s.job?.label === m.file
                        ? "In progress"
                        : partial(m)
                          ? "Resume"
                          : "Download"}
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
              {partial(choice)
                ? bytes(partial(choice)) +
                  " saved. " +
                  bytes(remaining(choice)) +
                  " remaining. "
                : "Downloading this pack needs " +
                  gib(choice.bytes) +
                  " of disk space. "}
              Check the hardware requirements and license on its model card
              before downloading.
            </p>
            <button
              className="link row"
              onClick={() => run("card", id(choice))}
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
            {hasCache && !owned(choice) && (
              <p>
                Studio found a possible match in the Hugging Face cache. It
                will verify the file and use it in place if it matches.
                Otherwise, Studio will try to download the pack.
              </p>
            )}
            {!checkingCache && needsSpace && (
              <div className="warning">
                Not enough free space. Choose a folder on another drive.
              </div>
            )}
            <div className="row actions">
              <Btn onClick={() => choose(null)}>Cancel</Btn>
              <div className="grow" />
              <Btn
                icon="download"
                disabled={
                  (busy && !s.job?.model) ||
                  s.library.scanning ||
                  checkingCache ||
                  needsSpace
                }
                variant="primary"
                onClick={() => {
                  if (owned(choice)) showLibrary();
                  else run("download", id(choice));
                  choose(null);
                }}
              >
                {owned(choice)
                  ? "In library"
                  : checkingCache
                    ? "Checking cache…"
                    : s.job?.model || s.paused
                      ? "Add to queue"
                      : hasCache
                        ? "Verify cached pack"
                        : partial(choice)
                          ? "Resume download"
                          : "Download " + gib(choice.bytes)}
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
