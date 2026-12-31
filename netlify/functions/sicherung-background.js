// === TTC-App · Version 652 · netlify/functions/sicherung-background.js · erstellt 31.12.2026 (V652: Vertragsdaten werden nie überschrieben) ===
// Automatische Datensicherung je Verein (Hintergrundfunktion, bis zu 15 Minuten Laufzeit).
//   art "sichern"  – alle Sammlungen von vereine/<id> lesen, gepackt nach Firebase Storage
//                    (sicherungen/<id>/JJJJ-MM-TT_HHMM.json.gz) schreiben, Prüfsumme vergleichen,
//                    danach Sicherungen löschen, die älter als 30 Tage sind (7 bleiben immer).
//   art "probe"    – eine Sicherung in den Probebereich sicherungsprobe/<id> zurückschreiben,
//                    Dokument für Dokument vergleichen, Probebereich wieder löschen.
//   art "zurueck"  – erst den aktuellen Stand sichern, dann zurücksichern:
//                    modus "fehlend" (nur nicht mehr vorhandene Dokumente) oder "alles".
// Aufruf nur mit Signatur durch sicherungstart.js bzw. sicherungen.js. Ergebnis und Fehler stehen
// in config/sicherungAuto. storage.rules sperrt den Ordner sicherungen/ für alle Nutzer.
// Umgebungsvariablen: FIREBASE_PROJECT_ID, FIREBASE_SERVICE_ACCOUNT, optional FIREBASE_STORAGE_BUCKET.

const crypto = require("crypto");
const zlib = require("zlib");
const { vidSauber } = require("./pushversand.js");

const PROJEKT = process.env.FIREBASE_PROJECT_ID || "";
const WURZEL = `projects/${PROJEKT}/databases/(default)/documents`;
const FS = "https://firestore.googleapis.com/v1/";
const ST = "https://storage.googleapis.com/";
const AUFBEWAHRUNG_TAGE = 30, MINDESTENS = 7;
const UNTER = ["entries"];                                  // Unter-Sammlungen (observations/*/entries)
const STATUS_DOK = "config/sicherungAuto";
const NICHT_ZURUECK = new Set([STATUS_DOK, "config/sicherungen"]);
// Beim reinen Ergänzen nicht zurückholen, sonst bekämen ausgetretene Personen wieder Zugang.
const ZUGANG = new Set(["zugang","kalenderAbos"]);

// ── Anmeldung am Google-Dienst ──
function konto(){
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
  if(!sa.client_email || !sa.private_key) throw new Error("FIREBASE_SERVICE_ACCOUNT fehlt");
  return sa;
}
const b64 = x => Buffer.from(x).toString("base64url");
let _token = { wert:"", bis:0 };
async function token(){
  const jetzt = Math.floor(Date.now()/1000);
  if(_token.wert && _token.bis > jetzt+120) return _token.wert;
  const sa = konto();
  const teil = b64(JSON.stringify({ alg:"RS256", typ:"JWT" })) + "." + b64(JSON.stringify({ iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/devstorage.read_write",
    aud: "https://oauth2.googleapis.com/token", iat: jetzt, exp: jetzt+3600 }));
  const jwt = teil + "." + b64(crypto.sign("RSA-SHA256", Buffer.from(teil), sa.private_key));
  const r = await fetch("https://oauth2.googleapis.com/token", { method:"POST",
    headers:{ "Content-Type":"application/x-www-form-urlencoded" },
    body:`grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}` });
  if(!r.ok) throw new Error("Token-Abruf fehlgeschlagen: "+r.status);
  const j = await r.json();
  _token = { wert:j.access_token, bis: jetzt+(j.expires_in||3600) };
  return _token.wert;
}
const warte = ms => new Promise(f=>setTimeout(f,ms));
// Aufruf mit Wiederholung bei Überlastung bzw. kurzen Störungen
async function ruf(url, opt={}, wofuer="Dienst", ok404=false){
  for(let v=0;;v++){
    let r=null, grund="";
    try{ r = await fetch(url, { ...opt, headers:{ ...(opt.headers||{}), Authorization:`Bearer ${await token()}` } }); }
    catch(e){ grund = e && e.message || "Netzfehler"; }
    if(r && (r.ok || (ok404 && r.status===404))) return r;
    if(v<3 && (!r || r.status===429 || r.status>=500)){ await warte(module.exports.PAUSE*(v+1)); continue; }
    throw new Error(`${wofuer}: ${r ? r.status : grund}`);
  }
}

