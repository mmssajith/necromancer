import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";

// apps/api/dist → apps/web/dist
const webDir = process.env["WEB_DIR"] ?? fileURLToPath(new URL("../../web/dist", import.meta.url));

const app = await buildApp({ webDir, logger: true });
const port = Number(process.env["PORT"] ?? 3001);

try {
  await app.listen({ port, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
