const { apiDefaults } = require("./api.cjs");
const { config } = require("./engine.cjs");
function portable(p) {
  const {
    context,
    kv,
    ramGuard,
    vision,
    gpu,
    port,
    idleMinutes = 0,
    theme,
    accent = "",
    temperature,
    maxTokens,
    apiDefaults: api,
  } = p;
  if (
    !["light", "dark"].includes(theme) ||
    typeof accent !== "string" ||
    !/^($|#[0-9a-f]{6}$)/i.test(accent) ||
    typeof vision !== "boolean" ||
    typeof gpu !== "string" ||
    !Number.isInteger(ramGuard) ||
    !Number.isInteger(maxTokens) ||
    maxTokens < 1 ||
    maxTokens > 1048576 ||
    !(
      context === "auto" ||
      (Number.isInteger(context) &&
        context >= 2048 &&
        Number.isInteger(Math.log2(context)))
    ) ||
    ![0, 1, 5, 10, 15, 30, 60, 120].includes(idleMinutes) ||
    !(
      temperature === null ||
      (Number.isFinite(temperature) && temperature >= 0 && temperature <= 2)
    ) ||
    !api ||
    typeof api !== "object" ||
    Array.isArray(api)
  )
    throw Error("Invalid Studio preferences.");
  config("preview.basalt", {
    context,
    kv,
    ramGuard,
    vision,
    gpu,
    port,
    idleMinutes,
  });
  return {
    context,
    kv,
    ramGuard,
    vision,
    gpu,
    port,
    idleMinutes,
    theme,
    accent,
    temperature,
    maxTokens,
    apiDefaults: apiDefaults(api),
  };
}
function newer(current, tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) return false;
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(current);
  if (!match) return false;
  const a = match[1].split(".").map(Number),
    b = tag.slice(1).split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] > a[i];
  return !!match[2];
}
function transcript(chat) {
  return (
    "# " +
    chat.title +
    "\n\n" +
    chat.messages
      .map(
        (m) =>
          "## " +
          (m.role === "user" ? "You" : "Assistant") +
          "\n\n" +
          (m.image ? "[Image omitted]\n\n" : "") +
          m.text,
      )
      .join("\n\n") +
    "\n"
  );
}
// Chromium uppercases the drive letter in file URLs, while Node keeps the case
// the app was started with. Everything after the drive must still match exactly.
const drive = (url) =>
  url?.replace(/^file:\/\/\/[a-z]:/i, (start) => start.toLowerCase());
const samePage = (url, expected) => drive(url) === drive(expected);

module.exports = { portable, newer, samePage, transcript };
