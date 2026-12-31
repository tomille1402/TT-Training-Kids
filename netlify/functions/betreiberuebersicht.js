// === TTC-App · Version 652 · netlify/functions/betreiberuebersicht.js · erstellt 31.12.2026 (V652: neu) ===
// Nur für den Betreiber: Überblick über alle Vereine (Vertrag, Personen mit Zugang, Nutzung,
// letzte Sicherung). Die Nutzung kommt aus den Login-Konten und wird nur als Summe je Verein
// zurückgegeben, nie je Person. Es wird ausschließlich gelesen.
// Personen in mehreren Vereinen zählen in jedem dieser Vereine; der Betreiber selbst zählt nicht.
//
// Aufruf per POST mit Login-Nachweis: {} → { ok:true, vereine:[{ id, personen, aktiv7, zuletzt,
//   status, abrechnung, sicherung:{stand,fehler} | fehler }] }

const { alleVereinsIds, setzeVerein, getCollection, getDocStreng } = require("./pushversand.js");
const { pruefeAdmin, fehlerAntwort, BETREIBER } = require("./zugangpruefung.js");
const { kontenAbfragen } = require("./kontenstatus.js");
const norm = m => String(m||"").toLowerCase().trim();

// Letzte Nutzung eines Kontos: Anmeldung oder die letzte Erneuerung des Anmeldenachweises
// (geschieht bei geöffneter App etwa stündlich).
const genutzt = u => Math.max(Number(u.lastLoginAt)||0, Date.parse(u.lastRefreshAt||"")||0);

async function einVerein(id){
  setzeVerein(id);
  const status = await getDocStreng("vertrag/status");
  const abrechnung = await getDocStreng("vertrag/abrechnung");
  const s = await getDocStreng("config/sicherungAuto");
  const mails = (await getCollection("zugang")).map(z=>norm(z.id)).filter(m=>m.includes("@") && !BETREIBER.includes(m));
  let zuletzt = 0, aktiv7 = 0;
  for(let i=0;i<mails.length;i+=100)
    for(const u of await kontenAbfragen(mails.slice(i,i+100))){
      const g = genutzt(u); if(g>zuletzt) zuletzt = g;
      if(g > Date.now()-7*86400000) aktiv7++;
    }
  return { id, personen:mails.length, aktiv7, zuletzt, status, abrechnung,
    sicherung: s ? { stand:(s.sicherung&&s.sicherung.stand)||0, fehler:s.fehler||"" } : null };
}

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  try{
    setzeVerein(null);
    const wer = await pruefeAdmin(event);
    if(!BETREIBER.includes(wer.email)) return { statusCode:403, headers:cors(), body: JSON.stringify({ ok:false, fehler:"Kein Zugriff." }) };
    const vereine = [];
    for(const id of (await alleVereinsIds()).filter(Boolean)){
      try{ vereine.push(await einVerein(id)); }
      catch(e){ console.error("betreiberuebersicht", id, e && e.message); vereine.push({ id, fehler:true }); }
    }
    return { statusCode:200, headers:cors(), body: JSON.stringify({ ok:true, vereine }) };
  }catch(e){ console.error("betreiberuebersicht:", e && e.message); return fehlerAntwort(e, cors()); }
  finally{ setzeVerein(null); }
};

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
