import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import { dashboardData } from "./db";
import { dueSnapshot } from "./lib/due";
import { Dashboard } from "./views/Dashboard";

export function dashboardRoutes() {
  const routes = new Hono<AppEnv>();

  routes.get("/", async (c) => {
    const { vehicles, archivedCount } = await dashboardData(c.env.DB, c.get("userId"));
    const today = c.get("today");
    return c.html(<Dashboard vehicles={vehicles.map((v) => dueSnapshot(v, today))} archivedCount={archivedCount} />);
  });

  return routes;
}
