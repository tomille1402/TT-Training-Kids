// === TTC-App · Version 656 · demodaten.js · erstellt 01.01.2027 ===
// Beispieldaten für den Demo-Verein. Alle Namen, Adressen und Ergebnisse sind frei erfunden;
// die Handynummern stammen aus dem Bereich, den die Bundesnetzagentur für Filme freihält.
// demoDaten() liefert alle Dokumente des Demo-Vereins als { "sammlung/id": {…} }. Alle Termine
// richten sich nach dem übergebenen Tag – nach „Zurücksetzen“ ist die Demo wieder aktuell.
const TAG=86400000;
const iso=d=>d.toLocaleDateString("sv");
const plus=(d,n)=>{ const x=new Date(d); x.setHours(12,0,0,0); x.setDate(x.getDate()+n); return x; };
const punkt=s=>s.split("-").reverse().join(".");
const norm=s=>String(s||"").toLowerCase().replace(/\s+/g,"").replace(/[.,]/g,"");
// fester Zufall: gleiche Eingabe → gleiche Demo
function zufall(saat){ let a=saat>>>0; return ()=>{ a=(a+0x6D2B79F5)|0; let t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }

// [Kürzel, Vorname, Nachname, Geschlecht, Alter, QTTR, Mannschaft, Rang, Gruppe, Zusatz]
const PERSONEN=[
 ["mf","Frank","Hoffmeier","m",47,1688,"Erwachsene I","1.1","Erwachsene",{mf:"Erwachsene I"}],
 ["e2","Jochen","Wolfram","m",39,1652,"Erwachsene I","1.2","Erwachsene",{}],
 ["trainer","Sabine","Kramwinkel","w",42,1611,"Erwachsene I","1.3","Erwachsene",{trainer:true}],
 ["e4","Ralf","Engelbrink","m",55,1584,"Erwachsene I","1.4","Erwachsene",{}],
 ["admin","Petra","Lindqvist","w",51,1497,"Erwachsene II","2.1","Erwachsene",{admin:true,trainer:true,vorstand:true}],
 ["e6","Heinz","Vossberg","m",63,1476,"Erwachsene II","2.2","Erwachsene",{mf:"Erwachsene II"}],
 ["e7","Markus","Seitzinger","m",34,1451,"Erwachsene II","2.3","Erwachsene",{}],
 ["e8","Ute","Brandmeier","w",48,1423,"Erwachsene II","2.4","Erwachsene",{}],
 ["e9","Dieter","Kolbinger","m",68,1338,"Erwachsene III","3.1","Erwachsene",{mf:"Erwachsene III"}],
 ["e10","Nils","Ahrensmann","m",27,1312,"Erwachsene III","3.2","Erwachsene",{trainer:true}],
 ["e11","Carla","Steinhöfer","w",31,1275,"Erwachsene III","3.3","Erwachsene",{}],
 ["e12","Bernd","Quandtner","m",59,1246,"Erwachsene III","3.4","Erwachsene",{}],
 ["e13","Oliver","Trautwald","m",44,1198,"Erwachsene III","3.5","Erwachsene",{}],
 ["spieler","Lena","Falkenrath","w",14,1124,"Mädchen 15","1.1","Profis",{}],
 ["kind1","Mia","Ostendorfer","w",14,1087,"Mädchen 15","1.2","Profis",{eltern:true}],
 ["k3","Johanna","Reuterberg","w",13,1041,"Mädchen 15","1.3","Profis",{}],
 ["k4","Amelie","Zierhold","w",13,978,"Mädchen 15","1.4","Fortgeschrittene",{}],
 ["k5","Clara","Wiesenbach","w",12,931,"Mädchen 15","1.5","Fortgeschrittene",{}],
 ["kind2","Ben","Ostendorfer","m",10,842,"Jugend 11","1.1","Fortgeschrittene",{eltern:true}],
 ["k7","Jonas","Hagemeyer","m",10,811,"Jugend 11","1.2","Fortgeschrittene",{}],
 ["k8","Emil","Kranichfeld","m",9,779,"Jugend 11","1.3","Anfänger",{}],
 ["k9","Ida","Sommerlatt","w",10,764,"Jugend 11","1.4","Anfänger",{}],
 ["k10","Paul","Dornbach","m",16,1012,"","","Profis",{}],
 ["k11","Tom","Ehrenfried","m",12,0,"","","Fortgeschrittene",{}],
 ["k12","Lilly","Marquardsen","w",9,0,"","","Anfänger",{}],
 ["k13","Noah","Petersbach","m",8,0,"","","Anfänger",{}],
 ["k14","Emma","Rosenhauer","w",8,0,"","","Anfänger",{}],
 ["k15","Finn","Tannhuber","m",7,0,"","","Anfänger",{}],
 ["k16","Hannah","Uhlendahl","w",9,0,"","","Anfänger",{}],
 ["k17","Luis","Vierkötter","m",11,0,"","","Gast",{}],
 ["p1","Gisela","Altenkamp","w",71,0,"","","Erwachsene",{passiv:true}],
 ["p2","Werner","Jungnickel","m",76,0,"","","Erwachsene",{passiv:true}],
];
const GEGNER=["TV Beispielheim","SV Probenhausen","TTC Testfeld","TuS Vorlagental","SG Übungsbach","TTV Platzhalter","DJK Musterau"];
const TEAMS=[
 {id:"erw1",name:"Erwachsene I",plan:"Herren 1",liga:"Bezirksliga Demo",color:"#3b82f6",wt:6,zeit:"18:00",zusatz:"",staerke:.62},
 {id:"erw2",name:"Erwachsene II",plan:"Herren 2",liga:"Kreisliga Demo",color:"#10b981",wt:5,zeit:"20:00",zusatz:" II",staerke:.55},
 {id:"erw3",name:"Erwachsene III",plan:"Herren 3",liga:"1. Kreisklasse Demo",color:"#f59e0b",wt:3,zeit:"20:00",zusatz:" III",staerke:.44},
 {id:"maed15",name:"Mädchen 15",plan:"Mädchen 15",liga:"Jugend 15 Kreisliga Demo",color:"#14b8a6",wt:6,zeit:"10:00",zusatz:"",staerke:.66},
 {id:"jug11",name:"Jugend 11",plan:"Jugend 11",liga:"Jugend 13 Kreisklasse Demo",color:"#f97316",wt:5,zeit:"17:30",zusatz:"",staerke:.48},
];
// spielfrei und trainingsfrei rund um Weihnachten und Neujahr
const weihnacht=d=>{ const x=iso(d).slice(5); return x>="12-23"||x<="01-06"; };
const WT=["So","Mo","Di","Mi","Do","Fr","Sa"];

// Saison zum Stichtag (Wechsel am 1. Juli)
function saisonZu(d){ const y=d.getMonth()>=6?d.getFullYear():d.getFullYear()-1; return {y1:y,y2:y+1,key:`${y}/${String(y+1).slice(2)}`,rueck:d.getMonth()<6}; }

// uid: { admin, trainer, mf, spieler } = Kennungen der Demo-Zugänge (ohne Zugang → feste Kennung)
// mail: { admin, trainer, mf, spieler, eltern } = zugehörige Login-Adressen
export function demoDaten({ heute=new Date(), uid={}, mail={}, betreiber="" }={}){
  const H=plus(heute,0), jetzt=H.getTime(), rnd=zufall(1979), ganz=(a,b)=>a+Math.floor(rnd()*(b-a+1));
  const S=saisonZu(H), D={}, id=k=>uid[k]||("demo-"+k), planKey=`spielplan_${S.y1}_${S.y2}`, tag=n=>iso(plus(H,n));
  const P=PERSONEN.map(([k,vor,nach,g,alter,qttr,team,rang,gruppe,x],i)=>({k,id:id(k),vor,nach,g,alter,qttr,team,rang,gruppe,x,i}));
  const von=k=>P.find(p=>p.k===k);

  // ── Verein, Rechte, Saison ──
  const vName="TTC Musterstadt";
  D["config/clubConfig"]={ name:vName, subtitle:"Demo mit Beispieldaten", farbschema:"blau", loginFooter:"Demo-Verein mit frei erfundenen Daten.",
    verein:{ kurzname:vName, vollname:"TTC 1950 Musterstadt e. V. (Demo)", ort:"Musterstadt", suchname:"Musterstadt", vereinNr:"00000", verband:"Demo-Verband", verbandKuerzel:"Demo",
      kontoInhaber:"Demo – bitte nichts überweisen", kuerzel:"TTC", haendler:"Sporthaus Demo", terminOrte:"Sporthalle Musterstadt, Vereinsheim",
      datenschutzVerantwortlicher:"Demo-Verein mit erfundenen Daten. Betreiber der App: "+betreiber } };
  D["config/theme"]={ mode:"light" };
  const admins=[betreiber,mail.admin].filter(Boolean);
  D["config/rollen"]={ admins, superAdmins:admins, stand:jetzt, von:betreiber };
  const saison=(y,aktuell)=>({ key:`${y}/${String(y+1).slice(2)}`, code:`${String(y).slice(2)}--${String(y+1).slice(2)}`, showStandings:true, showLinks:false, current:aktuell, halbserie:aktuell&&S.rueck?"R":"V",
    teams:TEAMS.map(({id,name,liga,color})=>({id,name,liga,color})) });
  D["config/saisons"]={ saisons:[saison(S.y1,true),saison(S.y1-1,false)], lastUpdated:jetzt };

  // ── Personen ──
  const FARBEN=["#10b981","#3b82f6","#f59e0b","#ef4444","#8b5cf6","#ec4899","#14b8a6","#f97316"], BILD=["🏓","🐯","🦁","🐻","🦊","🐼","🐸","🦋","🐬","🦄"];
  const sterne=p=>{ if(p.gruppe==="Erwachsene") return {}; const s={}, stark=p.gruppe==="Profis"?3.9:p.gruppe==="Fortgeschrittene"?3.6:2.2;
    for(let e=1;e<=10;e++) s[e]=Math.max(1,Math.min(5,Math.round(stark+(rnd()*2-1)+(p.gruppe==="Anfänger"?0:.7))));
    const bis=p.gruppe==="Profis"?34:p.gruppe==="Fortgeschrittene"?20:0; for(let e=11;e<=bis;e++) if(rnd()<.8) s[e]=Math.max(1,Math.min(5,Math.round(stark-1+(rnd()*2-1))));
    return s; };
  for(const p of P){
    // zwei Geburtstage rund um heute, damit die Erinnerungen etwas zeigen
    const gt = p.k==="k9" ? plus(H,1) : p.k==="e8" ? plus(H,-2) : plus(H,-ganz(20,340));
    const jahr=gt.getFullYear()-p.alter, mt=iso(gt).slice(5); p.geb=`${jahr}-${mt==="02-29"?"02-28":mt}`;
    const nachw=p.gruppe!=="Erwachsene", log=mail[p.k]||"";
    D["players/"+p.id]={ id:p.id, firstName:p.vor, lastName:p.nach, name:p.vor+" "+p.nach, gender:p.g, birthdate:p.geb, email:log, noLogin:!log,
      elternEmail1:p.x.eltern?(mail.eltern||""):"", elternEmail2:"", avatar:BILD[p.i%BILD.length], color:FARBEN[p.i%FARBEN.length], group:p.gruppe, status:p.x.passiv?"passiv":"aktiv",
      roles:{ player:nachw, erwachsene:!nachw, trainer:!!p.x.trainer, admin:!!p.x.admin, vorstand:!!p.x.vorstand, mannschaftsfuehrer:!!p.x.mf },
      mannschaftsfuehrerTeam:p.x.mf||"", aktuellerQttr:p.qttr||"", phone:"0171 39200"+String(10+p.i), tshirtSize:nachw?(p.alter<10?"140":"152"):p.g==="w"?"M":"L", anzugSize:nachw?"XS":"L",
      joinDate:`${S.y1-Math.min(nachw?Math.max(1,p.alter-7):ganz(4,30),40)}-0${ganz(1,9)}-15`, trainingStart:`${S.y1}-07-01`,
      stars:sterne(p), ehrungen:[], tournaments:[], datenschutzAccepted:tag(-90), fotoApp:true, fotoOeffentlich:!nachw, fotoStand:tag(-90), fotoVon:betreiber, createdAt:jetzt-90*TAG };
  }
  const ehr=(k,l)=>{ D["players/"+id(k)].ehrungen=l.map(([typ,art,datum],i)=>({id:`demo_${k}_${i}`,typ,art,datum})); };
  ehr("e9",[["spieler","sv_gold30",`${S.y1-2}-05-10`],["mitarbeiter","em_silber",`${S.y1-4}-03-18`]]);
  ehr("e6",[["spieler","sv_gold",`${S.y1-1}-04-22`]]); ehr("admin",[["mitarbeiter","em_bronze",`${S.y1-1}-04-22`]]); ehr("e4",[["spieler","sv_silber",`${S.y1-3}-06-02`]]);

  // ── Aufstellung (Vor- und Rückrunde) und QTTR-Liste ──
  const rows=P.filter(p=>p.team).map(p=>({ mannschaft:p.team, rang:p.rang, qTtr:String(p.qttr), name:`${p.nach}, ${p.vor}` }));
  const sJ=`${S.y1}/${S.y2}`;
  D[`config/aufstellung_${S.y1}_${S.y2}_V`]={ saison:sJ, runde:"Vorrunde", spieler:rows, lastUpdated:jetzt-60*TAG };
  if(S.rueck) D[`config/aufstellung_${S.y1}_${S.y2}_R`]={ saison:sJ, runde:"Rückrunde", spieler:rows, lastUpdated:jetzt-10*TAG };
  const alleSt=[]; for(let y=H.getFullYear()-2;y<=H.getFullYear();y++) for(const t of ["02-11","05-11","08-11","12-11"]) if(`${y}-${t}`<=iso(H)) alleSt.push(`${y}-${t}`);
  const st=alleSt.slice(-5).reverse().map(x=>`${x.slice(8)}.${x.slice(5,7)}.${x.slice(2,4)}`);
  D["config/ttrListe"]={ stichtage:st, lastUpdated:jetzt-15*TAG, pdfUrl:"", pdfName:"",
    personen:P.filter(p=>p.qttr).map(p=>{ let w=p.qttr; const werte={}; st.forEach(x=>{ werte[x]=String(w); w-=p.gruppe==="Erwachsene"?ganz(-22,20):ganz(4,38); });
      return { nachname:p.nach, vorname:p.vor, jahrgang:p.geb.slice(0,4), geschlecht:p.g, spielber:"", werte }; }) };

  // ── Spielplan, Tabellen, Einsätze ──
  const spiele=[], einsaetze={}, tabellen={};
  for(const t of TEAMS){
    const mitglieder=P.filter(p=>p.team===t.name); let pkt=0, geg=0, gew=0, ver=0, n=0;
    for(let i=0;i<11;i++){
      let d=plus(H,-77+i*14+(t.plan==="Herren 2"||t.plan==="Jugend 11"?5:0)); d=plus(d,(t.wt-d.getDay()+7)%7); while(weihnacht(d)) d=plus(d,7);
      if(d<new Date(S.y1,6,1)||d>new Date(S.y2,5,30,23)) continue;
      const datum=iso(d), heim=i%2===0, gegner=GEGNER[i%GEGNER.length]+t.zusatz, vorbei=datum<iso(H);
      let ergebnis="";
      if(vorbei){ let w=0; for(let k=0;k<10;k++) if(rnd()<t.staerke) w++; ergebnis=heim?`${w}:${10-w}`:`${10-w}:${w}`; n++; gew+=w; ver+=10-w; if(w>5) pkt+=2; else if(w===5){ pkt++; geg++; } else geg+=2; }
      spiele.push({ datum, tag:WT[d.getDay()], uhrzeit:t.zeit, mannschaft:t.plan, art:"Runde", ort:heim?"Heim":"Auswärts", gegner, liga:t.liga, ergebnis, halleNr:"1",
        halleName:heim?"Sporthalle Musterstadt":"Sporthalle "+GEGNER[i%GEGNER.length].split(" ").slice(1).join(" "), heimVerein:heim?vName:GEGNER[i%GEGNER.length] });
      if(!vorbei && (d-H)/TAG<35){   // Zusagen für die nächsten Spiele
        const e={}, j=(d-H)/TAG, nah=j<16, fehlt=nah&&t.id!=="jug11"?mitglieder[mitglieder.length-1]:null;
        mitglieder.forEach(p=>{ const z=rnd(); if(nah) e[p.id]={status:p===fehlt?"nein":"ja"}; else if(z>.45) e[p.id]={status:z>.9?"nein":"ja"}; });
        const ersatz=nah&&fehlt&&mitglieder.length<5?P.find(p=>p.team===(t.id==="erw1"?"Erwachsene II":"Erwachsene III")&&/\.[23]$/.test(p.rang)):null;
        if(ersatz) e[ersatz.id]={status:"ja"};
        if(nah) e._nominiert=[...mitglieder,...(ersatz?[ersatz]:[])].filter(p=>e[p.id]&&e[p.id].status==="ja").slice(0,4).map(p=>p.id);
        if(t.id==="maed15"||t.id==="jug11"){ e._betreuer1="Sabine Kramwinkel"; if(!heim) e._fahrer="Markus Seitzinger"; }
        einsaetze[`${datum}_${t.plan}_${norm(gegner)}`.replace(/[.#$/[\]]/g,"_")]=e;
      }
    }
    const liste=[{name:vName+t.zusatz,n,pkt,geg,gew,ver,ich:true}, ...GEGNER.map((g,i)=>{ let a=0,b=0,c=0,f=0; for(let k=0;k<n;k++){ const w=Math.max(0,Math.min(10,Math.round(5+(3-i)*.8+rnd()*5-2.5))); c+=w; f+=10-w; if(w>5)a+=2; else if(w===5){a++;b++;} else b+=2; } return {name:g+t.zusatz,n,pkt:a,geg:b,gew:c,ver:f}; })]
      .sort((a,b)=>(b.pkt-b.geg)-(a.pkt-a.geg)||(b.gew-b.ver)-(a.gew-a.ver));
    const ix=liste.findIndex(x=>x.ich);
    const zeilen=liste.map((x,i)=>({z:[String(i+1),x.name,String(x.n),`${x.gew}:${x.ver}`,`${x.pkt}:${x.geg}`]}));
    tabellen[t.id]={ name:t.name, liga:t.liga, rang:zeilen[ix].z[0], punkte:zeilen[ix].z[4], kopf:["Pl.","Mannschaft","Beg.","Spiele","Punkte"], zeilen, eigeneZeile:ix, stand:jetzt-TAG, standDatum:punkt(tag(-1)), fehler:"" };
  }
  spiele.sort((a,b)=>a.datum.localeCompare(b.datum)||a.mannschaft.localeCompare(b.mannschaft));
  D["config/"+planKey]={ saison:sJ, spiele, lastUpdated:jetzt-TAG, hochgeladenAm:jetzt-TAG, datei:"Demo" };
  D["config/tabellen"]={ saison:S.key, stand:jetzt-TAG, standDatum:punkt(tag(-1)), quelle:"Click-TT-PDF", datei:"Demo", teams:tabellen, lastUpdated:jetzt-TAG };
  D["einsaetze/"+planKey]={ data:einsaetze, lastUpdated:jetzt };
  D["config/spiellokale"]={ lastUpdated:jetzt, vereine:[vName,...GEGNER].map((v,i)=>{ const ort=v.split(" ").slice(1).join(" "); return { verein:v, vereinNr:"", lokale:[{nr:"1",name:"Sporthalle "+ort,strasse:`Demostraße ${i+1}`,plz:"00000",ort,koordinaten:""}] }; }) };

  // ── Historie der letzten beiden Saisons ──
  const dateien={};
  const hk=s=>s.toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").replace(/[^a-z]/g,"");
  for(const y of [S.y1-1,S.y1-2]){ const sp={};
    for(const p of P.filter(p=>p.team&&(p.gruppe==="Erwachsene"||p.alter>12))){ const name=`${p.nach}, ${p.vor}`, e=ganz(8,14), g=Math.round(e*2*(.35+rnd()*.35));
      sp[hk(p.nach)+"|"+hk(p.vor)]={ name, teams:{ [p.team.replace("Erwachsene","Herren")]:{ name, einsaetze:e, einzelEinsaetze:e, einzelG:g, einzelV:e*2-g, doppelG:ganz(2,6), doppelV:ganz(1,6) } } }; }
    const s=`${y}/${String(y+1).slice(2)}`; dateien[`${s}::Manuell`]={ saison:s, quelle:"Manuell (Excel)", manuell:true, dateiname:"Demo", stand:jetzt-30*TAG, spieler:sp }; }
  D["config/historie_spiele"]={ dateien, lastUpdated:jetzt-30*TAG };

  // ── Training: Zeiten, Kalender, Anwesenheit, Einheiten, Notizen ──
  D["config/trainingszeiten"]={ eintraege:[
    {tag:"Dienstag",zeitVon:"17:00",zeitBis:"18:30",gruppe:"Anfänger",trainerIds:[id("e10"),id("admin")]},
    {tag:"Dienstag",zeitVon:"18:00",zeitBis:"19:30",gruppe:"Fortgeschrittene",trainerIds:[id("trainer")]},
    {tag:"Freitag",zeitVon:"17:30",zeitBis:"19:00",gruppe:"Profis",trainerIds:[id("trainer"),id("e10")]},
    {tag:"Freitag",zeitVon:"19:30",zeitBis:"22:00",gruppe:"Erwachsene",trainerIds:[]} ] };
  const gt=["Di","Fr"]; D["config/trainingskalender"]={ ferien:[S.y1-1,S.y1,S.y2].map(y=>({name:"Weihnachtspause",von:`${y}-12-23`,bis:`${y+1}-01-06`})), freieTage:[], fronleichnam:true, sonder:{}, zusatz:[], gruppenTage:{ "Profis":gt, "Fortgeschrittene":gt, "Anfänger":["Di"], "_standard":gt }, stand:jetzt };
  D["config/trainingRange"]={ start:`${S.y1}-07-01`, end:`${S.y2}-06-30` };
  const kinder=P.filter(p=>p.gruppe!=="Erwachsene"), fleiss=Object.fromEntries(kinder.map((p,i)=>[p.id,[.94,.86,.8,.9,.72,.84,.64,.77][i%8]]));
  for(let n=1;n<=98;n++){ const d=plus(H,-n); if(![2,5].includes(d.getDay())||weihnacht(d)||d<new Date(S.y1,6,1)) continue;
    const a={}; kinder.forEach(p=>{ a[p.id]=rnd()<fleiss[p.id]?"a":rnd()<.75?"e":"u"; });
    D["attendance/"+iso(d)]={ date:iso(d), took_place:true, reason:"", attendances:a, trainerAttendances:{ [id("trainer")]:"a", [id("e10")]:rnd()<.8?"a":"e" }, updatedAt:d.getTime() }; }
  const einheit=(nr,titel,gruppe,n,status,auf,ball,tech,wett,gut)=>{ D["einheiten/demo-"+nr]={ titel, gruppe, datum:tag(n), aufwaermen:auf, ballgewoehnung:ball, technik:tech, wettkampf:wett, trainer1:id("trainer"), trainer2:id("e10"), trainer3:"",
    notizen:{begruessung:"Kurzer Kreis, Thema der Stunde vorstellen",abschluss:"Gemeinsam abbauen",reflexion:""}, nachbereitung:{gutGelaufen:gut,wenigerGut:gut?"Pausen etwas kürzer halten":"",naechstesMal:gut?"Aufschlag noch einmal wiederholen":""}, status, createdBy:betreiber, createdAt:jetzt-7*TAG }; };
  const naechster=w=>{ let n=((w-H.getDay()+7)%7)||7; while(weihnacht(plus(H,n))) n+=7; return n; };
  einheit(1,"Aufschlag und Rückschlag","Fortgeschrittene",-7,"durchgefuehrt",["aw1"],[3,4],[11,12],["wk1"],"Viel Bewegung, alle waren bei der Sache");
  einheit(2,"Vorhand-Topspin","Profis",naechster(5),"geplant",["aw2"],[7],[13,14,15],[],"");
  einheit(3,"Spielerisch an den Tisch","Anfänger",naechster(2),"geplant",["aw1","aw3"],[1,3,4],[],["wk1"],"");
  const notiz=(k,nr,n,context,strengths,weaknesses,focus)=>{ D[`observations/${id(k)}/entries/demo-${nr}`]={ date:tag(n), context, strengths, weaknesses, focus, trainerId:id("trainer"), trainerName:"Sabine Kramwinkel", createdAt:jetzt+n*TAG }; };
  notiz("spieler",1,-6,"Training","Sicherer Vorhand-Topspin auf Unterschnitt","Steht nach dem Aufschlag zu nah am Tisch","Stellung nach dem eigenen Aufschlag");
  notiz("spieler",2,-20,"Spiel","Bleibt auch bei Rückstand ruhig","Rückhand-Konter noch zu passiv","Rückhand aktiver nach vorn spielen");
  notiz("k4",1,-11,"Training","Ruhige, saubere Vorhand","Kaum Bewegung zwischen den Schlägen","Kleine Schritte nach jedem Ball");
  notiz("kind1",1,-9,"Training","Gute Beinarbeit","Kurze Aufschläge werden oft zu lang","Kurzer Aufschlag mit Unterschnitt"); notiz("kind2",1,-4,"Training","Sehr großer Einsatz","Schlägerhaltung bei der Rückhand","Griff vor jedem Ballwechsel prüfen");

  // ── Turniere: eins beendet, eins läuft, eins geplant ──
  const satz=(stark,besser)=>{ const v=()=>{ const x=ganz(3,9); return [11,x]; }; const g=[], verl=rnd()<stark?0:1; for(let i=0;i<3;i++) g.push(v()); if(verl) g.splice(ganz(0,2),0,[ganz(6,9),11]); return g.map(([a,b])=>(besser?[a,b]:[b,a]).map(String)); };
  const leer=()=>[["",""],["",""],["",""]], q=x=>P.find(p=>p.id===x).qttr;
  const E=P.filter(p=>p.gruppe==="Erwachsene"&&p.qttr).map(p=>p.id), T0={ anzahlTische:4, sichtbarFuer:["player","erwachsene","mannschaftsfuehrer","trainer"], schiedsrichterAktiv:false, schiedsrichter:[], tische:{}, pausiert:[], schiris:{} };
  const K0={ modus:"Einzel", vorgabe:"nein", vorgabeArt:"QTTR", diffQTTR:80, maxVorgabe:5, gewinnsaetze:3, gruppen:[], spiele:[] };
  const slots=[0,7,3,4,1,6,2,5].map(i=>E[i]), koSpiele={}, platz={}; let runde=slots, r=0;
  while(runde.length>1){ const weiter=[]; for(let i=0;i<runde.length;i+=2){ const a=runde[i], b=runde[i+1], besser=r===1&&i===2?q(a)<q(b):q(a)>q(b); koSpiele[`${r}-${i/2}`]={ saetze:satz(.6,besser), fixiert:true };
      weiter.push(besser?a:b); platz[besser?b:a]=runde.length===2?2:runde.length===4?3:5; } runde=weiter; r++; }
  platz[runde[0]]=1;
  const vmTag=tag(-34), vmId="demo-vereinsmeisterschaft";
  D["turniere/"+vmId]={ ...T0, name:"Vereinsmeisterschaften", status:"Abgeschlossen", datum:vmTag, art:"einfaches KO-System", konkurrenzen:[{ ...K0, key:"k_demo1", name:"Herren A", art:"einfaches KO-System", teilnehmer:[...slots], koSlots:slots, koSpiele, koGestartet:true, gestartet:true, abgeschlossen:true, abgeschlossenAm:plus(H,-34).toISOString() }] };
  for(const [pid,pl] of Object.entries(platz)) D["players/"+pid].tournaments.push({ type:"vereinsintern", name:"Vereinsmeisterschaften", place:String(pl), konkurrenz:"Einzel", altersklasse:"Herren A", date:vmTag, year:vmTag.slice(0,4), herkunft:`auto:${vmId}:k_demo1` });
  const gruppen=[[E[0],E[3],E[5],E[7]],[E[1],E[2],E[4],E[6]]], gs=[];
  gruppen.forEach((g,gi)=>[[0,3],[1,2],[0,2],[3,1],[0,1],[2,3]].forEach(([a,b],i)=>{ const fertig=i<(gi?3:2); gs.push({ gi, runde:Math.floor(i/2)+1, a:g[a], b:g[b], saetze:fertig?satz(.6,q(g[a])>q(g[b])):leer(), ...(fertig?{fixiert:true}:{}) }); }));
  D["turniere/demo-laufend"]={ ...T0, name:"Demo-Turnier", status:"Gestartet", datum:iso(H), art:"Gruppen", schiedsrichterAktiv:true, schiedsrichter:[E[8],E[9],E[10]], konkurrenzen:[{ ...K0, key:"k_demo2", name:"Herren", art:"Gruppen", anzahlGruppen:2, aufsteiger:2, gestartet:true, teilnehmer:E.slice(0,8), gruppen:gruppen, spiele:gs }] };
  D["turniere/demo-geplant"]={ ...T0, name:"Brettchenturnier", status:"Geplant", datum:tag(20), art:"Gruppen", konkurrenzen:[{ ...K0, key:"k_demo3", name:"Nachwuchs", art:"Gruppen", anzahlGruppen:2, aufsteiger:2, gestartet:false, gewinnsaetze:2, teilnehmer:P.filter(p=>p.team==="Mädchen 15"||p.team==="Jugend 11").map(p=>p.id) }] };

  // ── Infos, Termine, Nachrichten ──
  const info=(nr,titel,text,n,fixiert)=>{ D["halleninfos/demo-"+nr]={ titel, text, fotos:[], ts:jetzt+n*TAG, fixiert }; };
  info(1,"Zwei neue Tische in der Halle","Ab sofort stehen zwei neue Tische bereit. Bitte nach dem Training mit der Hülle abdecken.",-3,true);
  info(2,"Hallenschließung wegen Veranstaltung",`Am ${punkt(tag(24))} ist die Halle belegt. Das Training entfällt an diesem Tag.`,-8,false);
  const termin=(nr,n,von_,bis,rubrik,veranstaltung,ort)=>({ id:"demo-"+nr, datumStart:tag(n), datumEnde:tag(n), uhrzeitStart:von_, uhrzeitEnde:bis, rubrik, veranstaltung, ort });
  D["config/vereinstermine"]={ lastUpdated:jetzt, termine:[termin(1,9,"19:30","21:00","Alle","Vorstandssitzung","Vereinsheim"),termin(2,20,"10:00","15:00","Alle","Brettchenturnier","Sporthalle Musterstadt"),termin(3,41,"19:00","22:00","Alle","Jahreshauptversammlung","Vereinsheim"),termin(4,62,"14:00","20:00","Alle","Vereinsabend mit Ehrungen","Vereinsheim")] };
  D["appNachrichten/demo-1"]={ titel:"📌 Brettchenturnier", text:`Am ${punkt(tag(20))} ab 10:00 Uhr in der Sporthalle. Zuschauer sind willkommen.`, empfaenger:P.map(p=>p.id), kategorie:"verein", erstellt:tag(-1), ts:jetzt-TAG };

  // ── Bestellungen und Leihschläger ──
  const art=(i,name,k,h,v,geschlecht,sizeType,extra)=>({ id:i, name, aktiv:true, preisKatalog:k, preisSpin:h, preisTTC:v, druck:false, geschlecht, sizeType, groesse:true, ...extra });
  D["config/bestellartikel"]={ stand:jetzt, groessen:{}, artikel:[ art(1,"Trikot Herren",45,36,30,"h","trikot",{sizeQuelle:"tshirt"}), art(2,"Trikot Damen",45,36,30,"d","trikot",{sizeQuelle:"tshirt"}), art(3,"Short",39,31,25,"u","trikot",{}), art(4,"Trainingsjacke",55,44,35,"u","anzug",{sizeQuelle:"anzug"}), art(5,"T-Shirt Nachwuchs",17,15,12,"u","kinder",{sizeQuelle:"tshirt",fuer:"nachwuchs"}) ] };
  const bestellung=(k,items,preis,final,geld)=>{ const p=von(k); D["bestellungen/"+p.id]={ playerId:p.id, playerName:p.vor+" "+p.nach, group:p.gruppe, mannschaft:p.team, items, summeTTC:preis, final, geldeingang:geld, updatedAt:jetzt-5*TAG }; };
  bestellung("mf",{1:{anzahl:1,groesse:"L"},3:{anzahl:1,groesse:"L"}},55,true,true); bestellung("e2",{1:{anzahl:2,groesse:"XL"}},60,true,false); bestellung("trainer",{2:{anzahl:1,groesse:"M"},4:{anzahl:1,groesse:"M"}},65,true,true); bestellung("e7",{4:{anzahl:1,groesse:"L"}},35,false,false); bestellung("kind1",{5:{anzahl:1,groesse:"152"}},12,true,false);
  [["k12","Demo Spin 300"],["k13","Demo Spin 300"],["k14","Demo Start"],["k15","Demo Start"],["k16","Demo Spin 300"],["","Demo Start"],["","Demo Start"]].forEach(([k,marke],i)=>{ const p=k&&von(k);
    D["rackets/"+(i+1)]={ nr:i+1, status:p?"vergeben":"frei", zustand:i%3?"gut":"neu", marke, art:"Allround", griffform:"Konkav", farbeBelaege:"rot/schwarz", vergebenAn:p?p.vor+" "+p.nach:"" }; if(p) D["players/"+p.id].racketNr=String(i+1); });
  return D;
}
// Personen, zu denen es Demo-Zugänge gibt (Reihenfolge = Anzeige)
export const DEMO_ROLLEN=[["admin","Admin"],["trainer","Trainer"],["mf","Mannschaftsführer"],["spieler","Spielerin"],["eltern","Eltern"]];
