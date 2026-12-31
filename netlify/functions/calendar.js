// === TTC-App · Version 644 · netlify/functions/calendar.js · erstellt 31.12.2026 (V644: Namen nur mit persönlichem Abo-Link) ===
// Netlify Function: /.netlify/functions/calendar.ics
// Liefert einen personalisierten iCalendar-Feed zum Abonnieren.
// Query-Parameter:
//   teams   = kommagetrennte Mannschaftsnamen (z.B. "Herren 1,Herren 3"); leer = alle
//   vorlauf = Erinnerung in Minuten vor dem Spiel (Default 60)
//   dauer   = Dauer pro Spiel in Minuten (Default 180)
//   termine = "1" → Vereinstermine mit einbeziehen
//
// Datenquelle: Firestore REST API (öffentlich lesbar für die betreffenden config-Dokumente).
// WICHTIG: Damit der Feed ohne Login funktioniert, müssen die Firestore-Rules für die
// gelesenen Dokumente (config/spielplan_* und config/vereinstermine) öffentliches Lesen
// erlauben ODER es wird ein API-Key/Token genutzt. Siehe KALENDER_SETUP.md.
//
// V644: Betreuer und Fahrer sind nicht mehr öffentlich. Sie werden mit dem Service-Account
// gelesen und nur ausgegeben, wenn der Link eine gültige persönliche Kennung enthält
// (?abo=…, siehe kalenderlink.js). Links ohne Kennung liefern weiter alle Spiele, aber ohne
// Namen und ohne den Filter „betreute Spiele"; ein Hinweis bittet um ein neues Abo.
const pv = require("./pushversand.js");
const { aboGueltig } = require("./zugangpruefung.js");

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "DEIN_PROJECT_ID";
const API_KEY    = process.env.FIREBASE_API_KEY || ""; // optional

