import { access, accessRoutes, youtubeAction } from "./access.mjs";
import { members } from "./members.mjs";
import { createAuth } from "./auth.mjs";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const env = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const port = Number(process.env.PILOTDAILY_PORT || 3000);
const hostname = "127.0.0.1";
const address = "http://" + hostname + ":" + port;
const webhook = new URL(process.env.N8N_WEBHOOK_URL || "http://localhost:5678/webhook-test/generate-short");
const allowedWebhookHosts = ["localhost", "127.0.0.1", "[::1]"];
if (!allowedWebhookHosts.includes(webhook.hostname) || !["http:", "https:"].includes(webhook.protocol) || webhook.username || webhook.password) {
  throw new Error("N8N_WEBHOOK_URL must be a local HTTP(S) webhook URL without embedded credentials.");
}

const resources = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/entry.js", ["entry.js", "text/javascript; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/fonts/manrope-latin.woff2", ["fonts/manrope-latin.woff2", "font/woff2"]],
]);
const users = members(fileURLToPath(new URL("../.pilot-members.json",import.meta.url)),webhook);
const authenticate = createAuth(address, process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, fetch, process.env.PILOTDAILY_ADMIN, users);

let inFlight = false;

function send(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

async function startRun(response, target) {
  if (inFlight) {
    send(response, 409, { message: "A run is already in progress. Check n8n before trying again." });
    return;
  }
  inFlight = true;
  try {
    const headers = { "Content-Type": "application/json" };
    if (process.env.WEBHOOK_SECRET) headers.Authorization = "Bearer " + process.env.WEBHOOK_SECRET;
    const upstream = await fetch(target, { method: "POST", headers, body: "{}", redirect: "error", signal: AbortSignal.timeout(240000) });
    if (!upstream.ok) {
      if (upstream.status === 404) {
        send(response, 404, { message: "Webhook unavailable. In n8n, check the Test URL and click Execute workflow before each test." });
      } else if ([401, 403].includes(upstream.status)) {
        send(response, 403, { message: "n8n rejected the webhook credentials. Check WEBHOOK_SECRET in the local app." });
      } else {
        send(response, 502, { uncertain: true, message: "n8n reported an error (HTTP " + upstream.status + "). Check the failed node and confirm the result in YouTube Studio before repeating the run." });
      }
      return;
    }

    const result = await upstream.json().catch(() => null);
    const receipt = Array.isArray(result) ? result[0] : result;
    if (typeof receipt?.videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(receipt.videoId)) {
      send(response, 502, { uncertain: true, message: "n8n responded without a confirmed video ID. Check Executions and YouTube Studio before running again." });
      return;
    }
    send(response, 200, { videoId: receipt.videoId, title: typeof receipt.title === "string" ? receipt.title.slice(0, 180) : "" });
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") {
      send(response, 503, { message: "Could not connect to n8n. Start it and verify that localhost:5678 opens on your Mac." });
    } else {
      send(response, 502, { uncertain: true, message: "The webhook connection ended without a confirmed receipt. Check n8n and YouTube Studio before running again." });
    }
  } finally {
    inFlight = false;
  }
}

