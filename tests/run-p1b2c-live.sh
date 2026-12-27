#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export RAVENHOLDT_OTP_PEPPER="$(python -c 'import secrets;print(secrets.token_urlsafe(40))')"
export RAVENHOLDT_PHONE_HMAC_KEY="$(python -c 'import secrets;print(secrets.token_urlsafe(40))')"
export RAVENHOLDT_PHONE_ENC_KEY="$(python -c 'from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())')"
export P1_B2C_E2E_TMP="$(mktemp -d /tmp/p1b2c_e2e_XXXXXX)"
export P1_B2C_E2E_DB="$P1_B2C_E2E_TMP/game.sqlite3"
export P1_B2C_PORT="$(python -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1]);s.close()")"
python tools/p1b2c_dev_provision.py --db "$P1_B2C_E2E_DB" --subject staging_abc --stock 10000 --dev-only
python -m server.src.online.http_server --db "$P1_B2C_E2E_DB" --port "$P1_B2C_PORT" --test-auth > /tmp/p1b2c_server_live.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; rm -rf "$P1_B2C_E2E_TMP"' EXIT
for i in {1..40}; do if curl -s "http://127.0.0.1:$P1_B2C_PORT" -o /dev/null; then break; fi; sleep .1; done
node - <<'JS'
const {randomUUID}=require('node:crypto');
const {bootstrapOnlineFortress}=require('./tests/.build-p1b2c/assets/scripts/Fortress/Online/OnlineFortressGateway.js');
const {createOnlineFortressTransport}=require('./tests/.build-p1b2c/assets/scripts/Fortress/Online/OnlineFortressTransport.js');
const content=require('./assets/resources/fortress/fortress_content.json');
(async()=>{
 const url='http://127.0.0.1:'+process.env.P1_B2C_PORT;
 const login=await fetch(url+'/v1/dev/test-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'dev',subject:'staging_abc'})});
 const token=(await login.json()).data.accessToken;
 if(!token)throw new Error('dev-login missing accessToken');
 const wire={send:async(method,u,bearer,body)=>{
  const res=await fetch(u,{method,headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:body===null?undefined:body});
  return {status:res.status,body:await res.text()};
 }};
 const boot=await bootstrapOnlineFortress({baseUrl:url,accessToken:token,wire,uuidV4:randomUUID},content);
 if(boot.catalog.resources.length<5 || boot.catalog.buildings.length<12)throw new Error('catalog missing data');
 const t=createOnlineFortressTransport(boot),rid=randomUUID();
 const first=await t.dispatch({kind:'upgrade',buildingId:'HL01'},rid);
 if(first.code!==0 || !first.payload?.ok)throw new Error('live upgrade failed '+first.message);
 const queueId=first.payload.queueItem.queueId;
 const second=await t.dispatch({kind:'upgrade',buildingId:'HL01'},rid);
 if(!second.replayed || second.payload?.queueItem?.queueId!==queueId)throw new Error('idempotency replay mismatch');
 const state=await fetch(url+'/v1/player/state',{headers:{Authorization:'Bearer '+token}});
 const player=(await state.json()).data;
 if(!player.fortressSnapshot || player.fortressSnapshot.buildQueue.length!==1)throw new Error('authoritative persisted state missing');
 console.log('LIVE_P1_B2C_E2E_PASS catalog, authenticated client bootstrap, mutation, exact replay, persisted latest');
})().catch(e=>{console.error(e);process.exitCode=1});
JS
