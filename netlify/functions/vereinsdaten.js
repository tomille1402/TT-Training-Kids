// === TTC-App · Version 650 · netlify/functions/vereinsdaten.js · erstellt 31.12.2026 (V650: neu, nur für die einmalige Übernahme) ===
// Bankverbindung und Datenschutz-Verantwortlicher des TTC standen bis V649 fest im
// öffentlich ladbaren Programmcode. Seit V650 stehen sie nur noch in den Vereinsdaten
// (config/clubConfig.verein). Diese Funktion liefert die bisherigen Werte genau einmal für die
// Übernahme – nur an angemeldete Admins des TTC. Serverfunktionen werden nicht an Besucher
// ausgeliefert. Nach der Übernahme kann die Datei gelöscht werden.
//
// Aufruf aus der App per POST mit Login-Nachweis: { verein } → { ok:true, werte:{…} }
const { setzeVerein, vidSauber } = require("./pushversand.js");
const { pruefeAdmin, fehlerAntwort } = require("./zugangpruefung.js");

const VEREIN_ID = "ttc-niederzeuzheim";
const WERTE = {
  iban:"DE78 5105 0015 0520 0127 61",
  bic:"NASSDE55XXX",
  bank:"Naspa",
  datenschutzVerantwortlicher:"TTC Niederzeuzheim, vertreten durch den Vereinsvorsitzenden Thomas Meilinger, Mühlenstraße 33, 65620 Waldbrunn-Hausen, E-Mail: thomas@meilinger.net.",
};

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  let body;
  try { body = JSON.parse(event.body||"{}") || {}; }
  catch(e){ return { statusCode:400, headers:cors(), body:"Ungültiger Body." }; }
  // Immer gegen die Admin-Liste des TTC prüfen, egal welcher Verein im Aufruf steht.
  if(body.verein && vidSauber(body.verein)!==VEREIN_ID)
    return { statusCode:403, headers:cors(), body: JSON.stringify({ ok:false, fehler:"Kein Zugriff." }) };
  setzeVerein(VEREIN_ID);
  try{
    await pruefeAdmin(event);
    return { statusCode:200, headers:cors(), body: JSON.stringify({ ok:true, werte:WERTE }) };
  }catch(e){ console.error("vereinsdaten:", e && e.message); return fehlerAntwort(e, cors()); }
};

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
