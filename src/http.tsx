import type { Context } from "hono";
import type { AppEnv } from "./app-types";
import { bodySizeProblem, MAX_UPLOAD_REQUEST_BYTES } from "./receipts";
import { NotFound } from "./views/NotFound";
import { PhotoTooLarge } from "./views/PhotoTooLarge";

/** 404 for anything missing or not the user's, so other users' records stay invisible. */
export const notFound = (c: Context<AppEnv>) => c.html(<NotFound />, 404);

/** The response refusing an upload for its size, or null to go ahead. Call it before parsing the body. */
export function refuseUploadSize(c: Context<AppEnv>) {
  const status = bodySizeProblem(c.req.raw, MAX_UPLOAD_REQUEST_BYTES);
  if (status === null) return null;
  return status === 413 ? c.html(<PhotoTooLarge />, 413) : c.text("Length Required", 411);
}

/** A positive integer id from a query or form value, or null. */
export const idOf = (s: unknown) => (typeof s === "string" && /^\d+$/.test(s) ? Number(s) : null);
