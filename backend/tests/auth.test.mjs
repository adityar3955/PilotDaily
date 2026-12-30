import {test} from "node:test";
import assert from "node:assert/strict";
import {createAuth} from "../auth.mjs";

test("Google login needs a matching browser flow and accepted Supabase exchange", async () => {
  const origin = "http://127.0.0.1:3182";
  const auth = createAuth(origin,"https://example.supabase.co","sb_publishable_test",async (url,opts) => {
    if (url.includes("/token?")) {
      const body = JSON.parse(opts.body);
      assert.equal(body.auth_code,"valid");
      assert.ok(body.code_verifier);
      return Response.json({user:{id:"user1"},access_token:"test",expires_in:3600});
    }
    assert.equal(opts.headers.Authorization,"Bearer test");
    return Response.json({id:"user1"});
  },"user1");
  async function call(url,cookie="",method="GET",handler=auth) {
    const result = {};
    result.allowed = await handler({url,method,headers:{origin,cookie,"x-pilot-role":"admin"}},{
      writeHead(status,headers){Object.assign(result,{status,headers});},
      end(data){result.body=JSON.parse(data);}
    });
    return result;
  }
  assert.equal((await call("/api/login","","POST",createAuth(origin))).status,503);
  assert.equal((await call("/api/run","","POST")).allowed,false);
  const login = await call("/api/login","","POST");
  assert.ok(new URL(login.body.url).searchParams.get("code_challenge"));
  const callback = "/auth/callback?code=valid";
  assert.equal((await call(callback)).headers.Location,"/?auth=failed");
  const flow = login.headers["Set-Cookie"].split(";")[0];
  const ok = await call(callback,flow);
  assert.equal(ok.headers.Location,"/?welcome=1");
  assert.equal((await call(callback,flow)).headers.Location,"/?auth=failed");
  const session = ok.headers["Set-Cookie"][1].split(";")[0];
  assert.equal((await call("/api/session",session)).body.userId,"user1");
  assert.equal((await call("/api/run",session,"POST")).allowed.role,"admin");
  await call("/api/logout",session,"POST");
  assert.equal((await call("/api/run",session,"POST")).allowed,false);
});

test("password sessions require accepted Supabase credentials",async()=>{
  const origin="http://127.0.0.1:3182";
  const auth=createAuth(origin,"https://example.supabase.co","sb_publishable_test",async(url,opts)=>{
    assert.ok(url.endsWith("grant_type=password"));
    if(JSON.parse(opts.body).password!=="valid") return new Response(null,{status:400});
    return Response.json({user:{id:"user2"},access_token:"test",expires_in:3600});
  });
  for(const password of ["wrong","valid"]){
    let status;
    await auth({url:"/api/password",method:"POST",headers:{origin,"content-type":"application/json"},
      async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({email:"test@example.com",password}));}},
      {writeHead(code){status=code;},end(){}});
    assert.equal(status,password==="wrong"?401:200);
  }
});

test("role depends on Supabase identity and selected login", async () => {
  const origin = "http://127.0.0.1:3182";
  for (const [account,role,confirmed,expected] of [
    ["owner","admin",true,"admin"], ["owner","user",true,"user"],
    ["other","admin",true,"denied"], ["","admin",true,"denied"],
    ["other","user",true,"user"], ["owner@example.com","admin",false,"denied"],
    ["owner@example.com","admin",true,"admin"]
  ]) {
    const user = {id:"owner",email:"owner@example.com",email_confirmed_at:confirmed?"2026-01-01":null};
    const auth = createAuth(origin,"https://example.supabase.co","sb_publishable_test",async path=>
      Response.json(path.endsWith("/user")?user:{access_token:"test",expires_in:3600,user}),account);
    let status, cookie, body;
    async function send(url, requested="admin") {
      status = undefined;
      return auth({url,method:"POST",headers:{origin,cookie,"content-type":"application/json","x-pilot-role":requested},
        async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({email:user.email,password:"test"}));}},
        {writeHead(code,headers){status=code;cookie=headers["Set-Cookie"]?.split(";")[0]??cookie;},end(data){body=JSON.parse(data);}});
    }
    await send("/api/password",role);
    if (expected==="denied") {
      assert.equal(status,403);
      assert.equal(await send("/api/run"),false);
      continue;
    }
    await send("/api/session");
    assert.equal(body.role,expected);
    for (const url of ["/api/run","/api/status","/api/members"]) {
      const allowed=await send(url);
      if (expected==="user" && url==="/api/members") assert.equal(status,403);
      else assert.equal(allowed.role,expected);
    }
  }
});

