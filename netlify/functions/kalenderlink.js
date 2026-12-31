// === TTC-App · Version 644 · netlify/functions/kalenderlink.js · erstellt 31.12.2026 (V644: neu) ===
// Liefert der angemeldeten Person ihre persönliche Kennung für das Kalender-Abo
// (beim ersten Aufruf wird sie angelegt). Nur Links mit gültiger Kennung enthalten die Namen
// von Betreuern und Fahrern, siehe calendar.js.
//
// Ablage: vereine/<id>/kalenderAbos/<Login-Kennung> = { token, email, erstellt }.
// Diese Sammlung ist in den Firestore-Regeln für Mitglieder gesperrt; gelesen und
// geschrieben wird sie nur hier (Service-Account).
//
// Aufruf aus der App per POST mit Login-Nachweis: { verein } → { ok:true, abo:"<Kennung>" }

const crypto = require("crypto");
const { getDocStreng, patchDoc, legeDocAnFallsNeu, setzeVerein } = require("./pushversand.js");
const { pruefeMitglied, fehlerAntwort } = require("./zugangpruefung.js");

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  let body;
  try { body = JSON.parse(event.body||"{}"); }
  catch(e){ return { statusCode:400, headers:cors(), body:"Ungültiger Body." }; }
  setzeVerein(body.verein||null);

  try{
    const { uid, email } = await pruefeMitglied(event);
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error("Unerwartete Login-Kennung");
    const pfad = "kalenderAbos/" + uid;
    let abo = await getDocStreng(pfad);
    if(!abo || !abo.token){
      // Nur anlegen, wenn noch nichts da ist: zwei gleichzeitig geöffnete Geräte erhalten
      // so dieselbe Kennung.
      await legeDocAnFallsNeu(pfad, { token: crypto.randomBytes(32).toString("base64url"), email, erstellt: Date.now() });
      abo = await getDocStreng(pfad);
      if(!abo || !abo.token) throw new Error("Kennung konnte nicht angelegt werden");
    }
    // Login-Adresse hat sich geändert → nachführen, sonst würde der Link ungültig.
    if(abo.email !== email && !(await patchDoc(pfad, { ...abo, email }))) throw new Error("Adresse konnte nicht aktualisiert werden");
    return { statusCode:200, headers:cors(), body: JSON.stringify({ ok:true, abo:`${uid}.${abo.token}` }) };
  }catch(e){ return fehlerAntwort(e, cors()); }
};

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
