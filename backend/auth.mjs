import { accessRoutes } from "./access.mjs";
import { randomBytes, createHash } from "node:crypto";

export function createAuth(address, project, key, transport = fetch, adminAccount = "", members) {
  const configured = Boolean(project && /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(project)
    && (key?.startsWith("sb_publishable_") || key?.startsWith("eyJ")));
  const base = project?.replace(/\/$/, "") + "/auth/v1";
  const account = adminAccount.trim().toLowerCase();
  function isAdmin(user) {
    if (!account || !user?.id || user.is_anonymous) return false;
    if (!account.includes("@")) return user.id === account;
    return !!user.email_confirmed_at && user.email?.toLowerCase() === account;
  }
  const sessions = new Map();
  const pending = new Map();
  const resets = new Map();
  const callback = address + "/auth/callback";
  const challenge = verifier => createHash("sha256").update(verifier).digest("base64url");
  const random = () => randomBytes(32).toString("base64url");
  const api = async (path, options, token) => {
    const headers = {apikey:key, "Content-Type":"application/json"};
    if (token) headers.Authorization = "Bearer " + token;
    const res = await transport(base + path, {...options, headers, redirect:"error", signal:AbortSignal.timeout(10000)});
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw Object.assign(Error("Supabase request failed"), {status:res.status,code:data.error_code});
    }
    return res;
  };
  // A rotating refresh token must be exchanged only once across concurrent requests.
  async function renew(session) {
    if (!session.refreshToken || session.accessExpires > Date.now()+60000) return;
    if (!session.refreshing) {
      session.refreshing = (async () => {
        const response = await api("/token?grant_type=refresh_token", {
          method:"POST", body:JSON.stringify({refresh_token:session.refreshToken})
        });
        const data = await response.json();
        if (!data.access_token || !data.refresh_token || !(data.expires_in > 0) ||
            data.user?.id !== session.userId || (session.role === "admin" && !isAdmin(data.user))) {
          throw Object.assign(Error("Invalid session"), {status:401});
        }
        session.access_token = data.access_token;
        session.refreshToken = data.refresh_token;
        session.accessExpires = Date.now()+data.expires_in*1000;
      })().finally(() => { delete session.refreshing; });
    }
    await session.refreshing;
  }

  return async function authenticate(request, response) {
    const url = new URL(request.url, address);
    const cookies = request.headers.cookie || "";
    const id = cookies.match(/(?:^|; *)pilot=([\w-]{43})(?:;|$)/)?.[1];
    for (const store of [sessions,pending,resets]) {
      for (const [k,item] of store) if (item.expires <= Date.now()) store.delete(k);
    }
    const resetId = cookies.match(/(?:^|; *)pilot_reset=([\w-]{43})(?:;|$)/)?.[1];
    let session = sessions.get(id);
    if (session?.role === "user" && members && !members.active(session.userId)) {
      sessions.delete(id);
      session = undefined;
    }
    const cookie = (name,value,age) => name+"="+value+"; HttpOnly; SameSite=Lax; Path=/; Max-Age="+age;
    function finish(status, data, headers={}) {
      response.writeHead(status, {"Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Type":"application/json",...headers});
      response.end(JSON.stringify(data));
      return null;
    }
    const wantsAdmin = request.headers["x-pilot-role"] === "admin";
    async function establish(res, admin) {
      const {access_token,refresh_token,expires_in,user} = await res.json();
      if (!access_token || !user?.id || !(expires_in > 0)) throw Error();
      if (admin && !isAdmin(user)) return null;
      if (!admin && members && !members.register(user)) return null;
      const role = admin ? "admin" : "user";
      const age = refresh_token ? 12*3600 : Math.min(3600, Math.floor(expires_in));
      const token = random();
      sessions.delete(id);
      sessions.set(token,{access_token,role,userId:user.id,expires:Date.now()+age*1000,
        refreshToken:refresh_token,accessExpires:Date.now()+expires_in*1000});
      return cookie("pilot",token,age);
    }
    if (url.pathname === "/api/session") {
      return finish(200,{configured,resetPending:resets.has(resetId),signedIn:!!session,userId:session?.userId,role:session?.role});
    }
    if (url.pathname === "/auth/callback") {
      const state = cookies.match(/(?:^|; *)pilot_flow=([\w-]{43})(?:;|$)/)?.[1];
      const flow = pending.get(state);
      pending.delete(state);
      const clear = cookie("pilot_flow","",0);
      try {
        const code = url.searchParams.get("code");
        if (!flow || !code || request.method !== "GET") throw Error();
        const res = await api("/token?grant_type=pkce", {method:"POST",
          body:JSON.stringify({auth_code:code,code_verifier:flow.verifier})});
        if (flow.recovery) {
          const {user,access_token,expires_in} = await res.json();
          if (!user?.id || !access_token || !(expires_in > 0)) throw Error();
          const handle = random();
          const age = Math.min(600,Math.floor(expires_in));
          resets.delete(resetId);
          resets.set(handle,{userId:user.id,token:access_token,expires:Date.now()+age*1000});
          return finish(303,{}, {Location:"/?auth=reset","Set-Cookie":[clear,cookie("pilot_reset",handle,age)]});
        }
        const sessionCookie = await establish(res,flow.admin);
        if (!sessionCookie) return finish(303,{}, {Location:flow.admin ? "/?auth=denied" : "/?auth=blocked","Set-Cookie":clear});
        return finish(303,{}, {Location:"/?welcome=1","Set-Cookie":[clear,sessionCookie]});
      } catch {
        return finish(303,{}, {Location:"/?auth=failed","Set-Cookie":clear});
      }
    }
    const emailAction = ["/api/password","/api/signup","/api/recover","/api/reset"].includes(url.pathname);
    if (!emailAction && !["/api/login","/api/logout"].includes(url.pathname)) {
      if (session && (accessRoutes.has(url.pathname) || ["/api/run","/api/status","/api/members","/api/v1/me","/api/v1/me/preferences","/api/v1/me/onboarding","/api/v1/me/initialize","/api/v1/me/settings"].includes(url.pathname))) {
        const managing = url.pathname === "/api/members";
        if (managing && session.role !== "admin") return finish(403,{message:"Admin access required."});

        let stage = "session refresh";
        try {
          await renew(session);
          stage = "account verification";
          let result;
          try {
            result = await api("/user",{},session.access_token);
          } catch (error) {
            const transient = error.cause?.code || error.name === "TimeoutError" || error.status >= 500;
            if (!transient || !url.pathname.startsWith("/api/v1/me")) throw error;
            result = await api("/user",{},session.access_token);
          }
          const user = await result.json();
          if (user.id !== session.userId || (session.role === "admin" && !isAdmin(user))) {
            sessions.delete(id);
            return false;
          }
          if (!sessions.has(id) || (session.role === "user" && members && !members.active(user.id))) return false;
          if (url.pathname === "/api/v1/me/initialize") {
            const name = user.user_metadata?.full_name || user.user_metadata?.name;
            return {userId:user.id, name:typeof name === "string" ? name.trim().slice(0,100) || null : null};
          }
          return {role:session.role,userId:user.id};
        } catch (error) {
          if ([400,401,403].includes(error.status)) {
            sessions.delete(id);
            return false;
          }
          if (url.pathname.startsWith("/api/v1/me")) {
            const reason = error.status || error.cause?.code || error.name;
            return finish(503,{message:`Supabase ${stage} failed (${reason}). Please retry.`});
          }
          return finish(503,{message:"Could not reach Supabase. Check your connection and try again."});
        }
      }
      return !!session;
    }
    if (request.method !== "POST" || request.headers.origin !== address) return finish(403,{});
    if (url.pathname === "/api/logout") {
      sessions.delete(id);
      if (session) await api("/logout?scope=local",{method:"POST"},session.access_token).catch(()=>{});
      return finish(200,{},{"Set-Cookie":cookie("pilot","",0)});
    }
    if (!configured) return finish(503,{});
    if (emailAction) {
      if (request.headers["content-type"] !== "application/json") return finish(415,{});
      try {
        const chunks = [];
        let length = 0;
        for await (const chunk of request) {
          length += chunk.length;
          if (length > 8192) return finish(413,{});
          chunks.push(chunk);
        }
        const {email,password} = JSON.parse(Buffer.concat(chunks).toString());
        const reset = url.pathname === "/api/reset";
        const signup = url.pathname === "/api/signup";
        const recovery = url.pathname === "/api/recover";
        if (!reset && (typeof email !== "string" || !email.trim() || email.length > 320)) return finish(400,{});
        if (!recovery && (typeof password !== "string" || !password || password.length > 1024)) return finish(400,{});
        if ((reset || signup) && password.length < 8) return finish(400,{message:"Use at least 8 characters."});
        if (reset) {
          const grant = resets.get(resetId);
          if (!grant || grant.busy) return finish(401,{message:"Request a new reset link."});
          grant.busy = true;
          try {
            await api("/user",{method:"PUT",body:JSON.stringify({password})},grant.token);
          } finally { grant.busy = false; }
          for (const store of [sessions,resets]) {
            for (const [key,item] of store) if (item.userId === grant.userId) store.delete(key);
          }
          await api("/logout?scope=global",{method:"POST"},grant.token).catch(()=>{});
          return finish(200,{},{"Set-Cookie":cookie("pilot_reset","",0)});
        }
        if (signup || recovery) {
          const verifier = random(), state = random();
          const payload = {email:email.trim(),code_challenge:challenge(verifier),code_challenge_method:"s256"};
          if (signup) payload.password = password;
          const path = (signup ? "/signup" : "/recover")+"?redirect_to="+encodeURIComponent(callback);
          const result = await api(path,{method:"POST",body:JSON.stringify(payload)});
          if (signup && (await result.json()).access_token) return finish(200,{confirmed:true});
          pending.set(state,{verifier,admin:false,recovery,expires:Date.now()+3600000});
          return finish(200,{},{"Set-Cookie":cookie("pilot_flow",state,3600)});
        }
        const res = await api("/token?grant_type=password", {method:"POST",
          body:JSON.stringify({email:email.trim(),password})});
        const sessionCookie = await establish(res,wantsAdmin);
        if (!sessionCookie) return finish(403,{});
        return finish(200,{},{"Set-Cookie":sessionCookie});
      } catch (error) {
        if (error.status === 429) return finish(429,{message:"Too many attempts. Wait a few minutes and try again."});
        if (error.code === "email_not_confirmed") return finish(401,{message:"Confirm your email before signing in."});
        if (error.code === "weak_password") return finish(400,{message:"Choose a stronger password with letters, numbers and symbols."});
        if (error.code === "same_password") return finish(400,{message:"Choose a different password."});
        if (error.code === "email_address_not_authorized") return finish(400,{message:"Email delivery is restricted. Ask the admin to configure SMTP."});
        if (url.pathname === "/api/password" && error.status === 400) return finish(401,{});
        return finish(400,{message:"Request failed. Check your details and try again."});
      }
    }
    const state = random(), verifier = random();
    pending.set(state,{admin:wantsAdmin,verifier,expires:Date.now()+300000});
    const params = new URLSearchParams({provider:"google",redirect_to:callback,
      code_challenge:challenge(verifier),code_challenge_method:"s256"});
    return finish(200,{url:base+"/authorize?"+params},{"Set-Cookie":cookie("pilot_flow",state,300)});
  };
}
