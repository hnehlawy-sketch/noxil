import { describeSglangProviderDiscoveryContract } from "noxil/plugin-sdk/provider-test-contracts";

describeSglangProviderDiscoveryContract({
  load: () => import("./index.js"),
});