createServer(async (request, response) => {
  if (request.headers.host !== hostname + ":" + port) {
    send(response, 403, { message: "Open PilotDaily using " + address + "." });
    return;
  }
  const pathname = request.url.split("?")[0];
  const signedIn = await authenticate(request, response);
  if (signedIn === null) return;
  if (!signedIn && pathname.startsWith("/api/")) {
    send(response, 401, {message: "Session expired. Sign in again."});
    return;
  }
  if (accessRoutes.has(pathname)) {
    if (!signedIn.userId) return send(response,401,{});
    if (request.method !== accessRoutes.get(pathname)) return send(response,405,{});
    if (request.method !== "GET" && request.headers.origin !== address) return send(response,403,{});
    const callback = pathname === "/api/v1/youtube/callback";
    const finishOAuth = outcome => {
      response.writeHead(303, {Location:"/?youtube=" + outcome + "#profile",
        "Cache-Control":"no-store", "Referrer-Policy":"no-referrer"});
      response.end();
    };
    try {
      if (pathname === "/api/v1/access") return send(response,200,await access(signedIn.userId));
      const params = new URL(request.url,address).searchParams;
      if (callback && (!params.get("code") || !params.get("state"))) return finishOAuth("cancelled");
      const result = await youtubeAction(signedIn.userId,pathname,params);
      if (callback) return finishOAuth(result.connected ? "connected" : "failed");
      return send(response,result.state === "profile_required" ? 403 : 200,result);
    } catch {
      if (callback) return finishOAuth("failed");
      return send(response,503,{message:"Account service unavailable. Try again."});
    }
  }
  if (["/api/v1/me","/api/v1/me/preferences","/api/v1/me/onboarding","/api/v1/me/initialize","/api/v1/me/settings"].includes(pathname)) {
    if (!signedIn.userId) return send(response,401,{});
    if (request.headers["x-profile-account"] && request.headers["x-profile-account"] !== signedIn.userId) {
      return send(response,409,{message:"Account changed. Refresh before editing."});
    }
    const key = process.env.IDENTITY_INTERNAL_KEY;
    if (!key) return send(response,503,{message:"Identity gateway key is missing."});
    const initialize = pathname === "/api/v1/me/initialize";
    if (initialize && request.method !== "POST") return send(response,405,{});
    const write = initialize || request.method === "PUT" || request.method === "PATCH";
    if (!write && request.method !== "GET") return send(response,405,{});
    if (write && (request.headers.origin !== address || request.headers["content-type"]?.split(";")[0] !== "application/json")) return send(response,403,{});
    try {
      const chunks = [];
      let size = 0;
      if (write) for await (const chunk of request) {
        size += chunk.length;
        if (size > 16384) return send(response,413,{});
        chunks.push(chunk);
      }
      const result = await fetch("http://127.0.0.1:8001" + pathname,{
        method: request.method, redirect:"error", signal:AbortSignal.timeout(5000),
        headers:{"X-Identity-Key":key,"X-Identity-User":signedIn.userId,"Content-Type":"application/json"},
        body:initialize ? JSON.stringify({full_name:signedIn.name}) : write ? Buffer.concat(chunks) : undefined
      });
      return send(response,result.status,await result.json());
    } catch {
      return send(response,503,{message:"Identity service unavailable."});
    }
  }
  if (pathname === "/api/members") {
    if (signedIn.role !== "admin") return send(response,403,{});
    if (request.method === "POST") {
      if (request.headers.origin !== address || request.headers["content-type"] !== "application/json") return send(response,403,{});
      try {
        let data = "";
        for await (const chunk of request) {
          data += chunk;
          if (data.length > 2048) return send(response,413,{});
        }
        users.update(JSON.parse(data));
      } catch (error) {
        return send(response,400,{message:error.code || error instanceof SyntaxError ? "Unable to save user." : error.message});
      }
    } else if (request.method !== "GET") return send(response,405,{});
    return send(response,200,{users:users.list()});
  }
  if (pathname === "/api/run" && request.method === "POST") {
    if (request.headers.origin !== address || request.headers["content-type"]?.split(";")[0] !== "application/json") {
      send(response, 403, { message: "Start runs from the local PilotDaily page." });
      return;
    }
    request.resume();
    let permissions;
    try {
      permissions = await access(signedIn.userId);
    } catch {
      return send(response,503,{message:"Profile verification unavailable."});
    }
    if (permissions.locked) {
      return send(response,403,{...permissions,message:"Complete your profile and connect YouTube first."});
    }
    // The legacy workflow uploads using its own fixed YouTube account.
    if (permissions.channel.channel_id !== process.env.N8N_YOUTUBE_CHANNEL_ID) {
      return send(response,403,{message:"Workflow is not configured for your connected channel."});
    }
    const target = users.route(signedIn);
    if (!target) return send(response,403,{message:"Ask your admin to assign your workflow."});
    await startRun(response,target);
    return;
  }
  if (pathname === "/api/status" && request.method === "GET") {
    const target = users.route(signedIn);
    send(response, 200, { pilotDailyLocal: true, assigned:!!target, testWebhook: target?.pathname.startsWith("/webhook-test/") });
    return;
  }
  const resource = resources.get(pathname);
  if (!resource || !["GET", "HEAD"].includes(request.method)) {
    send(response, 404, { message: "Page not found." });
    return;
  }
  try {
    const [file, contentType] = resource;
    const data = await readFile(fileURLToPath(new URL("../frontend/" + file, import.meta.url)));
    response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    send(response, 500, { message: "The frontend assets are unavailable." });
  }
}).listen(port, hostname, () => console.log("PilotDaily listening at " + address));
