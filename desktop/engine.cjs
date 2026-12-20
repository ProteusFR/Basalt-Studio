const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { bin, childOptions, terminate } = require("./runtime.cjs");

const { apiDefaults, aliases, autoContext } = require("./api.cjs");

const { serverStatus, chatTarget } = require("./status.cjs");

function inspect(file) {
  function header(name) {
    const fd = fs.openSync(name, "r");
    try {
      const data = Buffer.alloc(64);
      const size = fs.fstatSync(fd).size;
      if (
        fs.readSync(fd, data, 0, 64, 0) !== 64 ||
        data.toString("ascii", 0, 8) !== "BASALTMF"
      )
        throw new Error("Choose a Basalt model pack (.basalt).");
      const version = data.readUInt32LE(8);
      if (![2, 3].includes(version))
        throw new Error(
          "This Basalt release accepts version 2 and 3 packs. Found version " +
            version +
            ".",
        );
      if (size < 65536 || BigInt(size) !== data.readBigUInt64LE(16))
        throw new Error("Incomplete file: " + name);
      return {
        size,
        version,
        index: data[24],
        extra: data[25],
        id: data.subarray(32),
      };
    } finally {
      fs.closeSync(fd);
    }
  }
  const first = header(file);
  if (first.index !== 0) throw new Error("Select part 01 of this pack.");
  let bytes = first.size;
  if (first.extra && (first.extra > 98 || !/-01\.basalt$/i.test(file)))
    throw new Error("A multipart model must start with NAME-01.basalt.");
  for (let i = 1; i <= first.extra; i++) {
    const name = file.replace(
      /01\.basalt$/i,
      String(i + 1).padStart(2, "0") + ".basalt",
    );
    const part = header(name);
    if (part.index !== i || !first.id.equals(part.id))
      throw new Error("Mismatched model part: " + name);
    bytes += part.size;
  }
  return {
    file,
    name: path.basename(file).replace(/\.basalt$/i, ""),
    bytes,
    parts: 1 + first.extra,
  };
}
function validInt(value, low, high, key) {
  if (!Number.isInteger(value) || value < low || value > high)
    throw new Error("Invalid " + key + ". Enter " + low + " to " + high + ".");
  return value;
}
function config(file, prefs, additional = []) {
  const { gpu, context, kv, port, vision } = prefs;
  if (
    !/^\d{1,2}(,\d{1,2})*$/.test(gpu) ||
    new Set(gpu.split(",")).size !== gpu.split(",").length
  )
    throw new Error("Enter GPU numbers such as 0 or 0,1.");
  const model = {
    gpu,
    ...(context === "auto"
      ? {}
      : { "max-context": validInt(context, 1024, 1048576, "context length") }),
    ...apiDefaults(prefs.apiDefaults),
    "fit-max-tokens": true,
  };
  if (
    !["auto", "int8", "fp16", "fp8", "nvfp4", "f32", "k8v4", "k8v5"].includes(
      kv,
    )
  )
    throw new Error("Invalid KV cache type.");
  if (kv !== "auto") model.kv = kv;
  if (gpu.includes(",")) model["gpu-mode"] = "peer";
  const lazy = file === null;
  const files = [...new Set(lazy ? additional : [file, ...additional])];
  if (!files.length) throw Error("Check at least one API model in Models.");
  const ids = aliases(files);
  const models = files.map((f, i) => ({ ...model, model: f, alias: ids[i] }));
  if (vision) models[0].vision = "dynamic";
  return {
    version: 2,
    models,
    server: {
      host: "127.0.0.1",
      port: validInt(port, 1024, 65535, "port"),
      ...(lazy ? { lazy: true } : {}),
    },
  };
}
function available(port) {
  return new Promise((ok, no) => {
    const test = net.createServer();
    test.once("error", () =>
      no(
        new Error(
          "Port " + port + " is unavailable. Select another port in Settings.",
        ),
      ),
    );
    test.listen(port, "127.0.0.1", () => test.close(ok));
  });
}
// Basalt attaches decode timings to the finish chunk, before the usage-only chunk.
async function stream(response, emit) {
  let tokensPerSecond = null;

  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try {
      const body = JSON.parse(text);
      message = body.error?.message || body.message || body.detail || text;
    } catch {}
    throw new Error(
      String(message).slice(0, 1000) ||
        "Basalt returned HTTP " + response.status,
    );
  }
  let pending = "",
    reason,
    usage;
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const value = line.slice(5).trim();
      if (value === "[DONE]") return { usage, reason, tokensPerSecond };
      const data = JSON.parse(value);
      if (data.error) throw new Error(data.error.message || data.error);
      const choice = data.choices?.[0];
      if (choice?.delta)
        emit({
          text: choice.delta.content || "",
          thinking: choice.delta.reasoning_content || "",
        });
      if (choice?.finish_reason) reason = choice.finish_reason;
      if (data.usage) usage = data.usage;
      const rate = data.timings?.predicted_per_second;
      if (Number.isFinite(rate) && rate > 0) tokensPerSecond = rate;
    }
  }
  throw new Error("The reply stream ended unexpectedly.");
}
class Engine {
  constructor(root, profile, onChange) {
    this.root = root;
    this.profile = profile;
    this.onChange = onChange;
    this.state = { phase: "idle" };
    this.logs = [];
  }
  set(patch) {
    Object.assign(this.state, patch);
    this.onChange();
  }
  log(text) {
    this.logs.push(
      ...String(text)
        .trim()
        .split(/\r?\n/)
        .map((s) => s.slice(-1500)),
    );
    this.logs = this.logs.slice(-120);
  }
  get url() {
    return "http://127.0.0.1:" + this.state.port;
  }
  get headers() {
    return this.key ? { Authorization: "Bearer " + this.key } : {};
  }
  async start(file, prefs, extraArgs = [], additional = [], savedKey = null) {
    if (this.child || this.starting)
      throw new Error("Stop the current server first.");
    this.starting = true;
    const generation = (this.generation = Symbol());
    this.logs = [];
    this.polling = null;
    this.lastPollError = null;
    const auth = prefs.auth ?? "session";
    const controller = (this.planner = new AbortController());
    this.state = { phase: "starting", file, port: prefs.port, auth };
    this.onChange();
    try {
      // A stopped process can still own the API port for a short time.
      if (this.closing) await this.closing;
      controller.signal.throwIfAborted();
      const cfg = config(file, prefs, additional);
      if (
        !["session", "fixed", "none"].includes(auth) ||
        (auth === "fixed" && !savedKey)
      )
        throw Error("Invalid API key settings.");
      this.state.modelId = file === null ? null : cfg.models[0].alias;
      this.state.models = cfg.models.map((m) => ({
        file: m.model,
        id: m.alias,
        status: "starting",
      }));
      this.onChange();
      if (prefs.context === "auto") {
        for (const model of cfg.models) {
          controller.signal.throwIfAborted();
          model["max-context"] = await autoContext(
            this.root,
            model,
            controller.signal,
            (line) => this.log(line),
          );
        }
      }
      await available(prefs.port);
      if (this.generation !== generation) return;
      const cfgPath = path.join(this.profile, "basalt_config.json");
      const keyPath = path.join(this.profile, "session.key");
      this.clearKey();
      this.key =
        auth === "none"
          ? null
          : auth === "fixed"
            ? savedKey
            : randomBytes(24).toString("hex");
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
      if (this.key) fs.writeFileSync(keyPath, this.key, { mode: 0o600 });
      const child = (this.child = spawn(
        bin(this.root),
        [
          "serve",
          "--config",
          cfgPath,
          ...(this.key ? ["--api-key-file", keyPath] : []),
          ...extraArgs,
        ],
        { ...childOptions(this.root), stdio: ["ignore", "pipe", "pipe"] },
      ));
      child.stdout.on("data", (s) => this.log(s));
      child.stderr.on("data", (s) => this.log(s));
      child.once("error", (e) => this.log(e.message));
      child.once("close", (code) => {
        if (this.child !== child) return;
        this.child = null;
        this.clearKey();
        this.cancel();
        clearInterval(this.timer);
        this.set({
          phase: "error",
          online: false,
          residentId: null,
          loadingId: null,
          error:
            "Basalt exited (" +
            code +
            "). " +
            (this.logs.slice(-3).join(" ").slice(-420) ||
              "Check the engine under Settings."),
        });
      });
      this.timer = setInterval(() => this.poll(generation), 800);
    } catch (e) {
      if (this.generation !== generation) return false;
      this.clearKey();
      this.set({ phase: "error", error: e.message });
      throw e;
    } finally {
      this.starting = false;
    }
  }
  async poll(id, force = false) {
    if ((!force && this.polling) || !this.child || id !== this.generation)
      return;
    const token = (this.polling = Symbol());
    const current = () =>
      this.polling === token && id === this.generation && this.child;
    try {
      const response = await fetch(this.url + "/v1/status", {
        headers: this.headers,
        signal: AbortSignal.timeout(4500),
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok)
        throw Error(
          "API status request failed (HTTP " + response.status + ").",
        );
      const data = await response.json();
      if (!current()) return;
      const status = serverStatus(this.state.models, data);
      if (!this.state.online) this.removeKeyFile();
      this.lastPollError = null;
      this.set({ ...status, ...chatTarget(status.models, this.state.modelId) });
    } catch (e) {
      if (current()) {
        if (this.lastPollError !== e.message) {
          this.log("Checking server: " + e.message);
          this.lastPollError = e.message;
        }
        if (this.state.online)
          this.set({
            phase: "reconnecting",
            online: false,
            residentId: null,
            loadingId: null,
            models: this.state.models.map((m) => ({ ...m, status: "unknown" })),
          });
      }
    } finally {
      if (this.polling === token) this.polling = null;
    }
  }
  selectChat(id) {
    if (this.request) throw Error("Wait for the current reply to finish.");
    const model = this.state.models?.find((m) => m.id === id);
    if (
      !this.state.online ||
      !model ||
      !["loaded", "unloaded", "loading", "asleep"].includes(model.status)
    )
      throw Error("This model is unavailable for chat.");
    this.set(chatTarget(this.state.models, id));
    return true;
  }
  async unload(id) {
    const generation = this.generation;
    const model = this.state.models?.find((m) => m.id === id);
    if (!this.state.online || model?.status !== "loaded")
      throw Error("This model is no longer loaded.");
    if (this.request) throw Error("Wait for the current reply to finish.");
    const res = await fetch(this.url + "/v1/unload", {
      method: "POST",
      headers: { ...this.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ model: id }),
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
    const data = await res.json();
    if (generation !== this.generation) return;
    await this.poll(generation, true);
    if (!res.ok)
      throw Error(
        data.error?.message ||
          "Could not unload. Wait for active requests to finish.",
      );
    return true;
  }
  cancel() {
    this.request?.abort();
  }
  removeKeyFile() {
    try {
      fs.unlinkSync(path.join(this.profile, "session.key"));
    } catch {}
  }
  clearKey() {
    this.removeKeyFile();
    this.key = null;
  }
  stop() {
    this.planner?.abort();
    this.generation = null;
    this.polling = null;
    this.cancel();
    clearInterval(this.timer);
    const child = this.child;
    this.child = null;
    if (child)
      this.closing = new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        timer.unref();
        child.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    terminate(child);
    this.clearKey();
    this.state = { phase: "idle" };
    this.onChange();
  }
  async chat({ messages, maxTokens, temperature, effort }, emit) {
    if (
      !this.state.online ||
      !this.state.modelId ||
      this.request ||
      !["loaded", "unloaded", "asleep"].includes(this.state.info?.status)
    )
      throw new Error(
        "Choose an available chat model and wait for any active reply to finish.",
      );
    const body = {
      model: this.state.modelId,
      messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: validInt(maxTokens, 1, 1048576, "output limit"),
    };
    if (temperature != null) {
      if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)
        throw new Error("Enter a temperature between 0 and 2.");
      body.temperature = temperature;
    }
    if (
      effort &&
      this.state.info?.reasoning?.supported_efforts?.includes(effort)
    )
      body.reasoning_effort = effort;
    const controller = (this.request = new AbortController());
    const live = new AbortController();
    // /status reports the combined generation speed of the local engine.
    let timer;
    const sample = async () => {
      try {
        const res = await fetch(this.url + "/status", {
          headers: this.headers,
          signal: AbortSignal.any([
            live.signal,
            controller.signal,
            AbortSignal.timeout(1400),
          ]),
          redirect: "error",
        });
        if (res.ok) {
          const status = await res.json();
          if (!live.signal.aborted && !controller.signal.aborted)
            emit({
              text: "",
              thinking: "",
              liveRate:
                status.busy && Number.isFinite(status.tokens_per_s)
                  ? status.tokens_per_s
                  : null,
            });
        }
      } catch {} // Telemetry must never interrupt a reply.
      if (!live.signal.aborted && !controller.signal.aborted)
        timer = setTimeout(sample, 550);
    };
    try {
      const res = await fetch(this.url + "/v1/chat/completions", {
        method: "POST",
        headers: { ...this.headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: "error",
      });
      if (res.ok) timer = setTimeout(sample, 400);
      return await stream(res, emit);
    } catch (e) {
      if (controller.signal.aborted) return { reason: "stopped" };
      throw e;
    } finally {
      clearTimeout(timer);
      live.abort();
      this.request = null;
    }
  }
}
module.exports = { inspect, config, available, stream, Engine };
