const pbdApiPath = '/packbeforedark/api/lists';
const pbdIdRx = /^[a-f\d-]{36}$/i;
const pbdKeyRx = /^[a-f\d]{64}$/i;
const pbdItemRx = /^[a-z0-9-]{1,90}$/i;
const pbdAnimals = new Set(['frog','bear','raccoon','squirrel','skunk','possum','gecko']);
const pbdGroups = new Set(['Sleep & shelter','Camp kitchen','Light & power','Camp comfort','Extras']);
const pbdHeaders = {'content-type':'application/json;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'};
const pbdResponse = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:pbdHeaders});
const pbdFail = status=>pbdResponse({error:status},status);
const pbdToken = ()=>[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
const pbdDigest = async token=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const pbdText = (x,n)=>typeof x==='string' && x.length<=n && x.trim().length>0;
function pbdState(row, playerHash) {
 const items=Object.values(JSON.parse(row.items)).sort((a,b)=>a.rank-b.rank);
 const race=row.race?JSON.parse(row.race):null;
 let board=null;
 if(race){
  const players=Object.entries(race.players).map(([animal,key])=>({
   animal,
   score:items.filter(item=>item.done&&item.raceCredit?.round===race.round&&item.raceCredit?.animal===animal).length,
   you:key===playerHash
  }));
  board={players};
 }
 return {title:row.title,items:items.map(({id,text,group,done})=>({id,text,group,done})),revision:row.revision,expires:row.expires,race:board};
}
async function pbdJson(req) {
  if(req.headers.get('content-type')?.split(';')[0]!=='application/json') return null;
  const n=24576;
  if(Number(req.headers.get('content-length')||0)>n || !req.body) return null;
  const stream=req.body.getReader(), view=new Uint8Array(n);let bytes=0;
  try {
    for(;;){
      const {value,done}=await stream.read(); if(done)break;
      if(bytes+value.length>n){await stream.cancel();return null;}
      view.set(value,bytes);bytes+=value.length;
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(view.subarray(0,bytes)));
  } catch { return null; }
}
function pbdItem(i,rank){
 if(!i || typeof i.id!=='string' || !pbdItemRx.test(i.id) || !pbdText(i.text,150) || !pbdGroups.has(i.group) || typeof i.done!=='boolean') return null;
 return {id:i.id,text:i.text.trim(),group:i.group,done:i.done,rank};
}
async function packApi(request,env){
 const url=new URL(request.url), now=Math.floor(Date.now()/1000), db=env.PACK_LISTS_DB;
 if(!db)return pbdFail(503);
 if(url.search || request.headers.get('sec-fetch-site') === 'cross-site' || (request.headers.has('origin') && ![url.origin,'null'].includes(request.headers.get('origin'))))return pbdFail(403);
 const action=url.pathname.slice(pbdApiPath.length), method=request.method;
 try{
  if(action==='' && method==='POST'){
   const body=await pbdJson(request);
   if(!body || !pbdText(body.title,65) || !Array.isArray(body.items) || body.items.length>125)return pbdFail(400);
   const entries=Object.create(null);
   for(const [rank, raw] of body.items.entries()){
    const i=pbdItem(raw,rank); if(!i || entries[i.id])return pbdFail(400); entries[i.id]=i;
   }
   const id=crypto.randomUUID(), guest=pbdToken(), owner=pbdToken(), expires=now+30*86400;
   const [gh,oh]=await Promise.all([pbdDigest(guest),pbdDigest(owner)]);
   await db.batch([
    db.prepare('DELETE FROM pack_shared_lists WHERE id IN (SELECT id FROM pack_shared_lists WHERE expires<? LIMIT 100)').bind(now),
    db.prepare('INSERT INTO pack_shared_lists(id,guest_hash,owner_hash,title,items,expires) VALUES (?,?,?,?,?,?)').bind(id,gh,oh,body.title.trim(),JSON.stringify(entries),expires)]);
   return pbdResponse({id,guest,owner,revision:1,expires},201);
  }
  const id=action.slice(1), token=request.headers.get('authorization')?.slice(7);
  if(!action.startsWith('/') || !pbdIdRx.test(id) || !pbdKeyRx.test(token??'') || !request.headers.get('authorization')?.startsWith('Bearer '))return pbdFail(404);
  const hash=await pbdDigest(token);
  const row=await db.prepare('SELECT title,items,revision,expires,guest_hash,owner_hash,race FROM pack_shared_lists WHERE id=? AND expires>? AND (guest_hash=? OR owner_hash=?)').bind(id,now,hash,hash).first();
  if(!row)return pbdFail(404);
  const isOwner=row.owner_hash===hash;
  const playerKey=request.headers.get('x-pack-player')??'';
  const playerHash=async()=>pbdKeyRx.test(playerKey)?pbdDigest(playerKey):null;
  if(method==='GET'){
    if(request.headers.get('x-pack-revision')===String(row.revision))return new Response(null,{status:304,headers:pbdHeaders});
    return pbdResponse({...pbdState(row,row.race?await playerHash():null),isOwner});
  }
  if(method==='DELETE'){
    if(!isOwner)return pbdFail(403);
    await db.prepare('DELETE FROM pack_shared_lists WHERE id=? AND owner_hash=?').bind(id,hash).run();
    return pbdResponse({deleted:true});
  }
  if(method!=='PATCH')return pbdFail(405);
  const body=await pbdJson(request); if(!body)return pbdFail(400);
  const auth=' WHERE id=? AND expires>? AND (guest_hash=? OR owner_hash=?)', args=[id,now,hash,hash];
  const path = i=>'$."'+i+'"';
  let result;
  if(body.op==='race-mode' && typeof body.enabled==='boolean'){
   if(!isOwner)return pbdFail(403);
   if(body.enabled){
    result=await db.prepare("UPDATE pack_shared_lists SET race=json_object('round',revision+1,'players',json('{}')),revision=revision+1"+auth+' AND race IS NULL').bind(...args).run();
   }else{
    result=await db.prepare('UPDATE pack_shared_lists SET race=NULL,revision=revision+1'+auth+' AND race IS NOT NULL').bind(...args).run();
   }
  }else if(body.op==='race-join' && pbdAnimals.has(body.animal)){
   const player=await playerHash();
   if(!player)return pbdFail(400);
   const animal='$.players.'+body.animal;
   result=await db.prepare("UPDATE pack_shared_lists SET race=json_set(race,?,?),revision=revision+1"+auth+" AND race IS NOT NULL AND json_type(race,?) IS NULL AND NOT EXISTS (SELECT 1 FROM json_each(race,'$.players') WHERE value=?)").bind(animal,player,...args,animal,player).run();
  }else if(body.op==='check' && typeof body.id==='string' && pbdItemRx.test(body.id) && typeof body.done==='boolean'){
    const j=path(body.id), done=j+'.done', credit=j+'.raceCredit';
    const player=body.done&&pbdAnimals.has(body.animal)?await playerHash():null;
    // Claim only on a real false→true transition and only for this browser's registered animal.
    // Unchecking clears the credit, and a duplicate check leaves it alone.
    if(!body.done){
     result=await db.prepare("UPDATE pack_shared_lists SET items=json_remove(json_set(items,?,json('false')),?),revision=revision+1"+auth+' AND json_type(items,?) IS NOT NULL').bind(done,credit,...args,j).run();
    }else if(player){
     result=await db.prepare("UPDATE pack_shared_lists SET items=CASE WHEN json_type(items,?)='false' AND json_extract(race,?)=? THEN json_set(items,?,json('true'),?,json_object('round',json_extract(race,'$.round'),'animal',?)) ELSE json_set(items,?,json('true')) END,revision=revision+1"+auth+' AND json_type(items,?) IS NOT NULL').bind(done,'$.players.'+body.animal,player,done,credit,body.animal,done,...args,j).run();
    }else{
     result=await db.prepare("UPDATE pack_shared_lists SET items=json_set(items,?,json('true')),revision=revision+1"+auth+' AND json_type(items,?) IS NOT NULL').bind(done,...args,j).run();
    }
  }else if(body.op==='add'){
    const item=pbdItem(body.item,Date.now());
    if(!item)return pbdFail(400);
    const j=path(item.id);
    result=await db.prepare('UPDATE pack_shared_lists SET items=json_set(items,?,json(?)),revision=revision+1'+auth+' AND json_type(items,?) IS NULL AND (SELECT count(*) FROM json_each(items))<125').bind(j,JSON.stringify(item),...args,j).run();
  }else if(body.op==='remove' && pbdItemRx.test(body.id)){
    const j=path(body.id);
    result=await db.prepare('UPDATE pack_shared_lists SET items=json_remove(items,?),revision=revision+1'+auth+' AND json_type(items,?) IS NOT NULL').bind(j,...args,j).run();
  }else if(body.op==='rename' && pbdText(body.title,65)){
    result=await db.prepare('UPDATE pack_shared_lists SET title=?,revision=revision+1'+auth).bind(body.title.trim(),...args).run();
  }else return pbdFail(400);
  if(!result.meta?.changes)return pbdFail(409);
  return pbdResponse({saved:true});
 }catch {return pbdFail(503);}
}


const ownJSON = (v) => Response.json(v, {headers:{'cache-control':'no-store'}});
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const {pathname} = url;
    if (pathname === pbdApiPath || pathname.startsWith(pbdApiPath + '/')) return packApi(request, env);
    // Standalone self-hosting uses the owner's own D1, not the hosted entitlement system.
    if (pathname === '/packbeforedark/api/host/status') return ownJSON({mode:'off'});
    if (pathname === '/' || pathname === '/packbeforedark') return Response.redirect(new URL('/packbeforedark/', url), 302);
    if (pathname === '/packbeforedark/' || pathname === '/packbeforedark/index.html') return env.ASSETS.fetch(new URL('/index.html', url));
    if (pathname === '/packbeforedark/platformer.html') return env.ASSETS.fetch(new URL('/platformer.html', url));
    return new Response('Not found',{status:404});
  }
};
