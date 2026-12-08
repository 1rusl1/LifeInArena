"use strict";
const { service } = require("../src/server.cjs");

service({ host: "127.0.0.1", port: 0, uiOnly: true })
  .then((app) => {
    console.log(`Песочница моделей: http://127.0.0.1:${app.port}/client/model-viewer.html`);
    process.once("SIGINT", () => app.close());
    process.once("SIGTERM", () => app.close());
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
