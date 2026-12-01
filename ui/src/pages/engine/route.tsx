import { definePage } from "@openclaw/uirouter";
import { routePageSpec } from "../../app-route-paths.ts";
import type { SolidRouteProps } from "../../app-route-types.tsx";

export const page = definePage({
  ...routePageSpec("engine"),
  loader: () => null,
  component: () =>
    import("./engine-page.tsx").then((module) => ({
      renderSolid: (_props: SolidRouteProps<null>) => <module.EnginePage />,
    })),
});