// ── Firestore-Werte ↔ Sicherungsformat (wie „Sicherung jetzt erstellen“ in der App) ──
function ausRest(v){
  if("nullValue" in v) return null;
  if("stringValue" in v) return v.stringValue;
  if("booleanValue" in v) return v.booleanValue;
  if("integerValue" in v) return Number(v.integerValue);
  if("doubleValue" in v) return Number.isFinite(Number(v.doubleValue)) ? Number(v.doubleValue) : { __typ:"zahl", w:String(v.doubleValue) };
  if("arrayValue" in v) return (v.arrayValue.values||[]).map(ausRest);
  if("mapValue" in v) return felderAus(v.mapValue.fields);
  if("timestampValue" in v){
    const m = /^(.*?)(?:\.(\d+))?Z$/.exec(v.timestampValue);
    return { __typ:"zeitstempel", s: Date.parse(m[1]+"Z")/1000, n: Number(((m[2]||"")+"000000000").slice(0,9)) };
  }
  if("bytesValue" in v) return { __typ:"bytes", b64:v.bytesValue };
  if("geoPointValue" in v) return { __typ:"geo", lat:v.geoPointValue.latitude||0, lng:v.geoPointValue.longitude||0 };
  if("referenceValue" in v) return { __typ:"referenz", pfad: v.referenceValue.split("/documents/")[1] || "" };
  throw new Error("Unbekannter Feldtyp: "+Object.keys(v).join());
}
function felderAus(f){ const o={}; for(const k of Object.keys(f||{})) setze(o,k,ausRest(f[k])); return o; }
function setze(o,k,v){ Object.defineProperty(o,k,{ value:v, enumerable:true, configurable:true, writable:true }); }
function zuRest(v){
  if(v===null || v===undefined) return { nullValue:null };
  if(typeof v==="string") return { stringValue:v };
  if(typeof v==="boolean") return { booleanValue:v };
  if(typeof v==="number") return Number.isSafeInteger(v) && !Object.is(v,-0) ? { integerValue:String(v) } : { doubleValue:v };
  if(Array.isArray(v)) return { arrayValue:{ values:v.map(zuRest) } };
  if(v.__typ==="zeitstempel") return { timestampValue: new Date(v.s*1000).toISOString().slice(0,19)+"."+String(v.n||0).padStart(9,"0")+"Z" };
  if(v.__typ==="bytes") return { bytesValue:v.b64||"" };
  if(v.__typ==="geo") return { geoPointValue:{ latitude:v.lat, longitude:v.lng } };
  if(v.__typ==="referenz") return { referenceValue:`${WURZEL}/${v.pfad}` };
  if(v.__typ==="zahl") return { doubleValue:v.w };
  return { mapValue:{ fields:felderZu(v) } };
}
function felderZu(o){ const f={}; for(const k of Object.keys(o)) setze(f,k,zuRest(o[k])); return f; }
function sortiert(x){
  if(Array.isArray(x)) return x.map(sortiert);
  if(x && typeof x==="object"){ const o={}; for(const k of Object.keys(x).sort()) setze(o,k,sortiert(x[k])); return o; }
  return x;
}
const text = x => JSON.stringify(sortiert(x));

