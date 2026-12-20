import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "./strata/tokens.css";
import "./strata/components.css";
import "./strata/shell.css";
import "./strata/art.css";
import "./app.css";
import {
  Btn,
  Icon,
  IconBtn,
  mark,
  Dialog,
  Status,
  Progress,
  liveModel,
  modelName,
  modelLabels,
  running,
  phases,
} from "./common";
import { Chat } from "./chat";
import { Models, Setup } from "./models";
import { Settings, Monitor } from "./system";

const empty = () => ({ id: crypto.randomUUID(), title: "", messages: [] });
const defaults = {
  context: "auto",
  auth: "session",
  apiModels: [],
  apiDefaults: {},
  kv: "auto",
  port: 8080,
  gpu: "0",
  vision: false,
  ramGuard: 2048,
  maxTokens: 2048,
  prompt: "",
  temperature: null,
  theme: "light",
};
const pages = [
  ["Models", "models"],
  ["Download models", "download"],
  ["Monitor", "activity"],
  ["Settings", "settings"],
];
function App() {
  const [s, state] = useState(),
    [packs, catalog] = useState([]),
    [page, go] = useState("Setup");
  const [prefs, savePrefs] = useState(() => ({
    ...defaults,
    ...JSON.parse(localStorage.getItem("prefs") || "{}"),
  }));
  const [rail, collapse] = useState(false),
    [query, search] = useState(null),
    [remove, forget] = useState();
  const [chat, setChat] = useState(empty),
    [history, setHistory] = useState([]),
    [streaming, setStreaming] = useState(false);
  const [samples, record] = useState([]),
    [toast, setToast] = useState(""),
    [error, fail] = useState("");
  const incoming = useRef(),
    timer = useRef();
  const notice = (text) => {
    clearTimeout(timer.current);
    setToast(text);
    timer.current = setTimeout(() => setToast(""), 2700);
  };
  function setPrefs(patch) {
    savePrefs((p) => ({ ...p, ...patch }));
  }
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    localStorage.setItem("prefs", JSON.stringify(prefs));
  }, [prefs]);
  async function run(name, arg, propagate = false) {
    try {
      const answer = await window.studio.run(name, arg);
      if (answer.error) throw new Error(answer.error);
      if ((name === "modelsFolder" || name === "dataFolder") && answer.data)
        throw new Error(answer.data);
      return answer.data;
    } catch (err) {
      if (propagate) throw err;
      fail(err.message);
      return false;
    }
  }
  useEffect(() => {
    const off = window.studio.listen((envelope) => {
      if (envelope.delta) incoming.current?.(envelope.delta);
      if (envelope.state) state(envelope.state);
    });
    run("load").then((data) => {
      if (!data) return;
      state(data.state);
      catalog(data.packs);
      setHistory(data.history);
      go(data.state.ready ? "Models" : "Setup");
    });
    return off;
  }, []);
  useEffect(() => {
    const d = s?.device;
    if (d && !localStorage.getItem("lastGpu")) {
      const gpu = d.gpus.find((g) => g.supported);
      if (gpu) {
        setPrefs({ gpu: String(gpu.index) });
        localStorage.setItem("lastGpu", "1");
      }
    }
    if (d)
      record((old) => [
        ...old.filter((x) => x.time > d.time - 60000 && x.time < d.time),
        d,
      ]);
  }, [s?.device?.time]);
  const last = useRef();
  useEffect(() => {
    const prev = last.current;
    if (
      prev &&
      !s?.job &&
      !s?.error &&
      s?.library.items.some((m) => m.name + ".basalt" === prev)
    )
      notice("Model added to Library");
    last.current = s?.job?.label;
  }, [s?.job?.label]);
  function newChat() {
    if (streaming) {
      notice("Stop the current reply first.");
      return;
    }
    setChat(empty());
    go("Chat");
    search(null);
  }
  async function open(id) {
    if (streaming && id !== chat.id) {
      notice("Stop the current reply first.");
      return;
    }
    if (id !== chat.id) {
      const saved = await run("read", id);
      if (!saved) return;
      setChat(saved);
    }
    go("Chat");
  }
  async function saving(c) {
    if ((await run("save", c)) === false) return;
    setHistory((list) => [
      { id: c.id, title: c.title, time: c.time },
      ...list.filter((h) => h.id !== c.id),
    ]);
  }
  useEffect(() => {
    function key(e) {
      if (
        e.ctrlKey &&
        e.key === "n" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        newChat();
      }
      if (e.ctrlKey && e.key === "f") {
        e.preventDefault();
        collapse(false);
        search("");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [streaming]);
  if (!s)
    return (
      <div className="empty">
        <img src={mark} height="48" />
        {error || "Starting Basalt Studio…"}
      </div>
    );
  const shared = { s, run, go, prefs, setPrefs, notice, streaming };
  const e = s.engine,
    model = liveModel(e),
    active = running(e);
  const chats = history
    .filter((h) => h.title.toLowerCase().includes((query || "").toLowerCase()))
    .sort((a, b) => b.time - a.time);
  const problem = error || s.error || e.error;
  return (
    <div className="app" data-rail={rail}>
      <aside className="nav" aria-label="Main navigation">
        <div className="nav__top">
          {!rail && (
            <div className="nav__brand">
              <img src={mark} height="28" />
              Basalt Studio
            </div>
          )}
          <IconBtn
            name="panel"
            title={rail ? "Show sidebar" : "Hide sidebar"}
            onClick={() => collapse(!rail)}
          />
        </div>
        <div className="nav__scroll">
          <Btn
            className="nav-new"
            variant="primary"
            icon="new-chat"
            title="New chat"
            aria-label="New chat"
            onClick={newChat}
          >
            {!rail && "New chat"}
          </Btn>
          {!rail ? (
            <div>
              <div className="row searchline">
                {query === null ? (
                  <>
                    <div className="navgroup__label grow">Chats</div>
                    <IconBtn
                      name="search"
                      title="Search chats"
                      size={17}
                      onClick={() => search("")}
                    />
                  </>
                ) : (
                  <>
                    <input
                      className="st-input grow"
                      autoFocus
                      aria-label="Search chats"
                      value={query}
                      onChange={(ev) => search(ev.target.value)}
                      placeholder="Search chats…"
                      onKeyDown={(e) => e.key === "Escape" && search(null)}
                    />
                    <IconBtn
                      name="x"
                      title="Close search"
                      onClick={() => search(null)}
                    />
                  </>
                )}
              </div>
              <div className="navsessions">
                {chats.map((c) => (
                  <div key={c.id} className="row">
                    <button
                      className="navsession"
                      title={c.title}
                      aria-current={
                        page === "Chat" && chat.id === c.id ? "page" : undefined
                      }
                      onClick={() => open(c.id)}
                    >
                      <span className="navsession__title">{c.title}</span>
                    </button>
                    <IconBtn
                      name="trash"
                      title="Delete chat"
                      size={15}
                      disabled={streaming && chat.id === c.id}
                      onClick={() => forget(c)}
                    />
                  </div>
                ))}
                {!chats.length && (
                  <p className="small">
                    {history.length ? "No matching chats" : "No chats yet"}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <IconBtn
              name="search"
              title="Search chats"
              onClick={() => {
                search("");
                collapse(false);
              }}
            />
          )}
        </div>
        <div className="nav__foot">
          <button
            className="navitem engine"
            title={
              active
                ? phases[e.phase]
                : s.ready
                  ? "Choose a model"
                  : "Set up Basalt"
            }
            onClick={() =>
              go(active ? "Monitor" : s.ready ? "Models" : "Setup")
            }
          >
            <div className="indicator" data-active={!!e.online}>
              <Icon name="engine" />
            </div>
            {!rail && (
              <div className="grow">
                <strong className="crop">
                  {active
                    ? modelName(model) || "Local API"
                    : "Basalt " + s.version}
                </strong>
                <div className="small crop">
                  {s.job
                    ? s.job.step
                    : !s.ready
                      ? "Set up engine"
                      : phases[e.phase]}
                </div>
              </div>
            )}
          </button>
          {pages.map(([name, icon]) => (
            <button
              key={name}
              title={name}
              className="navitem"
              aria-current={page === name ? "page" : undefined}
              onClick={() => go(name)}
            >
              <Icon name={icon} />
              {!rail && <span className="navitem__text">{name}</span>}
            </button>
          ))}
        </div>
      </aside>
      <main className="main">
        <header className="st-header">
          <strong className="grow crop">
            {page === "Chat"
              ? chat.title || "New chat"
              : page === "Setup"
                ? "Get started"
                : page === "Models" || page === "Download models"
                  ? "Model manager"
                  : page === "Monitor"
                    ? "System activity"
                    : "Preferences"}
          </strong>
          {page === "Chat" ? (
            e.online ? (
              <select
                aria-label="Studio chat model"
                className="modelpick"
                value={e.modelId || ""}
                disabled={streaming || e.refreshing}
                onChange={(ev) => run("selectChat", ev.target.value)}
              >
                {!e.modelId && (
                  <option value="" disabled>
                    Choose chat model
                  </option>
                )}
                {e.models.map((row) => (
                  <option
                    key={row.id}
                    value={row.id}
                    disabled={["starting", "failed", "unloading"].includes(
                      row.status,
                    )}
                  >
                    {modelName(row)} · {modelLabels[row.status]}
                  </option>
                ))}
              </select>
            ) : (
              <button className="modelpick row" onClick={() => go("Models")}>
                <Icon name="models" size={16} />
                <span className="crop">
                  {active ? phases[e.phase] : "Choose model"}
                </span>
                <Icon name="chevron" size={14} />
              </button>
            )
          ) : (
            page !== "Monitor" && <Status engine={e} />
          )}
          {active && page !== "Monitor" && (
            <IconBtn name="stop" title="Stop API" onClick={() => run("stop")} />
          )}
          {active && page !== "Chat" && (
            <Btn icon="chat" size="sm" onClick={() => go("Chat")}>
              Chat
            </Btn>
          )}
          <IconBtn
            name={prefs.theme === "light" ? "moon" : "sun"}
            title="Switch theme"
            onClick={() =>
              setPrefs({ theme: prefs.theme === "light" ? "dark" : "light" })
            }
          />
        </header>
        {s.job && <Progress job={s.job} run={run} />}
        {problem && (
          <div className="error row" role="alert">
            <Icon name="warning" />
            <div className="grow">{problem}</div>
            {e.error && page !== "Monitor" && (
              <Btn size="sm" onClick={() => go("Monitor")}>
                View log
              </Btn>
            )}
            <IconBtn
              title="Dismiss"
              name="x"
              onClick={() =>
                error ? fail("") : run(s.error ? "dismiss" : "stop")
              }
            />
          </div>
        )}
        {page === "Setup" && <Setup {...shared} />}
        {(page === "Models" || page === "Download models") && (
          <Models
            key={page}
            downloads={page === "Download models"}
            {...shared}
            packs={packs}
          />
        )}
        {page === "Settings" && <Settings {...shared} />}
        {page === "Monitor" && <Monitor {...shared} samples={samples} />}
        <Chat
          {...shared}
          chat={chat}
          setChat={setChat}
          saving={saving}
          incoming={incoming}
          setStreaming={setStreaming}
          visible={page === "Chat"}
        />
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </main>
      {remove && (
        <Dialog title="Delete chat?" close={() => forget(null)}>
          <p>“{remove.title}” will be deleted from this computer.</p>
          <div className="row actions">
            <Btn onClick={() => forget(null)}>Cancel</Btn>
            <div className="grow" />
            <Btn
              variant="danger"
              onClick={async () => {
                if ((await run("delete", remove.id)) !== false) {
                  if (remove.id === chat.id) newChat();
                  setHistory((list) => list.filter((c) => c.id !== remove.id));
                }
                forget(null);
              }}
            >
              Delete chat
            </Btn>
          </div>
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
