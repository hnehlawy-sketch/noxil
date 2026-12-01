import { createNoxilStateSchemaEnsurer } from "./noxil-state-feature-schema-ensure.js";

export const ensureAgentProvenanceSchema = createNoxilStateSchemaEnsurer({
  table: "agent_provenance",
  operationLabel: "agent-provenance.schema.ensure",
});
