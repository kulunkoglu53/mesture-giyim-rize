import { embeddedFiles } from "./site-files.js";
import { DEFAULT_CONTENT } from "./default-content.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const text = (value, status = 200) => new Response(value, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
const b64bytes = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const sha256 = async (value) => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const random = (n = 32) => { const bytes = crypto.getRandomValues(new Uint8Array(n)); return b64(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); };
const iso = () => new Date().toISOString();
const cookieValue = (request, name) => request.headers.get("Cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="))?.slice(name.length + 1) || "";
const safeEqual = (a, b) => { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d=0; for(let i=0;i<x.length;i++) d|=x[i]^y[i]; return d===0; };
async function derive(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: Uint8Array.from(atob(salt), c=>c.charCodeAt(0)), iterations: 120000, hash: "SHA-256" }, key, 256);
  return b64(bits);
}
function originOkay(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    const parsed = new URL(origin), target = new URL(request.url);
    const allowed = new Set([target.origin, env.PUBLIC_SITE_ORIGIN || "", "https://www.mesturegiyim.com"]);
    return allowed.has(parsed.origin);
  } catch { return false; }
}
function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, PUT, PATCH, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    "vary": "Origin"
  };
}
function withCors(response, request, env) {
  const origin=request.headers.get("Origin");
  if (!origin || !originOkay(request,env)) return response;
  const headers=new Headers(response.headers);
  for(const [key,value] of Object.entries(corsHeaders(origin))) headers.set(key,value);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function siteContent(env) {
  const row = await env.DB.prepare("SELECT value FROM site_content WHERE id = ?").bind("main").first();
  return row?.value ? JSON.parse(row.value) : DEFAULT_CONTENT;
}
async function currentAdmin(request, env) {
  const token = cookieValue(request, "mesture_session"); if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare("SELECT s.user_id, s.expires_at, u.email FROM admin_sessions s JOIN admin_users u ON u.id=s.user_id WHERE s.token_hash=?").bind(tokenHash).first();
  if (!row || row.expires_at < iso()) { if (row) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(tokenHash).run(); return null; }
  return row;
}
function requireSameOrigin(request,env) { return originOkay(request,env) ? null : text("Forbidden",403); }
async function api(request, env, url) {
  const path = url.pathname, method = request.method;
  if (method !== "GET" && method !== "HEAD") { const denied=requireSameOrigin(request,env); if(denied) return denied; }
  if (path === "/api/content" && method === "GET") return json(await siteContent(env));
  if (path === "/api/contact" && method === "POST") {
    const body = await request.json().catch(()=>null);
    if (!body || ![body.name,body.email,body.subject,body.message].every(v=>typeof v==="string")) return json({error:"Lütfen tüm alanları doldurun."},400);
    if(String(body.website||"")) return json({ok:true});
    const ipHash=await sha256(request.headers.get("CF-Connecting-IP")||"unknown");const limit=await env.DB.prepare("SELECT sent_count,window_started FROM contact_limits WHERE ip_hash=?").bind(ipHash).first();const windowOld=!limit||Date.now()-Date.parse(limit.window_started)>10*60*1000;if(!windowOld&&Number(limit.sent_count)>=5)return json({error:"Kısa sürede çok fazla mesaj gönderildi. Biraz sonra tekrar deneyin."},429);
    const sent=windowOld?1:Number(limit.sent_count)+1;await env.DB.prepare("INSERT INTO contact_limits (ip_hash,sent_count,window_started) VALUES (?,?,?) ON CONFLICT(ip_hash) DO UPDATE SET sent_count=excluded.sent_count,window_started=excluded.window_started").bind(ipHash,sent,windowOld?iso():limit.window_started).run();
    const values=[body.name.trim().slice(0,120),body.email.trim().slice(0,180),body.subject.trim().slice(0,120),body.message.trim().slice(0,4000)];
    if(values.some(x=>!x)) return json({error:"Lütfen tüm alanları doldurun."},400);
    const result=await env.DB.prepare("INSERT INTO contact_messages (name,email,subject,message) VALUES (?,?,?,?)").bind(...values).run();
    return json({ok:true,id:result.meta?.last_row_id||null});
  }
  if(path==="/api/admin/status" && method==="GET"){
    const row=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
    return json({adminExists:Number(row?.n||0)>0});
  }
  if(path==="/api/admin/setup" && method==="POST"){
    const body=await request.json().catch(()=>null); if(!body) return json({error:"Geçersiz form."},400);
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
    if(Number(count?.n||0)>0) return json({error:"Yönetici hesabı daha önce oluşturulmuş."},409);
    if(!env.ADMIN_BOOTSTRAP_KEY || !safeEqual(String(body.setupKey||""),env.ADMIN_BOOTSTRAP_KEY)) return json({error:"Kurulum anahtarı hatalı."},403);
    const email=String(body.email||"").trim().toLowerCase(), password=String(body.password||"");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12) return json({error:"Geçerli e-posta ve en az 12 karakterli parola girin."},400);
    const userId=crypto.randomUUID(), salt=b64(crypto.getRandomValues(new Uint8Array(16))), passwordHash=await derive(password,salt);
    await env.DB.prepare("INSERT INTO admin_users (id,email,salt,password_hash) VALUES (?,?,?,?)").bind(userId,email,salt,passwordHash).run();
    return createSession(userId,email,env);
  }
  if(path==="/api/admin/login" && method==="POST"){
    const body=await request.json().catch(()=>null);if(!body)return json({error:"Geçersiz form."},400);
    const ipHash=await sha256(request.headers.get("CF-Connecting-IP")||"unknown");const limit=await env.DB.prepare("SELECT attempts,window_started FROM login_limits WHERE ip_hash=?").bind(ipHash).first();const windowOld=!limit||Date.now()-Date.parse(limit.window_started)>15*60*1000;if(!windowOld&&Number(limit.attempts)>=10)return json({error:"Çok fazla deneme yapıldı. 15 dakika sonra tekrar deneyin."},429);
    const email=String(body.email||"").trim().toLowerCase(); const row=await env.DB.prepare("SELECT id,email,salt,password_hash FROM admin_users WHERE email=?").bind(email).first();
    const candidate=row?await derive(String(body.password||""),row.salt):"";if(!row||!safeEqual(candidate,row.password_hash)){const attempts=windowOld?1:Number(limit.attempts)+1;await env.DB.prepare("INSERT INTO login_limits (ip_hash,attempts,window_started) VALUES (?,?,?) ON CONFLICT(ip_hash) DO UPDATE SET attempts=excluded.attempts,window_started=excluded.window_started").bind(ipHash,attempts,windowOld?iso():limit.window_started).run();return json({error:"E-posta veya parola hatalı."},401);}
    await env.DB.prepare("DELETE FROM login_limits WHERE ip_hash=?").bind(ipHash).run();return createSession(row.id,row.email,env);
  }
  if(path==="/api/admin/logout" && method==="POST"){
    const token=cookieValue(request,"mesture_session");if(token) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","set-cookie":"mesture_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"}});
  }
  const admin=await currentAdmin(request,env);if(!admin)return json({error:"Yönetici girişi gerekli."},401);
  if(path==="/api/admin/content" && method==="GET"){
    const [content,messages]=await Promise.all([siteContent(env),env.DB.prepare("SELECT id,name,email,subject,message,created_at,is_read FROM contact_messages ORDER BY id DESC LIMIT 100").all()]);
    return json({content,messages:messages.results||[],email:admin.email});
  }
  if(path==="/api/admin/content" && method==="PUT"){
    const body=await request.json().catch(()=>null);if(!body||!body.content||typeof body.content!=="object")return json({error:"İçerik kaydedilemedi."},400);
    const value=JSON.stringify(body.content);if(value.length>800000)return json({error:"İçerik boyutu çok büyük."},413);
    await env.DB.prepare("INSERT INTO site_content (id,value,updated_at) VALUES ('main',?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(value,iso()).run();
    return json({ok:true,updatedAt:iso()});
  }
  if(path.startsWith("/api/admin/messages/") && method==="PATCH"){
    const id=Number(path.split("/").pop());if(!Number.isInteger(id))return json({error:"Geçersiz mesaj."},400);
    await env.DB.prepare("UPDATE contact_messages SET is_read=1 WHERE id=?").bind(id).run();return json({ok:true});
  }
  if(path==="/api/admin/upload" && method==="POST"){
    if(!env.ASSETS)return json({error:"Görsel depolama etkin değil."},503);
    const form=await request.formData();const file=form.get("image");
    if(!(file instanceof File)||file.size>5*1024*1024||!/^image\/(jpeg|png|webp)$/.test(file.type))return json({error:"5 MB altı JPG, PNG veya WebP görsel seçin."},400);
    const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[file.type];const key=`uploads/${crypto.randomUUID()}.${ext}`;
    await env.ASSETS.put(key,file.stream(),{httpMetadata:{contentType:file.type,cacheControl:"public, max-age=31536000, immutable"}});
    return json({ok:true,url:`/uploads/${key.slice(8)}`});
  }
  return json({error:"API yolu bulunamadı."},404);
}
async function createSession(userId,email,env){
  const token=random();const tokenHash=await sha256(token);const expires=new Date(Date.now()+12*60*60*1000).toISOString();
  await env.DB.prepare("INSERT INTO admin_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)").bind(tokenHash,userId,expires).run();
  return new Response(JSON.stringify({ok:true,email}),{headers:{"content-type":"application/json","cache-control":"no-store","set-cookie":`mesture_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`}});
}

function escHTML(value=""){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]))}
function applySEO(html,title,description,canonical,keywords="",image=""){
  const t=escHTML(title),d=escHTML(description),c=escHTML(canonical),k=escHTML(keywords),im=escHTML(image);
  html=html.replace(/<title>[\s\S]*?<\/title>/i,`<title>${t}</title>`);
  html=html.replace(/<meta name="description" content="[^"]*">/i,`<meta name="description" content="${d}">`);
  html=html.replace(/<link rel="canonical" href="[^"]*">/i,`<link rel="canonical" href="${c}">`);
  html=html.replace(/<meta property="og:title" content="[^"]*">/i,`<meta property="og:title" content="${t}">`);
  html=html.replace(/<meta property="og:description" content="[^"]*">/i,`<meta property="og:description" content="${d}">`);
  const keywordTag=`<meta name="keywords" content="${k}">`;
  if(/<meta name="keywords" content="[^"]*">/i.test(html))html=html.replace(/<meta name="keywords" content="[^"]*">/i,keywordTag);else html=html.replace("</head>",keywordTag+"</head>");
  if(im)html=html.replace(/<meta property="og:image" content="[^"]*">/i,`<meta property="og:image" content="${im}">`);
  return html;
}
function xml(value){return String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&apos;")}
export default {
  async fetch(request, env) {
    try {
      const url=new URL(request.url);
      if(url.pathname.startsWith("/api/")) {
        const origin=request.headers.get("Origin");
        if(request.method==="OPTIONS") {
          if(!origin || !originOkay(request,env)) return text("Forbidden",403);
          return new Response(null,{status:204,headers:corsHeaders(origin)});
        }
        return withCors(await api(request,env,url),request,env);
      }
      if(url.pathname.startsWith("/uploads/") && env.ASSETS){const object=await env.ASSETS.get("uploads/"+url.pathname.slice(9));if(!object)return text("Not found",404);return new Response(object.body,{headers:{"content-type":object.httpMetadata?.contentType||"application/octet-stream","cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff"}})}
      let assetPath=decodeURIComponent(url.pathname);if(assetPath==="/")assetPath="/index.html";if(!assetPath.endsWith(".html")&&assetPath!=="/sitemap.xml"){const asset=embeddedFiles[assetPath];if(asset){const body=b64bytes(asset.data);return new Response(request.method==="HEAD"?null:body,{headers:{"content-type":asset.type,"cache-control":asset.type.startsWith("image/")?"public, max-age=31536000, immutable":"public, max-age=300","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin"}})}}
      const content=await siteContent(env);
      if(url.pathname==="/sitemap.xml"){
        const base=url.origin;const pages=["/","/koleksiyon.html","/biz-kimiz.html","/iletisim.html",...(content.categories||[]).map(c=>`/${c.slug}.html`),...(content.pages||[]).map(p=>`/sayfa/${encodeURIComponent(p.slug)}`)];
        return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(p=>`<url><loc>${xml(base+p)}</loc></url>`).join("")}</urlset>`,{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=300"}});
      }
      let path=decodeURIComponent(url.pathname),title=content.seoTitle||"Mesture Giyim Rize",description=content.seoDescription||"Rize Mesture Giyim koleksiyonları.",canonical=url.origin+path;
      let category=null,page=null,seoKeywords=content.seoKeywords||'',seoImage=content.seoOgImage||'';
      if(path.startsWith("/sayfa/")||(path==="/sayfa.html"&&url.searchParams.has("slug"))){
        const slug=path.startsWith("/sayfa/")?path.split("/").filter(Boolean).pop():url.searchParams.get("slug");page=(content.pages||[]).find(p=>p.slug===slug);if(!page)return text("Sayfa bulunamadı",404);path="/sayfa.html";title=page.seoTitle||`${page.title} | Mesture Giyim Rize`;description=page.seoDescription||page.body?.slice(0,155)||description;seoKeywords=page.seoKeywords||seoKeywords;seoImage=page.image||seoImage;
      } else if(path==="/kategori.html"&&url.searchParams.has("category")){
        const slug=url.searchParams.get("category");category=(content.categories||[]).find(c=>c.slug===slug)||null;if(!category)return text("Kategori bulunamadı",404);title=category.seoTitle||`${category.name} | Mesture Giyim Rize`;description=category.seoDescription||category.description;seoKeywords=category.seoKeywords||seoKeywords;seoImage=category.image||seoImage;
      } else if(path!=="/"&&!path.includes(".")){
        const slug=path.replace(/^\//,"");page=(content.pages||[]).find(p=>p.slug===slug);if(page){path="/sayfa.html";title=page.seoTitle||`${page.title} | Mesture Giyim Rize`;description=page.seoDescription||page.body?.slice(0,155)||description;seoKeywords=page.seoKeywords||seoKeywords;seoImage=page.image||seoImage;}else return text("Not found",404);
      } else if(path.endsWith(".html")&&!["/index.html","/koleksiyon.html","/kategori.html","/biz-kimiz.html","/iletisim.html","/yonetim.html","/sayfa.html"].includes(path)){
        const slug=path.slice(1,-5);category=(content.categories||[]).find(c=>c.slug===slug)||null;
        if(category){title=category.seoTitle||`${category.name} | Mesture Giyim Rize`;description=category.seoDescription||category.description;seoKeywords=category.seoKeywords||seoKeywords;seoImage=category.image||seoImage;if(!embeddedFiles[path])path="/kategori.html";}else return text("Sayfa bulunamadı",404);
      }
      if(path==="/"||path==="/index.html"){title=content.seoTitle||title;description=content.seoDescription||description;path="/index.html"}
      const file=embeddedFiles[path];if(!file)return text("Not found",404);
      let bytes=b64bytes(file.data);if(file.type.startsWith("text/html")){let html=new TextDecoder().decode(bytes);if(path!=="/yonetim.html")html=applySEO(html,title,description,canonical,seoKeywords,seoImage);bytes=new TextEncoder().encode(html)}
      const headers={"content-type":file.type,"cache-control":file.type.startsWith("image/")?"public, max-age=31536000, immutable":"public, max-age=60","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin","x-frame-options":"SAMEORIGIN"};
      return new Response(request.method==="HEAD"?null:bytes,{headers});
    } catch(error) { return json({error:"İstek işlenirken bir hata oluştu."},500); }
  }
};
