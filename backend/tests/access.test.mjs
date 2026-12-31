import { test } from "node:test";
import assert from "node:assert/strict";
import { access } from "../access.mjs";

test("profile first, then browse, then unlock only for a verified channel", async () => {
  const profile = {completed:false,missing:["channel"]};
  let channel = {connected:false};
  const call = async (id, port) => {
    assert.equal(id,"disha");
    if (port === 8001) return profile;
    if (!channel) throw Error("offline");
    return channel;
  };
  const check = () => access("disha",call);
  assert.equal((await check()).canBrowse,false);
  profile.completed = true;
  assert.deepEqual(await check(),{state:"youtube_required",canBrowse:true,locked:true});
  channel = {connected:true,channel_id:"example"};
  assert.equal((await check()).locked,false);
  channel = null;
  assert.equal((await check()).locked,true);
});
