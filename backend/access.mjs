export const accessRoutes = new Map([
  ["/api/v1/access", "GET"],
  ["/api/v1/youtube/connect", "POST"],
  ["/api/v1/youtube/callback", "GET"],
  ["/api/v1/youtube/disconnect", "DELETE"],
]);

async function internal(userId, port, path, method = "GET", body) {
  const key = process.env.IDENTITY_INTERNAL_KEY;
  if (!key) throw Error("Missing gateway key");
  const result = await fetch("http://127.0.0.1:" + port + path, {
    method, redirect: "error", signal: AbortSignal.timeout(25000),
    headers: {"X-Identity-Key": key, "X-Identity-User": userId, "Content-Type": "application/json"},
    body: body && JSON.stringify(body)
  });
  if (!result.ok) throw Error("Service unavailable");
  return result.json();
}

export async function access(userId, call = internal) {
  const profile = await call(userId, 8001, "/api/v1/me/onboarding");
  if (profile.completed !== true) {
    return {state:"profile_required", canBrowse:false, locked:true, missing:profile.missing};
  }
  try {
    const channel = await call(userId, 8002, "/status");
    if (channel.connected && channel.channel_id) {
      return {state:"ready", canBrowse:true, locked:false, channel};
    }
    return {state:"youtube_required", canBrowse:true, locked:true};
  } catch {
    return {state:"youtube_unavailable", canBrowse:true, locked:true};
  }
}

export async function youtubeAction(userId, path, params) {
  if (path === "/api/v1/youtube/disconnect") {
    return internal(userId, 8002, "/disconnect", "DELETE");
  }
  const profile = await internal(userId, 8001, "/api/v1/me/onboarding");
  if (!profile.completed) return {state:"profile_required", missing:profile.missing};
  if (path === "/api/v1/youtube/connect") return internal(userId, 8002, "/connect", "POST");
  return internal(userId, 8002, "/callback", "POST", {
    code:params.get("code"), state:params.get("state")
  });
}
