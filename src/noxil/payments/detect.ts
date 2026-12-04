/** Spending guard for computer.invoke (Hani's rule: no spending by default; any browser action that submits
 *  payment fields, checks out or confirms a purchase always asks the user first).
 *  Detection is deliberately conservative: it looks at every string in the action params, because actions
 *  are addressed by element refs and the visible label may live in any string field. A false positive costs
 *  one extra tap for the user; a miss could spend money. */
export type PaymentSignal = { kind: "card-number" | "card-field" | "purchase-button"; sample: string };

const NON_ACTING = new Set(["screenshot", "screen.snapshot", "scroll", "wait", "mouse_move", "move", "cursor_position", "__close_execution"]);

const PURCHASE_WORDS = [
  /\b(pay(?:\s+now)?|pay\s+with|place\s+(?:your\s+)?order|complete\s+(?:the\s+)?(?:purchase|order|payment)|confirm\s+(?:the\s+)?(?:purchase|payment|order)|buy\s+now|purchase|submit\s+payment|checkout|check\s+out|subscribe|donate|start\s+(?:my\s+)?(?:free\s+)?trial|upgrade\s+now)\b/i,
  /(ادفع|الدفع|إتمام\s*الشراء|اتمام\s*الشراء|تأكيد\s*(?:الطلب|الدفع|الشراء)|اشتر|شراء\s*الآن|اشترك|تبرع)/,
];
const CARD_FIELD_WORDS = /\b(cvv|cvc|cvn|card\s*number|security\s*code|expir(?:y|ation)|card\s*holder|iban|routing\s*number)\b|(رقم\s*البطاقة|رمز\s*الأمان)/i;

function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function collectStrings(v: unknown, out: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) collectStrings(x, out, depth + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v)) collectStrings(x, out, depth + 1);
}

export function detectPaymentAction(command: string, params: Record<string, unknown>): PaymentSignal | null {
  if (command !== "computer.act") return null;
  const action = typeof params.action === "string" ? params.action : "";
  if (NON_ACTING.has(action)) return null;
  const strings: string[] = [];
  collectStrings(params, strings);
  for (const s of strings) {
    const compact = s.replace(/[\s-]/g, "");
    if (/^\d{13,19}$/.test(compact) && luhn(compact)) return { kind: "card-number", sample: "card number" };
  }
  for (const s of strings) {
    if (CARD_FIELD_WORDS.test(s)) return { kind: "card-field", sample: s.slice(0, 40) };
  }
  for (const s of strings) {
    if (s.length <= 200 && PURCHASE_WORDS.some((re) => re.test(s))) return { kind: "purchase-button", sample: s.slice(0, 40) };
  }
  return null;
}
