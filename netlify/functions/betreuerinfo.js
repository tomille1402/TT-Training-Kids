// === TTC-App · Version 675 · netlify/functions/betreuerinfo.js · erstellt 02.01.2027 (V675: gleiche Nachricht je Gerät nur einmal) ===
// Benachrichtigungen rund um die Betreuer der Nachwuchsmannschaften. Inhalt und Empfänger kommen
// ausschließlich aus der Datenbank; die App nennt nur Spiele und Personen.
//
// Aufruf aus der App per POST mit Login-Nachweis:
//   { verein, aktion:"anfrage", paare:[{spielKey, person}] }   nur Admins
//     → je Person EINE Nachricht mit allen genannten Spielen, zu denen ihre Antwort noch fehlt
//   { verein, aktion:"absage", spielKey, person }              nur die Person selbst
//     → Nachricht an die Admins, wenn in der Datenbank tatsächlich eine frische Absage steht
//
// Benötigte Umgebungsvariablen wie bei pushversand.js (Service-Account + VAPID).

const { einmalJeGeraet } = require("./webpush.js");
const pv = require("./pushversand.js");
const { pruefeMitglied, pruefeAdmin, fehlerAntwort } = require("./zugangpruefung.js");

function cors(){
  return { "Content-Type":"application/json; charset=utf-8", "Access-Control-Allow-Origin":"*",
    "Access-Control-Allow-Methods":"POST, OPTIONS", "Access-Control-Allow-Headers":"Content-Type, Authorization" };
}
const antwort = (code, o) => ({ statusCode:code, headers:cors(), body:JSON.stringify(o) });
const nameVon = p => `${(p&&p.firstName)||""} ${(p&&p.lastName)||""}`.trim();

async function senden(ids, titel, text, sendeId, abos){
  const vapid = { publicKey:process.env.VAPID_PUBLIC_KEY||"", privateKey:process.env.VAPID_PRIVATE_KEY||"",
    subject:process.env.VAPID_SUBJECT||"mailto:admin@ttc-niederzeuzheim.de" };
  const sendeEinmal = einmalJeGeraet();   // V675
  const erg = {};
  for(const id of ids){
    const a = abos.find(x=>(x.playerId||x.id)===id);
    const geraete = a && a.aktiv!==false ? Object.values(a.geraete||{}).filter(g=>g&&g.endpoint&&g.p256dh&&g.auth) : [];
    erg[id] = false;
    for(const g of geraete){
      try{ const r = await sendeEinmal({ endpoint:g.endpoint, p256dh:g.p256dh, auth:g.auth }, { titel, text, url:"/", tag:sendeId }, vapid); if(r && r.ok) erg[id]=true; }
      catch(e){ /* nächstes Gerät */ }
    }
  }
  // Auch ohne Push hinter der Glocke sichtbar
  await pv.patchDoc("appNachrichten/"+sendeId, { titel, text, empfaenger:ids, kategorie:"betreuung", erstellt:pv.heuteISO(0), ts:Date.now() });
  return erg;
}
function spielZeile(s){
  const neutral = s.austragungsort && (s.austragungsort.name||s.austragungsort.ort);
  const heim = !neutral && (/heim/i.test(s.ort||"") || pv.istVereinsinternesSpiel(s));
  return `${pv.deDatumMitTag(s.datum)}${s.uhrzeit?` ${s.uhrzeit} Uhr`:""}: ${s.mannschaft} ${heim?"(Heim)":neutral?"(neutraler Ort)":"(Auswärts)"} gegen ${s.gegner||"?"}`;
}

