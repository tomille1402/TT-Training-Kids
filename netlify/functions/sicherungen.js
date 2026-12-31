// === TTC-App · Version 651 · netlify/functions/sicherungen.js · erstellt 31.12.2026 (V651: neu) ===
// Bedienung der automatischen Datensicherung aus der App (Verwaltung › System › Datensicherung).
// Nur Super-Admins des Vereins und der Betreiber, das Zurücksichern nur der Betreiber.
//
// Aufruf per POST mit Login-Nachweis: { verein, aktion, datei?, modus? }
//   liste   → { ok, dateien:[{datei,groesse,erstellt}] }
//   link    → { ok, url }  (Download-Adresse, 10 Minuten gültig)
//   sichern | probe | zurueck → { ok }  (läuft im Hintergrund, Ergebnis in config/sicherungAuto)

const crypto = require("crypto");
const { setzeVerein, vidSauber, getDocStreng } = require("./pushversand.js");
const { pruefeAdmin, fehlerAntwort, BETREIBER } = require("./zugangpruefung.js");
const { starte, dateien, bucket, konto, DATEI } = require("./sicherung-background.js");

const norm = m => String(m||"").toLowerCase().trim();
const kodiert = s => encodeURIComponent(s).replace(/[!'()*]/g, c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
// Signierte Adresse nach Google Cloud Storage V4
function signierteAdresse(b, objekt, dateiname, jetzt=new Date()){
  const sa = konto(), zeit = jetzt.toISOString().replace(/[-:]|\.\d{3}/g,""), bereich = `${zeit.slice(0,8)}/auto/storage/goog4_request`;
  const q = { "X-Goog-Algorithm":"GOOG4-RSA-SHA256", "X-Goog-Credential":`${sa.client_email}/${bereich}`, "X-Goog-Date":zeit,
    "X-Goog-Expires":"600", "X-Goog-SignedHeaders":"host", "response-content-disposition":`attachment; filename="${dateiname}"` };
  const abfrage = Object.keys(q).sort().map(k=>`${kodiert(k)}=${kodiert(q[k])}`).join("&");
  const pfad = `/${b}/${objekt.split("/").map(kodiert).join("/")}`;
  const kanon = ["GET", pfad, abfrage, "host:storage.googleapis.com", "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const sig = crypto.sign("RSA-SHA256", Buffer.from(["GOOG4-RSA-SHA256", zeit, bereich, sha(kanon)].join("\n")), sa.private_key).toString("hex");
  return `https://storage.googleapis.com${pfad}?${abfrage}&X-Goog-Signature=${sig}`;
}

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return { statusCode:405, headers:cors(), body:"Nur POST." };
  let body;
  try { body = JSON.parse(event.body||"{}") || {}; }
  catch(e){ return { statusCode:400, headers:cors(), body:"Ungültiger Body." }; }
  const vid = vidSauber(body.verein), aktion = String(body.aktion||""), datei = String(body.datei||"");
  const antwort = (code, o) => ({ statusCode:code, headers:cors(), body: JSON.stringify(o) });
  if(!vid || !["liste","link","sichern","probe","zurueck"].includes(aktion) || (["link","probe","zurueck"].includes(aktion) && !DATEI.test(datei)))
    return antwort(400, { ok:false, fehler:"Angaben fehlen." });
  setzeVerein(vid);
  try{
    const wer = await pruefeAdmin(event), betreiber = BETREIBER.includes(wer.email);
    if(!betreiber){
      const rollen = (await getDocStreng("config/rollen")) || {};
      if(aktion==="zurueck" || !(rollen.superAdmins||[]).map(norm).includes(wer.email)) return antwort(403, { ok:false, fehler:"Kein Zugriff." });
    }
    if(aktion==="liste") return antwort(200, { ok:true, dateien: await dateien(vid) });
    if(aktion==="link") return antwort(200, { ok:true, url: signierteAdresse(await bucket(), `sicherungen/${vid}/${datei}`, `Sicherung_${vid}_${datei.replace(/\.gz$/,"")}`) });
    await starte({ art:aktion, verein:vid, datei, modus: body.modus==="alles"?"alles":"fehlend", von:wer.email }, event);
    return antwort(200, { ok:true });
  }catch(e){ console.error("sicherungen:", e && e.message); return fehlerAntwort(e, cors()); }
};
exports._test = { signierteAdresse };

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Allow-Methods":"POST, OPTIONS" };
}
