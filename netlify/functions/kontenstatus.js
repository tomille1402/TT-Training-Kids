// === TTC-App · Version 646 · netlify/functions/kontenstatus.js · erstellt 31.12.2026 (V646: Kontenabfrage auch für kontoloeschen) ===
// Nur für Admins: Welche Adressen aus der Zugangsliste des Vereins haben ein Login-Konto, und
// ist die E-Mail-Adresse bestätigt? Firebase gibt diese Angaben nur serverseitig heraus.
// Es wird ausschließlich gelesen, nichts geändert und nichts verschickt.
//
// Aufruf aus der App per POST mit Login-Nachweis: { verein }
//   → { ok:true, konten:[{ email, status:"bestaetigt"|"unbestaetigt"|"ohneKonto", letzterLogin }] }
//
// Benötigt FIREBASE_PROJECT_ID und FIREBASE_SERVICE_ACCOUNT (wie pushversand.js).

const crypto = require("crypto");
const { getCollection, setzeVerein } = require("./pushversand.js");
const { pruefeAdmin, fehlerAntwort } = require("./zugangpruefung.js");

const b64 = x => Buffer.from(x).toString("base64url");
let _token = { wert:"", bis:0 };
// Eigener Nachweis mit der Berechtigung für die Kontenabfrage (der von pushversand.js gilt nur
// für die Datenbank).
async function kontenToken(){
  const jetzt = Math.floor(Date.now()/1000);
  if(_token.wert && _token.bis > jetzt+60) return _token.wert;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
  if(!sa.client_email || !sa.private_key) throw new Error("FIREBASE_SERVICE_ACCOUNT fehlt");
  const teil = b64(JSON.stringify({ alg:"RS256", typ:"JWT" })) + "." + b64(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/identitytoolkit",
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

// Fragt Konten in Paketen ab. Lehnt Google ein Paket wegen einer fehlerhaften Adresse ab, wird
// es geteilt, damit eine einzelne Adresse nicht die ganze Liste verhindert.
async function kontenAbfragen(adressen){
  if(!adressen.length) return [];
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT_ID}/accounts:lookup`, {
    method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${await kontenToken()}` },
    body: JSON.stringify({ email: adressen }) });
  if(r.ok) return (await r.json()).users || [];
  if(r.status===400){
    if(adressen.length===1) return [];
    const m = Math.ceil(adressen.length/2);
    return [...await kontenAbfragen(adressen.slice(0,m)), ...await kontenAbfragen(adressen.slice(m))];
  }
  throw new Error("Kontenabfrage: "+r.status);
}

exports.kontenToken = kontenToken;        // V646: für kontoloeschen.js
exports.kontenAbfragen = kontenAbfragen;
exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  let body;
  try { body = JSON.parse(event.body||"{}"); }
  catch(e){ return { statusCode:400, headers:cors(), body:"Ungültiger Body." }; }
  setzeVerein(body.verein||null);

  try{
    await pruefeAdmin(event);
    const adressen = (await getCollection("zugang")).map(z=>String(z.id||"").toLowerCase()).filter(m=>m.includes("@"));
    if(!adressen.length) throw new Error("Zugangsliste nicht lesbar");
    const gefunden = new Map();
    for(let i=0;i<adressen.length;i+=100)
      for(const u of await kontenAbfragen(adressen.slice(i,i+100))) gefunden.set(String(u.email||"").toLowerCase(), u);
    const konten = adressen.map(email=>{
      const u = gefunden.get(email);
      return { email, status: !u ? "ohneKonto" : (u.emailVerified===true ? "bestaetigt" : "unbestaetigt"),
        letzterLogin: u && Number(u.lastLoginAt) || 0 };
    });
    return { statusCode:200, headers:cors(), body: JSON.stringify({ ok:true, konten }) };
  }catch(e){ console.error("kontenstatus:", e && e.message); return fehlerAntwort(e, cors()); }
};

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
