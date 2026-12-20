const test = require("node:test"),
  assert = require("node:assert/strict");
const { config } = require("../desktop/engine.cjs");
const prefs = {
  context: 8192,
  kv: "auto",
  port: 8080,
  gpu: "0",
  idleMinutes: 5,
  profiles: {
    B: {
      context: "auto",
      kv: "fp8",
      ramGuard: 0,
      apiDefaults: { temperature: 0 },
    },
  },
};
test("profiles and idle unload apply independently across lazy and direct starts", () => {
  for (const file of ["A", null]) {
    const [a, b] = config(file, prefs, ["A", "B"]).models;
    assert.equal(a["max-context"], 8192);
    assert.equal(b["max-context"], undefined);
    assert.equal(a["idle-unload"], 300);
    assert.equal(b["idle-unload"], 300);
    assert.equal(b.temperature, 0);
    assert.equal(b["ram-reserve-mib"], 0);
    assert.equal(b.kv, "fp8");
  }
  assert.throws(() => config("A", { ...prefs, idleMinutes: -1 }));
});
