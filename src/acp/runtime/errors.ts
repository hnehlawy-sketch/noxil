/** ACP runtime error exports wired to Noxil secret redaction. */
import { configureAcpErrorRedactor } from "@noxil/acp-core";
import { redactToolPayloadText } from "../../logging/redact.js";

// Core must import ACP errors and error text only through this barrel so the
// canonical redactor is configured first. It merges operator patterns with the
// defaults so custom logging policy cannot disable provider-token coverage.
configureAcpErrorRedactor(redactToolPayloadText);

export * from "@noxil/acp-core/runtime/errors";
export * from "@noxil/acp-core/runtime/error-text";
