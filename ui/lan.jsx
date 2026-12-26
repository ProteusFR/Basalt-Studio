import { useState } from "react";
import { Btn, Icon } from "./common";

export function NetworkApi({ s, run, notice, monitor = false }) {
  const [picked, pick] = useState("");
  const [pending, setPending] = useState(false);
  const lan = s.lan;
  if (!lan || (monitor && !lan.enabled)) return null;
  const { enabled, active, choices, url, error } = lan;
  const selected = enabled
    ? lan.address
    : choices.some((n) => n.address === picked)
      ? picked
      : choices[0]?.address;
  const missing = !choices.some((n) => n.address === selected);
  const change = async (address) => {
    setPending(true);
    const ok = await run("lan", address);
    setPending(false);
    if (ok && address === null) notice("LAN sharing off");
  };
  const detail =
    error ||
    (!choices.length
      ? "Connect to a private IPv4 network to share the API."
      : active
        ? "Ready for clients on this subnet."
        : enabled
          ? "Start the API or load a model to share it."
          : "Studio will create a separate LAN key. Local API settings stay unchanged.");
  return (
    <section className="st-card lan-card">
      <div className="row">
        <Icon name="link" size={20} />
        <h2 className="grow">Serve on Local Network</h2>
        <span className="lan-badge" data-live={active}>
          {active
            ? "Live"
            : enabled
              ? error
                ? "Unavailable"
                : "Waiting"
              : "Off"}
        </span>
        <button
          type="button"
          className="lan-toggle"
          aria-label="Serve on Local Network"
          role="switch"
          aria-checked={enabled}
          disabled={pending || (!enabled && missing)}
          onClick={() => change(enabled ? null : selected)}
        >
          <span />
        </button>
      </div>
      <p className={error ? "lan-error" : ""} role="status">
        {detail}
      </p>
      {!monitor && (choices.length > 0 || enabled) && (
        <label className="lan-adapter">
          <span>Network adapter</span>
          <select
            aria-label="Network adapter"
            value={selected || ""}
            disabled={pending || (choices.length < 2 && !missing)}
            onChange={(e) => {
              pick(e.target.value);
              if (enabled) change(e.target.value);
            }}
          >
            {missing && (
              <option disabled value={selected || ""}>
                {selected} · unavailable
              </option>
            )}
            {choices.map((n) => (
              <option key={n.name + n.address} value={n.address}>
                {n.name} · {n.address}
              </option>
            ))}
          </select>
        </label>
      )}
      {enabled && (
        <div className="lan-copy">
          <div className="grow">
            {active ? (
              <>
                <div className="small">OpenAI base URL</div>
                <code>{url}</code>
              </>
            ) : (
              <strong>LAN key required</strong>
            )}
          </div>
          {active && (
            <Btn
              size="sm"
              icon="copy"
              onClick={async () => {
                if (await run("copy", url)) notice("LAN URL copied");
              }}
            >
              Copy LAN URL
            </Btn>
          )}
          <Btn
            size="sm"
            icon="shield"
            onClick={async () => {
              if (await run("copyLanKey")) notice("LAN key copied");
            }}
          >
            Copy LAN key
          </Btn>
        </div>
      )}
      {!monitor && (
        <p className="lan-hint">
          Use a trusted private network. HTTP traffic is unencrypted.{" "}
          {enabled &&
            (lan.persistent
              ? "The LAN key is saved for your Windows account. Turning sharing off or switching adapters revokes it."
              : "Key storage is unavailable. Sharing ends when you quit Studio.")}
        </p>
      )}
    </section>
  );
}
