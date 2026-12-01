import { describe, expect, it } from "vitest";
import { resolveNoxilIdClientChannel } from "./channel.js";

describe("Noxil ID client channel", () => {
  it("treats only handshake-attested direct loopback as the local operator", () => {
    expect(resolveNoxilIdClientChannel({ internal: { isLocalClient: true } })).toBe(
      "local_operator",
    );
    expect(resolveNoxilIdClientChannel({ internal: {} })).toBeUndefined();
    expect(resolveNoxilIdClientChannel(undefined)).toBeUndefined();
  });

  // Spec section 11 #7: relayed traffic arrives on the local host but is never direct loopback.
  it("never lets a relayed client act as the local operator", () => {
    expect(
      resolveNoxilIdClientChannel({
        internal: { isLocalClient: true, noxilIdPeerKey: `iroh:${"ab".repeat(32)}` },
      }),
    ).toBe("tunnel");
  });
});