import { members } from "../members.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("members have distinct persistent webhook routes and can be suspended",()=>{
  const file = join(mkdtempSync(join(tmpdir(),"pilot-test-")),"members.json");
  const hook = new URL("http://localhost:5678/webhook-test/generate-short");
  const users = members(file,hook);
  const a = {role:"user",userId:"a"};
  const b = {role:"user",userId:"b"};
  users.register({id:"a",email:"a@example.org"});
  users.register({id:"b",email:"b@example.org"});
  assert.equal(users.route(a),null);
  assert.equal(users.route({role:"admin"}),hook);
  const assign=(id,path,disabled=false)=>users.update({id,path,disabled});
  for(const path of ["webhook/generate-short","webhook/../test","https://example.org"]) assert.throws(()=>assign("a",path));
  assign("a","webhook/one");
  assert.throws(()=>assign("b","webhook-test/one"));
  assign("b","webhook/two");
  assert.equal(users.route(a).pathname,"/webhook/one");
  assert.equal(users.route(b).pathname,"/webhook/two");
  assign("a","webhook/one",true);
  assert.equal(members(file,hook).route(a),null);
  assert.equal(users.register({id:"a",email:"a@example.org"}),false);
  assign("a","webhook/one");
  assert.equal(users.active("a"),true);
});

test("email confirmation grants only user access and recovery only resets a password",async()=>{
  const origin="http://127.0.0.1:3182";
  const user={id:"owner",email:"owner@example.org"};
  let updates=0;
  const auth=createAuth(origin,"https://example.supabase.co","sb_publishable_test",async(url,opts)=>{
    const path=new URL(url);
    if(path.pathname.endsWith("/signup") || path.pathname.endsWith("/recover")){
      assert.equal(path.searchParams.get("redirect_to"),origin+"/auth/callback");
      const payload=JSON.parse(opts.body);
      assert.equal(payload.code_challenge_method,"s256");
      assert.ok(payload.code_challenge);
      if(path.pathname.endsWith("/recover")) assert.equal(payload.password,undefined);
      return Response.json({});
    }
    if(path.pathname.endsWith("/user")){
      assert.equal(opts.method,"PUT");
      assert.equal(opts.headers.Authorization,"Bearer recovery");
      updates++;
      return Response.json(user);
    }
    if(path.pathname.endsWith("/logout"))return Response.json({});
    return Response.json({access_token:JSON.parse(opts.body).auth_code,user,expires_in:3600});
  },"owner");
  async function call(url,cookie=""){
    const r={};
    await auth({url,method:url.startsWith("/auth/")?"GET":"POST",headers:{origin,cookie,"x-pilot-role":"admin","content-type":"application/json"},
      async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({email:user.email,password:"sample-long-password"}));}},
      {writeHead(status,h){r.status=status;r.location=h.Location;r.cookies=[h["Set-Cookie"]].flat().filter(Boolean).map(v=>v.split(";")[0]);},end(data){r.body=JSON.parse(data);}});
    return r;
  }
  const signup=await call("/api/signup");
  const verified=await call("/auth/callback?code=signup",signup.cookies[0]);
  const signed=verified.cookies[1];
  assert.equal((await call("/api/session",signed)).body.role,"user");
  assert.equal((await call("/api/reset",signed)).status,401);
  const recover=await call("/api/recover");
  const reset=await call("/auth/callback?code=recovery",recover.cookies[0]);
  assert.equal(reset.location,"/?auth=reset");
  const grant=reset.cookies[1];
  assert.equal((await call("/api/session",grant)).body.signedIn,false);
  assert.equal((await call("/api/reset",grant)).status,200);
  assert.equal((await call("/api/reset",grant)).status,401);
  assert.equal((await call("/api/session",signed)).body.signedIn,false);
  assert.equal(updates,1);
});

test("concurrent requests renew once, outages preserve login, rejected tokens end it",async()=>{
  const origin="http://127.0.0.1:3182";
  const user={id:"test"};
  let count=0, status=200;
  const auth=createAuth(origin,"https://example.supabase.co","sb_publishable_test",async(url,opts)=>{
    if(url.endsWith("grant_type=password")) return Response.json({user,access_token:"old",refresh_token:"rotate",expires_in:30});
    if(url.endsWith("grant_type=refresh_token")){
      count++;
      assert.equal(JSON.parse(opts.body).refresh_token,"rotate");
      return Response.json({user,access_token:"new",refresh_token:"next",expires_in:3600});
    }
    assert.equal(opts.headers.Authorization,"Bearer new");
    return Response.json(user,{status});
  });
  let cookie;
  async function call(url){
    const result={};
    result.allowed=await auth({url,method:"POST",headers:{origin,cookie,"content-type":"application/json"},
      async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({email:"user@example.org",password:"sample"}));}},
      {writeHead(code,h){result.status=code;if(h["Set-Cookie"])cookie=h["Set-Cookie"].split(";")[0];},end(data){result.data=JSON.parse(data);}});
    return result;
  }
  await call("/api/password");
  const calls=await Promise.all([call("/api/status"),call("/api/run")]);
  assert.equal(count,1);
  assert.ok(calls.every(r=>r.allowed.userId===user.id));
  status=503;
  assert.equal((await call("/api/status")).status,503);
  assert.equal((await call("/api/session")).data.signedIn,true);
  status=401;
  assert.equal((await call("/api/status")).allowed,false);
  assert.equal((await call("/api/session")).data.signedIn,false);
});
