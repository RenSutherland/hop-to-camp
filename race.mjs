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
const mk=(out,code)=>{assert.equal(out.status,code);return out;};
const [frogKey,bearKey,otherKey]=['a','b','c'].map(x=>x.repeat(64));
const rac=(token,key,body)=>req(t,'PATCH',body,token,key?{'x-pack-player':key}:{});
const get=async (token,key)=>await mk(await req(t,'GET',undefined,token,key?{'x-pack-player':key}:{}),200).json();
const board=s=>Object.fromEntries(s.race.players.map(p=>[p.animal,p.score]));
const b=await mk(await req(route,'POST',{title:'Two phones',items:starterItems}),201).json();
const t=route+'/'+b.id;
assert.equal((await get(b.owner)).race,null);
mk(await rac(b.guest,null,{op:'race-mode',enabled:true}),403);
mk(await rac(b.owner,null,{op:'race-mode',enabled:true}),200);
mk(await rac(b.owner,null,{op:'race-join',animal:'frog'}),400);
mk(await rac(b.owner,frogKey,{op:'race-join',animal:'frog'}),200);
mk(await rac(b.guest,bearKey,{op:'race-join',animal:'frog'}),409);
mk(await rac(b.owner,frogKey,{op:'race-join',animal:'raccoon'}),409);
mk(await rac(b.guest,bearKey,{op:'race-join',animal:'bear'}),200);
assert.deepEqual((await get(b.owner,frogKey)).race.players.find(p=>p.you),{animal:'frog',score:0,you:true});
assert.deepEqual((await get(b.guest,bearKey)).race.players.find(p=>p.you),{animal:'bear',score:0,you:true});
assert.equal((await get(b.guest,otherKey)).race.players.some(p=>p.you),false);
const tick=(token,key,id,animal,done=true)=>rac(token,key,{op:'check',id,animal,done});
const same=await Promise.all([tick(b.owner,frogKey,'tent','frog'),tick(b.guest,bearKey,'tent','bear')]);
same.forEach(r=>mk(r,200));
let counts=board(await get(b.guest,bearKey));
assert.equal(counts.frog+counts.bear,1,'same item cannot score twice');
mk(await tick(b.guest,bearKey,'tent','bear',false),200);
assert.deepEqual(board(await get(b.owner)),{frog:0,bear:0});
mk(await tick(b.guest,bearKey,'tent','frog'),200);
assert.deepEqual(board(await get(b.owner)),{frog:0,bear:0},'other racer attribution rejected');
mk(await tick(b.guest,bearKey,'tent','bear',false),200);
mk(await tick(b.owner,frogKey,'tent','frog'),200);
mk(await tick(b.owner,frogKey,'switch','frog'),200);
assert.deepEqual(board(await get(b.owner)),{frog:2,bear:0});
mk(await tick(b.guest,bearKey,'switch','bear'),200);
let result=await get(b.guest,bearKey);
assert.deepEqual(board(result),{frog:2,bear:0},'already packed means no reassignment');
assert(result.items.every(i=>i.done));
assert(!JSON.stringify(result).includes('raceCredit')&&!JSON.stringify(result).includes(frogKey));
mk(await rac(b.owner,null,{op:'race-mode',enabled:false}),200);
assert.equal((await get(b.owner)).race,null);
assert((await get(b.owner)).items.every(i=>i.done),'ending race leaves checklist packed');
mk(await rac(b.owner,null,{op:'race-mode',enabled:true}),200);
mk(await rac(b.owner,frogKey,{op:'race-join',animal:'frog'}),200);
assert.deepEqual(board(await get(b.owner)),{frog:0},'restarting race clears score');
console.log('Camp Race passed: two phones, exclusive picks, atomic duplicate prevention, undo, attribution, private state, and new round.');
