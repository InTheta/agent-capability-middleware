import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const supported = Number(process.versions.node.split(".")[0]) >= 22;
const agent = "a".repeat(40), operator = "o".repeat(40), other = "z".repeat(40);
const payment = { accountId:"demo-account", agentId:"demo-agent", provider:"stripe-test",
  currency:"GBP", amountMinor:2450, recipient:"weekaway", purpose:"test", idempotencyKey:"test" };

test("durable single use, account separation, fee-inclusive budget and uncertain recovery", {skip:!supported}, async t => {
  const {openSandbox} = await import("../sandbox/service.mjs");
  const dir = mkdtempSync(join(tmpdir(),"acm-test-"));
  const path = join(dir,"test.sqlite");
  let calls = 0, app;
  async function start() {
    app = openSandbox(path, {
      async dispatch() { calls++; throw new Error("lost reply"); },
      async reconcile() { return {status:"simulated",reference:"mock_1"}; },
    });
    app.server.listen(0,"127.0.0.1");
    await once(app.server,"listening");
  }
  async function stop() {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
  }
  await start();
  t.after(async () => { await stop(); rmSync(dir,{recursive:true,force:true}); });
  app.provision("demo-account",agent,operator,4900,1000,100);
  app.provision("other",other,"b".repeat(40));
  assert.throws(() => app.provision("another",operator,"c".repeat(40)), /Credential already used/);
  async function call(token, route="", body={}, expected=200) {
    const res = await fetch("http://127.0.0.1:"+app.server.address().port+"/payments"+route,{
      method:body===null?"GET":"POST",headers:{authorization:"Bearer "+token},
      body:body===null?undefined:JSON.stringify(body),
    });
    assert.equal(res.status,expected);
    return res.json();
  }
  await call(other,"",payment,403);
  const first = await call(agent,"",payment);
  assert.equal(first.totalMinor,2475);
  const path1 = "/"+first.id;
  await call(other,path1,null,404);
  await call(agent,path1+"/approve",{},403);
  await call(agent,path1+"/execute",{},409);
  await call(agent,"",{...payment,amountMinor:1},409);
  await call(operator,path1+"/approve");
  await Promise.all([call(agent,path1+"/execute"),call(agent,path1+"/execute")]);
  assert.equal(calls,1);
  const second = await call(agent,"",{...payment,idempotencyKey:"second"});
  await call(operator,"/"+second.id+"/approve");
  await call(agent,"/"+second.id+"/execute",{},409);
  await call(operator,"/"+second.id+"/revoke");
  await call(agent,"/"+second.id+"/execute",{},409);
  await stop();
  await start();
  assert.equal((await call(agent,path1+"/execute")).status,"pending");
  assert.equal((await call(agent,path1+"/reconcile")).reference,"mock_1");
  await stop();
  await start();
  assert.equal((await call(agent,path1,null)).status,"simulated");
  assert.equal(calls,1);
});
