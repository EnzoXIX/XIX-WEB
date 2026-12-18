import http from 'node:http';
import { readFile } from 'node:fs/promises';
const SYSTEME = "Tu es XIX, un assistant en français qui code (Roblox Luau, Blender Python) et analyse des images. Donne toujours le script complet. Public pouvant inclure des enfants : refuse tout contenu sexuel, la violence crue, l'automutilation et la haine. N'identifie jamais une personne par son visage.";
const key = process.env.OPENROUTER_API_KEY;
const model = process.env.OPENROUTER_MODEL || 'openrouter/free';
const port = process.env.PORT || 3000;
const hits = new Map();
const files = {'/':['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8']};
function json(res, code, data) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
http.createServer(async (req,res) => {
  const path = new URL(req.url,'http://localhost').pathname;
  if(req.method === 'GET' && files[path]) {
    const [file,type] = files[path];
    res.writeHead(200, {'Content-Type':type, 'X-Content-Type-Options':'nosniff'});
    return res.end(await readFile(new URL('./public/'+file,import.meta.url)));
  }
  if(path === '/health' && req.method === 'GET') return json(res,200,{ok:true,configured:!!key});
  if(path !== '/api/chat' || req.method !== 'POST') return json(res,404,{error:'Introuvable'});
  if(!key) return json(res,503,{error:'Configure OPENROUTER_API_KEY sur Render.'});
  const ip = req.socket.remoteAddress;
  const now=Date.now();
  for(const [k,v] of hits) if(now-v.start>60000) hits.delete(k);
  const h=hits.get(ip)||{start:now,count:0};
  if(++h.count>20) return json(res,429,{error:'Trop de requêtes. Réessaie dans une minute.'});
  hits.set(ip,h);
  try {
    let body='';
    for await(const chunk of req) {
      body+=chunk;
      if(Buffer.byteLength(body)>30000) return json(res,413,{error:'Message trop volumineux.'});
    }
    const input=JSON.parse(body);
    if(typeof input.message !== 'string' || !input.message.trim() || input.message.length>8000)
      return json(res,400,{error:'Message invalide.'});
    const history=Array.isArray(input.history) ? input.history.slice(-8).filter(m=>m && ['user','assistant'].includes(m.role) && typeof m.content==='string').map(m=>({role:m.role,content:m.content.slice(0,8000)})) : [];
    const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,messages:[{role:'system',content:SYSTEME},...history,{role:'user',content:input.message}]}),
      signal:AbortSignal.timeout(120000)
    });
    if(!r.ok) return json(res,502,{error:'OpenRouter a renvoyé une erreur '+r.status+'. Vérifie la clé et le modèle.'});
    const data=await r.json();
    const answer=data.choices?.[0]?.message?.content;
    if(typeof answer!=='string' || !answer) return json(res,502,{error:'Réponse vide du modèle.'});
    return json(res,200,{answer,model:data.model||model});
  } catch { return json(res,400,{error:'Requête invalide ou service indisponible.'}); }
}).listen(port,'0.0.0.0');