exports.handler = async (event) => {
  if(event.httpMethod === "OPTIONS") return { statusCode:204, headers:cors(), body:"" };
  if(event.httpMethod !== "POST") return antwort(405,{ok:false,fehler:"Nur POST."});
  let body;
  try { body = JSON.parse(event.body||"{}"); } catch(e){ return antwort(400,{ok:false,fehler:"Ungültiger Body."}); }
  pv.setzeVerein(body.verein||null);
  const aktion = String(body.aktion||"");
  let wer;
  try{ wer = aktion==="anfrage" ? await pruefeAdmin(event) : await pruefeMitglied(event); }
  catch(e){ return fehlerAntwort(e, cors()); }
  if(!["anfrage","absage"].includes(aktion)) return antwort(400,{ok:false,fehler:"Unbekannte Aktion."});

  try{
    await pv.ladeSaison();
    const plan = await pv.getDocData("config/"+pv.SAISON);
    const ein = ((await pv.getDocData("einsaetze/"+pv.SAISON))||{}).data || {};
    const verl = ((await pv.getDocData("config/verlegungen"))||{}).data || {};
    const players = (await pv.getCollection("players"))||[];
    const heute = pv.heuteISO(0);
    const spielVon = {};
    for(const s of ((plan&&plan.spiele)||[])) if(s && s.datum) spielVon[pv.spielKeyOf(s)] = s;
    // Ist die Person bei diesem kommenden Spiel als Betreuer eingetragen? Dann ihr Status, sonst null.
    const stand = (sk, p) => {
      const s=spielVon[sk], e=ein[sk];
      if(!s || !e || !p || s.datum<heute || (verl[sk]&&verl[sk].status==="abgesagt")) return null;
      const n=[e._betreuer1,e._betreuer2,e._betreuer3].filter(Boolean).find(x=>pv.personIdVonName(x,players)===p.id);
      return n ? pv.betreuerZusage(e,n) : null;
    };

    if(aktion==="absage"){
      const p = players.find(x=>x.id===String(body.person||"")), sk=String(body.spielKey||"");
      if(!p || !(p.id===wer.uid || String(p.email||"").toLowerCase().trim()===wer.email)) return antwort(403,{ok:false,fehler:"Kein Zugriff."});
      const z = ((ein[sk]||{})._zusagen||{})[p.id] || {};
      if(stand(sk,p)!=="nein" || !(Date.now()-Number(z.zeit||0) < 15*60000)) return antwort(200,{ok:true,gesendet:false});
      const ids = pv.adminIds(players).filter(id=>id!==p.id);
      if(ids.length) await senden(ids, `❌ ${nameVon(p)} kann nicht betreuen`, spielZeile(spielVon[sk])+"\nBitte einen anderen Betreuer einteilen.",
        `betreuung_absage_${p.id}_${Number(z.zeit)}`, (await pv.getCollection("pushAbos"))||[]);
      return antwort(200,{ok:true,gesendet:ids.length>0});
    }

    const jePerson = new Map();
    for(const x of (Array.isArray(body.paare)?body.paare:[]).slice(0,500)){
      const p = players.find(y=>y.id===String((x&&x.person)||"")), sk=String((x&&x.spielKey)||"");
      if(stand(sk,p)!=="") continue;   // nur eingetragene Betreuer ohne Antwort
      if(!jePerson.has(p.id)) jePerson.set(p.id,{p, keys:new Set()});
      jePerson.get(p.id).keys.add(sk);
    }
    const abos = jePerson.size ? ((await pv.getCollection("pushAbos"))||[]) : [];
    const personen = [];
    for(const {p,keys} of jePerson.values()){
      const spiele = [...keys].map(k=>spielVon[k]).sort((a,b)=>(a.datum+(a.uhrzeit||"")).localeCompare(b.datum+(b.uhrzeit||"")));
      const text = spiele.slice(0,6).map(spielZeile).join("\n")+(spiele.length>6?`\n… und ${spiele.length-6} weitere`:"")+"\nBitte in der App zusagen oder ablehnen.";
      const erg = await senden([p.id], `🧑‍🏫 Du bist als Betreuer eingeteilt (${spiele.length} ${spiele.length===1?"Spiel":"Spiele"})`, text, `betreueranfrage_${p.id}_${Date.now()}`, abos);
      personen.push({ id:p.id, name:nameVon(p), spiele:[...keys], push:erg[p.id] });
    }
    return antwort(200,{ok:true, personen});
  }catch(e){ return antwort(500,{ok:false,fehler:(e&&e.message)||String(e)}); }
};
