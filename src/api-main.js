// Choose the probe before importing the API. Importing index starts routes,
// metrics and headless project initialization.
if (process.argv.includes("--require-noop")) {
  require("./audit-probe").start().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
} else if (process.env.DOPPLER_CONFIG === "cf") {
  throw new Error("DOPPLER_CONFIG=cf requires --require-noop");
} else {
  require("./index");
}
