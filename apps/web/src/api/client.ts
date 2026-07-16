import { createClient } from "@baa/api-client";

/** Same-origin in dev (Vite proxy) and when served behind daemon later. */
export const api = createClient({ baseUrl: "" });
