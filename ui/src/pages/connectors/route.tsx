import { definePage } from "@openclaw/uirouter";
import { routePageSpec } from "../../app-route-paths.ts";
import type { SolidRouteProps } from "../../app-route-types.tsx";

export const page = definePage({
  ...routePageSpec("connectors"),
  loader: () => null,
  component: () =>
    import("./connectors-page.tsx").then((module) => ({
      renderSolid: (_props: SolidRouteProps<null>) => <module.ConnectorsPage mode="connectors" />,
    })),
});
