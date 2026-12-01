import "../test/helpers/postgres-pool-roots-preload.mjs";
import { setEnvironmentData } from "node:worker_threads";

const connection = new URL(import.meta.url).searchParams.get("connection");
if (!connection) {
  throw new Error("Database conformance preload requires a connection");
}
setEnvironmentData("noxil.test.workboard.connection", connection);
setEnvironmentData("noxil.test.state.conformance.connection", connection);
