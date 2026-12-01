import { createServer, type ServerResponse } from "node:http";
import { readRequestText } from "../../test/helpers/gateway-integration-fixtures.js";
import type { NoxilConfig } from "../config/types.noxil.js";
import { createNoxilTestState } from "../test-utils/noxil-test-state.js";
import { KERNEL_TEST_ENV } from "./test-helpers.env.js";
import { buildMockOpenAiResponsesProvider } from "./test-openai-responses-model.js";

export const createProductState = (label: string) =>
  createNoxilTestState({
    label,
    env: {
      ...KERNEL_TEST_ENV,
      VITEST: process.env.VITEST,
      NOXIL_TEST_MINIMAL_GATEWAY: undefined,
      NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
    },
  });

export function productModelConfig(
  workspace: string,
  provider: ReturnType<typeof buildMockOpenAiResponsesProvider>,
) {
  return {
    defaults: {
      workspace,
      skipBootstrap: true,
      model: { primary: provider.modelRef },
      models: {
        [provider.modelRef]: {
          agentRuntime: { id: "noxil" },
          params: { transport: "sse", openaiWsWarmup: false },
        },
      },
    },
    models: {
      mode: "replace",
      providers: {
        [provider.providerId]: { ...provider.config, request: { allowPrivateNetwork: true } },
      },
    },
  } satisfies {
    defaults: NonNullable<NoxilConfig["agents"]>["defaults"];
    models: NoxilConfig["models"];
  };
}

export function productProvider(
  errors: unknown[],
  handle: (body: string, response: ServerResponse, url?: string) => void | Promise<void>,
) {
  return createServer((request, response) => {
    void readRequestText(request)
      .then((body) => handle(body, response, request.url))
      .catch((error: unknown) => {
        errors.push(error);
        response.writeHead(500).end("fixture provider failed");
      });
  });
}
