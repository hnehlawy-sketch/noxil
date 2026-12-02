import { definePage } from "@openclaw/uirouter";
import { routePageSpec } from "../../app-route-paths.ts";
import type { SolidRouteProps } from "../../app-route-types.tsx";

export const page = definePage({
  ...routePageSpec("overview"),
  loader: () => null,
  component: () =>
    import("./overview-page.tsx").then((module) => ({
      renderSolid: (_props: SolidRouteProps<null>) => <module.OverviewPage />,
    })),
});
