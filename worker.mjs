const pbdApiPath = '/packbeforedark/api/lists';
const pbdIdRx = /^[a-f\d-]{36}$/i;
const pbdKeyRx = /^[a-f\d]{64}$/i;
const pbdItemRx = /^[a-z0-9-]{1,90}$/i;
const pbdGroups = new Set(['Sleep & shelter','Camp kitchen','Light & power','Camp comfort','Extras']);
const pbdHeaders = {'content-type':'application/json;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'};
const pbdResponse = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:pbdHeaders});
const pbdFail = status=>pbdResponse({error:status},status);
const pbdToken = ()=>[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
const pbdDigest = async token=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const pbdText = (x,n)=>typeof x==='string' && x.length<=n && x.trim().length>0;
const pbdState = row=>({title:row.title,items:Object.values(JSON.parse(row.items)).sort((a,b)=>a.rank-b.rank).map(({rank,...i})=>i),revision:row.revision,expires:row.expires});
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
 if(!i || !pbdItemRx.test(i.id) || !pbdText(i.text,150) || !pbdGroups.has(i.group) || typeof i.done!=='boolean') return null;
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
  const row=await db.prepare('SELECT title,items,revision,expires,guest_hash,owner_hash FROM pack_shared_lists WHERE id=? AND expires>? AND (guest_hash=? OR owner_hash=?)').bind(id,now,hash,hash).first();
  if(!row)return pbdFail(404);
  const isOwner=row.owner_hash===hash;
  if(method==='GET'){
    if(request.headers.get('x-pack-revision')===String(row.revision))return new Response(null,{status:304,headers:pbdHeaders});
    return pbdResponse({...pbdState(row),isOwner});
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
  if(body.op==='check' && pbdItemRx.test(body.id) && typeof body.done==='boolean'){
    const j=path(body.id);
    result=await db.prepare('UPDATE pack_shared_lists SET items=json_set(items,?,json(?)),revision=revision+1'+auth+' AND json_type(items,?) IS NOT NULL').bind(j+'.done',String(body.done),...args,j).run();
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

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === pbdApiPath || pathname.startsWith(pbdApiPath + '/')) return packApi(request, env);
    if (pathname === '/' || pathname === '/packbeforedark') {
      return Response.redirect(new URL('/packbeforedark/', request.url), 302);
    }
    if (pathname === '/packbeforedark/' || pathname === '/packbeforedark/index.html') return env.ASSETS.fetch(new URL('/index.html', request.url));
    return new Response('Not found', { status: 404 });
  },
};
