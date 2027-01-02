// === TTC-App · Version 675 · netlify/functions/pushversand.js · erstellt 02.01.2027 (V675: je Termin und Gerät nur eine Nachricht, Sperre gegen doppelte Läufe) ===
// Netlify Scheduled Function: täglicher Versand der Termin-Erinnerungen.
// Liest die Push-Regeln (config/pushRegeln) und ermittelt, welche Spiele und
// Vereinstermine heute eine Erinnerung auslösen, bestimmt die Empfänger und
// verschickt Web-Push an deren angemeldete Geräte (pushAbos). Eine Historie
// (config/pushVersand) verhindert, dass dieselbe Erinnerung doppelt rausgeht.
//
// Benötigte Umgebungsvariablen (Netlify):
//   FIREBASE_PROJECT_ID   – Projekt-ID
//   FIREBASE_API_KEY      – (optional) Web-API-Key für Firestore-REST
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT – für Web-Push
//   PUSH_ADMIN_TOKEN      – (optional) schützt den manuellen Testaufruf

const { einmalJeGeraet } = require("./webpush.js");

const crypto = require("crypto");
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "";
// V501: Saison wird zur Laufzeit aus config/saisons ermittelt (ladeSaison);
// diese Werte gelten nur als Rückfall.
let SAISON     = "spielplan_2026_2027";
let AUF_KEY    = "aufstellung_2026_2027_V";

// ── Service-Account-Authentifizierung ──
// Die Funktion läuft ohne eingeloggten Nutzer, muss aber geschützte Daten
// (Spieler, Abos, Einsätze) lesen und die Historie schreiben. Statt diese Daten
// öffentlich zu machen (Datenschutz!), authentifiziert sie sich mit einem
// Firebase-Service-Account und erhält damit serverseitig vollen Zugriff.
// Der Service-Account-Schlüssel (JSON) steht als Netlify-Umgebungsvariable
// FIREBASE_SERVICE_ACCOUNT (der komplette JSON-Inhalt als eine Zeile).
let _tokenCache = { token:"", exp:0 };
function b64url(buf){ return Buffer.from(buf).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }

async function getAccessToken(){
  const now = Math.floor(Date.now()/1000);
  if(_tokenCache.token && _tokenCache.exp > now+60) return _tokenCache.token;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if(!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT fehlt");
  const sa = JSON.parse(raw);

  const header = { alg:"RS256", typ:"JWT" };
  const scope = "https://www.googleapis.com/auth/datastore";
  const claim = {
    iss: sa.client_email,
    scope,
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600
  };
  const signingInput = b64url(JSON.stringify(header)) + "." + b64url(JSON.stringify(claim));
  const sig = crypto.sign("RSA-SHA256", Buffer.from(signingInput), sa.private_key);
  const jwt = signingInput + "." + b64url(sig);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST",
    headers:{ "Content-Type":"application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`
  });
  if(!res.ok) throw new Error("Token-Abruf fehlgeschlagen: "+res.status);
  const j = await res.json();
  _tokenCache = { token: j.access_token, exp: now + (j.expires_in||3600) };
  return _tokenCache.token;
}

// ── V506: Datenbereich des Vereins ──
// Alle Pfade (config/…, players, einsaetze/… usw.) werden über datenPfad() geführt.
// "" = bisherige Ablage auf oberster Ebene; nach der Umstellung z. B.
// "vereine/ttc-niederzeuzheim/". Bis dahin ändert sich nichts.
let DATEN_PREFIX = "";
let DATEN_MODUS = "oben";
// V519 (Etappe 4d): Verein für den laufenden Vorgang (null = Standardverein aus system/datenbereich)
let FEST_VEREIN = null;
const vidSauber = v => String(v||"").replace(/[^a-z0-9-]/gi,"").slice(0,60);
function datenPfad(path){ return DATEN_PREFIX + String(path||"").replace(/^\/+/,""); }
// V508: aktiven Datenbereich aus system/datenbereich lesen (höchstens alle 60 s neu).
let _bereichStand = 0;
async function ladeDatenbereich(){
  if(Date.now()-_bereichStand < 60000){
    if(DATEN_MODUS==="verein" && FEST_VEREIN) DATEN_PREFIX=`vereine/${FEST_VEREIN}/`;
    return { modus:DATEN_MODUS, prefix:DATEN_PREFIX };
  }
  try{
    const token = await getAccessToken();
    const r = await fetch(`${fsBase()}/system/datenbereich`, { headers:{ Authorization:`Bearer ${token}` } });
    if(r.ok){
      const j = await r.json(); const f = j.fields ? convertFields(j.fields) : {};
      DATEN_MODUS = f.modus || "oben";
      const vid = vidSauber(f.vereinId || "ttc-niederzeuzheim");
      DATEN_PREFIX = DATEN_MODUS==="verein" ? `vereine/${FEST_VEREIN||vid}/` : "";
    } else if(r.status===404){ DATEN_MODUS="oben"; DATEN_PREFIX=""; }
    _bereichStand = Date.now();
  }catch(e){}
  return { modus:DATEN_MODUS, prefix:DATEN_PREFIX };
}

