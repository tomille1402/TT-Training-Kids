// === TTC-App · Version 646 · netlify/functions/zugangpruefung.js · erstellt 31.12.2026 (V646: Betreiberliste exportiert) ===
// Gemeinsame Zugangsprüfung für die von der App aufgerufenen Funktionen (absagealarm,
// einsatzalarm, turnieralarm, nachrichtaktualisieren). Vorher konnte sie jeder aufrufen,
// der die Adresse kannte.
//
// Die App schickt den Firebase-Login-Nachweis (ID-Token) im Kopf mit:
//   Authorization: Bearer <Token>
// Geprüft werden Unterschrift (öffentliche Zertifikate von Google), Projekt, Aussteller und
// Ablaufzeit. Danach muss die Login-Adresse in der Zugangsliste des Vereins stehen
// (vereine/<id>/zugang/<E-Mail>) – dieselbe Bedingung wie „vIstMitglied" in den Firestore-Regeln.
//
// Benötigt nur die vorhandene Umgebungsvariable FIREBASE_PROJECT_ID (und den
// Service-Account für das Lesen der Zugangsliste, siehe pushversand.js).

const crypto = require("crypto");
const { getDocStreng } = require("./pushversand.js");

const ZERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const BETREIBER = ["thomas@meilinger.net"];   // wie isPlattformAdmin() in firestore.rules
let _zert = { liste:{}, bis:0 };

class ZugangFehler extends Error {
  constructor(status, text){ super(text); this.status = status; }
}

async function zertifikate(neu){
  if(!neu && Date.now() < _zert.bis) return _zert.liste;
  const r = await fetch(ZERT_URL);
  if(!r.ok) throw new ZugangFehler(503, "Anmeldung zurzeit nicht prüfbar.");
  const m = /max-age=(\d+)/.exec((r.headers && r.headers.get("cache-control")) || "");
  _zert = { liste: await r.json(), bis: Date.now() + (m ? Number(m[1]) : 3600)*1000 };
  return _zert.liste;
}

async function tokenPruefen(token){
  const ungueltig = () => new ZugangFehler(401, "Bitte neu anmelden.");
  const teile = String(token||"").split(".");
  if(teile.length !== 3) throw ungueltig();
  let kopf, daten;
  try{
    kopf  = JSON.parse(Buffer.from(teile[0], "base64url").toString("utf8"));
    daten = JSON.parse(Buffer.from(teile[1], "base64url").toString("utf8"));
  }catch(e){ throw ungueltig(); }
  if(!kopf || !daten || kopf.alg !== "RS256" || typeof kopf.kid !== "string") throw ungueltig();

  const projekt = process.env.FIREBASE_PROJECT_ID || "";
  const jetzt = Math.floor(Date.now()/1000);
  if(!projekt || daten.aud !== projekt || daten.iss !== `https://securetoken.google.com/${projekt}`) throw ungueltig();
  if(!(Number(daten.exp) > jetzt) || !(Number(daten.iat) <= jetzt + 300) || !daten.sub) throw ungueltig();

  let liste = await zertifikate(false);
  if(!Object.prototype.hasOwnProperty.call(liste, kopf.kid)) liste = await zertifikate(true);
  if(!Object.prototype.hasOwnProperty.call(liste, kopf.kid)) throw ungueltig();
  let ok = false;
  try{
    const schluessel = new crypto.X509Certificate(liste[kopf.kid]).publicKey;
    ok = crypto.verify("RSA-SHA256", Buffer.from(`${teile[0]}.${teile[1]}`), schluessel, Buffer.from(teile[2], "base64url"));
  }catch(e){ ok = false; }
  if(!ok) throw ungueltig();
  return daten;
}

async function istZugelassen(email){
  return BETREIBER.includes(email) || !!(await getDocStreng("zugang/" + encodeURIComponent(email)));
}

// Vorher muss setzeVerein(...) aufgerufen sein: geprüft wird die Zugangsliste dieses Vereins.
// Liefert { uid, email } oder wirft einen ZugangFehler (status 401/403/503).
async function pruefeMitglied(event){
  const h = (event && event.headers) || {};
  const m = /^Bearer\s+(\S+)$/i.exec(String(h.authorization || h.Authorization || "").trim());
  if(!m) throw new ZugangFehler(401, "Anmeldung erforderlich.");
  const daten = await tokenPruefen(m[1]);
  const email = String(daten.email||"").toLowerCase().trim();
  if(!email || email.includes("/")) throw new ZugangFehler(403, "Kein Zugriff.");
  if(!(await istZugelassen(email))) throw new ZugangFehler(403, "Kein Zugriff.");
  return { uid: daten.sub, email };
}

// V645: wie pruefeMitglied, zusätzlich muss die Adresse in der Admin-Liste stehen
// (config/rollen) – dieselbe Bedingung wie „vIstAdmin" in den Firestore-Regeln.
async function pruefeAdmin(event){
  const wer = await pruefeMitglied(event);
  if(BETREIBER.includes(wer.email)) return wer;
  const d = (await getDocStreng("config/rollen")) || {};
  const liste = [].concat(d.admins||[], d.superAdmins||[]).map(x=>String(x).toLowerCase().trim());
  if(!liste.includes(wer.email)) throw new ZugangFehler(403, "Nur für Admins.");
  return wer;
}

// Kurzform für die Funktionen: liefert null (Zugang ok) oder die fertige Fehlerantwort.
async function zugangSperre(event, kopfzeilen){
  try{ await pruefeMitglied(event); return null; }
  catch(e){ return fehlerAntwort(e, kopfzeilen); }
}
function fehlerAntwort(e, kopfzeilen){
  const bekannt = e instanceof ZugangFehler;
  return { statusCode: bekannt ? e.status : 503, headers: kopfzeilen,
    body: JSON.stringify({ ok:false, fehler: bekannt ? e.message : "Zurzeit nicht möglich. Bitte später erneut versuchen." }) };
}

// V644: persönliche Kennung aus dem Kalender-Abo-Link („<Login-Kennung>.<Token>") prüfen.
// Gültig nur, solange die Person in der Zugangsliste des Vereins steht. Liefert true/false;
// Lesefehler werden geworfen, damit der Kalender dann seinen letzten Stand behält.
async function aboGueltig(abo){
  const m = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/.exec(String(abo||""));
  if(!m) return false;
  const d = await getDocStreng("kalenderAbos/" + m[1]);
  if(!d || !d.token || !d.email) return false;
  const h = x => crypto.createHash("sha256").update(String(x)).digest();
  if(!crypto.timingSafeEqual(h(d.token), h(m[2]))) return false;
  return istZugelassen(String(d.email));
}

module.exports = { BETREIBER, pruefeMitglied, pruefeAdmin, zugangSperre, fehlerAntwort, aboGueltig };
