import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./app-types";
import { SAFE_METHODS } from "./origin-check";
import { bodySizeProblem } from "./receipts";

/** The most a state-changing request that takes no photo can send; the largest real one is a few KB. */
const MAX_FORM_BODY_BYTES = 64 * 1024;

/** The forms that take a photo: POST /scan, /services, /services/:id, /vehicles and /vehicles/:id. */
const UPLOAD_PATH = /^\/(scan|(services|vehicles)(\/[0-9]+)?)$/;

/**
 * Refuses an oversized request before anything reads its body. The upload forms are left to `refuseUploadSize`,
 * which allows for the photo: a new route that takes one must call that and be added to UPLOAD_PATH.
 */
export const bodyLimit = createMiddleware<AppEnv>(async (c, next) => {
  const isUpload = c.req.method === "POST" && UPLOAD_PATH.test(c.req.path);
  // With no body there's nothing to read, so no size to ask for.
  if (SAFE_METHODS.has(c.req.method) || isUpload || c.req.raw.body === null) return next();
  const status = bodySizeProblem(c.req.raw, MAX_FORM_BODY_BYTES);
  if (status !== null) return c.text(status === 413 ? "Content Too Large" : "Length Required", status);
  await next();
});