// ── Firestore lesen/schreiben (basis = Pfad unter documents, z. B. "vereine/ttc-…") ──
const pfadUrl = p => p.split("/").map(encodeURIComponent).join("/");
async function sammlungen(basis){
  const aus=[]; let seite="";
  do{
    const r = await ruf(`${FS}${WURZEL}/${pfadUrl(basis)}:listCollectionIds`, { method:"POST", headers:{ "Content-Type":"application/json" },
      body: JSON.stringify({ pageSize:100, ...(seite?{pageToken:seite}:{}) }) }, "Datenbank");
    const j = await r.json(); aus.push(...(j.collectionIds||[])); seite = j.nextPageToken||"";
  } while(seite);
  return aus.sort();
}
async function* dokumente(basis, name, nurNamen){
  let seite="";
  do{
    const r = await ruf(`${FS}${WURZEL}/${pfadUrl(basis+"/"+name)}?pageSize=100${nurNamen?"&mask.fieldPaths=__name__":""}${seite?`&pageToken=${encodeURIComponent(seite)}`:""}`, {}, "Datenbank");
    const j = await r.json();
    for(const d of (j.documents||[])) yield { pfad: d.name.slice(`${WURZEL}/${basis}/`.length), felder: d.fields||{} };
    seite = j.nextPageToken||"";
  } while(seite);
}
// Alle Dokumente einer Unter-Sammlung, auch wenn das übergeordnete Dokument nicht existiert.
async function unterDokumente(basis, name){
  const r = await ruf(`${FS}${WURZEL}/${pfadUrl(basis)}:runQuery`, { method:"POST", headers:{ "Content-Type":"application/json" },
    body: JSON.stringify({ structuredQuery:{ from:[{ collectionId:name, allDescendants:true }] } }) }, "Datenbank");
  const j = await r.json();
  const fehler = (Array.isArray(j)?j:[j]).find(x=>x && x.error);
  if(fehler) throw new Error("Datenbank: "+(fehler.error.message||"Abfrage"));
  return j.filter(x=>x.document).map(x=>({ pfad: x.document.name.slice(`${WURZEL}/${basis}/`.length), felder: x.document.fields||{} }));
}
async function schreibe(eintraege){   // [{name, felder}] bzw. [{name, loeschen:true}]
  let paket=[], bytes=0, n=0;
  const ab = async()=>{ if(!paket.length) return;
    await ruf(`${FS}${WURZEL}:commit`, { method:"POST", headers:{ "Content-Type":"application/json" }, body:`{"writes":[${paket.join(",")}]}` }, "Datenbank schreiben");
    n+=paket.length; paket=[]; bytes=0; };
  for(const e of eintraege){
    const s = JSON.stringify(e.loeschen ? { delete:e.name } : { update:{ name:e.name, fields:e.felder } });
    const g = Buffer.byteLength(s);
    if(paket.length>=200 || (bytes && bytes+g>4000000)) await ab();
    paket.push(s); bytes+=g;
  }
  await ab(); return n;
}
async function status(vid, neu){
  const name = `${WURZEL}/vereine/${vid}/${STATUS_DOK}`;
  const maske = Object.keys(neu).map(k=>`updateMask.fieldPaths=${k}`).join("&");
  await ruf(`${FS}${name}?${maske}`, { method:"PATCH", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ fields:felderZu(neu) }) }, "Datenbank schreiben");
}

