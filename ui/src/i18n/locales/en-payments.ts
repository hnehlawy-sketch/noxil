import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enPayments = {
  payments: {
    title: "Allow this payment action?",
    body: "The browser agent wants to do something that looks like a payment. It waits until you decide.",
    action: "Action",
    waiting: "Waiting for you",
    allow: "Allow",
    deny: "Deny",
    working: "Sending your answer",
    allowed: "Allowed. The agent can retry once, within 10 minutes.",
    denied: "Denied. The agent was not allowed to continue.",
    expired: "This request is no longer waiting. It may have expired.",
    error: "Could not send your answer: {error}",
    loadError: "Could not check for payment requests: {error}",
    kind_card_number: "Entering a card number",
    kind_card_field: "Filling a card or bank field",
    kind_purchase_button: "Pressing a pay or buy button",
    kind_other: "Payment action",
    age: "Asked {time}",
  },
} satisfies TranslationMap;

export const registerPaymentsEnglish = Object.assign(
  () => Object.assign(en.payments, enPayments.payments),
  { catalog: enPayments },
);