// ── Firestore REST mit Service-Account-Token ──
function fsBase(){
  return `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
}
async function getDocData(path){
  await ladeDatenbereich();
  const token = await getAccessToken();
  const r = await fetch(`${fsBase()}/${datenPfad(path)}`, { headers:{ Authorization:`Bearer ${token}` } });
  if(!r.ok) return null;
  const j = await r.json();
  return j.fields ? convertFields(j.fields) : {};
}
// V644: wie getDocData, unterscheidet aber „gibt es nicht" (null) von einem Lesefehler (wirft).
async function getDocStreng(path){
  await ladeDatenbereich();
  const token = await getAccessToken();
  const r = await fetch(`${fsBase()}/${datenPfad(path)}`, { headers:{ Authorization:`Bearer ${token}` } });
  if(r.status===404) return null;
  if(!r.ok) throw new Error("Datenbank antwortet mit "+r.status);
  const j = await r.json();
  return j.fields ? convertFields(j.fields) : {};
}
// V646: Dokument löschen (oben=true: Pfad auf oberster Ebene statt im Vereinsbereich).
async function loescheDoc(path, oben){
  await ladeDatenbereich();
  const token = await getAccessToken();
  const r = await fetch(`${fsBase()}/${oben?path:datenPfad(path)}`, { method:"DELETE", headers:{ Authorization:`Bearer ${token}` } });
  if(!r.ok && r.status!==404) throw new Error("Löschen fehlgeschlagen: "+r.status);
}
// V646: Dokument-Kennungen einer Sammlung auf oberster Ebene.
async function idsOben(path){
  const token = await getAccessToken();
  const r = await fetch(`${fsBase()}/${path}?pageSize=100`, { headers:{ Authorization:`Bearer ${token}` } });
  if(r.status===404) return [];
  if(!r.ok) throw new Error("Datenbank antwortet mit "+r.status);
  return ((await r.json()).documents||[]).map(d=>d.name.split("/").pop());
}
// V501: aktuelle Saison aus config/saisons → Spielplan-/Einsatz- und Aufstellungs-Dokument.
async function ladeSaison(){
  try{
    const d = await getDocData("config/saisons");
    const liste = (d && Array.isArray(d.saisons)) ? d.saisons : [];
    const akt = liste.find(x=>x && x.current) || null;
    const m = akt && /^(\d{4})\s*\/\s*(\d{2}|\d{4})$/.exec(String(akt.key||"").trim());
    if(m){
      const y1=+m[1]; let y2 = m[2].length===4 ? +m[2] : Math.floor(y1/100)*100 + (+m[2]); if(y2<=y1) y2+=100;
      SAISON  = `spielplan_${y1}_${y2}`;
      AUF_KEY = `aufstellung_${y1}_${y2}_${akt.halbserie==="R"?"R":"V"}`;
    }
  }catch(e){}
  return { SAISON, AUF_KEY };
}

// V497: Vereinsangaben (Ort, voller Name) aus config/clubConfig.verein. Nur die
// benötigten Felder abfragen (das Dokument enthält auch Bilder). Fallback: TTC.
const VEREIN = { ort:"Niederzeuzheim", vollname:"TTC 1979 Niederzeuzheim e. V." };
let _vereinGeladen=false;
// V519: Verein für die folgenden Zugriffe festlegen (null = Standardverein).
// Setzt die vereinsbezogenen Zwischenstände zurück (Vereinsdaten, Saison).
function setzeVerein(vid){
  FEST_VEREIN = vid ? vidSauber(vid) : null;
  _bereichStand = 0;
  _vereinGeladen = false;
  const ttc = !FEST_VEREIN || FEST_VEREIN==="ttc-niederzeuzheim";
  VEREIN.ort = ttc ? "Niederzeuzheim" : ""; VEREIN.vollname = ttc ? "TTC 1979 Niederzeuzheim e. V." : "";
  SAISON = "spielplan_2026_2027"; AUF_KEY = "aufstellung_2026_2027_V";
}
// V519: Kennungen aller Vereine (im Modus „verein"); sonst [null] = bisherige Ablage.
async function alleVereinsIds(){
  _bereichStand = 0; await ladeDatenbereich();
  if(DATEN_MODUS!=="verein") return [null];
  const token = await getAccessToken();
  const ids=[]; let pageToken="";
  do{
    const r = await fetch(`${fsBase()}/vereine?pageSize=300&mask.fieldPaths=name${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:""}`, { headers:{ Authorization:`Bearer ${token}` } });
    if(!r.ok) break;
    const j = await r.json();
    for(const d of (j.documents||[])) ids.push(d.name.split("/").pop());
    pageToken = j.nextPageToken || "";
  } while(pageToken);
  return ids.length ? ids : [null];
}
async function ladeVereinsdaten(){
  if(_vereinGeladen) return VEREIN;
  try{
    await ladeDatenbereich();
    const token = await getAccessToken();
    const r = await fetch(`${fsBase()}/${datenPfad("config/clubConfig")}?mask.fieldPaths=verein`, { headers:{ Authorization:`Bearer ${token}` } });
    if(r.ok){
      const j = await r.json(); const f = j.fields ? convertFields(j.fields) : {};
      const v = f.verein || {};
      if(v.ort && String(v.ort).trim()) VEREIN.ort = String(v.ort).trim();
      if(v.vollname && String(v.vollname).trim()) VEREIN.vollname = String(v.vollname).trim();
      _vereinGeladen=true;
    }
  }catch(e){}
  return VEREIN;
}
async function getCollection(path){
  await ladeDatenbereich();
  const token = await getAccessToken();
  const out = [];
  let pageToken = "";
  do{
    const url = `${fsBase()}/${datenPfad(path)}?pageSize=300${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:""}`;
    const r = await fetch(url, { headers:{ Authorization:`Bearer ${token}` } });
    if(!r.ok) break;
    const j = await r.json();
    for(const d of (j.documents||[])){
      const id = d.name.split("/").pop();
      out.push({ id, ...(d.fields?convertFields(d.fields):{}) });
    }
    pageToken = j.nextPageToken || "";
  } while(pageToken);
  return out;
}
function convertFields(fields){ const o={}; for(const k in fields) o[k]=convertValue(fields[k]); return o; }
function convertValue(v){
  if(v.stringValue!==undefined) return v.stringValue;
  if(v.integerValue!==undefined) return Number(v.integerValue);
  if(v.doubleValue!==undefined) return v.doubleValue;
  if(v.booleanValue!==undefined) return v.booleanValue;
  if(v.arrayValue!==undefined) return (v.arrayValue.values||[]).map(convertValue);
  if(v.mapValue!==undefined) return convertFields(v.mapValue.fields||{});
  if(v.nullValue!==undefined) return null;
  return null;
}

// ── Firestore REST: schreiben (für die Versand-Historie) ──
async function patchDoc(path, dataObj){
  await ladeDatenbereich();
  if(DATEN_MODUS==="umstellung") return false;   // V508: während der Umstellung nichts schreiben
  const token = await getAccessToken();
  const fields = toFields(dataObj);
  const r = await fetch(`${fsBase()}/${datenPfad(path)}`, {
    method:"PATCH",
    headers:{ "Content-Type":"application/json", Authorization:`Bearer ${token}` },
    body: JSON.stringify({ fields })
  });
  return r.ok;
}
// V621: Dokument NUR anlegen, wenn es noch nicht existiert (Firestore-Vorbedingung
// currentDocument.exists=false). Atomar – bei gleichzeitigen Aufrufen gewinnt genau einer.
// Rückgabe: "angelegt" | "vorhanden" | "fehler" | "aus" (Umstellung).
async function legeDocAnFallsNeu(path, dataObj){
  await ladeDatenbereich();
  if(DATEN_MODUS==="umstellung") return "aus";
  const token = await getAccessToken();
  const r = await fetch(`${fsBase()}/${datenPfad(path)}?currentDocument.exists=false`, {
    method:"PATCH",
    headers:{ "Content-Type":"application/json", Authorization:`Bearer ${token}` },
    body: JSON.stringify({ fields: toFields(dataObj) })
  });
  if(r.ok) return "angelegt";
  if(r.status===400 || r.status===409 || r.status===412) return "vorhanden";
  return "fehler";
}
function toFields(obj){
  const f = {};
  for(const k in obj) f[k] = toValue(obj[k]);
  return f;
}
function toValue(v){
  if(v===null||v===undefined) return { nullValue:null };
  if(typeof v==="boolean") return { booleanValue:v };
  if(typeof v==="number") return Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
  if(Array.isArray(v)) return { arrayValue:{ values:v.map(toValue) } };
  if(typeof v==="object") return { mapValue:{ fields:toFields(v) } };
  return { stringValue:String(v) };
}

// ── Datums-Helfer (lokale Zeit Europe/Berlin ausreichend genau über Offset) ──
function heuteISO(offsetTage=0){
  // Berlin = UTC+1/+2. Für die Tagesbestimmung reicht UTC+2 als Näherung am
  // Vormittag (Versand 8 Uhr). Wir arbeiten datumsbasiert, nicht sekundengenau.
  const d = new Date(Date.now() + 2*3600000 + offsetTage*86400000);
  return d.toISOString().slice(0,10);
}
function normName(s){ return (s||"").toLowerCase().replace(/\s+/g,"").replace(/[.,]/g,""); }
function spielKeyOf(s){ return `${s.datum}_${s.mannschaft}_${normName(s.gegner)}`.replace(/[.#$/\[\]]/g,"_"); }
// Wandelt ein ISO-Datum (JJJJ-MM-TT) in deutsches Format TT.MM.JJJJ um.
// Andere/unerwartete Formate werden unverändert zurückgegeben.
function deDatum(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso||"");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (iso||"");
}
// Wochentag in Kurzform mit Punkt ("Sa.") zu einem ISO-Datum (JJJJ-MM-TT).
// Leer, wenn kein auswertbares Datum vorliegt.
function deWochentagKurz(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso||"");
  if(!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2]-1, +m[3]));
  return ["So.","Mo.","Di.","Mi.","Do.","Fr.","Sa."][d.getUTCDay()];
}
// Datum mit vorangestelltem Wochentag: "Sa. 12.09.2026". Ohne auswertbares
// Datum bleibt es beim unveraenderten Ausgangswert.
function deDatumMitTag(iso){
  const wt = deWochentagKurz(iso);
  const dat = deDatum(iso);
  return wt ? `${wt} ${dat}` : dat;
}
// Deutscher Wochentag zu einem ISO-Datum (JJJJ-MM-TT).
function deWochentag(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso||"");
  if(!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2]-1, +m[3]));
  return ["Sonntag","Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag"][d.getUTCDay()];
}
// Aus einem Gegner-/Vereinsnamen den reinen Ort ableiten, z.B. "TTC Hausen 1975 II" -> "Hausen".
// Entfernt führende Vereinskürzel, Gründungsjahre, "e.V.", römische/arabische
// Mannschaftsnummern sowie Klammer-/Kommazusätze. Fällt bei leerem Ergebnis auf den
// Originalnamen zurück.
function ortAusGegner(name){
  let s = String(name||"").trim();
  if(!s) return "";
  s = s.replace(/^\s*\d+\.\s*/,"");                 // "1. FC ..." -> "FC ..."
  // Vereinskürzel (auch mehrfach hintereinander, z.B. "SV Blau-Weiß Elz").
  const praefix = /^(TTC|TTV|TTF|TTG|TSV|TSG|TuS|TV|TG|SV|SG|SGK|SC|SSV|DJK|FC|FSV|VfL|VfB|VfR|MTV|MTG|Post\s?SV|RSV|ASV|BSC|Eintracht|Spvgg|SpVgg)\b\.?\s+/i;
  // Farb-/Namenszusätze, die nach dem Kürzel und vor dem Ort stehen können.
  const farbe = /^(Blau-Weiß|Blau-Weiss|Rot-Weiß|Rot-Weiss|Grün-Weiß|Grün-Weiss|Schwarz-Weiß|Schwarz-Weiss|Blau|Rot|Grün|Gelb|Schwarz)\.?\s+/i;
  // Gründungsjahr oder führende Vereinsnummer zwischen Kürzel und Ort,
  // z.B. "TTC 1968 Oberbrechen" -> Ort "Oberbrechen" (nicht "1968 Oberbrechen").
  const jahr = /^((18|19|20)\d{2}|\d{1,4})\s+(?=\p{L})/u;
  let vorher;
  do {
    vorher=s;
    s=s.replace(praefix,"");
    s=s.replace(farbe,"");
    s=s.replace(jahr,"");
  } while(s!==vorher && s);
  const suffix = /\s+(e\.?\s?V\.?|(18|19|20)\d{2}|[IVX]{1,4}|\d{1,2})\s*$/i;
  do { vorher=s; s=s.replace(suffix,"").trim(); } while(s!==vorher && s);
  s = s.replace(/\s*[\(,].*$/,"").trim();
  return s || String(name||"").trim();
}
// Uhrzeit "HH:MM" um die angegebene Zahl Stunden verschieben (hier: 1 Stunde früher).
// Gibt "HH:MM" zurück; bei ungültiger Eingabe leeren String.
function uhrzeitMinusStunden(uhr, stunden){
  const m = /^(\d{1,2}):(\d{2})/.exec((uhr||"").trim());
  if(!m) return "";
  let min = (+m[1])*60 + (+m[2]) - stunden*60;
  min = ((min % 1440) + 1440) % 1440;
  const hh = String(Math.floor(min/60)).padStart(2,"0");
  const mm = String(min%60).padStart(2,"0");
  return `${hh}:${mm}`;
}

module.exports = { getDocData, getDocStreng, loescheDoc, idsOben, getCollection, patchDoc, legeDocAnFallsNeu, heuteISO, normName, spielKeyOf, convertFields, convertValue, datenPfad, ladeDatenbereich, setzeVerein, alleVereinsIds, vidSauber };
// V485: für nachrichtaktualisieren.js (Funktionen werden weiter unten deklariert und gehoben).
module.exports.nachwuchsNachrichtenNachziehen = (...a)=>nachwuchsNachrichtenNachziehen(...a);
// V501: als Getter, damit Aufrufer immer die zur Laufzeit ermittelte Saison erhalten.
Object.defineProperty(module.exports, "SAISON",  { get(){ return SAISON; },  enumerable:true });
Object.defineProperty(module.exports, "AUF_KEY", { get(){ return AUF_KEY; }, enumerable:true });
module.exports.ladeSaison = (...a)=>ladeSaison(...a);

// ── Fachlogik: Empfänger ──
function istNachwuchsMannschaft(mannschaft, nachwuchsListe){
  return (nachwuchsListe||[]).includes(mannschaft);
}
function stammspielerIds(mannschaft, aufSpieler, players){
  const zeilen = aufSpieler.filter(r=>r.mannschaft===mannschaft && !/NES/i.test(r.bem||""));
  const ids = [];
  for(const row of zeilen){
    const p = players.find(pl =>
      normName((pl.lastName||"")+","+(pl.firstName||""))===normName(row.name) ||
      normName((pl.firstName||"")+(pl.lastName||""))===normName(row.name) ||
      normName((pl.lastName||"")+(pl.firstName||""))===normName(row.name));
    if(p) ids.push(p.id);
  }
  return ids;
}
function zusageIds(spielKey, einsaetzeData){
  const e = einsaetzeData[spielKey] || {};
  const ids = [];
  for(const pid in e){
    if(pid.startsWith("_")) continue;
    if(e[pid] && e[pid].status==="ja") ids.push(pid);
  }
  return ids;
}
// Finale Nominierung durch den Mannschaftsführer (falls gesetzt): Liste der
// endgültig aufgestellten Spieler-IDs unter einsaetze[spielKey]._nominiert.
function nominierteIds(spielKey, einsaetzeData){
  const e = einsaetzeData[spielKey] || {};
  return Array.isArray(e._nominiert) ? e._nominiert.filter(Boolean) : null;
}
// Findet die Spieler-ID zu einem als "Vorname Nachname" gespeicherten Namen
// (für Betreuer). Vergleich normalisiert über Vor-/Nachname in beiden Reihenfolgen.
function personIdVonName(name, players){
  const ziel = normName(name);
  if(!ziel) return null;
  const p = players.find(pl =>
    normName((pl.firstName||"")+(pl.lastName||""))===ziel ||
    normName((pl.lastName||"")+(pl.firstName||""))===ziel);
  return p ? p.id : null;
}
// V665: Antwort eines Betreuers (einsaetze[Spiel]._zusagen[ID] = {status,name}); Zuordnung über den Namen.
function betreuerZusage(e, name){
  const n=normName(name); if(!n||!e) return "";
  const z=Object.values(e._zusagen||{}).find(x=>x&&normName(x.name)===n);
  return (z&&z.status)||"";
}
// Eingetragene Betreuer, die nicht abgelehnt haben.
function betreuerAktive(e){ return [e&&e._betreuer1,e&&e._betreuer2,e&&e._betreuer3].filter(Boolean).filter(n=>betreuerZusage(e,n)!=="nein"); }
Object.assign(module.exports, { betreuerZusage, betreuerAktive, personIdVonName:(...a)=>personIdVonName(...a), deDatumMitTag:(...a)=>deDatumMitTag(...a),
  adminIds:(...a)=>adminIds(...a), tageBis:(...a)=>tageBis(...a), istVereinsinternesSpiel:(...a)=>istVereinsinternesSpiel(...a), pushTextSauber:(...a)=>pushTextSauber(...a) });
// Betreuer-IDs: die unter _betreuer1/_betreuer2/_betreuer3 (V560) eingetragenen Personen,
// seit V665 ohne diejenigen, die abgelehnt haben.
function betreuerIds(spielKey, einsaetzeData, players){
  const e = einsaetzeData[spielKey] || {};
  const ids = [];
  for(const nm of betreuerAktive(e)){
    const id = personIdVonName(nm, players);
    if(id) ids.push(id);
  }
  return ids;
}
// Fahrer: die unter _fahrer und _fahrer2 (seit V475) eingetragenen Namen sind i.d.R.
// Elternteile OHNE eigenen Account. Die Nachricht geht daher an den Account des
// zugehörigen KINDES, in dessen Elternfeldern der Name steht. Rückgabe: Spieler-IDs
// der betroffenen Kinder (ohne Doppelte, falls beide Fahrer Eltern desselben Kindes sind).
function fahrerKindIds(spielKey, einsaetzeData, players){
  const e = einsaetzeData[spielKey] || {};
  const ziele = [e._fahrer, e._fahrer2].filter(Boolean).map(normName).filter(Boolean);
  if(!ziele.length) return [];
  const ids = new Set();
  for(const kind of players){
    const paare = [
      [kind.elternVorname1, kind.elternNachname1],
      [kind.elternVorname2, kind.elternNachname2],
    ];
    const treffer = paare.some(([vn,nn])=>{
      const v=(vn||"").trim(), n=(nn||"").trim();
      if(!v && !n) return false;
      return ziele.includes(normName(v+n)) || ziele.includes(normName(n+v));
    });
    if(treffer) ids.add(kind.id);
  }
  return [...ids];
}
// Alle aktiven Admins – sie erhalten laut Vereinsbeschluss GRUNDSÄTZLICH jede
// Push-Nachricht, unabhängig von der jeweiligen Empfänger-Regel.
function adminIds(players){
  return (players||[]).filter(p=>p && p.roles && p.roles.admin===true).map(p=>p.id);
}
function spielEmpfaenger(opts, mannschaft, spielKey, aufSpieler, einsaetzeData, players){
  // Anf.3: Sobald der MF eine finale Aufstellung nominiert hat, erhalten AUSSCHLIESSLICH
  // die nominierten Spieler die Punktspiel-Benachrichtigung – unabhängig von Stamm/Zusage.
  // Betreuer und Fahrer sind davon ausgenommen: sie werden immer zusätzlich benachrichtigt,
  // wenn die jeweilige Option aktiv ist.
  const wollen = opts && opts.length ? opts : ["stammPlusZusage"];
  const zusatz = new Set();
  if(wollen.includes("betreuer")) betreuerIds(spielKey,einsaetzeData,players).forEach(id=>zusatz.add(id));
  if(wollen.includes("fahrer"))   fahrerKindIds(spielKey,einsaetzeData,players).forEach(id=>zusatz.add(id));

  // V587: Nur Nominierte, die überhaupt in einer Aufstellung stehen (eine falsch zugeordnete
  // ⭐-Markierung – z. B. Geschwisterprofil unter derselben ID – löst keine Push aus).
  const inAufstellung = (id)=>{
    const p = players.find(pl=>pl.id===id); if(!p) return false;
    if(!aufSpieler || !aufSpieler.length) return true;
    return aufSpieler.some(row =>
      normName((p.lastName||"")+","+(p.firstName||""))===normName(row.name) ||
      normName((p.firstName||"")+(p.lastName||""))===normName(row.name) ||
      normName((p.lastName||"")+(p.firstName||""))===normName(row.name));
  };
  const nominiert = (nominierteIds(spielKey, einsaetzeData)||[]).filter(inAufstellung);
  if(nominiert && nominiert.length>0){
    return [...new Set([...nominiert, ...zusatz])];
  }
  const set = new Set(zusatz);
  if(wollen.includes("stammPlusZusage")){
    stammspielerIds(mannschaft,aufSpieler,players).forEach(id=>set.add(id));
    zusageIds(spielKey,einsaetzeData).forEach(id=>set.add(id));
  }
  if(wollen.includes("zusage")) zusageIds(spielKey,einsaetzeData).forEach(id=>set.add(id));
  if(wollen.includes("trainer")) players.filter(p=>p.roles&&p.roles.trainer).forEach(p=>set.add(p.id));
  if(wollen.includes("admin"))   players.filter(p=>p.roles&&p.roles.admin).forEach(p=>set.add(p.id));
  return [...set];
}
function terminEmpfaenger(funktionen, players){
  const set = new Set();
  const hatFunktion = (p,fk)=>{
    const r = p.roles||{}; const g = p.group||"";
    if(fk==="player") return r.player===true || g==="Profis"||g==="Fortgeschrittene"||g==="Anfänger";
    if(fk==="erwachsene") return r.erwachsene===true || g==="Erwachsene";
    if(fk==="trainer") return r.trainer===true;
    if(fk==="admin") return r.admin===true;
    if(fk==="mannschaftsfuehrer") return r.mannschaftsfuehrer===true;
    if(fk==="vorstand") return r.vorstand===true;
    return false;
  };
  for(const p of players){
    if(p.status==="passiv") continue;
    if((funktionen||[]).some(fk=>hatFunktion(p,fk))) set.add(p.id);
  }
  return [...set];
}
function tageBis(terminISO, heute){
  const a=new Date(terminISO+"T12:00:00Z"), b=new Date(heute+"T12:00:00Z");
  return Math.round((a-b)/86400000);
}

// ── Nachricht zu einem Nachwuchsspiel (V485 aus dem Handler herausgelöst) ──
// Ausführlicher, nach Heim/Auswärts unterschiedener Text mit Treffpunkt (1 Std. vor
// Beginn), Betreuern und – auswärts – bis zu zwei Fahrern (_fahrer, _fahrer2).
// Wird vom täglichen Versand und vom Nachziehen bestehender Glocken-Nachrichten
// (nachrichtaktualisieren.js) gemeinsam genutzt, damit beide denselben Text liefern.
// V552: Text bereinigen – mehrfache Leerzeichen zu einem, Leerzeilen entfernen (eine
// Leerzeile erschien in der eingeklappten Push-Anzeige als doppeltes Leerzeichen).
function pushTextSauber(t){
  return String(t||"").split("\n").map(z=>z.replace(/[ \t\u00a0]{2,}/g," ").trim()).filter(Boolean).join("\n");
}
// V552: Namen der vom Mannschaftsführer final aufgestellten Spieler (einsaetze[sk]._nominiert),
// sortiert nach der Reihenfolge in der Mannschaftsmeldung; ohne Nominierung leer.
function aufstellungsNamen(s, ei, ctx){
  const ids = Array.isArray(ei && ei._nominiert) ? ei._nominiert.filter(Boolean) : [];
  if(!ids.length || !ctx || !Array.isArray(ctx.players)) return [];
  const players = ctx.players;
  const reihe = Array.isArray(ctx.aufSpieler) ? stammspielerIds(s.mannschaft, ctx.aufSpieler, players) : [];
  const rang = (id)=>{ const i=reihe.indexOf(id); return i<0 ? 999 : i; };
  return [...new Set(ids)]
    .map((id,i)=>({ id, i, p: players.find(x=>x.id===id) }))
    .filter(x=>x.p)
    // V587: nur Personen, die in der Aufstellung stehen
    .filter(x=>!Array.isArray(ctx.aufSpieler) || !ctx.aufSpieler.length || ctx.aufSpieler.some(row =>
      normName((x.p.lastName||"")+","+(x.p.firstName||""))===normName(row.name) ||
      normName((x.p.firstName||"")+(x.p.lastName||""))===normName(row.name) ||
      normName((x.p.lastName||"")+(x.p.firstName||""))===normName(row.name)))
    .sort((a,b)=>rang(a.id)-rang(b.id) || a.i-b.i)
    .map(x=>`${x.p.firstName||""} ${x.p.lastName||""}`.replace(/\s+/g," ").trim())
    .filter(Boolean);
}
// V579: vereinsinternes Spiel (Gegner ist eine eigene Mannschaft, z. B. „Mädchen 11“) –
// gespielt wird in der eigenen Halle, daher ohne Fahrer und mit Heimspiel-Text.
function istVereinsinternesSpiel(s){
  return /^(Herren|Damen|Jugend|Jungen|M(ä|ae)dchen)(\s+\d{1,2})?$/i.test(String((s&&s.gegner)||"").trim());
}
// V582: neutraler Austragungsort (z. B. Pokalendrunde) – am Spiel gespeichert als
// austragungsort:{name,strasse,plz,ort}.
function austragungsortVon(s){
  const a=s&&s.austragungsort;
  return (a && (String(a.name||"").trim()||String(a.ort||"").trim())) ? a : null;
}
function austragungsortText(a){
  if(!a) return "";
  const adr=[String(a.strasse||"").trim(), [a.plz,a.ort].map(x=>String(x||"").trim()).filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [String(a.name||"").trim(), adr].filter(Boolean).join(", ");
}
// V665: Erinnerung für Betreuer mit dem Stand der Zusagen
function betreuerNachricht(s, ei, diff){
  const wann = diff===0 ? "heute" : `in ${diff} Tag${diff===1?"":"en"}`;
  const neutral = austragungsortVon(s), heim = !neutral && (/heim/i.test(s.ort||"") || istVereinsinternesSpiel(s));
  const namen = betreuerAktive(ei), ja = namen.filter(n=>betreuerZusage(ei,n)==="ja"), offen = namen.filter(n=>betreuerZusage(ei,n)!=="ja");
  const ort = neutral ? `📍 ${austragungsortText(neutral)}` : (heim ? "Heimspiel" : "Auswärtsspiel");
  const text = `${deDatumMitTag(s.datum)}${s.uhrzeit?` ${s.uhrzeit} Uhr`:""} · ${ort} gegen ${s.gegner||"?"}\n`+
    (ja.length?`Zugesagt: ${ja.join(", ")}\n`:"")+
    (offen.length?`Noch offen: ${offen.join(", ")}. Bitte in der App zusagen oder ablehnen.`:"");
  return { titel:`🧑‍🏫 Betreuung ${s.mannschaft} ${wann}`, text };
}
module.exports.betreuerNachricht = betreuerNachricht;
function nachwuchsSpielNachricht(s, ei, diff, ctx){
  const wann = diff===0 ? "heute" : `in ${diff} Tag${diff===1?"":"en"}`;
  const betreuer = betreuerAktive(ei);   // V665
  const fahrer = [ei._fahrer, ei._fahrer2].filter(Boolean)
    .map(f=>String(f).trim().replace(/\.+$/,"")).filter(Boolean);
  const wtag = deWochentag(s.datum);
  const dat = deDatum(s.datum);
  const beginn = (s.uhrzeit||"").trim();
  const treff = uhrzeitMinusStunden(beginn, 1);
  const intern = istVereinsinternesSpiel(s);   // V579
  const istHeim = /heim/i.test(s.ort||"") || intern;
  const gegner = s.gegner || "unseren Gegner";
  // V583: neutraler Ort → wie Auswärtsspiel nur Betreuer 1 (Betreuer 2/3 gibt es dann nicht)
  if(austragungsortVon(s)) betreuer.splice(0, betreuer.length, ...betreuerAktive({_betreuer1:ei._betreuer1,_zusagen:ei._zusagen}));
  const betreuerSatz = betreuer.length>=2
    ? `Betreuer sind ${betreuer.slice(0,-1).join(", ")} und ${betreuer[betreuer.length-1]}.`   // V560: bis zu drei
    : betreuer.length===1
      ? `Betreuer ist ${betreuer[0]}.`
      : "Ein Betreuer wird noch gesucht.";
  // V552: Satz mit der Mannschaftsaufstellung (nur, wenn der MF sie festgelegt hat)
  const namen = aufstellungsNamen(s, ei, ctx);
  const aufstellungSatz = namen.length ? `Gespielt wird in folgender Aufstellung: ${namen.join(", ")}.` : "";
  let text;
  const neutral = austragungsortVon(s);   // V582
  if(neutral){
    const zielOrt = String(neutral.ort||"").trim() || String(neutral.name||"").trim();
    // V583: Spiel an neutralem Ort gilt immer als Auswärtsspiel → Fahrer-Satz immer.
    const fahrerSatz = (fahrer.length>=2
      ? `Eure Fahrer sind ${fahrer[0]} und ${fahrer[1]}.`
      : fahrer.length===1
        ? `Euer Fahrer ist ${fahrer[0]}.`
        : "Ein Fahrer wird noch gesucht. Wer von den Eltern kann fahren?");
    text =
`🏓 Guten Morgen,

am ${wtag}, den ${dat} habt ihr euer nächstes Spiel gegen ${gegner}. Das Spiel findet an einem neutralen Ort statt: ${austragungsortText(neutral)}. Spielbeginn ist ${beginn} Uhr. Ihr trefft euch am besten um ${treff} Uhr an der Halle, um gemeinsam nach ${zielOrt} zu fahren.
${fahrerSatz}
${betreuerSatz}
${aufstellungSatz}

Viel Erfolg 🏓`;
  } else if(istHeim){
    text =
`🏓 Guten Morgen,

am ${wtag}, den ${dat} habt ihr euer nächstes ${intern?"vereinsinternes Spiel":"Heimspiel"} gegen ${gegner}. Das Spiel ist in ${VEREIN.ort} und Spielbeginn ist ${beginn} Uhr. Ihr trefft euch am besten um ${treff} Uhr an der Halle, um gemeinsam aufzubauen und euch einzuspielen.
${betreuerSatz}
${aufstellungSatz}

Viel Erfolg 🏓`;
  } else {
    const spielort = ortAusGegner(s.gegner) || "beim Gegner";
    const fahrerSatz = fahrer.length>=2
      ? `Eure Fahrer sind ${fahrer[0]} und ${fahrer[1]}.`
      : fahrer.length===1
        ? `Euer Fahrer ist ${fahrer[0]}.`
        : "Ein Fahrer wird noch gesucht. Wer von den Eltern kann fahren?";
    text =
`🏓 Guten Morgen,

am ${wtag}, den ${dat} habt ihr euer nächstes Spiel gegen ${gegner}. Das Spiel ist in ${spielort} und Spielbeginn ist ${beginn} Uhr. Ihr trefft euch am besten um ${treff} Uhr an der Halle, um gemeinsam nach ${spielort} zu fahren.
${fahrerSatz}
${betreuerSatz}
${aufstellungSatz}

Viel Erfolg 🏓`;
  }
  const art = neutral ? (s.art==="Pokal"?"Pokalspiel":"Spiel")+" (neutraler Ort)" : (intern?"Vereinsinternes Spiel":(istHeim?"Heimspiel":"Auswärtsspiel"));   // V582
  return { titel:pushTextSauber(`🏓 ${s.mannschaft} – ${art} ${wann}`), text:pushTextSauber(text) };
}

// ── Bestehende Glocken-Nachrichten zu Nachwuchsspielen nachziehen (V485) ──
// Eine Erinnerung wird am Versandtag einmal als appNachrichten/<sendeId> abgelegt.
// Wird danach ein (zweiter) Fahrer oder Betreuer eingetragen oder geändert, blieb der
// Text hinter der Glocke bisher auf dem alten Stand. Diese Funktion baut Text und
// Empfänger aller bereits angelegten Nachrichten kommender Nachwuchsspiele neu auf
// und schreibt sie zurück, wenn sich etwas geändert hat. Es wird dabei KEIN Push
// verschickt; Anlagedatum und Zeitstempel der Nachricht bleiben erhalten.
async function nachwuchsNachrichtenNachziehen({ spiele, regeln, einsaetzeData, aufSpieler, players,
    verlegungen={}, heute, nurSpielKey=null, dryRun=false }){
  const regel = regeln && regeln.spiele && regeln.spiele.nachwuchs;
  if(!regel || !regel.aktiv) return 0;
  await ladeVereinsdaten();   // V497: auch beim Aufruf aus nachrichtaktualisieren.js
  const admins = adminIds(players);
  let geaendert = 0;
  for(const s of (spiele||[])){
    if(!s.datum) continue;
    if(!istNachwuchsMannschaft(s.mannschaft, regeln.nachwuchsMannschaften)) continue;
    const sk = spielKeyOf(s);
    if(nurSpielKey && sk!==nurSpielKey) continue;
    const vg = verlegungen[sk]; if(vg && (vg.status==="geplant" || vg.status==="abgesagt")) continue;   // V586: abgesagt
    const diff = tageBis(s.datum, heute);
    if(diff<0) continue;                                   // vergangene Spiele nicht mehr anfassen
    for(const t of (regel.tage||[])){
      if(t<diff) continue;                                 // noch nicht verschickt
      const sendeId = `spiel_${sk}_d${t}`;
      const bisher = await getDocData("appNachrichten/"+sendeId);
      if(!bisher) continue;                                // nur vorhandene Nachrichten aktualisieren
      const {titel,text} = nachwuchsSpielNachricht(s, einsaetzeData[sk]||{}, t, { players, aufSpieler });
      const empf = [...new Set([
        ...spielEmpfaenger(regel.empfaenger, s.mannschaft, sk, aufSpieler, einsaetzeData, players),
        ...admins])];
      const gleicheEmpf = JSON.stringify([...(bisher.empfaenger||[])].sort())===JSON.stringify([...empf].sort());
      if(bisher.titel===titel && bisher.text===text && gleicheEmpf) continue;
      geaendert++;
      if(dryRun) continue;
      // PATCH ersetzt das ganze Dokument – daher alle Felder mitschicken.
      await patchDoc("appNachrichten/"+sendeId, {
        titel, text, empfaenger: empf,
        kategorie: bisher.kategorie || "nachwuchs_spiele",
        erstellt: bisher.erstellt || heute,
        ts: typeof bisher.ts==="number" ? bisher.ts : Date.now(),
        aktualisiert: Date.now()
      });
    }
  }
  return geaendert;
}

// ── Handler ──
// V519: Der tägliche Versand läuft nacheinander für jeden Verein.
module.exports.handler = async (event) => {
  const q0 = (event && event.queryStringParameters) || {};
  let ids=[null];
  try{ ids = q0.verein ? [vidSauber(q0.verein)] : await alleVereinsIds(); }catch(e){ ids=[null]; }
  // Nur ein Verein: Antwort unverändert wie bisher durchreichen (z. B. für pushtest).
  if(ids.length===1){ setzeVerein(ids[0]); try{ return await versandFuerVerein(event); } finally{ setzeVerein(null); } }
  const teile = [];
  let status = 200;
  const sendeEinmal = einmalJeGeraet();   // V675: gilt über alle Vereine eines Laufs
  for(const vid of ids){
    setzeVerein(vid);
    try{
      const r = await versandFuerVerein(event, sendeEinmal);
      if(r && r.statusCode && r.statusCode>=400) status = r.statusCode;
      teile.push((vid?`[${vid}] `:"")+String(r && r.body || ""));
    }catch(e){ status=500; teile.push((vid?`[${vid}] `:"")+"Fehler: "+(e && e.message || e)); }
  }
  setzeVerein(null);
  return { statusCode: status, body: teile.join("\n\n") };
};
async function versandFuerVerein(event, sendeEinmal = einmalJeGeraet()){
  try{
    if(!PROJECT_ID) return { statusCode:500, body:"FIREBASE_PROJECT_ID fehlt" };
    const vapid = {
      publicKey: process.env.VAPID_PUBLIC_KEY || "",
      privateKey: process.env.VAPID_PRIVATE_KEY || "",
      subject: process.env.VAPID_SUBJECT || "mailto:admin@ttc-niederzeuzheim.de"
    };
    if(!vapid.publicKey || !vapid.privateKey) return { statusCode:500, body:"VAPID-Schlüssel fehlen" };

    // Optional: Testlauf ohne echten Versand (?dry=1) und Datum überschreiben (?datum=YYYY-MM-DD)
    const q = (event && event.queryStringParameters) || {};
    const dryRun = q.dry==="1";
    // force=1: ignoriert die "heute schon gesendet"-Historie für diesen Lauf. Nötig, um
    // Jobs erneut zu versenden, die durch einen früheren Fehler fälschlich als erledigt
    // markiert wurden. Der eigentliche Versand-Schutz (kein Doppelversand) greift danach
    // wieder normal, da die Historie nur bei vollständiger Zustellung gesetzt wird.
    const force = q.force==="1";
    const heute = q.datum || heuteISO(0);

    await ladeVereinsdaten();   // V497
    await ladeSaison();         // V501
    const regelnDoc = await getDocData("config/pushRegeln");
    const regeln = (regelnDoc && regelnDoc.regeln) || null;
    if(!regeln) return { statusCode:200, body:"Keine Push-Regeln konfiguriert – nichts zu tun." };

    const spielplan = await getDocData("config/"+SAISON);
    const spiele = (spielplan && spielplan.spiele) || [];
    const vtDoc = await getDocData("config/vereinstermine");
    const vereinstermine = (vtDoc && vtDoc.termine) || [];
    const aufDoc = await getDocData("config/"+AUF_KEY);
    const aufSpieler = (aufDoc && aufDoc.spieler) || [];
    const einsaetzeDoc = await getDocData("einsaetze/"+SAISON);
    const einsaetzeData = (einsaetzeDoc && einsaetzeDoc.data) || {};
    // Verlegungen: Spiele mit Status "geplant" erhalten KEINE Benachrichtigung,
    // bis sie auf "erfolgt" wechseln (config/verlegungen -> { data: { key: {status} } }).
    const verlegDoc = await getDocData("config/verlegungen");
    const verlegungen = (verlegDoc && verlegDoc.data) || {};
    // V586: abgesagte Spiele erhalten ebenfalls keine Benachrichtigung mehr.
    const verlegtGeplant = (s)=>{ const e=verlegungen[spielKeyOf(s)]; return !!(e && (e.status==="geplant" || e.status==="abgesagt")); };
    const players = await getCollection("players");
    const abos = await getCollection("pushAbos");

    // V485: Bereits angelegte Glocken-Nachrichten kommender Nachwuchsspiele auf den
    // aktuellen Stand bringen (z. B. nachträglich eingetragener zweiter Fahrer).
    let nachgezogen = 0;
    try{
      nachgezogen = await nachwuchsNachrichtenNachziehen({ spiele, regeln, einsaetzeData, aufSpieler,
        players, verlegungen, heute, dryRun });
    }catch(e){ /* Zusatzfunktion – Versand nicht gefährden */ }

    const histDoc = await getDocData("config/pushVersand");
    const historie = (histDoc && histDoc.gesendet) || {};

    const aboMap = {};
    for(const a of abos){
      if(a.aktiv===false) continue;
      const geraete = a.geraete || {};
      const liste = Object.values(geraete).filter(g=>g&&g.endpoint&&g.p256dh&&g.auth);
      if(liste.length) aboMap[a.playerId||a.id] = liste;
    }

    const zuSenden = [];

    // 1) Spiele
    for(const s of spiele){
      if(!s.datum) continue;
      // Verlegung geplant → keine Benachrichtigung, bis auf "erfolgt" gewechselt wird.
      if(verlegtGeplant(s)) continue;
      const nachwuchs = istNachwuchsMannschaft(s.mannschaft, regeln.nachwuchsMannschaften);
      const regel = nachwuchs ? regeln.spiele.nachwuchs : regeln.spiele.erwachsene;
      if(!regel || !regel.aktiv) continue;
      const diff = tageBis(s.datum, heute);
      if(!(regel.tage||[]).includes(diff)) continue;

      const sk = spielKeyOf(s);
      const ids = spielEmpfaenger(regel.empfaenger, s.mannschaft, sk, aufSpieler, einsaetzeData, players);
      if(!ids.length) continue;

      const wann = diff===0 ? "heute" : `in ${diff} Tag${diff===1?"":"en"}`;
      const gegen = s.gegner ? ` gegen ${s.gegner}` : "";
      const ort = austragungsortVon(s) ? ` · 📍 ${austragungsortText(austragungsortVon(s))}`   // V582: neutraler Ort
        : (/heim/i.test(s.ort||"") ? " (Heim)" : (/ausw/i.test(s.ort||"") ? " (Auswärts)" : ""));

      // Für Nachwuchsspiele: ausführliche, nach Heim/Auswärts differenzierte Nachricht
      // inkl. Treffpunkt (1 Std. vor Beginn), Betreuer und – auswärts – Fahrer.
      if(nachwuchs){
        const {titel,text} = nachwuchsSpielNachricht(s, einsaetzeData[sk]||{}, diff, { players, aufSpieler });
        zuSenden.push({
          sendeId: `spiel_${sk}_d${diff}`,
          empfaengerIds: ids,
          titel,
          text,
          kategorie: "nachwuchs_spiele",
          url: "/"
        });
        continue;
      }

      zuSenden.push({
        sendeId: `spiel_${sk}_d${diff}`,
        empfaengerIds: ids,
        titel: `🏓 ${s.mannschaft} – Spiel ${wann}`,
        text: `${deDatumMitTag(s.datum)}${s.uhrzeit?` ${s.uhrzeit} Uhr`:""}${gegen}${ort}`,
        kategorie: "mannschaft",
        url: "/"
      });
    }

    // 1b) V665: Erinnerung an die eingeteilten Betreuer (Regel spiele.betreuer), je Spiel eine Nachricht
    const regelB = regeln.spiele && regeln.spiele.betreuer;
    if(regelB && regelB.aktiv){
      const erledigt = new Set();
      for(const s of spiele){
        // Nachwuchs wie auf der Einteilungsseite am Namen erkannt; die Liste der Push-Regeln ergänzt nur
        if(!s.datum || verlegtGeplant(s) || !(istNachwuchsMannschaft(s.mannschaft, regeln.nachwuchsMannschaften)
          || /^(mädchen|maedchen|jugend|jungen|schüler|schueler|männliche jugend|maennliche jugend|weibliche jugend)/i.test(String(s.mannschaft||"").trim()))) continue;
        const diff = tageBis(s.datum, heute);
        if(!(regelB.tage||[]).includes(diff)) continue;
        const sk = spielKeyOf(s);
        // Vereinsinterne Spiele stehen doppelt im Spielplan (je Mannschaft einmal)
        if(istVereinsinternesSpiel(s) && erledigt.has(spielKeyOf({...s, mannschaft:String(s.gegner||"").trim(), gegner:s.mannschaft}))) continue;
        const ei = einsaetzeData[sk]||{};
        const ids = betreuerIds(sk, einsaetzeData, players);
        if(!ids.length) continue;
        erledigt.add(sk);
        zuSenden.push({ sendeId:`betreuung_${sk}_d${diff}`, empfaengerIds:ids, kategorie:"betreuung", url:"/", ...betreuerNachricht(s, ei, diff) });
      }
    }

    // 2) Vereinstermine je Rubrik
    const terminDiagnose = [];  // für den Trockenlauf: warum wurde übersprungen?
    for(const t of vereinstermine){
      const datum = t.datumStart || t.datum;
      const name = t.veranstaltung || t.titel || "(ohne Titel)";
      if(!datum){ terminDiagnose.push({name, grund:"kein Datum"}); continue; }
      const rubrik = t.rubrik || "Alle";
      const regel = (regeln.vereinstermine||{})[rubrik];
      if(!regel){ terminDiagnose.push({name, datum, rubrik, grund:"keine Push-Regel für diese Rubrik (evtl. frei eingegebene Rubrik)"}); continue; }
      if(!regel.aktiv){ terminDiagnose.push({name, datum, rubrik, grund:"Regel für diese Rubrik ist nicht aktiv"}); continue; }
      const diff = tageBis(datum, heute);
      if(!(regel.tage||[]).includes(diff)){ terminDiagnose.push({name, datum, rubrik, grund:`heute ${diff} Tage vorher – kein eingestellter Zeitpunkt (${(regel.tage||[]).join(", ")})`}); continue; }

      const ids = terminEmpfaenger(regel.empfaenger, players);
      if(!ids.length){ terminDiagnose.push({name, datum, rubrik, grund:"keine Empfänger (Funktionen ohne passende Personen oder leer)"}); continue; }

      const wann = diff===0 ? "heute" : `in ${diff} Tag${diff===1?"":"en"}`;
      const uhr = (t.uhrzeitStart||t.uhrzeit) ? ` ${t.uhrzeitStart||t.uhrzeit} Uhr` : "";
      const ort = t.ort ? ` · ${t.ort}` : "";
      zuSenden.push({
        sendeId: `termin_${datum}_${normName(t.veranstaltung||t.titel||rubrik)}_d${diff}`,
        empfaengerIds: ids,
        titel: `📌 ${t.veranstaltung||t.titel||"Vereinstermin"} ${wann}`,
        text: `${deDatumMitTag(datum)}${uhr}${ort}`,
        kategorie: "verein",
        url: "/"
      });
    }

    // 3) Geburtstage — aktive Personen mit Funktion Spieler bzw. Erwachsene.
    //    Steuerung über Push-Regel regeln.geburtstage (aktiv, tage, turnus).
    //    Empfängerkreis + Alters-Anzeige unterscheiden sich je nach Gruppe:
    //      Spieler-Geburtstag: alle aktiven Spieler; Alter nur für Trainer + Admin.
    //      Erwachsenen-Geburtstag: alle aktiven Erwachsenen; Alter nur für Admin + Vorstand.
    //    Zusätzlich erhält das Geburtstagskind eine persönliche Glückwunsch-Nachricht.
    // Geburtstags-Regel: falls im gespeicherten Dokument (noch) nicht vorhanden,
    // sinnvollen Standard verwenden (aktiv, am Geburtstag). So funktioniert der
    // Versand sofort nach dem Deploy, auch ohne vorheriges Speichern der Regeln.
    const gebRegel = regeln.geburtstage || { aktiv:true, tage:[0] };
    const gebDiagnose = [];  // für den Trockenlauf: warum wurde ein Geburtstag nicht ausgelöst?
    if(gebRegel && gebRegel.aktiv){
      const gebTage = gebRegel.tage || [0];
      const heuteD = new Date(heute+"T12:00:00Z");
      const istAktiv = (p)=> p.status!=="passiv";
      const hatRolle = (p,fk)=>{
        const r=p.roles||{}, g=p.group||"";
        if(fk==="player") return r.player===true || g==="Profis"||g==="Fortgeschrittene"||g==="Anfänger";
        if(fk==="erwachsene") return r.erwachsene===true || g==="Erwachsene";
        if(fk==="trainer") return r.trainer===true;
        if(fk==="admin") return r.admin===true;
        if(fk==="vorstand") return r.vorstand===true;
        return false;
      };
      // Empfängergruppen einmalig bilden.
      // Spieler-Geburtstag: alle aktiven Spieler PLUS Trainer und Admin (diese sehen das Alter).
      // Erwachsenen-Geburtstag: alle aktiven Erwachsenen (Admin und Vorstand sehen das Alter).
      const spielerKreis = players.filter(p=>istAktiv(p) && p.group!=="Gast" &&
        (hatRolle(p,"player")||hatRolle(p,"trainer")||hatRolle(p,"admin"))).map(p=>p.id);
      const erwKreis = players.filter(p=>istAktiv(p) && p.group!=="Gast" &&
        (hatRolle(p,"erwachsene")||hatRolle(p,"admin")||hatRolle(p,"vorstand"))).map(p=>p.id);
      const alterBerechtigtSpieler = new Set(players.filter(p=>istAktiv(p) && (hatRolle(p,"trainer")||hatRolle(p,"admin"))).map(p=>p.id));
      const alterBerechtigtErw     = new Set(players.filter(p=>istAktiv(p) && (hatRolle(p,"admin")||hatRolle(p,"vorstand"))).map(p=>p.id));

      for(const p of players){
        const pname = `${p.firstName||""} ${p.lastName||""}`.trim();
        if(!p.birthdate){ continue; } // ohne Geburtsdatum stillschweigend überspringen
        if(!istAktiv(p)){ gebDiagnose.push({name:pname, grund:"passiv"}); continue; }
        if(p.group==="Gast"){ gebDiagnose.push({name:pname, grund:"Gast"}); continue; }
        const istSpieler = hatRolle(p,"player");
        const istErw     = hatRolle(p,"erwachsene");
        if(!istSpieler && !istErw){ gebDiagnose.push({name:pname, grund:"weder Spieler- noch Erwachsenen-Funktion"}); continue; }

        const bd = new Date(p.birthdate);
        // Nächster Geburtstag relativ zu heute: prüfen, ob er in gebTage Tagen ansteht.
        // Durchgängig UTC-Methoden nutzen, damit die Berechnung unabhängig von der
        // Server-Zeitzone stimmt (birthdate kommt als YYYY-MM-DD = UTC-Mitternacht).
        const gebDiesesJahr = new Date(Date.UTC(heuteD.getUTCFullYear(), bd.getUTCMonth(), bd.getUTCDate(), 12, 0, 0));
        const diff = Math.round((gebDiesesJahr - heuteD)/86400000);
        if(!gebTage.includes(diff)){ gebDiagnose.push({name:pname, geburtstag:p.birthdate, grund:`${diff} Tage bis zum Geburtstag – nicht im Zeitfenster (${gebTage.join(", ")})`}); continue; }

        const alter = heuteD.getUTCFullYear() - bd.getUTCFullYear();
        const name = `${p.firstName||""} ${p.lastName||""}`.trim();
        const wann = diff===0 ? "heute" : `in ${diff} Tag${diff===1?"":"en"}`;
        // Wochentag des diesjaehrigen Geburtstags voranstellen: "Sa. 15.09.".
        const gebWtag = deWochentagKurz(gebDiesesJahr.toISOString().slice(0,10));
        const gebDatum = `${gebWtag?gebWtag+" ":""}${String(bd.getUTCDate()).padStart(2,"0")}.${String(bd.getUTCMonth()+1).padStart(2,"0")}.`;

        // Empfängerkreis + Berechtigte für Alter je nach Gruppe wählen
        const kreis = istErw ? erwKreis : spielerKreis;
        const alterSet = istErw ? alterBerechtigtErw : alterBerechtigtSpieler;
        // Empfänger ohne das Geburtstagskind selbst (das bekommt die Glückwunsch-Nachricht)
        const empfMitAlter  = kreis.filter(id=> id!==p.id && alterSet.has(id));
        const empfOhneAlter = kreis.filter(id=> id!==p.id && !alterSet.has(id));

        const basisId = `geb_${gebDiesesJahr.toISOString().slice(0,10)}_${normName(name)}`;
        if(empfMitAlter.length){
          zuSenden.push({
            sendeId: `${basisId}_mitalter`,
            empfaengerIds: empfMitAlter,
            titel: `🎂 ${name} hat ${wann} Geburtstag`,
            text: `${gebDatum} — wird ${alter} Jahre`,
            kategorie: "geburtstag",
            url: "/"
          });
        }
        if(empfOhneAlter.length){
          zuSenden.push({
            sendeId: `${basisId}_ohnealter`,
            empfaengerIds: empfOhneAlter,
            titel: `🎂 ${name} hat ${wann} Geburtstag`,
            text: `${gebDatum}`,
            kategorie: "geburtstag",
            url: "/"
          });
        }
        // Persönlicher Glückwunsch ans Geburtstagskind (nur am Tag selbst)
        if(diff===0){
          zuSenden.push({
            sendeId: `${basisId}_glueckwunsch`,
            empfaengerIds: [p.id],
            titel: `🎉 Alles Gute zum Geburtstag, ${p.firstName||name}!`,
            text: `Der ganze ${VEREIN.vollname} wünscht dir einen wunderschönen Tag! 🥳🏓`,
            kategorie: "geburtstag",
            url: "/"
          });
        }
      }
    }

    // Vereinsbeschluss: Admins erhalten GRUNDSÄTZLICH jede Push-Nachricht. Daher zu
    // jedem Job die Admin-IDs ergänzen (regelunabhängig, für alle Kategorien).
    const alleAdminIds = adminIds(players);
    for(const job of zuSenden){
      job.empfaengerIds = [...new Set([...(job.empfaengerIds||[]), ...alleAdminIds])];
      job.titel = pushTextSauber(job.titel);   // V552: keine doppelten Leerzeichen/Leerzeilen
      job.text  = pushTextSauber(job.text);
    }

    // Versand ausführen
    let gesendet=0, uebersprungen=0, fehler=0;
    const neuHistorie = {};
    const sendeDiagnose = [];  // pro Gerät: Endpunkt-Typ + HTTP-Status (für Fehlersuche)
    const jobZustellung = [];  // pro Job: erreichbare Empfänger vs. tatsächlich zugestellt
    const dienstVon = (ep)=>{
      if(/fcm\.googleapis\.com|android\.googleapis\.com/.test(ep)) return "Android/FCM";
      if(/\.push\.apple\.com/.test(ep)) return "Apple";
      if(/mozilla|mozaws/.test(ep)) return "Firefox";
      if(/notify\.windows\.com|wns/.test(ep)) return "Windows";
      return "andere";
    };
    // V675: Gleiche Erinnerung (gleiche sendeId, z. B. doppelt angelegter Termin) nur einmal senden.
    const jobs = [];
    for(const job of zuSenden){
      const da = jobs.find(j=>j.sendeId===job.sendeId);
      if(!da){ jobs.push(job); continue; }
      da.empfaengerIds = [...new Set([...da.empfaengerIds, ...job.empfaengerIds])];
      if(!da.text.split("\n").includes(job.text)) da.text += "\n"+job.text;
    }
    zuSenden.length = 0; zuSenden.push(...jobs);
    const nachricht = job => ({ titel:job.titel, text:job.text, empfaenger:job.empfaengerIds,
      ...(job.kategorie ? { kategorie:job.kategorie } : {}), erstellt:heute, ts:Date.now() });
    const offenAbzulegen = [];   // Glocken-Nachrichten, die vor dem Versand nicht angelegt werden konnten
    let doppeltGespart = 0;
    for(const job of zuSenden){
      if(!force && historie[job.sendeId]===heute){ uebersprungen++; continue; }
      // V675: Die Glocken-Nachricht wird VOR dem Versand angelegt und dient zugleich als Sperre
      // (gelingt genau einmal). Bricht ein Lauf ab oder startet er ein zweites Mal, gehen bereits
      // begonnene Erinnerungen nicht erneut hinaus. Bisher wurde das erst ganz am Ende vermerkt.
      if(!dryRun){
        let st="fehler";
        try{ st = await legeDocAnFallsNeu("appNachrichten/"+job.sendeId, nachricht(job)); }catch(e){}
        if(st==="vorhanden"){
          if(!force){ uebersprungen++; continue; }
          offenAbzulegen.push(job);
        } else if(st!=="angelegt") offenAbzulegen.push(job);
      }
      // Erreichbare Empfänger = solche mit mindestens einem Push-Abo.
      const erreichbareEmpf = job.empfaengerIds.filter(pid => (aboMap[pid]||[]).length>0);
      const erfolg = new Set();   // Empfänger, bei denen mind. 1 Gerät erfolgreich war
      // V675: je Gerät einmal, auch wenn es bei mehreren Personen angemeldet ist. Beim Geburtstag
      // zählen die Fassungen mit und ohne Alter als dieselbe Nachricht.
      const gleichheit = /_(mitalter|ohnealter)$/.test(job.sendeId) ? job.sendeId.replace(/_(mitalter|ohnealter)$/,"") : null;
      const ziele = erreichbareEmpf.flatMap(pid => aboMap[pid].map(g=>({pid,g})));
      for(let i=0;i<ziele.length;i+=25){
        await Promise.all(ziele.slice(i,i+25).map(async ({pid,g})=>{
          if(dryRun){ erfolg.add(pid); return; }
          try{
            const r = await sendeEinmal(
              { endpoint:g.endpoint, p256dh:g.p256dh, auth:g.auth },
              { titel:job.titel, text:job.text, url:job.url, tag:job.sendeId },
              vapid, gleichheit
            );
            if(r.doppelt) doppeltGespart++;
            if(r.ok){ if(!r.doppelt) gesendet++; erfolg.add(pid); }
            else if(!r.doppelt){ fehler++; sendeDiagnose.push({ sendeId:job.sendeId, dienst:dienstVon(g.endpoint||""), status:r.status, playerId:pid }); }
          }catch(e){ fehler++; sendeDiagnose.push({ sendeId:job.sendeId, dienst:dienstVon(g.endpoint||""), status:"Ausnahme", fehler:(e&&e.message)||String(e), playerId:pid }); }
        }));
      }
      const empfMitErfolg = erfolg.size;
      const vollstaendig = erreichbareEmpf.length>0 && empfMitErfolg===erreichbareEmpf.length;
      if(vollstaendig) neuHistorie[job.sendeId]=heute;
      // Pro-Job-Zustellbilanz für den Bericht (auch im echten Lauf sichtbar).
      jobZustellung.push({
        sendeId: job.sendeId,
        titel: job.titel,
        empfaenger: job.empfaengerIds.length,
        erreichbareEmpfaenger: erreichbareEmpf.length,
        empfaengerMitZustellung: empfMitErfolg,
        alsErledigtMarkiert: vollstaendig
      });
    }
    // Fürs Netlify-Protokoll, ohne Namen
    if(!dryRun) console.log(`Push-Versand ${FEST_VEREIN||"Standard"} ${heute}: ${zuSenden.length} Erinnerungen, ${gesendet} Sendungen, ${doppeltGespart} doppelte vermieden, ${uebersprungen} bereits erledigt, ${fehler} Fehler`);

    if(!dryRun && Object.keys(neuHistorie).length){
      const zusammen = { ...historie, ...neuHistorie };
      await patchDoc("config/pushVersand", { gesendet: zusammen, lastRun: Date.now() });
    }

    // Anzeige hinter der Glocke (auch ohne Push-Abo): normalerweise schon vor dem Versand angelegt,
    // hier nur noch nachholen, was dabei nicht geklappt hat.
    for(const job of offenAbzulegen){
      try{ await patchDoc("appNachrichten/"+job.sendeId, nachricht(job)); }catch(e){ /* Anzeige ist Zusatz */ }
    }

    // Namensauflösung Person-ID → "Vorname Nachname" (für den Trockenlauf-Bericht).
    const nameVonId = (pid) => {
      const p = players.find(pl => pl.id===pid);
      if(!p) return pid;
      const n = `${p.firstName||""} ${p.lastName||""}`.trim();
      return n || pid;
    };
    const bericht = {
      datum: heute, dryRun,
      jobs: zuSenden.length,
      gesendet, uebersprungen, fehler, doppeltVermieden: doppeltGespart,
      glockenNachrichtenAktualisiert: nachgezogen,
      details: zuSenden.map(j=>{
        const d = {
          sendeId:j.sendeId,
          empfaenger:j.empfaengerIds.length,
          // Wie viele der vorgesehenen Empfänger haben tatsächlich ein aktives Push-Abo
          // (also erreichbare Geräte)? 0 bedeutet: niemand hat Push aktiviert.
          erreichbareGeraete: j.empfaengerIds.reduce((s,pid)=> s + ((aboMap[pid]||[]).length), 0),
          titel:j.titel
        };
        // Beim Trockenlauf zusätzlich: WER würde die Nachricht erhalten (mit Hinweis, ob
        // erreichbar) und der VOLLSTÄNDIGE Nachrichtentext.
        if(dryRun){
          const adminSet = new Set(alleAdminIds);
          d.empfaengerNamen = j.empfaengerIds.map(pid=>{
            const erreichbar = (aboMap[pid]||[]).length > 0;
            const adminTag = adminSet.has(pid) ? " [Admin – erhält alle]" : "";
            return `${nameVonId(pid)}${adminTag}${erreichbar?"":" (kein aktives Push-Abo)"}`;
          });
          d.nachricht = j.text;
        }
        return d;
      })
    };
    // Gesamtzahl aller registrierten Push-Abos (über alle Personen) – schnelle Kontrolle,
    // ob überhaupt jemand Benachrichtigungen aktiviert hat.
    if(dryRun) bericht.aktivePushAbosGesamt = Object.values(aboMap).reduce((s,arr)=> s + (arr?arr.length:0), 0);
    // Beim Trockenlauf zusätzlich zeigen, welche Vereinstermine NICHT ausgelöst
    // haben und warum – hilfreich, um fehlende Erinnerungen zu diagnostizieren.
    if(dryRun) bericht.vereinstermineUebersprungen = terminDiagnose;
    if(dryRun) bericht.geburtstageRegel = gebRegel;
    if(dryRun) bericht.geburtstageNichtAusgeloest = gebDiagnose;
    // Fehlgeschlagene Zustellungen immer zeigen (auch beim echten Lauf), damit
    // Android/FCM-Probleme sichtbar werden. Leere Liste = alle erfolgreich.
    if(sendeDiagnose.length) bericht.zustellFehler = sendeDiagnose;
    // Pro-Job-Zustellbilanz immer zeigen: macht sofort sichtbar, ob ein Job wegen
    // fehlender Abos (erreichbareEmpfaenger 0) oder wegen Zustellfehlern offen blieb.
    if(jobZustellung.length) bericht.jobZustellung = jobZustellung;
    return { statusCode:200, headers:{"Content-Type":"application/json; charset=utf-8"}, body: JSON.stringify(bericht,null,2) };

  }catch(e){
    return { statusCode:500, body:"Fehler: "+(e&&e.message||e) };
  }
}
