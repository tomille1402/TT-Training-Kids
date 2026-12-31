// === TTC-App · Version 646 · netlify/functions/kontoloeschen.js · erstellt 31.12.2026 (V646: neu) ===
// Nur für Admins: letzter Schritt beim vollständigen Löschen einer Person. Entfernt Login-Konto,
// Zugang zum Verein und Kalender-Kennung zu den übergebenen Adressen – aber nur, wenn die
// Adresse im Verein von niemandem mehr gebraucht wird. Das Login-Konto bleibt bestehen, wenn die
// Adresse auch in einem anderen Verein verwendet wird.
//
// Aufruf aus der App per POST mit Login-Nachweis: { verein, mails:[…] }
//   → { ok:true, ergebnis:[{ mail, status:"geloescht"|"genutzt"|"geschuetzt"|"andererVerein"|"ohneKonto" }] }

const { getCollection, getDocStreng, setzeVerein, vidSauber, loescheDoc, idsOben } = require("./pushversand.js");
const { pruefeAdmin, fehlerAntwort, BETREIBER } = require("./zugangpruefung.js");
const { kontenToken, kontenAbfragen } = require("./kontenstatus.js");

const norm = m => String(m||"").toLowerCase().trim();

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  let body;
  try { body = JSON.parse(event.body||"{}"); }
  catch(e){ return { statusCode:400, headers:cors(), body:"Ungültiger Body." }; }
  const vid = vidSauber(body.verein);
  const mails = [...new Set((Array.isArray(body.mails)?body.mails:[]).map(norm))].filter(m=>m.includes("@") && !m.includes("/")).slice(0,10);
  if(!vid || !mails.length) return { statusCode:400, headers:cors(), body: JSON.stringify({ ok:false, fehler:"Angaben fehlen." }) };
  setzeVerein(vid);

  try{
    const wer = await pruefeAdmin(event);
    const players = await getCollection("players");
    if(!players.length) throw new Error("Personenliste nicht lesbar");
    const rollen = (await getDocStreng("config/rollen")) || {};
    const admins = [].concat(rollen.admins||[], rollen.superAdmins||[]).map(norm);
    const genutzt = new Set(players.flatMap(p=>[p.email,p.elternEmail,p.elternEmail1,p.elternEmail2]).map(norm).filter(Boolean));

    const ergebnis = [];
    for(const mail of mails){
      if(mail===wer.email || BETREIBER.includes(mail) || admins.includes(mail)){ ergebnis.push({ mail, status:"geschuetzt" }); continue; }
      if(genutzt.has(mail)){ ergebnis.push({ mail, status:"genutzt" }); continue; }
      const konto = (await kontenAbfragen([mail])).find(u=>norm(u.email)===mail) || null;
      const e = encodeURIComponent(mail);
      const andere = (await idsOben(`nutzer/${e}/vereine`)).filter(id=>id!==vid);
      if(konto) await loescheDoc("kalenderAbos/"+encodeURIComponent(konto.localId));
      await loescheDoc("zugang/"+e);
      await loescheDoc(`nutzer/${e}/vereine/${vid}`, true);
      if(andere.length){ ergebnis.push({ mail, status:"andererVerein" }); continue; }
      if(!konto){ ergebnis.push({ mail, status:"ohneKonto" }); continue; }
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT_ID}/accounts:delete`, {
        method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${await kontenToken()}` },
        body: JSON.stringify({ localId: konto.localId }) });
      if(!r.ok) throw new Error("Konto löschen: "+r.status);
      ergebnis.push({ mail, status:"geloescht" });
    }
    return { statusCode:200, headers:cors(), body: JSON.stringify({ ok:true, ergebnis }) };
  }catch(e){ console.error("kontoloeschen:", e && e.message); return fehlerAntwort(e, cors()); }
};

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
