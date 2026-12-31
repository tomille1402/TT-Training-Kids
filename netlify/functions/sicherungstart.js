// === TTC-App · Version 651 · netlify/functions/sicherungstart.js · erstellt 31.12.2026 (V651: neu) ===
// Geplanter Lauf (siehe netlify.toml), jede Nacht: startet für jeden Verein die automatische
// Datensicherung. Liegt die letzte erfolgreiche Sicherung mehr als zwei Tage zurück, erhalten die
// Super-Admins des Vereins eine Nachricht hinter der Glocke (höchstens eine je Tag).

const { alleVereinsIds, setzeVerein, getDocStreng, getCollection, legeDocAnFallsNeu, patchDoc, heuteISO } = require("./pushversand.js");
const { BETREIBER } = require("./zugangpruefung.js");
const { starte } = require("./sicherung-background.js");
const norm = m => String(m||"").toLowerCase().trim();

async function warnen(){
  const s = await getDocStreng("config/sicherungAuto");
  if(!s){ await patchDoc("config/sicherungAuto", { seit:Date.now() }); return; }
  const stand = Number((s.sicherung&&s.sicherung.stand) || s.seit || 0);
  if(!stand || Date.now()-stand < 50*3600000) return;
  const rollen = (await getDocStreng("config/rollen")) || {};
  const mails = new Set([...(rollen.superAdmins||[]), ...BETREIBER].map(norm));
  const empfaenger = (await getCollection("players")).filter(p=>p.status!=="geloescht" && mails.has(norm(p.email))).map(p=>p.id);
  if(!empfaenger.length) return;
  const heute = heuteISO(0);
  await legeDocAnFallsNeu("appNachrichten/sicherung_"+heute, { titel:"⚠️ Datensicherung prüfen",
    text:"Die automatische Datensicherung ist seit mehr als zwei Tagen nicht gelungen. Näheres unter Verwaltung › System › Datensicherung."+(s.fehler?` (${s.fehler})`:""),
    empfaenger, kategorie:"sonstiges", erstellt:heute, ts:Date.now() });
}

exports.handler = async (event) => {
  let fehler=0;
  const ids = (await alleVereinsIds()).filter(Boolean);   // ohne Vereinsbereich keine automatische Sicherung
  for(const vid of ids){
    try{ await starte({ art:"sichern", verein:vid, von:"" }, event); }
    catch(e){ fehler++; console.error("sicherungstart", vid, e && e.message); }
  }
  for(const vid of ids){
    try{ setzeVerein(vid); await warnen(); }catch(e){ console.error("sicherungstart Hinweis", vid, e && e.message); }
  }
  setzeVerein(null);
  return { statusCode: fehler?500:200, body:`${ids.length-fehler} von ${ids.length} Sicherungen gestartet` };
};
