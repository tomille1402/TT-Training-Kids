// === TTC-App · Version 639 · netlify/functions/pushtest.js · erstellt 31.12.2026 (V639: nur noch mit Schlüssel) ===
// Per-URL aufrufbarer TROCKENLAUF des Push-Versands.
//
// Hintergrund: pushversand.js ist in netlify.toml als "Scheduled Function"
// konfiguriert (läuft täglich um 6 Uhr). Scheduled Functions lassen sich bei
// Netlify NICHT direkt über eine URL aufrufen – ein Browser-Aufruf von
// /.netlify/functions/pushversand zeigt daher nichts an.
//
// Diese Funktion ist eine NORMALE (nicht geplante) Function und damit ganz
// normal per URL erreichbar:
//   /.netlify/functions/pushtest?key=SCHLUESSEL
//   /.netlify/functions/pushtest?key=SCHLUESSEL&datum=2026-12-08
//
// V639: Der Bericht enthält Namen und Nachrichtentexte. Er wird deshalb nur noch mit dem
// Schlüssel aus der Netlify-Umgebungsvariable PUSH_ADMIN_TOKEN (mind. 16 Zeichen)
// ausgegeben. Ist sie nicht gesetzt, bleibt die Funktion gesperrt.
//
// Sie ruft denselben Handler wie pushversand auf, erzwingt aber IMMER den
// Trockenlauf (dry=1). Es wird also NIE etwas wirklich versendet – egal welche
// Parameter angegeben werden. Der Rückgabe-Bericht ist identisch zum Trockenlauf
// von pushversand (inkl. Empfängernamen und vollständigem Nachrichtentext).
//
// Optionaler Parameter:
//   ?datum=YYYY-MM-DD  – Tag, an dem die Erinnerung laufen würde (Standard: heute).
//                        Das ist das Spieldatum minus der in der Push-Regel
//                        eingestellten Vorlauftage.

const crypto = require("crypto");
const pushversand = require("./pushversand.js");

function schluesselOk(eingabe){
  const soll = String(process.env.PUSH_ADMIN_TOKEN || "").trim();
  if(soll.length < 16) return false;
  const h = x => crypto.createHash("sha256").update(String(x || "")).digest();
  return crypto.timingSafeEqual(h(soll), h(eingabe));
}

exports.handler = async (event) => {
  // Query-Parameter übernehmen, aber dry=1 fest erzwingen (kein echter Versand).
  const q = Object.assign({}, (event && event.queryStringParameters) || {});
  const key = q.key; delete q.key;
  if(!schluesselOk(key)){
    return { statusCode:403, headers:{ "Content-Type":"text/plain; charset=utf-8", "Cache-Control":"no-store" }, body:"Kein Zugriff." };
  }
  q.dry = "1";
  const safeEvent = Object.assign({}, event, { queryStringParameters: q });
  return pushversand.handler(safeEvent);
};