function icsEscape(s){return String(s||"").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n");}
// Muss identisch zur App sein, damit der spielKey exakt übereinstimmt.
function normName(s){return (s||"").toLowerCase().replace(/\s+/g,"").replace(/[.,]/g,"");}
// V579/V580: vereinsinternes Spiel – Gegner ist eine eigene Mannschaft (z. B. „Mädchen 11“).
function istIntern(s){return /^(Herren|Damen|Jugend|Jungen|M(ä|ae)dchen)(\s+\d{1,2})?$/i.test(String((s&&s.gegner)||"").trim());}
function icsDateTime(isoDate,uhrzeit){const p=(isoDate||"").split("-");const t=((uhrzeit||"00:00").split(":"));if(p.length<3)return null;return `${p[0]}${p[1]}${p[2]}T${(t[0]||"00").padStart(2,"0")}${(t[1]||"00").padStart(2,"0")}00`;}
function icsAddMinutes(isoDate,uhrzeit,minutes){const[y,m,d]=(isoDate||"").split("-").map(Number);const[hh,mi]=((uhrzeit||"00:00").split(":")).map(Number);const dt=new Date(y,(m||1)-1,d||1,hh||0,mi||0);dt.setMinutes(dt.getMinutes()+minutes);const p=n=>String(n).padStart(2,"0");return `${dt.getFullYear()}${p(dt.getMonth()+1)}${p(dt.getDate())}T${p(dt.getHours())}${p(dt.getMinutes())}00`;}
function icsUid(parts){return parts.map(x=>String(x||"").replace(/[^A-Za-z0-9]/g,"")).join("-")+"@"+(VEREIN_ID||"ttc-niederzeuzheim");}

// V497: Vereinsname aus config/clubConfig (öffentlich lesbar); nur die benötigten
// Felder abfragen – das Dokument enthält auch Logo und Urkunden-Muster.
let VEREIN_NAME="TTC Niederzeuzheim";
// V506: Datenbereich des Vereins ("" = bisherige Ablage; später z. B. "vereine/ttc-niederzeuzheim/").
let DATEN_PREFIX = "";
function datenPfad(path){ return DATEN_PREFIX + String(path||"").replace(/^\/+/,""); }
// V508: aktiven Datenbereich aus system/datenbereich (öffentlich lesbar) bestimmen.
let _bereichStand = 0;
let FEST_VEREIN = null;   // V519: ?verein=<Kennung> im Abo-Link
let VEREIN_ID = "ttc-niederzeuzheim";
async function ladeDatenbereich(){
  if(Date.now()-_bereichStand < 60000){ if(FEST_VEREIN && DATEN_PREFIX) DATEN_PREFIX=`vereine/${FEST_VEREIN}/`; return; }
  try{
    const url=`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/system/datenbereich${API_KEY?`?key=${API_KEY}`:""}`;
    const r=await fetch(url);
    if(r.ok){
      const j=await r.json(); const f=j.fields?convertFields(j.fields):{};
      const vid=FEST_VEREIN || String(f.vereinId||"ttc-niederzeuzheim").replace(/[^a-z0-9-]/gi,"");
      VEREIN_ID = vid;
      DATEN_PREFIX = f.modus==="verein" ? `vereine/${vid}/` : "";
    } else if(r.status===404){ DATEN_PREFIX=""; }
    _bereichStand=Date.now();
  }catch(e){}
}
let AKT_SPIELPLAN="spielplan_2026_2027";   // V501: aus clubConfig.aktuelleSaison
async function ladeVereinsname(){
  try{
    await ladeDatenbereich();
    const url=`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${datenPfad("config/clubConfig")}?mask.fieldPaths=name&mask.fieldPaths=verein&mask.fieldPaths=aktuelleSaison${API_KEY?`&key=${API_KEY}`:""}`;
    const r=await fetch(url); if(!r.ok) return;
    const j=await r.json(); const f=j.fields?convertFields(j.fields):{};
    const n=(f.verein&&f.verein.kurzname)||f.name; if(n&&String(n).trim()) VEREIN_NAME=String(n).trim();
    const sp=f.aktuelleSaison&&f.aktuelleSaison.spielplan;
    if(sp && /^spielplan_\d{4}_\d{4}$/.test(sp)) AKT_SPIELPLAN=sp;
  }catch(e){}
}

// Firestore REST: ein Dokument lesen und in JS-Objekt wandeln
async function getDocData(path){
  await ladeDatenbereich();
  const url=`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${datenPfad(path)}${API_KEY?`?key=${API_KEY}`:""}`;
  const r=await fetch(url);
  if(!r.ok) return null;
  const j=await r.json();
  return j.fields ? convertFields(j.fields) : null;
}
function convertFields(fields){
  const out={};
  for(const k in fields) out[k]=convertValue(fields[k]);
  return out;
}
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

function buildICS(opts){
  const {teams=[],vorlaufMin=60,dauerMin=180,includeTermine=false,spiele=[],vereinstermine=[],
    puffer=false,heimVor=60,heimNach=30,auswVor=60,auswNach=30,einsaetzeData={},
    betreuerName="", namenErlaubt=false}=opts;
  const SENTINEL_BETREUT="__betreut__";
  const echteTeams=teams.filter(t=>t!==SENTINEL_BETREUT);
  const betreutAktiv=teams.includes(SENTINEL_BETREUT);
  const teamSet=echteTeams.length>0?new Set(echteTeams):(betreutAktiv?new Set():null);
  // Mehrere Betreuer-Namen möglich (komma-getrennt). Ein Spiel zählt als betreut,
  // wenn b1, b2 oder b3 (V560) mit IRGENDEINEM der gewählten Namen übereinstimmt.
  const betreuerNamen=String(betreuerName||"").split(",").map(n=>normName(n)).filter(Boolean);
  function istBetreutesSpiel(s){
    if(!namenErlaubt||!betreutAktiv||betreuerNamen.length===0) return false;
    const sk=`${s.datum}_${s.mannschaft}_${normName(s.gegner)}`.replace(/[.#$/\[\]]/g,"_");
    const ei=einsaetzeData[sk]||{};
    const b1=normName(ei.b1||""), b2=normName(ei.b2||""), b3=normName(ei.b3||"");
    return betreuerNamen.some(n=> n===b1 || n===b2 || (!!b3 && n===b3));
  }
  const teamPasst=s=>(teamSet===null)?true:(teamSet.has(s.mannschaft)||istBetreutesSpiel(s));
  const L=[];
  L.push("BEGIN:VCALENDAR","VERSION:2.0",`PRODID:-//${VEREIN_NAME}//Trainings-App//DE`,
    "CALSCALE:GREGORIAN","METHOD:PUBLISH",`X-WR-CALNAME:${VEREIN_NAME} – Spieltermine`,"X-WR-TIMEZONE:Europe/Berlin");
  const d=new Date();const p=n=>String(n).padStart(2,"0");
  const stamp=`${d.getUTCFullYear()}${p(d.getUTCMonth()+1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  // V644: Alter Link mit „betreute Spiele" – diese Spiele fehlen jetzt. Damit niemand eine
  // Betreuung verpasst, steht täglich ein ganztägiger Hinweis im Kalender.
  if(!namenErlaubt && betreutAktiv && betreuerNamen.length>0){
    const heute=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin"}).format(new Date());
    const morgen=new Date(Date.parse(heute+"T00:00:00Z")+86400000).toISOString().slice(0,10);
    L.push("BEGIN:VEVENT",`UID:abo-hinweis@${VEREIN_ID||"ttc-niederzeuzheim"}`,`DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${heute.replace(/-/g,"")}`,`DTEND;VALUE=DATE:${morgen.replace(/-/g,"")}`,"TRANSP:TRANSPARENT",
      `SUMMARY:${icsEscape("⚠️ Kalender in der App neu abonnieren")}`,
      `DESCRIPTION:${icsEscape("Deine betreuten Spiele werden über diesen alten Link nicht mehr angezeigt.\nBitte dieses Abo löschen und in der App unter „Kalender“ neu abonnieren.")}`,
      "END:VEVENT");
  }
  for(const s of spiele){
    if(!teamPasst(s)) continue;
    const spielStart=icsDateTime(s.datum,s.uhrzeit); if(!spielStart) continue;
    const heim=/heim/i.test(s.ort||""); const auswaerts=/ausw/i.test(s.ort||"");
    // V579/V580: vereinsinternes Spiel (Gegner = eigene Mannschaft) findet in der eigenen Halle
    // statt: Puffer wie Heimspiel, keine Fahrer. Steht auch die Heim-Seite im Abo, nur ein Termin.
    const intern=istIntern(s);
    if(intern && !heim && spiele.some(x=>x!==s && /heim/i.test(x.ort||"") && x.datum===s.datum
      && x.mannschaft===String(s.gegner||"").trim() && normName(x.gegner)===normName(s.mannschaft) && teamPasst(x))) continue;
    // V583: Spiel an neutralem Austragungsort gilt immer als Auswärtsspiel.
    const ao=s.austragungsort&&(String(s.austragungsort.name||"").trim()||String(s.austragungsort.ort||"").trim())?s.austragungsort:null;
    const pufferHeim=(heim||intern)&&!ao, pufferAusw=!pufferHeim&&(auswaerts||!!ao);
    let vorMin=0,nachMin=0;
    if(puffer){ if(pufferHeim){vorMin=heimVor;nachMin=heimNach;} else if(pufferAusw){vorMin=auswVor;nachMin=auswNach;} }
    const start=vorMin>0?icsAddMinutes(s.datum,s.uhrzeit,-vorMin):spielStart;
    const end=icsAddMinutes(s.datum,s.uhrzeit,dauerMin+nachMin);
    const titel=`🏓 ${s.mannschaft} vs. ${s.gegner||"?"}`;
    // V582: neutraler Austragungsort (z. B. Pokalendrunde) als Kalender-Ort
    const aoText=ao?[String(ao.name||"").trim(),[String(ao.strasse||"").trim(),[ao.plz,ao.ort].map(x=>String(x||"").trim()).filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", "):"";
    const ortText=aoText||(s.ort&&!/heim|ausw/i.test(s.ort)?s.ort:(heim?"Heimspiel":"Auswärtsspiel"));
    const descParts=[`Spielbeginn: ${s.uhrzeit} Uhr`];
    if(puffer&&pufferHeim&&(vorMin||nachMin)) descParts.push(`inkl. Aufbau ${vorMin} Min vorher, Abbau ${nachMin} Min nachher`);
    if(puffer&&pufferAusw&&(vorMin||nachMin)) descParts.push(`inkl. Hinfahrt ${vorMin} Min, Rückfahrt ${nachMin} Min`);
    if(s.ergebnis) descParts.push(`Ergebnis: ${s.ergebnis}`);
    // Fahrer/Betreuer aus dem Spiegeldokument (Struktur {b1,b2,f,f2}). spielKey identisch zur App.
    const sk=`${s.datum}_${s.mannschaft}_${normName(s.gegner)}`.replace(/[.#$/\[\]]/g,"_");
    const ei=einsaetzeData[sk]||{};
    // Betreuer/Fahrer als eigene Zeilen GANZ UNTEN anfügen, rollenabhängig:
    //  Auswärts: "Fahrer: …" dann "Betreuer: …"
    //  Heim:     "Betreuer 1: …" dann "Betreuer 2: …"
    const bfZeilen=[];
    if(!namenErlaubt){   // V644
      if(ei.b1||ei.b2||ei.b3||ei.f||ei.f2) bfZeilen.push("Betreuer/Fahrer: Namen nur mit persönlichem Link – bitte den Kalender in der App neu abonnieren.");
    } else if(pufferHeim){   // V583: neutral → Fahrer + Betreuer
      if(ei.b1) bfZeilen.push(`Betreuer 1: ${ei.b1}`);
      if(ei.b2) bfZeilen.push(`Betreuer 2: ${ei.b2}`);
      if(ei.b3) bfZeilen.push(`Betreuer 3: ${ei.b3}`);   // V560
    } else {
      // V485: bis zu zwei Fahrer (f, f2) – wie in der App.
      const fahrer=[ei.f,ei.f2].filter(Boolean).join(", ");
      if(fahrer) bfZeilen.push(`Fahrer: ${fahrer}`);
      if(ei.b1) bfZeilen.push(`Betreuer: ${ei.b1}`);
    }
    let descText=descParts.join(" · ");
    if(bfZeilen.length>0) descText+="\n"+bfZeilen.join("\n");
    L.push("BEGIN:VEVENT",`UID:${icsUid([s.datum,s.uhrzeit,s.mannschaft,s.gegner])}`,`DTSTAMP:${stamp}`,
      `DTSTART:${start}`,`DTEND:${end}`,`SUMMARY:${icsEscape(titel)}`,`LOCATION:${icsEscape(ortText)}`,`CATEGORIES:${icsEscape(s.mannschaft)}`,
      `DESCRIPTION:${icsEscape(descText)}`);
    if(vorlaufMin>0) L.push("BEGIN:VALARM","ACTION:DISPLAY",`DESCRIPTION:${icsEscape(titel)}`,`TRIGGER:-PT${vorlaufMin}M`,"END:VALARM");
    L.push("END:VEVENT");
  }
  if(includeTermine){
    for(const t of vereinstermine){
      const start=icsDateTime(t.datumStart,t.uhrzeitStart||"00:00"); if(!start) continue;
      let end;
      if(t.datumEnde&&t.uhrzeitEnde) end=icsDateTime(t.datumEnde,t.uhrzeitEnde);
      else if(t.uhrzeitEnde) end=icsDateTime(t.datumStart,t.uhrzeitEnde);
      else end=icsAddMinutes(t.datumStart,t.uhrzeitStart||"00:00",dauerMin);
      const titel=`📌 ${t.veranstaltung||"Vereinstermin"}`;
      L.push("BEGIN:VEVENT",`UID:${icsUid([t.id||"",t.datumStart,t.uhrzeitStart,t.veranstaltung])}`,`DTSTAMP:${stamp}`,`DTSTART:${start}`);
      if(end) L.push(`DTEND:${end}`);
      L.push(`SUMMARY:${icsEscape(titel)}`);
      if(t.ort) L.push(`LOCATION:${icsEscape(t.ort)}`);
      L.push("CATEGORIES:Vereinstermin");
      if(vorlaufMin>0) L.push("BEGIN:VALARM","ACTION:DISPLAY",`DESCRIPTION:${icsEscape(titel)}`,`TRIGGER:-PT${vorlaufMin}M`,"END:VALARM");
      L.push("END:VEVENT");
    }
  }
  L.push("END:VCALENDAR");
  return L.map(foldIcsLine).join("\r\n");
}
// Faltet eine ICS-Zeile auf max. 75 Oktette (UTF-8); Folgezeilen mit führendem
// Leerzeichen (RFC 5545). Ohne Faltung ignorieren strikte Kalender lange Zeilen.
function foldIcsLine(line){
  const enc = s => Buffer.byteLength(s,"utf8");
  if(enc(line) <= 75) return line;
  let out="", cur="", curBytes=0;
  for(const ch of line){
    const b = enc(ch);
    const limit = out==="" ? 75 : 74;
    if(curBytes + b > limit){ out += (out==="" ? "" : "\r\n ") + cur; cur=ch; curBytes=b; }
    else { cur+=ch; curBytes+=b; }
  }
  out += (out==="" ? "" : "\r\n ") + cur;
  return out;
}

exports.handler = async (event) => {
  try {
    // Frühe, klare Diagnose: ohne Project-ID kann Firestore nicht gelesen werden.
    if(!PROJECT_ID || PROJECT_ID==="DEIN_PROJECT_ID"){
      const hinweis=[
        "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//TTC Niederzeuzheim//Trainings-App//DE",
        "CALSCALE:GREGORIAN","METHOD:PUBLISH","X-WR-CALNAME:TTC Niederzeuzheim – Einrichtung nötig",
        "BEGIN:VEVENT","UID:setup-hinweis@ttc-niederzeuzheim","DTSTAMP:20260101T000000Z",
        "DTSTART:20260101T000000Z","DTEND:20260101T010000Z",
        "SUMMARY:Kalender-Feed: FIREBASE_PROJECT_ID in Netlify setzen",
        "DESCRIPTION:In Netlify unter Site settings > Environment variables die Variable FIREBASE_PROJECT_ID auf die Firebase-Project-ID setzen und neu deployen.",
        "END:VEVENT","END:VCALENDAR"
      ].join("\r\n");
      return {statusCode:200,headers:{"Content-Type":"text/calendar; charset=utf-8","Access-Control-Allow-Origin":"*"},body:hinweis};
    }
    const q=event.queryStringParameters||{};
    // V519: Verein aus dem Abo-Link (ohne Angabe: Standardverein – bisherige Links bleiben gültig)
    FEST_VEREIN = q.verein ? String(q.verein).replace(/[^a-z0-9-]/gi,"").slice(0,60) : null;
    _bereichStand = 0; AKT_SPIELPLAN="spielplan_2026_2027";
    VEREIN_NAME = (!FEST_VEREIN || FEST_VEREIN==="ttc-niederzeuzheim") ? "TTC Niederzeuzheim" : "Verein";
    await ladeVereinsname();   // V497
    const teams=q.teams?q.teams.split(",").map(s=>s.trim()).filter(Boolean):[];
    const vorlaufMin=q.vorlauf!=null?parseInt(q.vorlauf):60;
    const dauerMin=q.dauer!=null?parseInt(q.dauer):180;
    const includeTermine=q.termine==="1";
    const puffer=q.puffer==="1";

    // Saison aus Parameter (Default aktuelle Saison)
    const saisonKey=/^[A-Za-z0-9_-]{1,60}$/.test(q.saison||"")?q.saison:AKT_SPIELPLAN;   // V501, V644: nur gültige Schlüssel
    const spielplanDoc=await getDocData("config/"+saisonKey);
    let spiele=(spielplanDoc&&spielplanDoc.spiele)||[];
    // Fallback auf Vorsaison, falls leer
    if(spiele.length===0){
      const alt=await getDocData("config/spielplan_2025_2026");
      spiele=(alt&&alt.spiele)||[];
    }
    let vereinstermine=[];
    if(includeTermine){
      const vt=await getDocData("config/vereinstermine");
      vereinstermine=(vt&&vt.termine)||[];
      // nach Rubriken filtern, falls der Parameter gesetzt ist (leer = keine Termine)
      if(q.rubriken!=null){
        // V537: Vergleich ohne Groß-/Kleinschreibung und Leerzeichen; Termin ohne Rubrik = „Alle"
        const rub=q.rubriken?q.rubriken.split(",").map(s=>s.trim().toLowerCase()).filter(Boolean):[];
        vereinstermine=vereinstermine.filter(t=>rub.includes(String(t.rubrik||"").trim().toLowerCase()||"alle"));
      }
    }
    // Betreuer/Fahrer aus dem datensparsamen Spiegeldokument laden (nur Namen, keine
    // Verfügbarkeiten; V644: nicht mehr öffentlich, daher über den Service-Account). Doc: config/betreuerFahrer_{saison}.
    // Beim Abo wird der Feed bei jedem Abruf neu gebaut → Änderungen sind automatisch aktuell.
    let einsaetzeData={};
    pv.setzeVerein(FEST_VEREIN);
    const namenErlaubt=await aboGueltig(q.abo);
    const bfDoc=await pv.getDocStreng("config/betreuerFahrer_"+saisonKey);
    if(bfDoc&&bfDoc.data) einsaetzeData=bfDoc.data;

    const ics=buildICS({teams,vorlaufMin,dauerMin,includeTermine,puffer,spiele,vereinstermine,einsaetzeData,
      betreuerName:q.betreuer||"", namenErlaubt});
    return {
      statusCode:200,
      headers:{
        "Content-Type":"text/calendar; charset=utf-8",
        "Content-Disposition":'inline; filename="ttc-termine.ics"',
        // Kurze Cache-Zeit statt komplettem no-store: Google Kalender ruft abonnierte
        // Feeds nach eigenem Rhythmus ab (typisch alle paar Stunden) und kommt mit einer
        // kurzen, positiven Cache-Angabe besser zurecht als mit "no-store" (das manche
        // Abo-Dienste vom Aktualisieren abhält). 1 Stunde ist frisch genug, da der Feed
        // ohnehin bei jedem echten Abruf neu aus Firestore gebaut wird.
        // V644: „private" – Antworten mit Namen dürfen nicht in gemeinsamen Zwischenspeichern liegen.
        "Cache-Control":"private, max-age=3600",
        "Access-Control-Allow-Origin":"*",
      },
      body:ics,
    };
  } catch(e){
    console.error("calendar:", e && e.message);
    return {statusCode:503,body:"Kalender zurzeit nicht verfügbar."};
  }
};
