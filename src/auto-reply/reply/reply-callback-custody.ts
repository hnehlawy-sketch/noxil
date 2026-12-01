// Callback custody follows source copies, independently of one-shot ingress adoption.
export const replyCallbackCustody = Symbol.for("noxil.replyCallbackCustody");
export type ReplyCallbackCustodyBinding = {
  [replyCallbackCustody]?: { retain: () => () => void };
};
