import path from "node:path";
import express, { type Express } from "express";

export function registerProductionSpa(app: Express, distPath: string): void {
  app.use(express.static(distPath));
  app.get("*", (request, response, next) => {
    // Unknown service endpoints must retain their 404, not return application HTML.
    if (/^\/(api|tiles|ws|healthz|readyz)(\/|$)/.test(request.path)) return next();
    return response.sendFile(path.join(distPath, "index.html"));
  });
}
