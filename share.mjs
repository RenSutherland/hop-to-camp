import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import worker from './worker.mjs';
const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync('schema.sql','utf-8'));
const db={prepare(query){const s=sql.prepare(query);let v=[];return {bind(...args){v=args;return this;},async first(){return s.get(...v);},async run(){return {meta:s.run(...v)};}};},async batch(statements){for(const s of statements)await s.run();}};
const env={PACK_LISTS_DB:db,ASSETS:{fetch:()=>new Response('static fallback')}};
const origin='https://rensutherland.com',route='/packbeforedark/api/lists';
function req(path,method='GET',body,token,extra={}){
 const options={method,headers:{...extra}};
 if(body!==undefined){options.body=JSON.stringify(body);options.headers['content-type']='application/json';}
 if(token)options.headers.authorization='Bearer '+token;
 return worker.fetch(new Request(origin+path,options),env);
}
const starterItems=[
 {id:'tent',group:'Sleep & shelter',text:'Tent',done:false},
 {id:'switch',group:'Light & power',text:'Switch',done:false}
];
let r=await req(route,'POST',{title:'Two-device test room',items:starterItems});assert.equal(r.status,201);const b=await r.json();assert.notEqual(b.owner,b.guest);
const t=route+'/'+b.id;
assert.equal((await req(t)).status,404);
assert.equal((await req(t,'GET',undefined,'a'.repeat(64))).status,404);
assert.equal((await req(t,'GET',undefined,b.guest,{'x-pack-revision':'1'})).status,304);
assert.equal((await req(t,'PATCH',{op:'check',id:'tent',done:true},b.guest)).status,200);
assert.equal((await req(t,'PATCH',{op:'check',id:'switch',done:true},b.owner)).status,200);
r=await req(t,'GET',undefined,b.guest);
let state=await r.json();
assert.equal(state.revision,3);
assert(!state.isOwner);
assert(state.items.every(i=>i.done));
assert.equal((await req(t,'PATCH',{op:'add',item:{id:'chair',group:'Camp comfort',text:'Chair',done:false}},b.guest)).status,200);
assert.equal((await req(t,'PATCH',{op:'rename',title:'Test updated'},b.owner)).status,200);
r=await req(t,'GET',undefined,b.owner);state=await r.json();
assert(state.isOwner);assert.equal(state.title,'Test updated');assert.equal(state.items.at(-1).id,'chair');
assert.equal((await req(t,'PATCH',{op:'remove',id:'chair'},b.guest)).status,200);
assert.equal((await req(t,'GET',undefined,b.guest,{'Sec-Fetch-Site':'cross-site'})).status,403);
assert.equal((await req(t,'DELETE',undefined,b.guest)).status,403);
assert.equal((await req(t,'DELETE',undefined,b.owner)).status,200);
assert.equal((await req(t,'GET',undefined,b.guest)).status,404);

assert.equal((await req('/')).status,302);
assert.equal(await (await req('/packbeforedark/')).text(),'static fallback');
const doc=fs.readFileSync('index.html','utf-8');
assert.match(doc,/Hop to Camp/);
console.log('Passed invite access, edits by two participants, owner-only deletion and static routing.');
