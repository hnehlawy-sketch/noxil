import type {
  WebContentExtractionRequest,
  WebContentExtractionResult,
} from "noxil/plugin-sdk/web-content-extractor";
import { serveWorkerTasks } from "noxil/plugin-sdk/worker-task-server";
import { extractReadabilityContent } from "./web-content-extractor.runtime.js";

serveWorkerTasks<WebContentExtractionResult | null, WebContentExtractionRequest>(
  extractReadabilityContent,
);