// ── Speicher (Firebase Storage) ──
let _bucket="";
async function bucket(){
  if(_bucket) return _bucket;
  const eigen = String(process.env.FIREBASE_STORAGE_BUCKET||"").replace(/^gs:\/\//,"").trim();
  let letzter="";
  for(const b of eigen ? [eigen] : [`${PROJEKT}.firebasestorage.app`, `${PROJEKT}.appspot.com`]){
    try{ await ruf(`${ST}storage/v1/b/${b}/o?maxResults=1&prefix=sicherungen/`, {}, "Speicher"); return (_bucket=b); }
    catch(e){ letzter=e.message; }
  }
  throw new Error(letzter||"Speicher nicht gefunden");
}
const DATEI = /^(\d{4}-\d{2}-\d{2})_(\d{4})(_vor-ruecksicherung)?\.json\.gz$/;
async function dateien(vid){
  const b = await bucket(), aus=[]; let seite="";
  do{
    const r = await ruf(`${ST}storage/v1/b/${b}/o?prefix=${encodeURIComponent(`sicherungen/${vid}/`)}&fields=nextPageToken,items(name,size,timeCreated)${seite?`&pageToken=${encodeURIComponent(seite)}`:""}`, {}, "Speicher");
    const j = await r.json();
    for(const i of (j.items||[])){ const datei=i.name.split("/").pop(); if(DATEI.test(datei)) aus.push({ datei, groesse:Number(i.size)||0, erstellt:i.timeCreated||"" }); }
    seite = j.nextPageToken||"";
  } while(seite);
  return aus.sort((x,y)=>y.datei.localeCompare(x.datei));
}
const objekt = (vid,datei) => encodeURIComponent(`sicherungen/${vid}/${datei}`);
async function ladeSicherung(vid, datei){
  const r = await ruf(`${ST}storage/v1/b/${await bucket()}/o/${objekt(vid,datei)}?alt=media`, { headers:{ "Accept-Encoding":"gzip" } }, "Speicher");
  let buf = Buffer.from(await r.arrayBuffer());
  if(buf[0]===0x1f && buf[1]===0x8b) buf = zlib.gunzipSync(buf);   // je nach Übertragung schon entpackt
  const d = JSON.parse(buf.toString("utf8"));
  if(d.format!=="ttc-app-sicherung") throw new Error("Keine gültige Sicherungsdatei.");
  if(d.verein!==vid) throw new Error("Die Sicherung gehört zu einem anderen Verein.");
  return d;
}

// ── Sichern ──
function berlin(d){
  const t = Object.fromEntries(new Intl.DateTimeFormat("de-DE",{ timeZone:"Europe/Berlin", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(d).map(p=>[p.type,p.value]));
  return `${t.year}-${t.month}-${t.day}_${t.hour}${t.minute}`;
}
async function sichern(vid, zusatz=""){
  const basis=`vereine/${vid}`, jetzt=new Date();
  const gz = zlib.createGzip(), teile=[]; gz.on("data",c=>teile.push(c));
  const fertig = new Promise((ja,nein)=>{ gz.on("end",ja); gz.on("error",nein); });
  const schreib = s => gz.write(s) ? null : new Promise(f=>gz.once("drain",f));
  const zaehler={}; let gesamt=0;
  await schreib(JSON.stringify({ format:"ttc-app-sicherung", formatVersion:1, appVersion:"Server V651", verein:vid,
    erstellt:jetzt.toISOString(), datenWurzel:basis }).slice(0,-1)+',"sammlungen":{');
  const liste = await sammlungen(basis);
  if(!liste.includes("config") || !liste.includes("players")) throw new Error("Vereinsdaten nicht vollständig lesbar");
  let erste=true;
  for(const name of liste){
    await schreib((erste?"":",")+JSON.stringify(name)+":{"); erste=false;
    let n=0;
    for await(const d of dokumente(basis,name)){
      await schreib((n?",":"")+JSON.stringify(d.pfad.split("/").pop())+":"+JSON.stringify(felderAus(d.felder))); n++;
    }
    await schreib("}"); zaehler[name]=n; gesamt+=n;
  }
  const unter={};
  for(const name of UNTER){
    let n=0;
    for(const d of await unterDokumente(basis,name)){
      const seg=d.pfad.split("/"), id=seg.pop(), p=seg.join("/");
      if(!unter[p]) setze(unter,p,{}); setze(unter[p],id,felderAus(d.felder)); n++;
    }
    zaehler["*/"+name]=n; gesamt+=n;
  }
  if(!zaehler.players) throw new Error("Keine Personen gelesen, Sicherung verworfen");
  await schreib('},"unterSammlungen":'+JSON.stringify(unter)+',"zaehler":'+JSON.stringify(zaehler)+',"fehler":{}}');
  gz.end(); await fertig;
  const inhalt = Buffer.concat(teile), datei = berlin(jetzt)+zusatz+".json.gz";
  // Mehrteiliger Upload, damit Inhaltstyp und Packung zur Datei gespeichert werden
  const grenze = "g"+crypto.randomBytes(12).toString("hex");
  const koerper = Buffer.concat([ Buffer.from(`--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name:`sicherungen/${vid}/${datei}`, contentType:"application/json", contentEncoding:"gzip", cacheControl:"private, no-store" })}\r\n--${grenze}\r\nContent-Type: application/json\r\n\r\n`), inhalt, Buffer.from(`\r\n--${grenze}--`) ]);
  const r = await ruf(`${ST}upload/storage/v1/b/${await bucket()}/o?uploadType=multipart`, { method:"POST", headers:{ "Content-Type":`multipart/related; boundary=${grenze}` }, body:koerper }, "Speicher");
  const meta = await r.json();
  if(meta.md5Hash!==crypto.createHash("md5").update(inhalt).digest("base64")) throw new Error("Prüfsumme der gespeicherten Datei stimmt nicht");
  return { datei, groesse:inhalt.length, dokumente:gesamt };
}
async function aufraeumen(vid){
  const grenze = berlin(new Date(Date.now()-AUFBEWAHRUNG_TAGE*86400000)).slice(0,10);
  const alt = (await dateien(vid)).slice(MINDESTENS).filter(d=>d.datei.slice(0,10)<grenze);
  for(const d of alt) await ruf(`${ST}storage/v1/b/${await bucket()}/o/${objekt(vid,d.datei)}`, { method:"DELETE" }, "Speicher", true);
  return alt.length;
}

// ── Zurücksichern ──
function eintraege(daten){
  const aus=[];
  for(const [name,docs] of Object.entries(daten.sammlungen||{})) for(const [id,x] of Object.entries(docs||{})) aus.push({ pfad:`${name}/${id}`, sammlung:name, x });
  for(const [p,docs] of Object.entries(daten.unterSammlungen||{})) for(const [id,x] of Object.entries(docs||{})) aus.push({ pfad:`${p}/${id}`, sammlung:p.split("/")[0], x });
  return aus;
}
async function alleLesen(basis, nurNamen){
  const m=new Map();
  for(const name of await sammlungen(basis)) for await(const d of dokumente(basis,name,nurNamen)) m.set(d.pfad, nurNamen?1:text(felderAus(d.felder)));
  for(const name of UNTER) for(const d of await unterDokumente(basis,name)) m.set(d.pfad, nurNamen?1:text(felderAus(d.felder)));
  return m;
}
async function probe(vid, datei){
  const basis=`sicherungsprobe/${vid}`;
  const leeren = async()=> schreibe([...(await alleLesen(basis,true)).keys()].map(p=>({ name:`${WURZEL}/${basis}/${p}`, loeschen:true })));
  const liste = eintraege(await ladeSicherung(vid, datei));
  await leeren();   // Reste eines abgebrochenen Laufs
  try{
    await schreibe(liste.map(e=>({ name:`${WURZEL}/${basis}/${e.pfad}`, felder:felderZu(e.x) })));
    const ist = await alleLesen(basis);
    const abweichend = liste.filter(e=>ist.get(e.pfad)!==text(e.x)).length;
    return { dokumente:liste.length, abweichend, ok: abweichend===0 && ist.size===liste.length && liste.length>0 };
  } finally { await leeren(); }
}
async function zurueck(vid, datei, modus){
  const basis=`vereine/${vid}`;
  let liste = eintraege(await ladeSicherung(vid, datei)).filter(e=>!NICHT_ZURUECK.has(e.pfad));
  if(!liste.length) throw new Error("Die Sicherung ist leer");
  const vorher = await sichern(vid, "_vor-ruecksicherung");   // schlägt das fehl, wird nichts geändert
  const da = await alleLesen(basis,true);
  // V652: Der Vertrag gehört dem Betreiber – ein vorhandener Stand wird nie zurückgedreht.
  liste = liste.filter(e=> modus==="alles" ? !(e.sammlung==="vertrag" && da.has(e.pfad)) : (!da.has(e.pfad) && !ZUGANG.has(e.sammlung)));
  const n = await schreibe(liste.map(e=>({ name:`${WURZEL}/${basis}/${e.pfad}`, felder:felderZu(e.x) })));
  return { dokumente:n, vorher:vorher.datei };
}

// ── Signatur: nur die eigenen Funktionen dürfen diese Hintergrundfunktion starten ──
function signatur(zeit, body){
  return crypto.createHmac("sha256", crypto.createHash("sha256").update("sicherung:"+konto().private_key).digest()).update(zeit+"."+body).digest("hex");
}
async function starte(auftrag, event){
  const h=(event&&event.headers)||{};
  const url = process.env.URL || (h.host ? "https://"+h.host : "");
  if(!url) throw new Error("Adresse der App unbekannt");
  const body=JSON.stringify(auftrag), zeit=String(Date.now());
  const r = await fetch(url+"/.netlify/functions/sicherung-background", { method:"POST",
    headers:{ "Content-Type":"application/json", "x-sicherung-zeit":zeit, "x-sicherung-signatur":signatur(zeit,body) }, body });
  if(!r.ok) throw new Error("Start der Sicherung: "+r.status);
}

exports.handler = async (event) => {
  const h=(event&&event.headers)||{}, body=String((event&&event.body)||""), zeit=String(h["x-sicherung-zeit"]||"");
  const ist=Buffer.from(String(h["x-sicherung-signatur"]||"")), soll=Buffer.from(signatur(zeit,body));
  if(ist.length!==soll.length || !crypto.timingSafeEqual(ist,soll) || !(Math.abs(Date.now()-Number(zeit))<15*60000)) return { statusCode:403, body:"" };
  const { art, verein, datei, modus, von } = JSON.parse(body);
  const vid = vidSauber(verein);
  if(!vid || !["sichern","probe","zurueck"].includes(art) || (art!=="sichern" && !DATEI.test(String(datei||"")))) return { statusCode:400, body:"" };
  const feld = { sichern:"sicherung", probe:"probe", zurueck:"ruecksicherung" }[art];
  // Fehler werden vermerkt, nicht geworfen – sonst würde Netlify den Auftrag wiederholen.
  try{
    await status(vid, { laeuft:{ art, seit:Date.now() } });
    if(art==="sichern"){
      const e = await sichern(vid);
      await status(vid, { laeuft:null, fehler:"", fehlerZeit:null, sicherung:{ ...e, stand:Date.now(), von:von||"" } });
      try{ await aufraeumen(vid); }catch(x){ await status(vid, { fehler:"Alte Sicherungen löschen – "+x.message, fehlerZeit:Date.now() }); }
    } else {
      const e = art==="probe" ? await probe(vid,datei) : await zurueck(vid,datei,modus);
      await status(vid, { laeuft:null, [feld]:{ ...e, datei, stand:Date.now(), von:von||"", ...(art==="zurueck"?{modus:modus==="alles"?"alles":"fehlend"}:{}) } });
    }
  }catch(e){
    console.error("sicherung", art, vid, e && e.message);
    const m = String(e && e.message || e).slice(0,300);
    await status(vid, art==="sichern" ? { laeuft:null, fehler:m, fehlerZeit:Date.now() }
      : { laeuft:null, [feld]:{ fehler:m, datei, stand:Date.now(), von:von||"" } }).catch(()=>{});
  }
  return { statusCode:200, body:"" };
};
Object.assign(module.exports, { PAUSE:1500, starte, dateien, bucket, konto, DATEI, berlin, _test:{ ausRest, zuRest, text } });
