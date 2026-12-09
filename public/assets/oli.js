// OLI 2.0 · 0.10.174 — local controller; Marin default with Safari gesture recovery.
const ENABLED = true; // Global rollback: false restores the original home guide and removes OLI elsewhere.
const CATALOG = '/offerte-luce-gas-aggiornate.html';
const HOME = '/index.html?landing=0&from=landing';
const SESSION = 'ol_oli_context_v2';
const OPEN_SESSION = 'ol_oli_open_v2';
const MUTE_SESSION = 'ol_oli_muted_v2';
const DESTINATION_SESSION = 'ol_oli_destination_v2';
const REPLY_SESSION = 'ol_oli_reply_v4';
const MIC_SESSION = 'ol_oli_mic_v3';
const GREETING_SESSION = 'ol_oli_greeting_v4';
const GREETING_DELAY = 0;
const LANDING_IDLE_DELAY = 30000;
const TTL = 30 * 60 * 1000;
const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const key = value => String(value ?? '').trim().toLowerCase() === 'tate' ? 'eni' : String(value ?? '').trim().toLowerCase();
const words = value => norm(value).split(' ').filter(Boolean);
const contains = (hay, needle) => !!needle && (' ' + hay + ' ').includes(' ' + needle + ' ');
const safeTypes = ['fisso', 'variabile'];
const commodities = ['luce', 'gas', 'dual'];
const CONSULT_ASSURANCE = 'Ti risponde un consulente OffertaLogica via email, gratuitamente e senza impegno. Niente telefonate, call center o spam.';
const actions = {
  start: ['Apri il calcolatore','Ti porto al confronto delle offerte.'],
  pdf: ['Carica la bolletta PDF', 'Seleziona il documento dal pulsante di caricamento. Controlla i dati letti prima del confronto.'],
  foto: ['Fotografa la bolletta', 'Usa il pulsante della fotocamera o del selettore. Controlla i dati letti prima del confronto.'],
  media: ['Fai una stima media', 'Ti mostro una stima sui consumi medi. Per capire cosa conviene a te, possiamo usare i tuoi consumi reali.'],
  manuale: ['Inserisci i dati manualmente', 'Potrai inserire i dati della tua fornitura e avviare il confronto.'],
  business: ['Percorso aziende', 'Vai alla sezione di analisi preliminare per aziende.'],
  completa: ['Controlla i dati', 'Ti porto ai dati da controllare prima del confronto.'],
  avvia: ['Scopri le offerte', 'Il calcolatore verifica i dati e mostra le card se il confronto è possibile.'],
  offerte: ['Vai alle card del confronto', 'Ti porto alle card già calcolate, se presenti. Altrimenti occorre avviare il confronto.'],
  contatti: ['Consulente OffertaLogica', 'Aprirai il modulo di assistenza. '+CONSULT_ASSURANCE],
};
const guides = [
  [/truff|telefonat|call center/, '/truffe-telefoniche-luce-gas.html', 'Come difendersi dalle chiamate sospette', 'Non comunicare codici o dati a chiamanti non verificati.'],
  [/reclam|contestaz/, '/reclami-luce-gas.html', 'Guida ai reclami', 'Trovi il percorso per presentare un reclamo.'],
  [/pun oggi|prezzo luce oggi/, '/pun-oggi.html', 'PUN oggi', 'Consulta gli indici e la data di aggiornamento.'],
  [/psv oggi|prezzo gas oggi/, '/psv-gas-oggi.html', 'PSV oggi', 'Consulta gli indici e la data di aggiornamento.'],
  [/\b(pun|psv|spread)\b/, '/pun-psv-spread-luce-gas.html', 'PUN, PSV e spread', 'PUN e PSV sono riferimenti di mercato; lo spread è una componente del prezzo.'],
  [/quota fissa|consumi bassi/, '/quota-fissa-luce-gas-consumi-bassi.html', 'Quota fissa e consumi', 'La quota fissa pesa anche quando consumi poco.'],
  [/fisso.*variabile|variabile.*fisso|differenza.*prezzo/, '/prezzo-fisso-o-variabile-luce-gas.html', 'Prezzo fisso o variabile', 'Il fisso stabilizza la componente prevista dal contratto; il variabile segue un indice. Non significa che la bolletta intera resti fissa.'],
  [/cambiar(e|lo).*fornitore|cambio fornitore/, '/come-cambiare-fornitore-luce-gas.html', 'Come cambiare fornitore', 'Consulta i passaggi prima di decidere.'],
  [/leggere.*bolletta|sigle.*bolletta|capire.*bolletta/, '/come-leggere-bolletta-luce-gas.html', 'Guida alla bolletta', 'Ti aiuto a orientarti tra consumi, prezzi e quote fisse.'],
  [/storico|stesso periodo|simulatore/, '/simulatore-bolletta.html', 'Simulatore storico', 'Confronta bollette riferite allo stesso periodo.'],
  [/fotovoltaic|pannelli solari/, '/fotovoltaico.html', 'Fotovoltaico', 'Consulta lo strumento dedicato.'],
  [/pompa di calore|climatizz/, '/climatizzazione-pompa-di-calore.html', 'Climatizzazione e pompa di calore', 'Consulta lo strumento dedicato.'],
  [/speed test|velocita internet/, '/speed-test.html', 'Speed test', 'Puoi verificare la velocità della connessione.'],
  [/internet|fibra|telefonia/, '/internet-casa.html', 'Internet casa', 'Consulta le informazioni sui servizi internet.'],
  [/articol|notizie|novita/, '/articoli.html', 'OffertaLogica Informa', 'Consulta guide e approfondimenti della redazione.'],
  [/fornitori|operatori/, '/fornitori/', 'Conosci i fornitori', 'Consulta le schede dei fornitori.'],
  [/come funziona|cos e offertalogica/, '/come-funziona.html', 'Come funziona', 'Puoi consultare le offerte senza registrarti. Per confrontarle sui tuoi consumi, usa il calcolatore.'],
  [/privacy|consens|\botp\b|registrar|registrazione/, '/termini-condizioni.html', 'Termini e condizioni', 'Consultare le offerte non richiede contatti o consensi facoltativi. Le eventuali richieste sono sempre una tua scelta.'],
];
// Existing public services. Consultation is never fabricated or used to bypass a form's eligibility.
const services = {
  pv: {match:/fotovoltaic|pannell[io] solar/,path:'/fotovoltaico.html',anchor:'pv-quick-evaluation',label:'Valuta il fotovoltaico',text:'Fai una prima valutazione. Se il progetto è idoneo, puoi chiedere la verifica di un consulente OffertaLogica.',consult:'Completa la prima valutazione. Se il progetto è idoneo, potrai richiedere la verifica del consulente OffertaLogica.'},
  climate: {match:/pompa di calore|climatizz|condizionat/,path:'/climatizzazione-pompa-di-calore.html',anchor:'ol-clima-tool',label:'Stima i consumi',text:'Stima i consumi dell’impianto. Per chiarire il costo dell’energia puoi chiedere assistenza sul confronto.',consult:'Per chiarimenti sulla fornitura energetica puoi chiedere assistenza OffertaLogica. La stima non è un preventivo tecnico.'},
  internet: {match:/internet|fibra|telefonia|connettivit|\bsim\b/,path:'/internet-casa.html',anchor:'partner-internet',label:'Vedi i servizi internet',text:'Scegli il servizio e il piano. Poi puoi richiedere il ricontatto del consulente OffertaLogica per verificare la proposta.',consult:'Scegli prima il piano che ti interessa. La sua scheda permette di richiedere il ricontatto del consulente.'},
  speed: {match:/speed test|velocita (?:della )?connessione|velocita internet/,path:'/speed-test.html',anchor:'startButton',label:'Misura la velocità',text:'Puoi misurare la connessione con lo speed test. Se cerchi un’altra offerta, confronta i servizi internet.',consult:'Per la connettività, scegli una proposta nella pagina internet e richiedi il ricontatto del consulente.'},
  smart: {match:/casa smart|domotica|smart home/,path:'/casa-smart.html',anchor:'selezione',label:'Vedi la selezione casa smart',text:'Esamina i prodotti e i servizi della selezione. Per il costo delle utenze, confronta la bolletta.',consult:'Per la fornitura luce e gas puoi richiedere l’assistenza OffertaLogica.'},
  historical: {match:/simulatore|stesso periodo|confronto storico/,path:'/simulatore-bolletta.html',anchor:'risultato',label:'Simula la bolletta',text:'Carica una bolletta e confronta la stessa fornitura nello stesso periodo. Per un confronto attuale usa anche il calcolatore.',consult:'Per chiarire i risultati del confronto puoi richiedere assistenza OffertaLogica.'},
  complaints: {match:/reclam|contestaz/,path:'/reclami-luce-gas.html',anchor:'verifica-caso',label:'Verifica il tuo caso',text:'Ricostruisci il problema con la verifica guidata. Per chiarire i costi puoi confrontare i dati della bolletta.',consult:'Puoi usare la verifica guidata del reclamo. Per il confronto energetico è disponibile l’assistenza OffertaLogica.'},
};
const serviceUrl = service => service.path+'#'+service.anchor;
function serviceFromPage(path) {
  if(path==='/fotovoltaico-aziende-agricole.html')return 'pv';
  return Object.keys(services).find(k=>services[k].path===path)||'';
}
const explicitNavigation = n => /\b(mostra(?:mi)?|mostrarmi|fammi vedere|vedere|portami|portarmi|apri(?:mi)?|aprire|vai|andiamo|andare|accedere|accedi|visualizza|visualizzare|consultare|consulta|raggiungere|raggiungi|indirizzami|indirizzarmi|fammi consultare)\b/.test(n);
const wantsAction=n=>explicitNavigation(n)||/\b(voglio|vorrei|desidero|carica|caricare|allega|allegare|fotografa|fotografare|scatta|inserisci|inserire|avvia|avviare|fai|fare|usa|usare|controlla|completa)\b/.test(n);
const namedPages=[
  [/\b(catalogo|offerte aggiornate)\b/,CATALOG,'Catalogo delle offerte aggiornate'],
  [/\b(partner|affiliazion[ei])\b/,'/partner.html','Partner'],
  [/\bswitcho\b/,'/switcho.html','Switcho'],
  [/\b(tutela energia|servizio a tutele graduali|mercato tutelato)\b/,'/tutela-energia.html','Tutela energia'],
  [/\b(sigle (?:della )?bolletta|glossario)\b/,'/sigle-bolletta-luce-gas.html','Sigle della bolletta'],
  [/\b(allevamento avicolo|avicol[oa])\b/,'/energia-allevamento-avicolo.html','Energia per allevamenti avicoli'],
  [/\b(costi energetici (?:per )?(?:gli )?allevamenti|energia (?:per )?(?:gli )?allevamenti)\b/,'/costi-energetici-allevamenti.html','Costi energetici degli allevamenti'],
  [/\b(energia (?:per )?(?:le )?aziende agricole|aziende agricole)\b/,'/energia-aziende-agricole.html','Energia per aziende agricole'],
];

const personalized = n => /\b(miglior[ei]|piu conveniente|piu indicat[aoe]|piu adatt[aoe]|fa al caso mio|per me|sui miei consumi|miei risparmi|quanto risparmio|quale (?:offerta|tariffa) scegliere|quale conviene|risparmiare|convenienza|quale scegliere|piu vantaggios[aoe]|mi consigli|mi consiglieresti)\b/.test(n);
const compareReply = (direct=false) => ({
  text:'Per sapere quale offerta ti conviene, confrontiamo i tuoi consumi reali. Carica la bolletta oppure richiedi assistenza gratuita.',
  spoken:'Confrontiamo i tuoi consumi reali. Carica la bolletta o chiedi assistenza gratuita.',
  actions:['pdf','media','contatti'],action:direct?'offerte':'start',direct:true,
});
const guideActions=url=>url==='/termini-condizioni.html'?[]:['pdf','contatti'];
function datePart(value) {
  const s = String(value ?? '').trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T_ ](\d{2}:\d{2}:\d{2}))?/);
  const it = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[T_ ](\d{2}:\d{2}:\d{2}))?/);
  return iso ? [iso[1]+'-'+iso[2]+'-'+iso[3],iso[4]] : it ? [it[3]+'-'+it[2]+'-'+it[1],it[4]] : null;
}
function valid(row, today, clock) {
  const start = datePart(row.dataInizio), end = datePart(row.dataFine);
  // Without a verified expiry do not promise availability.
  if (!end || (row.dataInizio && !start)) return false;
  return (!start || start[0] < today || (start[0] === today && (!start[1] || start[1] <= clock)))
    && (end[0] > today || (end[0] === today && (!end[1] || end[1] >= clock)));
}
export function prepareCatalog(arera, partner, proposals, now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const clock = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(now);
  const out = [], seen = new Set(), areraCodes = new Set(), aliases = new Map();
  function add(r, source, customer, dual) {
    if (!r || r.eligible === false || r.economicCompleteness === 'partial' || !valid(r, today, clock)) return;
    const provider = key(r.providerKey), name = String(r.nome || '').trim(), id = String(r.codice || '').trim().toUpperCase(), commodity = dual ? 'dual' : r.commodity;
    if (!provider || !name || !id || !commodities.includes(commodity) || !safeTypes.includes(r.tipo)) return;
    const identity = commodity+'|'+id;
    if (seen.has(identity)||(source==='partner'&&areraCodes.has(identity))) return;
    seen.add(identity);
    if(source==='arera'&&dual)for(const c of ['luce','gas']){const child=String(r[c]?.codice||r[c==='luce'?'codiceOffertaLuce':'codiceOffertaGas']||'').toUpperCase();if(child)areraCodes.add(c+'|'+child);}
    const label = provider === 'eni' ? 'Eni Plenitude' : String(r.providerLabel || r.fornitore || provider).trim();
    out.push({provider, label, name, id, commodity, type:r.tipo, source, customer});
    if (!aliases.has(provider)) aliases.set(provider,new Set());
    for (const a of [provider,label,r.fornitore]) if (norm(a)) aliases.get(provider).add(norm(a));
  }
  for (const [k,c,d] of [['offerte','privato',false],['offerteBusiness','business',false],['offerteDual','privato',true],['offerteDualBusiness','business',true]]) {
    for (const row of Array.isArray(arera?.[k]) ? arera[k] : []) add(row,'arera',c,d);
  }
  for (const [k,c] of [['offerte','privato'],['offerteBusiness','business']]) {
    for (const row of Array.isArray(partner?.[k]) ? partner[k] : []) add(row,'partner',c,false);
  }
  // Commercial proposals are not an availability source: only associate an alias through a confirmed code.
  for (const proposal of Array.isArray(proposals?.offerte) ? proposals.offerte : []) {
    const codes = Object.values(proposal.certificazione?.codici || {}).map(v => String(v).toUpperCase());
    const confirmed = out.find(row => codes.includes(row.id));
    if (confirmed && norm(proposal.provider)) aliases.get(confirmed.provider).add(norm(proposal.provider));
  }
  for (const [provider, names] of aliases) {
    if (provider === 'eni') names.add('plenitude');
    if (provider === 'eon') names.add('e on');
    if (provider === 'octopus') names.add('octopus energy');
  }
  return {rows:out, aliases};
}
const filler = new Set(words('cerco cerca cercami cercare vorrei voglio mostrami mostra vedere vedi trova trovare avete hai ci sono quali quale quanto costa una un uno il lo la le i gli di del della delle dei per con a al alla nel nella sul su e o ad da in che mi puoi potresti farmi sapere dimmi offerta offerte tariffa tariffe prezzo prezzi fisso fissa fisse fissi variabile variabili indicizzato indicizzata luce gas energia elettrica elettrico dual entrambe entrambi domestico privato privati azienda aziende business disponibile disponibili oggi quelle solo invece anche grazie ciao fornitore fornitori sapere fa fai ha propone proponi consigliate proponete casa abitazione residenziale mostri mostrarmi vedere visualizzare visualizza fammi fammi vedere potrebbe aiutami aiutare aiutarmi vorrei sapere indicami elenca elencami disponibili attualmente apri aprimi aprire portami portarmi vai andiamo andare accedi accedere consulta consultare raggiungi raggiungere indirizzami indirizzarmi catalogo aggiornate pagina lista parlami parla spiega spiegami informazioni informazione conosci conoscere cosa cos qual tell sapere riguardo riguardante'));
export function searchCatalog(question, catalog, previous = {}) {
  const q = norm(question);
  const candidates = [...catalog.aliases].flatMap(([provider, names]) => [...names].map(alias => ({provider,alias})))
    .filter(({alias}) => contains(q,alias)).sort((a,b)=>b.alias.length-a.alias.length);
  const provider = candidates[0]?.provider || '';
  let rest = q;
  if (provider) for (const {alias} of candidates.filter(x=>x.provider===provider)) rest = (' '+rest+' ').replace(' '+alias+' ',' ').trim();
  const tokens = words(rest).filter(w=>!filler.has(w));
  const type = /\bfiss[oaie]\b/.test(q) ? 'fisso' : /\b(variabil[ei]|indicizzat[oa])\b/.test(q) ? 'variabile' : '';
  const commodity = /\bdual\b|\bentrambe\b/.test(q) || (/\bluce\b|\belettrica\b/.test(q) && /\bgas\b/.test(q)) ? 'dual' : /\bgas\b/.test(q) ? 'gas' : /\bluce\b|\belettrica\b/.test(q) ? 'luce' : '';
  const customer = /\b(aziend[ae]|business)\b/.test(q) ? 'business' : /\b(privat[oi]|domestic[oa]|casa|abitazione|residenziale)\b/.test(q) ? 'privato' : '';
  const followup = !provider && !tokens.length && (type || commodity || customer) && /^(e |invece |anche |solo |quelle )/.test(q);
  const filters = {provider:provider||(followup?previous.provider:'')||'', type:type||(followup?previous.type:'')||'', commodity:commodity||(followup?previous.commodity:'')||'', customer:customer||(followup?previous.customer:'')||''};
  const rows = catalog.rows.filter(r => (!filters.provider || r.provider === filters.provider) && (!filters.type || r.type===filters.type)
    && (!filters.commodity || r.commodity===filters.commodity) && (!filters.customer || r.customer===filters.customer)
    && tokens.every(t=>contains(norm(r.name+' '+r.id),t)));
  return {rows,filters,exactName:tokens.length>0,unknown:tokens.length>0 && !rows.length, multipleProviders:new Set(candidates.map(x=>x.provider)).size>1};
}
export function localReply(q, onHome, page = typeof location==='undefined'?'':location.pathname) {
  const n = norm(q);
  if (/\b(iban|codice fiscale|password|numero di telefono|codice otp)\b/.test(n)) return {text:'Non inserire dati personali o codici. Usa solo i moduli dedicati, se necessario.'};
  if (/^(ciao|salve|buongiorno|buonasera|chi sei|come ti chiami|aiuto)$/.test(n)) return {text:'Come posso aiutarti? Possiamo confrontare la bolletta o cercare un’offerta.'};
  if (/\b(annulla|cancella|invia|accetta|attiva|sottoscrivi|compra)\b/.test(n)) return {text:'Posso guidarti. Conferme, consensi e attivazioni spettano sempre a te.'};
  if (/\bnon (?:voglio|desidero|intendo)\b.*\b(consulent[ei]|consulenza|assistenza|contattare|contattarmi)\b/.test(n))return {text:'Va bene, puoi consultare le offerte senza richiedere assistenza.',actions:['pdf','media']};
  if (/\bnon (?:voglio|desidero|intendo)\b.*\b(caricare|allegare|fotografare|bolletta|pdf)\b/.test(n)&&! /\b(consulent[ei]|consulenza|stima|media|classifica|ranking)\b/.test(n))return {text:'Va bene. Puoi confrontare le offerte sui consumi medi ARERA, senza caricare documenti.',actions:['media','contatti']};
  if (/quanto costa (?:il )?servizio|servizio (?:e )?gratuito|si paga|devo pagare/.test(n)) return {text:'La consultazione e il confronto sono gratuiti. Puoi caricare la bolletta o chiedere assistenza.',actions:['pdf','contatti']};
  if(explicitNavigation(n)&&/\b(calcolatore|pagina iniziale|home page|homepage|home)\b/.test(n)&&! /\b(pdf|bolletta|fotovoltaic|offert[ae]|tariff[ae]|consulent[ei])\b/.test(n))return {text:actions.start[1],action:'start',direct:true};
  const consultation=/\b(consulente|consulenza|assistenza|contattare|ricontatto|ricontattare|contattarmi)\b/.test(n);
  const serviceKey=Object.keys(services).sort((a,b)=>a==='speed'?-1:b==='speed'?1:0).find(k=>services[k].match.test(n))||'';
  const currentService=serviceFromPage(page);
  const service=services[serviceKey||currentService];
  const consultDirect=consultation&&/\b(voglio|vorrei|desidero|chiedi|chiedere|richiedi|richiedere|apri|parlare|parla|contattare|contattarmi|ricontattare|ricontatto)\b/.test(n);
  if(consultation&&service){
    const k=serviceKey||currentService;
    if(k==='pv'||k==='internet'||k==='speed'){
      const target=k==='speed'?'internet':k;
      return {text:service.consult,service:target,consult:true,direct:consultDirect,links:[{url:serviceUrl(services[target]),label:services[target].label}]};
    }
    return {text:service.consult,actions:['contatti'],...(consultDirect?{action:'contatti',direct:true}:{})};
  }
  if(serviceKey){
    const direct=true;
    const extras=['pv','internet'].includes(serviceKey)?[]:serviceKey==='speed'?[]:['pdf','contatti'];
    const url=serviceKey==='pv'&&/\b(agricol[aeo]|agricoltura)\b/.test(n)?service.path+'?profilo=azienda&tipo=agricola#'+service.anchor:serviceUrl(service);
    const links=[{url,label:service.label}];
    if(serviceKey==='speed')links.push({url:serviceUrl(services.internet),label:'Confronta i servizi internet'});
    return {text:service.text,service:serviceKey,serviceTarget:url,direct,links,actions:extras};
  }
  if (/\b(classific(?:a|he)|ranking|offerte migliori|migliori offerte|risultati del confronto|offerte calcolate|card)\b/.test(n) ) return compareReply(true);
  if (/\b(?:stima|classifica|confronto) personalizzat[aoei]\b/.test(n)&&!explicitNavigation(n)) return {text:'Per personalizzare il confronto, carica il PDF della bolletta, scatta una foto oppure inserisci manualmente i tuoi consumi. Controlla i dati e avvia il confronto: così vedrai quali offerte si adattano alla tua situazione.',actions:['pdf','foto','manuale']};
  if (personalized(n)&&!consultation) return compareReply(explicitNavigation(n)&&/\b(miglior[ei]|convenient[ei]|vantaggios[ei])\b/.test(n));
  if (consultation) return {text:'Puoi decidere se inviare la richiesta dal modulo. '+CONSULT_ASSURANCE,action:'contatti',direct:consultDirect};
  for(const [pattern,url,label] of namedPages)if(pattern.test(n)){
    if(url===CATALOG&&words(n.replace(pattern,'')).some(w=>!filler.has(w)&&!['apri','aprire','aprimi','portami','portarmi','vai','andare','andiamo','accedi','accedere','consultare','consulta','raggiungi','raggiungere','indirizzami','indirizzarmi','catalogo','aggiornate','pagina','mostrami','mostra'].includes(w)))continue;
    return {text:url===CATALOG?'Ti porto al catalogo. Per conoscere i tuoi risparmi, confronta la bolletta.':'Ti porto alla pagina '+label+'.',navigate:url,direct:true,actions:url===CATALOG?['pdf','contatti']:[]};
  }
  for (const [pattern,url,label,text] of guides) if (pattern.test(n)) return {text:text+' Se vuoi verificare la convenienza sui tuoi consumi, confronta la bolletta.',links:[{url,label}],actions:guideActions(url),navigate:url,direct:true};
  let action = '';
  if (/\b(pdf|documento|caricare|carica|allegare|bolletta da caricare)\b/.test(n)) action='pdf';
  if (/\b(foto|fotografare|fotocamera|scatta)\b/.test(n)) action='foto';
  if (/\b(stima|media|senza (?:la |una )?bolletta|non ho (?:la |una )?bolletta)\b/.test(n)) action='media';
  if (/\b(manuale|manualmente|inserire i dati)\b/.test(n)) action='manuale';
  if (/\b(azienda|aziende|partita iva|agricol[aoe]|allevamento)\b/.test(n) && !/\b(offert[ae]|tariff[ae])\b/.test(n)) action='business';
  if (/\b(completa|controlla i dati)\b/.test(n)) action='completa';
  if (/\b(avvia|scopri le offerte)\b/.test(n) && !/\b(fisso|variabile|gas|luce)\b/.test(n)) action='avvia';
  if (/\b(confronta|conviene|confronto)\b/.test(n) && !/\b(offert[ae]|tariff[ae]|fisso|variabile)\b/.test(n)) return compareReply(false);
  if (action) return {text:(!onHome?'Ti porto al calcolatore. ':'')+actions[action][1], action, direct:true};
  if (/\b(parlare con te|microfono|voce|ascoltarti)\b/.test(n)) return {text:'Puoi scrivermi qui. Attiva o silenzia la voce con il comando del pannello.'};
  return null;
}
const make = (tag, text, cls) => { const el=document.createElement(tag); if(text)el.textContent=text; if(cls)el.className=cls; return el; };
const button = (label, handler) => {const b=make('button',label);b.type='button';b.addEventListener('click',handler);return b;};
const storage = {
  get(k) {try{return sessionStorage.getItem(k);}catch{return null;}},
  set(k,v) {try{sessionStorage.setItem(k,v);return true;}catch{return false;}},
  remove(k) {try{sessionStorage.removeItem(k);}catch{}}
};
function context() {try{const v=JSON.parse(storage.get(SESSION)||'null');return v && Date.now()-v.at<TTL && Date.now()>=v.at ? v.filters||{} : {};}catch{return {};}}
function remember(filters,catalog) {
  storage.set(SESSION,JSON.stringify({at:Date.now(),filters:{provider:catalog.aliases.has(filters.provider)?filters.provider:'',commodity:commodities.includes(filters.commodity)?filters.commodity:'',type:safeTypes.includes(filters.type)?filters.type:'',customer:['privato','business'].includes(filters.customer)?filters.customer:''}}));
}
function fetchJSON(path) {
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),8000);
  return fetch(path,{cache:'no-store',credentials:'same-origin',signal:controller.signal}).then(r=>{if(!r.ok)throw Error('catalog');return r.json();}).then(d=>{if(!Array.isArray(d?.offerte))throw Error('catalog');return d;}).finally(()=>clearTimeout(timer));
}
let lastCatalog, lastLoad=0, loading;
async function loadCatalog() {
  if(lastCatalog && Date.now()-lastLoad<60000)return lastCatalog;
  if(loading)return loading;
  loading=Promise.allSettled(['/data/offerte-arera-menu.json','/data/offerte-partner.json','/data/offerte-proposte.json'].map(fetchJSON)).then(results=>{
    const [a,p,c]=results.map(r=>r.status==='fulfilled'?r.value:null);
    if(!a&&!p)throw Error('catalog');
    const data=prepareCatalog(a,p,c);
    lastCatalog={...data,partial:!a||!p};lastLoad=Date.now();return lastCatalog;
  }).finally(()=>{loading=null;});
  return loading;
}
function catalogURL(row, filters, exactName) {
  const p=new URLSearchParams({fornitore:row.provider,oli:'1',commodity:filters.commodity||'',type:filters.type||'',customer:filters.customer||''});
  if(exactName)p.set('offer',row.name);
  return CATALOG+'?'+p.toString();
}
// Structured local results are the seam for a future approved IA layer. Only local allowlisted actions execute.
export async function answer(question,onHome) {
  const local=localReply(question,onHome);
  if(local)return local;
  try {
    const catalog=await loadCatalog();
    const previous=context();
    if(!catalog.aliases.has(previous.provider))previous.provider='';
    if(!safeTypes.includes(previous.type))previous.type='';
    if(!commodities.includes(previous.commodity))previous.commodity='';
    if(!['privato','business'].includes(previous.customer))previous.customer='';
    let query=question;
    if(typeof location!=='undefined'&&/^\/fornitori\/[^/]+\.html$/.test(location.pathname)){
      const slug=location.pathname.split('/').pop().replace('.html','');
      const provider=slug==='plenitude'?'eni':slug;
      if(catalog.aliases.has(provider)&&/\b(questo fornitore|queste offerte|qui)\b/.test(norm(query)))query=norm(query).replace(/\b(questo fornitore|queste offerte|qui)\b/g,provider);
    }
    const result=searchCatalog(query,catalog,previous);
    const n=norm(query);
    if(result.multipleProviders)return {text:'Ho riconosciuto più fornitori. Indicami un fornitore alla volta.'};
    if(!result.rows.length || (!result.filters.provider&&!result.filters.type&&!result.filters.commodity&&!result.exactName&&!/\b(offert[ae]|tariff[ae])\b/.test(n))){
      if(!/\b(offert[ae]|tariff[ae]|prezzo|luce|gas|fisso|variabile|cerco|cerca|fornitore)\b/.test(n)&&!result.filters.provider)
        return {text:'Non ho una risposta verificata a questa domanda. Posso aiutarti con le offerte, la bolletta o le guide.',links:[{url:'/come-funziona.html',label:'Come funziona'}],actions:['pdf','contatti']};
      return {text:(catalog.partial?'Una parte del catalogo non è raggiungibile. ':'')+'Non trovo una corrispondenza esatta. Possiamo comunque confrontare la tua bolletta o chiedere assistenza.',links:[{url:CATALOG,label:'Apri il catalogo'}],actions:['pdf','contatti']};
    }
    const groups=new Map();
    for(const row of result.rows) if(!groups.has(row.provider)||result.exactName)groups.set(result.exactName?row.provider+'|'+row.name:row.provider,row);
    const links=[...groups.values()].slice(0,4).map(row=>({url:catalogURL(row,result.filters,result.exactName),label:result.exactName?row.label+' · '+row.name:row.label+' · Vedi offerte'}));
    const examples=[...new Set(result.rows.slice(0,3).map(r=>r.label+' – '+r.name))];
    if(groups.size>4)links.push({url:CATALOG,label:'Apri tutto il catalogo'});
    const count='Ho trovato '+result.rows.length+' '+(result.rows.length===1?'offerta':'offerte')+' con validità verificabile.';
    const next='Per capire quanto puoi risparmiare davvero, confrontiamo i tuoi consumi: carica la bolletta o chiedi assistenza.';
    const direct=true;
    let navigate='';
    if(direct&&result.filters.provider&&(!result.exactName||groups.size===1))navigate=links[0]?.url||'';
    else if(direct&&!result.exactName)navigate=CATALOG+'?'+new URLSearchParams({oli:'1',commodity:result.filters.commodity||'',type:result.filters.type||'',customer:result.filters.customer||''}).toString();
    return {text:(catalog.partial?'Ricerca parziale. ':'')+count+' '+next+' Esempi: '+examples.join('; ')+'.',spoken:(catalog.partial?'Ricerca parziale. ':'')+count+' '+next,links,actions:['pdf','media','contatti'],filters:result.filters,...(navigate?{navigate,direct:true}:{})};
  } catch {
    return {text:'Il catalogo non è raggiungibile ora. Riprova oppure chiedi assistenza.',links:[{url:CATALOG,label:'Apri il catalogo'}],actions:['pdf','contatti']};
  }
}
export function speechChunks(text,limit=100) {
  const parts=String(text||'').trim().split(/([.!?;]+)\s+/);
  const chunks=[];
  for(let i=0;i<parts.length;i+=2){
    let phrase=(parts[i]+(parts[i+1]||'')).trim();
    while(phrase.length>limit){
      let cut=phrase.lastIndexOf(' ',limit);
      if(cut<1)cut=limit;
      chunks.push(phrase.slice(0,cut).trim());phrase=phrase.slice(cut).trim();
    }
    if(phrase)chunks.push(phrase);
  }
  return chunks;
}
// Start with a short phrase; prepare the next while the first plays.
export function marinChunks(text){
  const parts=speechChunks(text,140),out=[];
  for(const part of parts){
    const i=out.length-1,limit=i===0?140:260;
    if(i>=0&&(i!==0||(out[i].length<75&&out[i]!=='Ecco la classifica basata sui consumi medi ARERA.'))&&out[i].length+1+part.length<=limit)out[i]+=' '+part;
    else out.push(part);
  }
  return out;
}
const CATALOG_INTRO='Puoi consultare le offerte qui. Per verificare quanto risparmi, confronta la tua bolletta.';
const marinEligible=text=>typeof text==='string'&&text.length>0&&text.length<=420&&!/\d{5,}|[@<>]|https?:|www\./i.test(text);
const conversationSafe=t=>typeof t==='string'&&t.length>0&&t.length<=500&&!/@|https?:|www\.|\d{5,}|\b(?:iban|password|codice fiscale|otp|pod|pdr)\b/i.test(t);
const rankWords=/\b(classific(?:a|he)|ranking|offerte migliori|migliori offerte|primo posto|prima offerta|offerta prima)\b/;
const explainWords=/^(?:e\s+)?(?:come|perche|cosa|cos e|che|qual e|quale|quanto|quali|mi spieghi|spiegami|mi dici|non capisco|non ho|non voglio|e se|ma|quindi|in che|a cosa|da dove|devo|posso)\b/;
const actionCommand=/^(?:(?:oli|ciao|ok|va bene|per favore) )*(?:mostra(?:mi)?|fammi vedere|portami|apri(?:mi)?|vai|visualizza|consulta|carica|allega|fotografa|scatta|inserisci|avvia|controlla|completa|fai|confronta|vorrei vedere|voglio vedere|voglio caricare|vorrei caricare|vorrei inserire|voglio inserire|puoi mostrarmi|puoi farmi vedere|puoi aprire|mi mostri|mi fai vedere|mi porti|mi apri)\b/;
const personalizedHelp={text:'Premi Carica il PDF oppure Scatta una foto. Se preferisci, inserisci i dati a mano. Controlla i dati e premi Scopri le offerte. Se hai dubbi, ti accompagno a un consulente gratuito.',guide:'personalize',actions:['pdf','foto','manuale','contatti']};
const manualHelp={text:'Nessun problema. Premi Inserisci i dati a mano e compila quelli che conosci. Se non conosci i consumi, possiamo partire dal confronto medio oppure chiedere aiuto gratuito a un consulente.',guide:'personalize',actions:['manuale','media','contatti']};
const rankingHelp=mode=>({text:'La classifica ordina le offerte per costo annuo stimato, non per partnership. '+(mode==='ranking-personal'?'La stima si basa sui dati che hai inserito.':'Con il profilo medio non possiamo sapere quanto risparmieresti davvero.')+' Apri Dettagli e condizioni per controllare prezzo, quote e condizioni.',actions:mode==='ranking-personal'?[]:['pdf','foto','manuale']});
export async function contextualReply(q,home,{history=[],page='other',firstOffer='',firstCost='',ask,lookup=answer}={}){
  const n=norm(q),local=localReply(q,home),explanation=explainWords.test(n),command=actionCommand.test(n),rank=['ranking-average','ranking-personal'].includes(page);
  const previousRanking=rank||history.some(t=>rankWords.test(norm(t.text))||/personalizz|consumi medi/.test(norm(t.text)));
  const lastAssistant=[...history].reverse().find(t=>t.role==='assistant')?.text||'';
  if(!conversationSafe(q))return {text:'Non inserire dati personali o codici in chat. Per questi dati usa i moduli dedicati.'};
  const contactGuide={text:'Ti apro il modulo di assistenza gratuita. Compila i campi e invia la richiesta solo se lo desideri: ti risponderemo via email, senza impegno.',guide:'contatti',actions:['contatti']};
  if(/^(?:si|si grazie|certo|va bene|ok|volentieri|apri|procedi|fammi parlare)(?: per favore)?$/.test(n)&&/\b(?:vuoi|preferisci|ti va)\b[^.!?]*(?:modulo|consulent|contatto|assistenza)/i.test(lastAssistant))return contactGuide;
  if(/\b(?:chi mi (?:puo |puoi )?aiutare|chi puo aiutarmi|chi mi aiuta|ho bisogno di aiuto|mi serve aiuto|non riesco a scegliere)\b/.test(n)&&!/\bnon voglio\b/.test(n))return {text:'Posso guidarti nel confronto, oppure puoi chiedere assistenza gratuita a un consulente OffertaLogica via email. Vuoi che ti apra il modulo di assistenza?',actions:['contatti']};

  if(/\b(?:non so (?:che cosa|che fare|cosa|come|dove)|non saprei|da dove (?:inizio|comincio)|guidami|aiutami a (?:iniziare|cominciare|procedere)|quale pulsante|cosa devo (?:fare|cliccare)|come devo fare|dove devo cliccare|cosa clicco|non capisco cosa fare)\b/.test(n)){
    if(page==='ranking-personal')return {text:'Sei nella classifica. Parti dalla prima offerta, apri Dettagli e condizioni per verificarla. Se vuoi una mano a scegliere, ti accompagno al contatto gratuito con un consulente.',guide:'ranking',actions:['contatti']};
    return {...personalizedHelp,text:'Premi Carica il PDF oppure Scatta una foto. Non hai la bolletta? Inserisci i dati a mano o scegli la stima media. Se preferisci, ti aiuto a contattare un consulente gratuito.',actions:['pdf','foto','manuale','media','contatti']};
  }
  if(!command&&/\b(?:come|dove|quale|quali|posso)\b/.test(n)&&/\b(?:caric\w*|alleg\w*|fotograf\w*|scatt\w*|inser\w*)\b/.test(n)){
    if(/\b(?:foto|fotografia|fotocamera)\b/.test(n))return {text:'Ti porto al caricamento. Premi Scatta una foto oppure Scegli foto. Inquadra la pagina con i consumi e le condizioni economiche. Poi controlla i dati letti.',guide:'foto',actions:['foto','pdf','contatti']};
    if(/\b(?:bolletta|documento)\b/.test(n)&&!/\bpdf\b/.test(n))return {...personalizedHelp,text:'Hai la bolletta? Premi Carica il PDF se hai il documento, oppure Scatta una foto se è su carta. Poi controlliamo insieme i dati letti.',guide:'personalize'};
    if(/\bpdf\b/.test(n))return {text:'Ti porto al caricamento. Premi il pulsante del PDF e seleziona la bolletta completa. Dopo la lettura controlla i dati e premi Scopri le offerte.',guide:'pdf',actions:['pdf','foto','contatti']};
    if(/\b(?:manual\w*|dati|consumi)\b/.test(n))return {text:'Ti porto all’inserimento manuale. Compila i dati richiesti della fornitura, poi premi Scopri le offerte. Se hai dubbi puoi chiedere assistenza gratuita.',guide:'manuale',actions:['manuale','contatti']};
  }
  if(/\b(?:come|dove|vorrei|voglio|posso|mi serve)\b/.test(n)&&/\b(?:contatt\w*|consulent\w*|assistenza|ricontatt\w*|parlare con qualcuno|parlare con una persona)\b/.test(n)&&!/\bnon (?:voglio|desidero|intendo)\b/.test(n))return {text:'Ti accompagno al modulo di assistenza gratuita. Compila i campi richiesti e invia la richiesta solo se lo desideri. Riceverai una risposta via email, senza impegno.',guide:'contatti',actions:['contatti']};
  if(/\b(annulla|cancella|invia|accetta|attiva|sottoscrivi|compra)\b/.test(n)&&!explanation)return local||{text:'Le conferme spettano sempre a te.'};
  // A question about a displayed result must not rerun the calculator or navigate.
  if(page==='ranking-loading'&&/\b(?:prim[ao]|in cima)\b/.test(n))return {text:'Il confronto non è ancora pronto. Appena compaiono le offerte potremo vedere quale è in cima.'};
  if(rank&&/\b(?:perche|come mai)\b/.test(n)&&/\b(?:prim[ao]|lassu|in cima|ordine|classifica|convenient[ei])\b/.test(n))return rankingHelp(page);
  if(rank&&/\b(?:cost[ao]|spesa|prezzo|pago)\b/.test(n)&&/\b(?:prim[ao]|in cima)\b/.test(n)){
    if(page==='ranking-average'&&firstOffer&&firstCost)return {text:'Per '+firstOffer+' la spesa mostrata è '+firstCost+'. È una stima annua su consumi medi, non un preventivo sulla tua bolletta.'};
    return {text:'Guarda la voce costo stimato nella prima card. La cifra è una stima annua, non un prezzo garantito. Per i valori esatti fai riferimento al confronto che vedi.'};
  }
  if(rank&&firstOffer&&/\b(?:qual e|quale|chi e|dimmi)\b/.test(n)&&/\b(?:prim[ao]|in cima|piu conveniente)\b/.test(n))return {text:'La prima offerta visibile è '+firstOffer+'. È in cima al confronto attualmente mostrato, in base al costo annuo stimato. Verifica anche le condizioni prima di scegliere.'};
  if(/\b(?:non ho (?:la |una )?bolletta|non ho (?:il )?pdf|senza (?:la |una )?bolletta|non voglio caricare)\b/.test(n)&&!command)return manualHelp;
  if(!command&&/\bpersonalizz\w*\b/.test(n)&&/\b(?:come|faccio|posso|stima|confronto|classifica|voglio)\b/.test(n))return personalizedHelp;
  if(!command&&previousRanking&&/^(?:e )?(?:come faccio|come posso farlo|come si fa|come la personalizzo)$/.test(n)&&!/(?:inserire|inserisci|scattare|caricare|premi)/i.test(lastAssistant))return personalizedHelp;
  if(command&&rankWords.test(n)&&!/\bpersonalizz\w*\b/.test(n))return compareReply(true);
  if(command&&/\bpersonalizz\w*\b/.test(n))return personalizedHelp;
  if(command&&/\b(?:caric\w*|alleg\w*)\b/.test(n)&&/\bbolletta\b/.test(n)&&!/\b(?:pdf|foto|fotografia)\b/.test(n))return {...personalizedHelp,text:'Premi Carica il PDF oppure Scatta una foto, a seconda di come hai la bolletta.'};
  if(command&&local?.direct)return local;
  if(!explanation&&!command&&local?.direct){
    // Preserve concise explicit selections, but not a question that happens to mention a page.
    if(/^(?:catalogo|offerte aggiornate|classifica|ranking|pdf|foto|manuale|stima media|calcolatore|fotovoltaico|internet casa|speed test)$/.test(n))return local;
  }
  if(!local&&!rank&&(!explanation||/^(?:quali|quale) (?:sono |ha |offre )?.*\b(offert[ae]|tariff[ae])\b/.test(n))&&/\b(offert[ae]|tariff[ae]|cerco|cerca|fornitore)\b/.test(n))return lookup(q,home);
  const fallback=rank&&/\b(classifica|ranking|ordine|offerte|costo|risparmio)\b/.test(n)?rankingHelp(page):local?{...local,direct:false}:null;
  let response;
  try{response=await ask(q,history,page);}catch{}
  if(conversationSafe(response))return {text:response,actions:fallback?.actions||[],links:fallback?.links||[]};
  // Do not silently transform an unanswered explanatory question into navigation.
  return fallback||{text:'Non riesco a chiarire questa domanda in questo momento. Riprova oppure dimmi quale passaggio ti crea difficoltà.'};
}
function boot() {
  if (!ENABLED || window.OLI2) return;
  // Marin is the sole outgoing voice. Discard the old session override.
  storage.remove('ol_oli_local_voice_v1');
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  let voiceContext=null,voiceRequest=null,voiceGain=null,voicePrimed=false,mediaVoice=null,mediaURL='',voiceDeadline=null;
  const voiceSources=new Set();
  let voiceRetryUntil=0;
  let pendingArrival=false,retryVoice=null,retryAudio=null,arrivalSpeech='',queuedRankingSpeech='',pendingGuide=null,contactNarration=false;
  function ensureVoiceContext(){
    if(!AudioContextClass)return null;
    try{
      if(!voiceContext||voiceContext.state==='closed'){voiceContext=new AudioContextClass();voicePrimed=false;}
      return voiceContext;
    }catch{return null;}
  }
  function pcmWav(parts){
    const size=parts.reduce((n,p)=>n+p.byteLength,0),header=new ArrayBuffer(44),v=new DataView(header);
    const tag=(offset,t)=>{for(let i=0;i<t.length;i++)v.setUint8(offset+i,t.charCodeAt(i));};
    tag(0,'RIFF');v.setUint32(4,size+36,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint32(28,48000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,size,true);
    return new Blob([header,...parts],{type:'audio/wav'});
  }
  function ensureMediaVoice(){
    if(!mediaVoice){mediaVoice=document.createElement('audio');mediaVoice.preload='auto';mediaVoice.playsInline=true;mediaVoice.setAttribute('playsinline','');mediaVoice.hidden=true;document.body.append(mediaVoice);}
    return mediaVoice;
  }
  function primeMediaVoice(){
    if(mediaVoice)return;
    try{const audio=ensureMediaVoice();mediaURL=URL.createObjectURL(pcmWav([new Uint8Array(4800)]));audio.src=mediaURL;audio.play().catch(()=>{});}catch{}
  }
  function resumeVoiceContext(prime=false){
    if(prime)primeMediaVoice();
    const ctx=ensureVoiceContext();
    if(!ctx)return Promise.resolve(false);
    try{
      // On iOS both resume and the first buffer start must occur inside the trusted gesture.
      const ready=ctx.state==='running'?Promise.resolve():ctx.resume();
      if(prime&&!voicePrimed){
        const silent=ctx.createBufferSource();
        silent.buffer=ctx.createBuffer(1,1,ctx.sampleRate);
        silent.connect(ctx.destination);
        silent.onended=()=>{try{silent.disconnect();}catch{}};
        silent.start(0);voicePrimed=true;
      }
      return Promise.resolve(ready).then(()=>ctx.state==='running',()=>false);
    }catch{return Promise.resolve(ctx.state==='running');}
  }
  if(AudioContextClass){
    const unlock=e=>{
      if(e.isTrusted===false||!speechEnabled||legacy||document.hidden||!voiceLaunchers.some(el=>el.contains(e.target))&&!container.contains(e.target)&&!dock.contains(e.target)&&!invitation?.contains(e.target)&&e.target!==voiceRetry)return;
      const epoch=speechEpoch;
      resumeVoiceContext(true).then(ready=>{
        if(!ready||epoch!==speechEpoch||!retryVoice||blocked||!isEngaged()||busy||currentUtterance||!voiceLaunchers.some(el=>el.contains(e.target)))return;
        replayVoice();
      });
    };
    for(const event of ['click','keydown'])document.addEventListener(event,unlock,true);
  }
  const homePanel=document.getElementById('guided-assistant-panel');
  const onHome=!!homePanel;
  const onLanding=()=>onHome&&document.documentElement.classList.contains('social-entry-requested');
  const landingEntry=onLanding();
  const style=document.createElement('link');style.rel='stylesheet';style.href='/assets/oli.css?v=0.10.174';document.head.append(style);
  let panel=homePanel, launcher, close, opened=false;
  if(!onHome){
    launcher=button('Chiedi a Oli',e=>setGeneric(!opened,e.isTrusted!==false));launcher.className='oli-launcher';launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-controls','oli-panel');
    const icon=make('img');icon.src='/assets/oli-mascotte.webp';icon.alt='';icon.width=38;icon.height=38;launcher.prepend(icon);
    panel=make('section',null,'oli-panel');panel.id='oli-panel';panel.hidden=true;panel.setAttribute('aria-label','Oli, assistente OffertaLogica');
    const header=make('div',null,'oli-header');const avatar=icon.cloneNode();avatar.width=48;avatar.height=48;
    const identity=make('div');identity.append(make('strong','Oli · OffertaLogica'),make('p','Assistenza e confronto'));
    close=button('Chiudi',()=>setGeneric(false,true));close.setAttribute('aria-label','Chiudi Oli');header.append(avatar,identity,close);panel.append(header);
    document.body.append(launcher,panel);
  }
  const voiceLaunchers=onHome?['guided-assistant-toggle','guided-assistant-mobile-toggle'].map(id=>document.getElementById(id)).filter(Boolean):[launcher];
  const launcherLabels=voiceLaunchers.map(el=>el.getAttribute('aria-label')|| (onHome?'Apri Oli':'Chiedi a Oli'));
  const container=make('section',null,'oli-conversation');container.setAttribute('aria-label','Conversazione con Oli');
  const form=make('form',null,'oli-form');
  const label=make('label','Chiedimi qualcosa');label.htmlFor='oli-question';
  const input=make('input');input.id='oli-question';input.type='text';input.maxLength=180;input.autocomplete='off';input.placeholder='Es. offerte Enel luce a prezzo fisso';input.setAttribute('aria-describedby','oli-privacy');
  const inputline=make('div',null,'oli-inputline');const send=make('button','Invia');send.type='submit';inputline.append(input,send);form.append(label,inputline);
  const privacy=make('p','Non scrivere dati personali, codici o dettagli della bolletta.','oli-note');privacy.id='oli-privacy';
  privacy.textContent+=' Voce Marin, generata da IA: il testo delle risposte può essere inviato a OpenAI per la sintesi vocale. Le domande e il contesto recente possono essere inviati a OpenAI per generare la risposta. Non viene inviato l’audio del microfono.';
  const result=make('div',null,'oli-result');result.setAttribute('role','status');result.setAttribute('aria-live','polite');result.setAttribute('aria-atomic','true');
  const links=make('div',null,'oli-links');
  const controls=make('div',null,'oli-controls');
  const notice=make('p',null,'oli-note');notice.setAttribute('role','status');
  const recognitionClass=window.SpeechRecognition||window.webkitSpeechRecognition;
  const policy=document.permissionsPolicy||document.featurePolicy;
  let micAllowed=true;try{if(policy?.allowsFeature)micAllowed=policy.allowsFeature('microphone');}catch{}
  let speechEnabled=storage.get(MUTE_SESSION)!=='1', recognition=null, listening=false, volume=0.8, requestId=0, legacy=false, wasVisible=false;
  const micSupported=!!recognitionClass&&micAllowed;
  let micUntil=Number(storage.get(MIC_SESSION)||0), micEnabled=micSupported&&micUntil>Date.now();
  let positionEpoch=0, averagePositionEpoch=0;
  let micTimer=null, micWatchTimer=null, speechTimer=null, busy=false, blocked=false, navigating=false, awaitingAverage=false, micFailures=0;
  let invitation=null, firstGreetingSeen=!!storage.get(GREETING_SESSION), settingsOpen=false, greetingTimer=null;
  let desiredOpen=Number(storage.get(OPEN_SESSION)||0)>Date.now()-TTL, suspended=false, speechEpoch=0, currentUtterance=null;
  if(landingEntry){desiredOpen=false;storage.remove(OPEN_SESSION);storage.remove(MIC_SESSION);}
  let dockMode=desiredOpen, heardSpeech=false, dockTextOpen=false;
  if(!desiredOpen){micEnabled=false;micUntil=0;}
  if(!micEnabled)storage.remove(MIC_SESSION);
  const speakButton=button(speechEnabled?'Silenzia voce':'Attiva voce',()=>{
    speechEnabled=!speechEnabled;storage.set(MUTE_SESSION,speechEnabled?'0':'1');
    speakButton.textContent=speechEnabled?'Silenzia voce':'Attiva voce';speakButton.setAttribute('aria-pressed',String(speechEnabled));
    if(speechEnabled){rememberOpen(true);resumeVoiceContext(true);closeOptionalPrompts();if(micEnabled)minimizeVoice();else setCompact(true);speak(lastSpoken||welcome());}else{pendingArrival=false;stopVoice();syncMicUI();scheduleMic();}
  });speakButton.setAttribute('aria-pressed',String(speechEnabled));
  const stopButton=button('Stop voce',()=>{pendingArrival=false;stopVoice();scheduleMic();});
  const volumeLabel=make('label','Volume');volumeLabel.className='oli-volume';
  const slider=make('input');slider.type='range';slider.min='0';slider.max='1';slider.step='0.1';slider.value=String(volume);slider.setAttribute('aria-label','Volume voce');slider.addEventListener('input',()=>{volume=Number(slider.value);stopVoice();scheduleMic();});
  volumeLabel.append(slider);
  if(AudioContextClass){controls.append(speakButton);}
  else notice.textContent='La voce in uscita non è disponibile in questo browser.';
  const mic=button('Attiva microfono',()=>toggleMic());mic.className='oli-mic';
  if(micSupported){
    mic.setAttribute('aria-pressed','false');controls.prepend(mic);
    privacy.textContent+=' Non dettare dati personali. Il browser può usare un servizio di trascrizione. Per interrompere l’ascolto, disattiva il microfono o chiudi Oli dalla barra.';
  } else {
    const msg=make('p',!micAllowed?'Microfono non abilitato sul sito: puoi scrivere.':'Microfono non disponibile in questo browser: puoi scrivere.','oli-note');
    form.append(msg);
  }
  const micState=make('p',null,'oli-mic-state');micState.setAttribute('role','status');
  const extras=make('details',null,'oli-options');extras.append(make('summary','Altre opzioni'));
  if(AudioContextClass)extras.append(stopButton,volumeLabel);
  const clear=button('Nuova conversazione',()=>{
    pendingArrival=false;pendingGuide=null;contactNarration=false;requestId++;busy=false;awaitingAverage=false;storage.remove(SESSION);storage.remove('ol_oli_chat_v1');input.value='';send.disabled=false;stopVoice();disableMic();show({text:welcome()},false);input.focus();
  });
  const listenAgain=button('Ascolta',()=>replayVoice());listenAgain.hidden=true;controls.append(listenAgain);
  const voiceRetry=button('Ascolta Oli',()=>replayVoice());
  voiceRetry.hidden=true;voiceRetry.setAttribute('aria-label','Riproduci la risposta di Oli');
  voiceRetry.style.cssText='position:fixed;right:88px;bottom:max(74px,calc(env(safe-area-inset-bottom) + 54px));z-index:1099;border:1px solid #176b42;background:#fff;color:#135b36;border-radius:999px;padding:9px 14px;font:600 13px system-ui;box-shadow:0 2px 8px #0002;';
  document.body.append(voiceRetry);
  function voiceUnavailable(text,message,audio=null){retryVoice=text;retryAudio=audio;notice.textContent=message;listenAgain.hidden=false;voiceRetry.hidden=!micEnabled||isOpen();voiceRetry.textContent=Date.now()<voiceRetryUntil?'Voce occupata · riprova più tardi':'Ascolta Oli';syncMicUI();}
  function replayVoice(){
    const cached=retryAudio,text=retryVoice||lastSpoken;
    if(!cached){resumeVoiceContext(true);speak(text);return;}
    stopVoice();stopMic();const epoch=speechEpoch,audio=ensureMediaVoice();mediaURL=URL.createObjectURL(cached);audio.src=mediaURL;audio.volume=volume;
    currentUtterance={cloud:true};syncMicUI();
    const done=(failed=false)=>{if(epoch!==speechEpoch)return;stopVoice();if(failed)voiceUnavailable(text,'Voce non disponibile in questo momento.',cached);syncMicUI();scheduleMic();};
    audio.onended=()=>done();audio.onerror=()=>done(true);audio.play().catch(()=>done(true));
    voiceDeadline=setTimeout(()=>done(true),30000);
  }
  const footer=make('div',null,'oli-footer');footer.append(extras);extras.append(clear);
  const mode=button('Usa la guida precedente',()=>{
    legacy=!legacy;container.classList.toggle('oli-legacy',legacy);schedule();mode.textContent=legacy?'Torna alla conversazione':'Usa la guida precedente';
    if(legacy){dockMode=false;rememberOpen(false);requestId++;busy=false;send.disabled=false;input.value='';stopVoice();disableMic();document.querySelector('.oli-popup-guide')?.remove();}else{rememberOpen(true);}syncDock();
  });

  const scrim=make('div',null,'oli-scrim');scrim.id='oli-scrim';scrim.hidden=true;scrim.setAttribute('aria-hidden','true');
  const dock=make('aside',null,'oli-dock');dock.id='oli-dock';dock.hidden=true;dock.setAttribute('aria-label','Oli, controlli rapidi');
  const dockIcon=make('img');dockIcon.src='/assets/oli-mascotte.webp';dockIcon.alt='';dockIcon.width=28;dockIcon.height=28;
  const meter=make('span',null,'oli-dock-meter');meter.setAttribute('aria-hidden','true');for(let i=0;i<3;i++)meter.append(make('i'));
  const dockStatus=make('span',null,'oli-dock-status');dockStatus.setAttribute('role','status');
  const expand=button('Espandi',()=>{settingsOpen=true;setCompact(false);panel.querySelector('button')?.focus({preventScroll:true});});
  const dockHeader=make('div',null,'oli-dock-header');dockHeader.append(dockIcon,meter,dockStatus,expand);
  const dockMic=button('Microfono',()=>toggleMic()),dockVoice=button('Voce',()=>speakButton.click());
  const dockWrite=button('Scrivi',()=>{dockTextOpen=!dockTextOpen;syncDock();if(dockTextOpen)dockInput.focus({preventScroll:true});else scheduleMic();});
  const dockClose=button('Chiudi',()=>{dockMode=false;dockTextOpen=false;settingsOpen=false;rememberOpen(false);if(isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}pendingArrival=false;pendingGuide=null;requestId++;busy=false;send.disabled=false;stopVoice();disableMic();syncDock();voiceLaunchers.find(visible)?.focus({preventScroll:true});});
  const dockControls=make('div',null,'oli-dock-controls');
  if(micSupported)dockControls.append(dockMic);if(AudioContextClass)dockControls.append(dockVoice);dockControls.append(dockWrite,dockClose);
  const dockForm=make('form',null,'oli-dock-form');dockForm.hidden=true;
  const dockReply=make('div',null,'oli-dock-reply');dockReply.setAttribute('aria-live','polite');
  const dockInput=make('input');dockInput.type='text';dockInput.maxLength=180;dockInput.autocomplete='off';dockInput.placeholder='Chiedi a Oli…';dockInput.setAttribute('aria-label','Scrivi a Oli');dockInput.setAttribute('aria-describedby','oli-dock-privacy');
  const dockLine=make('div',null,'oli-inputline'),dockSend=make('button','Invia');dockSend.type='submit';dockLine.append(dockInput,dockSend);
  const dockPrivacy=make('p','Non scrivere dati personali o codici.','oli-note');dockPrivacy.id='oli-dock-privacy';
  dockForm.append(dockReply,dockLine,dockPrivacy);
  const dockRetry=button('Riascolta',()=>replayVoice());dockRetry.hidden=true;
  dock.append(dockHeader,dockControls,dockRetry,dockForm);document.body.append(scrim,dock);
  scrim.addEventListener('click',()=>{if(!legacy)setCompact(true);else if(onHome){window.chiudiAssistenteGuidato?.();syncDock();}else setGeneric(false,true);});
  dockForm.addEventListener('submit',e=>{e.preventDefault();if(busy||!dockInput.value.trim())return;const q=dockInput.value;dockInput.value='';dockInput.blur();if(speechEnabled)resumeVoiceContext(true);submitQuestion(q);});
  dockInput.addEventListener('focus',stopMic);dockInput.addEventListener('blur',()=>scheduleMic());
  const compactButton=button('Riduci',()=>setCompact(true));
  controls.append(compactButton);
  const content=make('div',null,'oli-content');content.append(controls,micState,result,form,links,privacy,notice,footer);
  container.append(content);if(onHome){container.append(mode);mode.className='oli-legacy-switch'; // fallback always reachable
    const body=panel.querySelector('.guided-assistant-body');body.prepend(container);
  }else panel.append(container);
  function welcome(){return micSupported?'Ciao, sono Oli. Ti aiuto a confrontare le offerte e ti accompagno passo passo. Attiva il microfono e dimmi da dove vuoi iniziare.':'Ciao, sono Oli. Ti aiuto a confrontare le offerte e ti accompagno passo passo. Scrivimi da dove vuoi iniziare.';}
  let lastText='', lastSpoken='';
  function syncDock(){
    const active=!legacy&&desiredOpen&&dockMode&&!blocked&&!document.hidden;
    const full=isOpen()&&!dockMode&&!blocked&&!document.hidden;
    dock.hidden=!active;scrim.hidden=!full;
    document.body.classList.toggle('oli-expanded',full);
    document.body.classList.toggle('oli-dock-active',active);
    panel.classList.toggle('oli-compact',dockMode&&!legacy);
    const state=busy||(!listening&&heardSpeech)?'processing':currentUtterance?'speaking':listening?'listening':micEnabled?'waiting':'idle';
    dock.dataset.state=state;
    const status=state==='processing'?'Sto elaborando…':state==='speaking'?'Oli sta rispondendo…':state==='listening'?(heardSpeech?'Ti sto ascoltando…':'In ascolto…'):state==='waiting'?'Microfono attivo · in attesa':notice.textContent&&/microfono/i.test(notice.textContent)?'Microfono non attivo':(micSupported?'Oli · scrivi o parla':'Oli · scrivi');
    if(dockStatus.textContent!==status)dockStatus.textContent=status;
    dockStatus.title=notice.textContent||status;
    dockMic.textContent=micEnabled?'Mic attivo':'Mic spento';dockMic.setAttribute('aria-label',micEnabled?'Disattiva microfono':'Attiva microfono');dockMic.setAttribute('aria-pressed',String(micEnabled));
    dockVoice.textContent=speechEnabled?'Voce attiva':'Voce spenta';dockVoice.setAttribute('aria-label',speechEnabled?'Silenzia voce':'Attiva voce');dockVoice.setAttribute('aria-pressed',String(speechEnabled));
    dockWrite.textContent=dockTextOpen?'Riduci':'Scrivi';dockWrite.setAttribute('aria-expanded',String(dockTextOpen));dockForm.hidden=!dockTextOpen;
    if(dockReply.textContent!==lastText)dockReply.textContent=lastText;
    dockSend.disabled=busy;dockRetry.hidden=!retryVoice;
    if(active)voiceRetry.hidden=true;
  }
  function setCompact(value){
    dockMode=value;settingsOpen=!value;
    if(value&&isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}
    if(!value&&desiredOpen&&!blocked&&!isOpen()){if(onHome)window.apriAssistenteGuidato?.('',false);else setGeneric(true);}
    syncDock();
  }
  function rememberOpen(value){
    desiredOpen=value;
    if(value)storage.set(OPEN_SESSION,String(Date.now()));else storage.remove(OPEN_SESSION);
    if(value){firstGreetingSeen=true;storage.set(GREETING_SESSION,'1');hideInvitation();}
  }
  function stopVoice(){
    if(speechTimer!==null){clearTimeout(speechTimer);speechTimer=null;}
    speechEpoch++;currentUtterance=null;retryVoice=null;retryAudio=null;queuedRankingSpeech='';voiceRetry.hidden=true;
    if(voiceDeadline!==null){clearTimeout(voiceDeadline);voiceDeadline=null;}
    if(mediaVoice){try{mediaVoice.onended=null;mediaVoice.onerror=null;mediaVoice.pause();}catch{}}
    if(mediaURL){URL.revokeObjectURL(mediaURL);mediaURL='';}
    if(voiceRequest){voiceRequest.abort();voiceRequest=null;}
    for(const source of voiceSources){try{source.onended=null;source.stop();source.disconnect();}catch{}}voiceSources.clear();
    if(voiceGain){try{voiceGain.disconnect();}catch{}voiceGain=null;}
  }
  function speak(text=lastSpoken,greeting=false,acknowledgement=false){
    if(!speechEnabled||!text||(!isEngaged()&&!acknowledgement&&!(greeting&&invitation&&!invitation.hidden))||legacy||document.hidden||blocked){scheduleMic();return;}
    if(Date.now()<voiceRetryUntil){voiceUnavailable(text,'Voce temporaneamente occupata. Puoi continuare a usare Oli per iscritto.');scheduleMic();return;}
    stopVoice();stopMic();
    const epoch=speechEpoch,controller=new AbortController(),chunks=marinEligible(text)?[text]:marinChunks(text).filter(marinEligible);
    if(!chunks.length){notice.textContent='Questa risposta resta disponibile in forma scritta.';scheduleMic();return;}
    voiceRequest=controller;currentUtterance={cloud:true};syncMicUI();
    const active=()=>epoch===speechEpoch&&!controller.signal.aborted;
    const finish=(completed=false)=>{if(active()){const next=completed?queuedRankingSpeech:'';stopVoice();syncMicUI();if(next&&!busy)speak(next);else scheduleMic();}};
    let generatedAudio=null;const fail=message=>{if(!active())return;finish();voiceUnavailable(text,message,generatedAudio);};
    notice.textContent='Marin sta rispondendo…';listenAgain.hidden=true;voiceRetry.hidden=true;
    const waitRunning=async(ms)=>{
      const ctx=ensureVoiceContext();if(!ctx)return null;
      if(ctx.state==='running')return ctx;
      resumeVoiceContext().catch(()=>{});
      const until=Date.now()+ms;
      while(active()&&ctx.state!=='running'&&Date.now()<until)await new Promise(r=>setTimeout(r,50));
      return active()&&ctx.state==='running'?ctx:null;
    };
    // The TTS request starts without waiting for Safari to release the microphone/audio session.
    resumeVoiceContext().catch(()=>{});
    (async()=>{
      for(const chunk of chunks){
        if(!active())return;
        const armDeadline=()=>{clearTimeout(voiceDeadline);voiceDeadline=setTimeout(()=>fail('La voce impiega troppo tempo. Tocca Ascolta Oli per riprovare.'),16000);};armDeadline();
        const response=await fetch('/api/health?oli_voice=1&stream=1',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:chunk}),signal:controller.signal});
        if(!response.ok||response.headers.get('X-Oli-Voice')!=='marin'){if(response.status===429){const retry=Number(response.headers.get('Retry-After'));voiceRetryUntil=Date.now()+1000*(Number.isFinite(retry)&&retry>0?retry:60);}throw Error(response.status===429?'quota':'audio');}
        const parts=[];let pending=new Uint8Array(0),total=0,ctx=null,gain=null,next=0,started=false,triedContext=false;
        const clearSources=()=>{for(const source of voiceSources){try{source.onended=null;source.stop();source.disconnect();}catch{}}voiceSources.clear();if(gain){try{gain.disconnect();}catch{}}voiceGain=null;};
        const queue=bytes=>{
          if(!active()||!ctx||!bytes.length)return;
          if(!gain){gain=ctx.createGain();voiceGain=gain;gain.gain.value=volume;gain.connect(ctx.destination);}
          const buffer=ctx.createBuffer(1,bytes.length/2,24000),out=buffer.getChannelData(0),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
          for(let i=0;i<out.length;i++)out[i]=view.getInt16(i*2,true)/32768;
          const source=ctx.createBufferSource();source.buffer=buffer;source.connect(gain);voiceSources.add(source);source.onended=()=>{voiceSources.delete(source);source.disconnect();};
          if(!next)next=ctx.currentTime+.16;else if(next<ctx.currentTime)next=ctx.currentTime+.12;source.start(next);next+=buffer.duration;started=true;notice.textContent='Voce Marin · generata da IA';
        };
        const consume=async value=>{
          if(!active()||!value?.length)return;armDeadline();total+=value.length;if(total>1920000)throw Error('size');
          parts.push(value.slice());
          if(!ctx&&!started){if(!triedContext){triedContext=true;ctx=await waitRunning(180);}else if(voiceContext?.state==='running')ctx=voiceContext;}
          const joined=new Uint8Array(pending.length+value.length);joined.set(pending);joined.set(value,pending.length);
          let offset=0;if(ctx){for(let size=started?19200:9600;joined.length-offset>=size;size=19200){queue(joined.subarray(offset,offset+size));offset+=size;}}
          pending=joined.slice(offset);
        };
        if(response.body?.getReader){
          const reader=response.body.getReader();
          try{while(active()){const {done,value}=await reader.read();if(done)break;await consume(value);}}finally{await reader.cancel().catch(()=>{});}
        }else await consume(new Uint8Array(await response.arrayBuffer()));
        clearTimeout(voiceDeadline);voiceDeadline=null;
        if(!active())return;if(!total||total%2)throw Error('audio');
        if(!ctx)ctx=await waitRunning(400);
        if(ctx&&pending.length)queue(pending);
        let played=false;
        if(started&&ctx?.state==='running'){
          // Check the audio clock and actual source endings rather than a timer that can fire during interruption.
          const end=Date.now()+Math.ceil(Math.max(0,next-ctx.currentTime)*1000)+2500;
          while(active()&&voiceSources.size&&Date.now()<end){
            if(ctx.state!=='running'){await waitRunning(250);if(ctx.state!=='running')break;}
            await new Promise(r=>setTimeout(r,70));
          }
          played=active()&&voiceSources.size===0&&ctx.currentTime>=next-.08;
        }
        if(!active())return;
        clearSources();
        if(!played){
          // Reuse the exact audio already generated: no old system voice and no extra server request.
          const audio=ensureMediaVoice();if(mediaURL)URL.revokeObjectURL(mediaURL);generatedAudio=pcmWav(parts);mediaURL=URL.createObjectURL(generatedAudio);audio.src=mediaURL;audio.volume=volume;
          await new Promise((resolve,reject)=>{
            let timer;const done=(error)=>{clearTimeout(timer);audio.onended=null;audio.onerror=null;controller.signal.removeEventListener('abort',abort);error?reject(error):resolve();};
            const abort=()=>done(Error('cancelled'));
            controller.signal.addEventListener('abort',abort,{once:true});audio.onended=()=>done();audio.onerror=()=>done(Error('audio'));
            timer=setTimeout(()=>done(Error('audio_timeout')),Math.ceil(total/48000*1000)+4000);
            audio.play().then(()=>{notice.textContent='Voce Marin · generata da IA';},e=>done(e));
          });
        }
      }
      if(active())finish(true);
    })().catch(e=>{if(active())fail(e?.message==='quota'?'Voce temporaneamente occupata. Puoi continuare a usare Oli per iscritto.':'Voce non disponibile. Tocca il piccolo pulsante Ascolta Oli per riprovare.');});
  }
  function syncMicUI(){
    syncDock();
    if(!micSupported)return;
    mic.textContent=micEnabled?'Disattiva microfono':'Attiva microfono';
    mic.setAttribute('aria-pressed',String(micEnabled));
    mic.classList.toggle('oli-mic-listening',listening);
    voiceLaunchers.forEach((el,i)=>{
      el.classList.toggle('oli-voice-active',micEnabled);
      el.classList.toggle('oli-voice-listening',micEnabled&&listening);
      el.setAttribute('aria-label',micEnabled?(listening?'Oli in ascolto. Apri impostazioni.':'Oli, conversazione vocale attiva. Apri impostazioni.'):launcherLabels[i]);
    });
    micState.textContent=!micEnabled?'Attiva una volta per parlare senza digitare.':listening?'In ascolto… parla pure.':currentUtterance?'Oli sta rispondendo…':busy?'Sto elaborando la domanda…':'Microfono attivo · in attesa.';
  }
  function stopMic(){
    if(micTimer!==null){clearTimeout(micTimer);micTimer=null;}
    if(micWatchTimer!==null){clearTimeout(micWatchTimer);micWatchTimer=null;}
    const active=recognition;recognition=null;listening=false;heardSpeech=false;
    if(active)try{active.abort();}catch{}
    syncMicUI();
  }
  function disableMic(message=''){
    micEnabled=false;micUntil=0;settingsOpen=false;storage.remove(MIC_SESSION);stopMic();
    if(message){notice.textContent=message;for(const el of voiceLaunchers)el.setAttribute('title',message);}
    if(!isOpen()&&!dockMode)rememberOpen(false);
    syncDock();
  }
  function refreshMicConsent(){
    micUntil=Date.now()+TTL;storage.set(MIC_SESSION,String(micUntil));
  }
  function isEditing(el){return !!el&&el.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),textarea,select,[contenteditable="true"]');}
  function canListen(){
    return micEnabled&&micSupported&&micUntil>Date.now()&&desiredOpen&&!legacy&&!blocked&&!contactNarration&&!document.hidden&&!busy&&!navigating&&!currentUtterance&&!pendingArrival&&!isEditing(document.activeElement);
  }
  function scheduleMic(delay=250){
    if(micTimer!==null){clearTimeout(micTimer);micTimer=null;}
    if(micEnabled&&micUntil<=Date.now()){disableMic('Il microfono è stato disattivato per inattività.');return;}
    if(!canListen()||recognition)return;
    micTimer=setTimeout(()=>{micTimer=null;if(canListen())startMic();},delay);
  }
  function toggleMic(){
    hideInvitation();
    if(micEnabled){disableMic();return;}
    if(!micSupported||!isEngaged())return;
    micEnabled=true;settingsOpen=false;dockTextOpen=false;micFailures=0;rememberOpen(true);refreshMicConsent();notice.textContent='';
    stopVoice();input.blur();resumeVoiceContext(true);closeOptionalPrompts();minimizeVoice();const greeting='Ciao, sono Oli. Sono qui per guidarti. Dimmi cosa vuoi fare oppure chiedimi da dove iniziare.';show({text:greeting},false);if(speechEnabled)speak(greeting);else startMic();
  }
  function startMic(){
    if(!canListen()||recognition)return;
    let received=false,started=false,finalQuestion='';
    const retry=(delay=700)=>{stopMic();scheduleMic(delay);};
    const clearWatch=()=>{if(micWatchTimer!==null){clearTimeout(micWatchTimer);micWatchTimer=null;}};
    const watch=(r,ms,action)=>{clearWatch();micWatchTimer=setTimeout(()=>{micWatchTimer=null;if(recognition===r)action();},ms);};
    const finish=(r,force=false)=>{
      if(recognition!==r)return;
      const q=finalQuestion,allowed=canListen();
      clearWatch();recognition=null;listening=false;heardSpeech=false;
      if(force)try{r.abort();}catch{}
      syncMicUI();
      if(q&&allowed){refreshMicConsent();submitQuestion(q,true);}
      else if(started)scheduleMic(450);
      else disableMic('Il microfono non è partito. Tocca OLI e riattivalo quando sei pronto.');
    };
    try{
      const r=new recognitionClass();recognition=r;r.lang='it-IT';r.interimResults=false;r.continuous=false;r.maxAlternatives=1;
      r.onstart=()=>{if(recognition===r){started=true;listening=true;micFailures=0;watch(r,45000,()=>retry(600));syncMicUI();}};
      r.onspeechstart=()=>{if(recognition===r){heardSpeech=true;syncMicUI();}};
      r.onresult=e=>{
        if(recognition!==r||received||!canListen())return;
        const entry=e.results?.[e.resultIndex||0];if(entry?.isFinal===false)return;
        const q=String(entry?.[0]?.transcript||'').trim().slice(0,180);
        if(!q)return;
        received=true;micFailures=0;
        if(/^(?:disattiva (?:il )?microfono|ferma (?:il )?microfono|smetti di ascoltare|non ascoltare piu)$/.test(norm(q))){
          disableMic();show({text:'Microfono disattivato. Puoi riattivarlo quando vuoi.'},false);speak(lastSpoken,false,true);return;
        }
        // In single-utterance mode Safari normally releases capture itself.
        // Do not abort a successful recognition while the audio session is closing.
        finalQuestion=q;listening=false;heardSpeech=true;syncMicUI();
        watch(r,650,()=>finish(r,true));
      };
      r.onerror=e=>{
        if(recognition!==r)return;
        const error=e?.error||'unknown';
        if(['not-allowed','service-not-allowed'].includes(error)){disableMic('Microfono non disponibile o permesso negato. Tocca Attiva microfono per riprovare, oppure scrivi.');return;}
        if(finalQuestion){finish(r,true);return;}
        if(error==='no-speech'){stopMic();scheduleMic(900);return;}
        if(error==='aborted'){if(started)retry(700);else disableMic('Accesso al microfono interrotto. Tocca OLI per riattivarlo.');return;}
        micFailures=Math.min(micFailures+1,5);notice.textContent='Sto ripristinando l’ascolto…';retry(Math.min(8000,700*2**micFailures));
      };
      r.onend=()=>finish(r);
      // A native permission dialog can remain open for many seconds. Never loop
      // start()/abort() while waiting: that can create another permission request.
      watch(r,60000,()=>disableMic('Il microfono non ha risposto. Tocca OLI per riattivarlo.'));
      r.start();syncMicUI();
    }catch(error){if(error?.name==='NotAllowedError'||error?.name==='SecurityError')disableMic('Non riesco ad avviare il microfono. Verifica il permesso.');else{micFailures=Math.min(micFailures+1,5);retry(Math.min(8000,700*2**micFailures));}}
  }
  function hideInvitation(){
    if(invitation&&!invitation.hidden){invitation.hidden=true;if(!isOpen())stopVoice();}
  }
  function openInvitation(withMic){
    hideInvitation();if(speechEnabled)resumeVoiceContext(true);rememberOpen(true);restoreVisual();setCompact(false);
    show({text:welcome()},false);
    if(withMic&&micSupported){if(!micEnabled)toggleMic();else scheduleMic(0);}
    else speak(welcome());
  }
  function cancelGreeting(){
    if(greetingTimer!==null){clearTimeout(greetingTimer);greetingTimer=null;}
  }
  function scheduleGreeting(delay=GREETING_DELAY){
    if(firstGreetingSeen||desiredOpen||greetingTimer!==null||document.hidden)return;
    if(landingEntry&&!onLanding())return;
    greetingTimer=setTimeout(()=>{greetingTimer=null;maybeGreet();},onLanding()?LANDING_IDLE_DELAY:delay);
  }
  function resetLandingIdle(){
    if(!onLanding()||firstGreetingSeen||desiredOpen)return;
    cancelGreeting();scheduleGreeting();
  }
  if(landingEntry){
    for(const event of ['pointerdown','keydown','input','change','scroll','wheel','touchmove']){
      document.addEventListener(event,resetLandingIdle,{capture:true,passive:true});
    }
  }
  function maybeGreet(){
    if(firstGreetingSeen||desiredOpen||isOpen()||legacy||document.hidden)return;
    if(landingEntry&&!onLanding())return;
    if(blocked){scheduleGreeting(1500);return;}
    if(onLanding()){
      const anchor=document.querySelector('#social-mobile-entry .social-entry-actions');
      if(!anchor||!visible(anchor)){scheduleGreeting();return;}
      if(isEditing(document.activeElement)){scheduleGreeting();return;}
      firstGreetingSeen=true;storage.set(GREETING_SESSION,'1');
      invitation=make('aside',null,'oli-invitation oli-landing-invitation');
      invitation.setAttribute('aria-label','Ti serve una mano?');
      const heading=make('strong','Ti serve una mano?','oli-landing-invitation-title');
      const dismiss=button('×',hideInvitation);dismiss.setAttribute('aria-label','Chiudi invito di Oli');dismiss.className='oli-invitation-close';
      const line=make('div',null,'oli-landing-invitation-line');
      const mascot=make('img');mascot.src='/assets/oli-mascotte.webp';mascot.alt='';mascot.width=40;mascot.height=40;
      const copy=make('p');copy.append(make('strong','Oli'),document.createTextNode(' ti guida nella ricerca dell’offerta più conveniente.'));
      const choices=make('div',null,'oli-invitation-actions');
      choices.append(button('Aiutami',()=>{if(onLanding()&&!blocked)openInvitation(false);}));
      line.append(mascot,copy,choices);invitation.append(dismiss,heading,line);
      invitation.style.order=getComputedStyle(anchor).order;
      anchor.insertAdjacentElement('afterend',invitation);
      return;
    }
    firstGreetingSeen=true;storage.set(GREETING_SESSION,'1');
    invitation=make('aside',null,'oli-invitation');invitation.setAttribute('aria-label','Saluto di Oli');
    const greeting=make('p',welcome()),dismiss=button('×',()=>hideInvitation());dismiss.setAttribute('aria-label','Chiudi saluto di Oli');dismiss.className='oli-invitation-close';
    const choices=make('div',null,'oli-invitation-actions');
    if(micSupported)choices.append(button('Attiva microfono',()=>openInvitation(true)));
    choices.append(button('Scrivi a Oli',()=>openInvitation(false)));
    invitation.append(dismiss,greeting,choices);document.body.append(invitation);
    setTimeout(hideInvitation,18000);
    if(window.navigator?.userActivation?.hasBeenActive)speak(welcome(),true);
  }
  const allowedPaths=new Set([CATALOG,...guides.map(g=>g[1]),...namedPages.map(g=>g[1]),...Object.values(services).map(g=>g.path),'/casa-smart.html']);
  const allowedAnchors=new Map(Object.values(services).map(g=>[g.path,g.anchor]));
  function safeURL(value){
    try{
      const u=new URL(value,location.origin);
      if(u.origin!==location.origin||!allowedPaths.has(u.pathname))return null;
      if(u.hash&&u.hash!=='#'+allowedAnchors.get(u.pathname))return null;
      return u;
    }catch{return null;}
  }
  function visible(el){return !!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';}
  function scrollTo(el){
    if(!visible(el))return false;
    const epoch=++positionEpoch;
    const place=()=>{
      if(epoch!==positionEpoch||!visible(el))return;
      const v=window.visualViewport,top=v?.offsetTop||0,height=v?.height||window.innerHeight;
      let safeTop=top+24,safeBottom=top+height-24;
      const header=document.querySelector('.ol-site-header,header');
      if(visible(header)&&['fixed','sticky'].includes(getComputedStyle(header).position)){
        const h=header.getBoundingClientRect();if(h.top<=safeTop&&h.bottom>safeTop&&h.bottom<top+height*.5)safeTop=h.bottom+12;
      }
      if(isOpen()&&visible(panel)){
        const p=panel.getBoundingClientRect();
        if(p.top>safeTop+110&&p.top<safeBottom)safeBottom=p.top-12;
      }
      if(visible(dock)){const d=dock.getBoundingClientRect();if(d.top>safeTop+80&&d.top<safeBottom)safeBottom=d.top-12;}
      const r=el.getBoundingClientRect(),available=Math.max(80,safeBottom-safeTop);
      const desired=safeTop+Math.min(120,Math.max(0,(available-Math.min(r.height,available))*.35));
      if(Math.abs(r.top-desired)>12)window.scrollTo({top:Math.max(0,window.scrollY+r.top-desired),behavior:'instant'});
    };
    place();
    // Native paths may finish a deferred scroll/layout; correct only while the user has not interacted.
    for(const delay of [100,300,650])setTimeout(place,delay);
    return true;
  }
  for(const type of ['pointerdown','touchstart','wheel','keydown'])window.addEventListener(type,()=>{positionEpoch++;},{passive:true,capture:true});
  function gotoPublic(value,destination=''){
    const url=safeURL(value);if(!url)return false;
    rememberOpen(true);if(micEnabled)minimizeVoice();else setCompact(true);
    if(url.pathname===location.pathname&&url.search===location.search){
      const id=url.hash?.slice(1);
      if(id)scrollTo(document.getElementById(id));
      else if(url.pathname===CATALOG)scrollTo(document.getElementById('catalog-view-title'))||scrollTo(document.getElementById('catalog-filter-details'));
      else scrollTo(document.querySelector('main h1,h1'));
      return false;
    }
    if(destination){storage.set(DESTINATION_SESSION,destination);if(lastSpoken)storage.set(REPLY_SESSION,lastSpoken.slice(0,2000));}
    navigating=true;stopVoice();stopMic();location.assign(url.pathname+url.search+url.hash);return true;
  }
  function rankingCard(){
    const section=document.querySelector('.fornitori-consigliati-section');
    if(!section||section.style.display!=='block'||!visible(section))return null;
    for(const id of ['offerte-ranking-group','offerta-selezionata-group']){
      const group=document.getElementById(id);
      if(visible(group)){
        const card=[...group.querySelectorAll('.offer-group-cards .partner-vertical-card')].find(visible);
        if(card)return card;
      }
    }
    return null;
  }
  function pageContext(){
    if(onHome&&rankingCard()){
      const mode=typeof modalitaCalcolo!=='undefined'?modalitaCalcolo:null;
      return mode==='media'||(!mode&&document.getElementById('btn-attiva-medi')?.classList.contains('selected'))?'ranking-average':'ranking-personal';
    }
    if(onHome)return awaitingAverage?'ranking-loading':'calculator';
    if(location.pathname===CATALOG)return 'catalog';
    return serviceFromPage(location.pathname)||'other';
  }
  function firstVisibleOffer(){
    const group=document.getElementById('offerte-ranking-group');
    if(!visible(group))return {};
    const card=[...group.querySelectorAll('.offer-group-cards .partner-vertical-card')].find(visible);
    const title=card?.querySelector('.partner-title');
    const text=visible(title)?String(title.textContent||'').trim().slice(0,100):'';
    const cost=card?.querySelector('.offer-cost-line strong');
    const costText=visible(cost)?String(cost.textContent||'').trim().slice(0,55):'';
    return {firstOffer:conversationSafe(text)?text:'',firstCost:/^[\d., €]+\s*\/\s*anno$/i.test(costText)&&conversationSafe(costText)?costText.replace('/ anno','all’anno'):''};
  }
  const averageReply=()=>({text:'Ecco la classifica, ordinata per costo annuo stimato. Per sapere quanto conviene a te, ti guido nel caricamento della bolletta. Se preferisci, posso accompagnarti a un consulente gratuito.',actions:['pdf','foto','manuale','contatti']});
  const averagePending=()=>({text:'Sto aprendo il confronto sui consumi medi. Ti spiego come leggere i risultati appena sono disponibili.',spoken:'Ti apro la classifica sui consumi medi.',actions:['pdf','foto','manuale']});
  function enterCalculatorInPlace(){
    if(!onHome||!document.documentElement.classList.contains('social-entry-requested'))return true;
    if(!micEnabled||typeof SOCIAL_ENTRY_STATE==='undefined'||typeof urlCalcolatoreDaLanding!=='function'||typeof window.OLI2GuidedAction!=='function'||!document.getElementById('mobile-fast-start'))return false;
    try{
      const target=new URL(urlCalcolatoreDaLanding(false),location.origin);
      if(target.origin!==location.origin||target.pathname!=='/index.html')return false;
      history.pushState({oliCalculator:true},'',target.pathname+target.search);
      SOCIAL_ENTRY_STATE.requested=false;SOCIAL_ENTRY_STATE.active=false;SOCIAL_ENTRY_STATE.isSocialJourney=false;
      window.__OFFERTALOGICA_SOCIAL_ENTRY_REQUESTED__=false;window.__OFFERTALOGICA_LANDING_REQUESTED__=false;
      document.documentElement.classList.remove('social-entry-requested');document.body.classList.remove('social-entry-active');
      if(typeof registraVistaInizialeAnalytics==='function')registraVistaInizialeAnalytics();
      // Browser Back returns to the original landing with its normal initialization.
      window.addEventListener('popstate',()=>{if(new URLSearchParams(location.search).get('landing')!=='0')location.reload();},{once:true});
      return true;
    }catch{return false;}
  }
  function guideTarget(reply){
    const mode=reply.guide;
    if(!['personalize','pdf','foto','manuale','ranking','contatti'].includes(mode))return false;
    closeOptionalPrompts();
    if(onHome&&document.documentElement.classList.contains('social-entry-requested'))enterCalculatorInPlace();
    if(mode==='contatti'){show(reply,false);if(!onHome||document.documentElement.classList.contains('social-entry-requested')){goHome('contatti',true);return true;}contactNarration=true;dispatch('contatti');if(!navigating&&!blocked)speak(lastSpoken,false,true);return true;}
    if(!onHome||document.documentElement.classList.contains('social-entry-requested')){
      show(reply,false);goHome(mode==='personalize'?'personalize':mode==='ranking'?'rank':mode,true);return true;
    }
    if(micEnabled)minimizeVoice();else setCompact(true);
    let target=null;
    if(mode==='personalize'){
      target=document.querySelector('.mobile-fast-personalized-panel');
      if(!visible(target)){window.__OL_OPEN_MOBILE_FAST_PDF__?.();target=document.getElementById('bill-photo-picker')||document.getElementById('pdf-upload-panel');}
      else reply={...reply,spoken:reply.text.includes('Hai la bolletta?')?'Hai la bolletta? Premi Carica il PDF, oppure Scatta una foto. Poi controlliamo insieme i dati.':'Qui puoi caricare il PDF, scattare una foto oppure inserire i dati a mano. Scegli come preferisci iniziare.'};
    }else if(mode==='pdf'||mode==='foto'){
      const fast=document.getElementById(mode==='pdf'?'mobile-fast-pdf':'mobile-fast-photo');
      const picker=document.getElementById(mode==='pdf'?'pdf-select-files-button':'bill-photo-camera-button');
      if(visible(fast)){
        target=fast;
        reply={...reply,text:mode==='pdf'?'Premi Carica il PDF e scegli il documento della bolletta. Poi controlliamo insieme i dati.':'Premi Scatta una foto e inquadra la pagina con consumi e condizioni economiche. Poi controlliamo insieme i dati.'};
      }else{
        if(!visible(picker))window.__OL_OPEN_MOBILE_FAST_PDF__?.();
        target=picker;
        reply={...reply,text:mode==='pdf'?'Premi Scegli file e seleziona la bolletta. Poi premi Analizza PDF gratis.':'Premi Scatta foto oppure Scegli foto. Inquadra i consumi e le condizioni economiche.'};
      }
    }else if(mode==='manuale'){
      const gate=document.getElementById('ol-manual-mobile-gate'),questions=document.getElementById('ol-questions');
      const fast=document.getElementById('mobile-fast-manual');
      if(!visible(gate)&&!visible(questions)&&visible(fast))fast.click();
      if(visible(gate)){target=gate;reply={...reply,text:'Conosci i tuoi consumi? Premi Sì per inserirli, oppure No per rispondere a tre semplici domande.'};}
      else if(visible(questions)){target=questions;reply={...reply,text:'Rispondi alla domanda che vedi sullo schermo. Ti aiuterà a stimare i consumi.'};}
      else{if(!visible(fast))window.OLI2GuidedAction?.('manuale');target=document.getElementById('mobile-private-input-flow');if(!visible(target))target=document.getElementById('master-blocchi-inferiori');}
    }else if(mode==='ranking'){
      return ranking(true);
    }
    const fallback=mode==='ranking'?document.getElementById('offerte-ranking-group'):document.getElementById('mobile-fast-start');
    if(!scrollTo(target))scrollTo(fallback);
    // Highlight the real control without clicking it, focusing file inputs or covering the page.
    if(visible(target)){target.classList.add('guided-assistant-highlight');setTimeout(()=>target.classList.remove('guided-assistant-highlight'),1800);}
    show(reply,true);return true;
  }
  function goHome(action,guide=false){
    rememberOpen(true);if(micEnabled)minimizeVoice();storage.set(DESTINATION_SESSION,guide?'guided:'+action:action==='rank'?'rank-average':action);
    if(guide&&lastSpoken)storage.set(REPLY_SESSION,lastSpoken.slice(0,500));else storage.remove(REPLY_SESSION);
    if(action!=='start'&&action!=='personalize'&&!guide)storage.set('ol_guide_landing_action',action==='rank'?'media':action);else storage.remove('ol_guide_landing_action');
    navigating=true;stopVoice();stopMic();
    const fast={rank:'average',media:'average',pdf:'pdf',foto:'photo',manuale:'manual'};
    location.assign(HOME+(!guide&&fast[action]?'&compare_start='+fast[action]:!guide&&action==='start'?'#mobile-fast-start':''));

  }
  function ranking(read=true){
    const wasLanding=onHome&&document.documentElement.classList.contains('social-entry-requested');if(wasLanding)enterCalculatorInPlace();
    if(!onHome||document.documentElement.classList.contains('social-entry-requested')){goHome('rank');return true;}
    const card=wasLanding?null:rankingCard();
    const average=typeof modalitaCalcolo!=='undefined'?modalitaCalcolo==='media':document.getElementById('btn-attiva-medi')?.classList.contains('selected')||document.body.classList.contains('mobile-fast-mode-average');
    if(card){if(micEnabled)minimizeVoice();else setCompact(true);scrollTo(card);show(average?averageReply():{text:'Ecco la classifica sui tuoi consumi. Controlla costi e condizioni; puoi chiedere assistenza.',actions:['contatti']},read);return true;}
    const personal=!!document.querySelector('#pdf-selected-files .pdf-file-item')||document.getElementById('btn-attiva-precisi')?.classList.contains('selected')||
      (typeof LEAD_STATE!=='undefined'&&!!LEAD_STATE.pdfDocuments?.length)||(typeof PDF_PENDING_FILES!=='undefined'&&!!PDF_PENDING_FILES.length);
    if(personal){setCompact(true);show({text:'Hai già iniziato a inserire i tuoi dati. Completali e avvia il confronto per vedere la tua classifica.',actions:['completa','avvia','contatti']},read);return true;}
    if(average&&document.body.classList.contains('ol-landing-average-loading')){awaitingAverage=true;averagePositionEpoch=positionEpoch;show(averagePending(),read);return true;}
    const fast=document.getElementById('mobile-fast-average');if(visible(fast)&&!fast.disabled&&(document.documentElement.classList.contains('mobile-fast-flow')||document.body.classList.contains('unified-comparison-flow'))){awaitingAverage=true;averagePositionEpoch=positionEpoch;if(micEnabled)minimizeVoice();else setCompact(true);show(averagePending(),read);fast.click();return true;}
    goHome('rank');return true;
  }
  function dispatch(action){
    if(!Object.prototype.hasOwnProperty.call(actions,action))return;
    rememberOpen(true);if(micEnabled)minimizeVoice();stopVoice();stopMic();
    if(action==='offerte'){ranking();return;}
    if(['pdf','foto','manuale'].includes(action)){guideTarget({guide:action,text:actions[action][1],actions:[action,'contatti']});return;}
    if(action==='start'){
      if(!onHome||document.documentElement.classList.contains('social-entry-requested'))goHome('start');
      else{setCompact(true);scrollTo(document.getElementById('mobile-fast-start'))||scrollTo(document.getElementById('pdf-upload-panel'));show(compareReply(false),true);}
      return;
    }
    if(onHome){
      if(document.documentElement.classList.contains('social-entry-requested')){goHome(action);return;}
      if(typeof window.OLI2GuidedAction==='function'){
        setCompact(true);window.OLI2GuidedAction(action);schedule();scheduleMic();return;
      }
      show({text:'Usa il percorso guidato per continuare.'},false);return;
    }
    goHome(action);
  }
  function serviceNavigate(reply){
    const service=services[reply.service];if(!service)return false;
    if(reply.consult&&reply.service==='pv'&&location.pathname===service.path){
      const c=['pv-quick-consult','pv-detailed-consult'].map(id=>document.getElementById(id)).find(visible);
      if(c){if(micEnabled)minimizeVoice();else setCompact(true);c.click();return false;}
    }
    return gotoPublic(reply.serviceTarget||serviceUrl(service),reply.consult?'consult:'+reply.service:'service:'+reply.service);
  }
  function show(reply, read=true){
    lastText=String(reply.text||'');lastSpoken=String(reply.spoken||reply.text||'');
    // Reassure whenever Oli proposes our own energy consultant, never mislabel an external specialist.
    if(reply.action==='contatti'||reply.consult&&['pv','internet'].includes(reply.service)){
      if(!lastText.includes(CONSULT_ASSURANCE))lastText+=' '+CONSULT_ASSURANCE;
      if(reply.action==='contatti'&&!lastSpoken.includes(CONSULT_ASSURANCE))lastSpoken+=' '+CONSULT_ASSURANCE;
    }result.textContent=lastText;links.replaceChildren();
    const actionIds=[...new Set([...(reply.direct?[]:[reply.action]),...(reply.actions||[])].filter(a=>Object.prototype.hasOwnProperty.call(actions,a)))];
    for(const a of actionIds)links.append(button(actions[a][0],()=>{if(['pdf','foto','manuale','contatti'].includes(a)){const descriptions={pdf:'Premi Scegli file e seleziona il PDF completo della bolletta. Controlla i dati letti prima del confronto.',foto:'Premi Scatta foto oppure Scegli foto e inquadra la pagina con consumi e condizioni economiche.',manuale:'Compila i dati della fornitura che conosci, poi premi Scopri le offerte.',contatti:'Compila il modulo di assistenza gratuita. Invia la richiesta solo se lo desideri; riceverai una risposta via email.'};guideTarget({guide:a,text:descriptions[a]});}else dispatch(a);}));
    for(const item of reply.links||[]){
      const url=safeURL(item.url);if(!url)continue;
      const a=make('a',item.label);a.href=url.pathname+url.search+url.hash;
      a.addEventListener('click',e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();gotoPublic(a.href,url.pathname===CATALOG?'catalog':reply.service?'service:'+reply.service:'guide');
      });links.append(a);
    }
    if(['pv','internet'].includes(reply.service)&&!reply.consult){
      links.append(button(reply.service==='pv'?'Verifica con un consulente OffertaLogica':'Consulente OffertaLogica',()=>{
        const r={service:reply.service,consult:true,text:services[reply.service].consult};
        show(r,false);if(!serviceNavigate(r))speak();
      }));
    }
    syncDock();if(read)speak();
  }
  function executeReply(reply,fromVoice=false){
    if(reply.guide){awaitingAverage=false;return guideTarget(reply);}
    if(!reply.direct)return false;
    awaitingAverage=false;
    if(reply.action==='offerte'){ranking();return true;}
    if(['start','contatti','pdf','foto','manuale','media','business','completa','avvia'].includes(reply.action)){
      show(reply,false);
      if(['pdf','foto','manuale'].includes(reply.action))return guideTarget({...reply,guide:reply.action,text:reply.action==='pdf'?'Premi Carica il PDF e seleziona la bolletta.':reply.action==='foto'?'Premi Scatta una foto e inquadra i consumi.':actions.manuale[1],actions:[reply.action,'contatti']});
      dispatch(reply.action);if(!navigating&&!blocked&&isEngaged()&&!currentUtterance)speak();return true;
    }
    if(reply.service){show(reply,false);if(!serviceNavigate(reply))speak();return true;}
    if(reply.navigate){show(reply,false);const catalog=reply.navigate.startsWith(CATALOG);if(!gotoPublic(reply.navigate,catalog?'catalog':'guide'))speak(catalog?CATALOG_INTRO:lastSpoken);return true;}
    return false;
  }
  show({text:welcome()},false);
  const chatKey='ol_oli_chat_v1';
  function chatHistory(){try{const h=JSON.parse(storage.get(chatKey)||'null');return h&&Date.now()-h.time<TTL&&Array.isArray(h.turns)?h.turns.slice(-8):[];}catch{return [];}}
  function rememberTurn(q,a){if(!conversationSafe(q)||!conversationSafe(a))return;storage.set(chatKey,JSON.stringify({time:Date.now(),turns:[...chatHistory(),{role:'user',text:q},{role:'assistant',text:a}].slice(-8)}));}
  async function askConversation(question,history,page){
    const response=await fetch('/api/health?oli_chat=1',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,history,page}),signal:AbortSignal.timeout(9000)});
    if(!response.ok)return null;return (await response.json()).text;
  }
  async function conversationAnswer(q,home){return contextualReply(q,home,{history:chatHistory(),page:pageContext(),...firstVisibleOffer(),ask:askConversation});}
  async function submitQuestion(q,fromVoice=false){
    q=String(q||'').trim().slice(0,180);if(!q||legacy||!isEngaged()||busy)return;
    if(!fromVoice)dockTextOpen=true;
    positionEpoch++;pendingArrival=false;pendingGuide=null;contactNarration=false;const id=++requestId;busy=true;if(micEnabled)minimizeVoice();stopVoice();stopMic();send.disabled=true;input.blur();notice.textContent='';
    show({text:'Sto controllando…'},false);syncMicUI();
    let reply;try{reply=await conversationAnswer(q,onHome);}catch{reply={text:'Non riesco a rispondere ora. Riprova.'};}
    if(id!==requestId)return;
    busy=false;send.disabled=false;input.value='';
    if(reply.filters&&lastCatalog)remember(reply.filters,lastCatalog);
    if(isEngaged()){rememberOpen(true);if(!executeReply(reply,fromVoice))show(reply);}else show(reply,false);
    rememberTurn(q,navigating&&reply.action==='offerte'?averagePending().text:lastText||reply.text);
    syncMicUI();scheduleMic();
  }
  form.addEventListener('submit',e=>{e.preventDefault();if(e.isTrusted!==false&&speechEnabled)resumeVoiceContext(true);return submitQuestion(input.value);});
  input.addEventListener('focus',()=>{stopMic();});
  input.addEventListener('blur',()=>scheduleMic());
  function isOpen(){return onHome?panel.classList.contains('is-open'):opened;}
  function isEngaged(){return isOpen()||(desiredOpen&&(micEnabled||dockMode));}
  function minimizeVoice(){
    setCompact(true);syncMicUI();
  }
  function onPanelToggle(open){
    suspended=false;hideInvitation();
    if(micEnabled){
      settingsOpen=open;
      rememberOpen(true);
      setCompact(!open);
      scheduleMic();
      return;
    }
    rememberOpen(open);
    if(open){setCompact(false);if(!currentUtterance)speak(retryVoice||lastSpoken||welcome());}
    else{dockMode=false;dockTextOpen=false;pendingArrival=false;requestId++;busy=false;send.disabled=false;stopVoice();disableMic();syncDock();}
  }
  function setGeneric(open,user=false){
    opened=open;panel.hidden=!open;launcher.setAttribute('aria-expanded',String(open));
    if(user){onPanelToggle(open);if(open)close.focus({preventScroll:true});else launcher.focus({preventScroll:true});}
  }
  function restoreVisual(){
    setCompact(dockMode||(micEnabled&&!settingsOpen));
  }
  if(onHome){
    const title=panel.querySelector('.guided-assistant-heading strong'),subtitle=panel.querySelector('.guided-assistant-heading span');
    if(title)title.textContent='Oli · OffertaLogica';
    if(subtitle)subtitle.textContent='Assistenza e confronto';
    for(const id of ['guided-assistant-toggle','guided-assistant-mobile-toggle']){
      document.getElementById(id)?.addEventListener('click',e=>{
        if(e.isTrusted===false)return;
        onPanelToggle(isOpen());
      });
    }
    document.getElementById('guided-assistant-close')?.addEventListener('click',()=>onPanelToggle(false));
  }
  function closeOptionalPrompts(){
    if(!onHome||legacy||!desiredOpen||(!speechEnabled&&!micEnabled))return;
    const rescue=document.getElementById('assistance-rescue-backdrop');
    const reason=typeof LEAD_STATE!=='undefined'?LEAD_STATE.assistance?.reason:'';
    if(visible(rescue)&&['inactivity','exit_intent'].includes(reason)&&typeof chiudiRichiestaAssistenza==='function')chiudiRichiestaAssistenza('oli_voice');
    const promo=document.getElementById('offers-personalize-prompt');
    if(visible(promo)&&typeof nascondiPromptMediaLanding==='function')nascondiPromptMediaLanding(true);
  }
  function hideForModal(){
    if(landingEntry&&!onLanding()){cancelGreeting();hideInvitation();}
    closeOptionalPrompts();
    const lead=document.getElementById('lead-modal-backdrop');
    const speakingContact=contactNarration&&visible(lead);if(contactNarration&&!speakingContact&&!navigating)contactNarration=false;
    const modal=[...document.querySelectorAll('[aria-modal="true"],dialog[open]')].some(el=>el!==panel&&!(speakingContact&&(el===lead||lead.contains(el)))&&visible(el));
    const active=document.activeElement;
    const menuOpen=!!document.querySelector('#ol-menu-backdrop.is-open');
    const cookieOpen=[...document.querySelectorAll('#iubenda-cs-banner .iubenda-cs-content button')].some(visible);
    const editing=isEditing(active);
    const previousBlocked=blocked;blocked=modal||menuOpen||cookieOpen||document.body.classList.contains('mobile-pdf-status-visible')||(!speakingContact&&document.body.classList.contains('lead-modal-visible'))||document.body.classList.contains('staff-preview-open');
    document.body.classList.toggle('oli-blocked',!legacy&&blocked);
    if(editing&&recognition)stopMic();
    if(!legacy&&blocked){
      hideInvitation();if(!previousBlocked&&currentUtterance&&lastSpoken&&!contactNarration)pendingArrival=true;stopVoice();stopMic();
      if(desiredOpen)suspended=true;
      if(isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}
    }else if(!legacy&&desiredOpen&&!speakingContact){
      if(dockMode||(micEnabled&&!settingsOpen)){if(isOpen())minimizeVoice();}
      else if(suspended||!isOpen())restoreVisual();
      suspended=false;
    }
    syncDock();
    const panelVisible=!blocked&&(isEngaged()||speakingContact);
    if(wasVisible&&!panelVisible){stopVoice();stopMic();}
    wasVisible=panelVisible;
    if(pendingGuide&&!document.hidden&&isEngaged()&&!blocked){const guidance=pendingGuide;pendingGuide=null;guideTarget(guidance);}
    else if(pendingArrival&&!document.hidden&&isEngaged()&&!blocked){pendingArrival=false;const intro=arrivalSpeech;arrivalSpeech='';speak(intro||lastSpoken);}
    if(panelVisible&&(previousBlocked||(!recognition&&micTimer===null)))scheduleMic();
  }
  let queued=false;
  const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;hideForModal();});};
  const observers=new MutationObserver(records=>{if(records.some(r=>r.target===panel||r.target===document.body||r.target.matches?.('[aria-modal],dialog,#ol-menu-backdrop,#offers-personalize-prompt')))schedule();});
  observers.observe(document.body,{attributes:true,subtree:true,childList:true,attributeFilter:['class','style','hidden','open','aria-hidden']});
  document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);
  document.addEventListener('keydown',e=>{if(e.key==='Tab'&&!scrim.hidden){const focusable=[...panel.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href],summary')].filter(visible);if(focusable.length&&(!panel.contains(document.activeElement)||(e.shiftKey&&document.activeElement===focusable[0])||(!e.shiftKey&&document.activeElement===focusable.at(-1)))){e.preventDefault();(e.shiftKey?focusable.at(-1):focusable[0]).focus({preventScroll:true});}return;}if(e.key==='Escape'&&!onHome&&opened){e.preventDefault();setGeneric(false,true);}else if(e.key==='Escape'&&onHome&&panel.contains(e.target))onPanelToggle(false);});
  const resize=()=>{if(window.visualViewport){const v=window.visualViewport;panel.style.setProperty('--oli-vh',v.height+'px');panel.style.setProperty('--oli-keyboard',Math.max(0,window.innerHeight-v.height-v.offsetTop)+'px');dock.style.setProperty('--oli-keyboard',Math.max(0,window.innerHeight-v.height-v.offsetTop)+'px');}};
  window.visualViewport?.addEventListener('resize',resize);window.visualViewport?.addEventListener('scroll',resize);resize();
  window.addEventListener('pagehide',()=>{navigating=true;cancelGreeting();stopVoice();stopMic();});
  window.addEventListener('pageshow',e=>{
    navigating=false;
    if(e.persisted){
      micUntil=Number(storage.get(MIC_SESSION)||0);
      desiredOpen=Number(storage.get(OPEN_SESSION)||0)>Date.now()-TTL;
      micEnabled=micSupported&&desiredOpen&&micUntil>Date.now();
      settingsOpen=false;dockMode=desiredOpen;stopMic();
      if(micEnabled)minimizeVoice();
      else if(!desiredOpen&&isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}
    }
    schedule();scheduleMic();scheduleGreeting(1000);
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelGreeting();hideInvitation();stopVoice();stopMic();}else{schedule();scheduleMic();scheduleGreeting(1000);}});
  window.OLI2=Object.freeze({
    shouldSuppressPopup:()=>!legacy&&((desiredOpen&&(speechEnabled||micEnabled))||isOpen()||document.body.classList.contains('mobile-pdf-status-visible')||!!document.activeElement?.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable="true"]')),
    popupShown:()=>{
      if(legacy)return;
      if(desiredOpen&&(speechEnabled||micEnabled)){closeOptionalPrompts();return;}
      const target=document.getElementById('assistance-rescue-actions');
      if(!target||target.querySelector('.oli-popup-guide'))return;
      const note=make('div',null,'oli-popup-guide');
      const img=make('img');img.src='/assets/oli-mascotte.webp';img.alt='Oli';img.width=36;img.height=36;
      note.append(img,make('span','Oli: la consulenza apre il modulo. Se invii la richiesta, ti risponderemo via email. Puoi anche continuare senza chiedere assistenza.'));
      target.prepend(note);
    }
  });
  const destination=storage.get(DESTINATION_SESSION);storage.remove(DESTINATION_SESSION);
  const arrivedReply=storage.get(REPLY_SESSION);storage.remove(REPLY_SESSION);
  if(desiredOpen){
    restoreVisual();
    if(destination?.startsWith('guided:')&&onHome){const mode=destination.slice(7)==='rank'?'ranking':destination.slice(7);const guidance={...personalizedHelp,guide:mode,text:arrivedReply||personalizedHelp.text,actions:mode==='manuale'?['manuale','contatti']:mode==='pdf'||mode==='foto'?[mode,'contatti']:personalizedHelp.actions};requestAnimationFrame(()=>{if(isEngaged()&&!blocked)guideTarget(guidance);else{show(guidance,false);pendingGuide=guidance;}});}
    else if(destination==='rank-average'&&onHome){awaitingAverage=true;show(averagePending(),false);}
    else if(destination==='guide'){show({text:arrivedReply||'Ecco la pagina richiesta. Dimmi pure se vuoi approfondire.'},false);scrollTo(document.querySelector('main h1,h1'));}
    else if(destination==='catalog'){scrollTo(document.getElementById('catalog-view-title'))||scrollTo(document.getElementById('catalog-filter-details'));arrivalSpeech=arrivedReply||CATALOG_INTRO;show({text:arrivedReply||CATALOG_INTRO,actions:['pdf','contatti']},false);}
    else if(destination?.startsWith('service:')||destination?.startsWith('consult:')){
      const [kind,k]=destination.split(':');const service=services[k];
      if(service&&location.pathname===service.path){scrollTo(document.getElementById(service.anchor));show({text:kind==='consult'?service.consult:service.text,service:k,consult:kind==='consult',actions:['pv','internet'].includes(k)?[]:['pdf','contatti']},false);}
    }else if(onHome&&destination==='rank'){setTimeout(()=>{if(isEngaged())ranking(true);},0);}
    else if(onHome&&destination==='contatti'){show({text:arrivedReply||actions.contatti[1],action:'contatti'},false);setTimeout(()=>{if(isEngaged()&&!document.documentElement.classList.contains('social-entry-requested'))dispatch('contatti');},0);}
    else if(onHome&&destination==='start')dispatch('start');
    else if(onHome&&destination==='media'){awaitingAverage=true;show(averagePending(),false);}
    else if(onHome&&['pdf','foto','manuale','business','completa','avvia'].includes(destination)){
      show({text:actions[destination][1],action:destination},false);
      if(['business','completa','avvia'].includes(destination))setTimeout(()=>{if(isEngaged())dispatch(destination);},0);
    }
    else if(location.pathname===CATALOG)show({text:'Per capire quale offerta ti conviene, confrontiamo i tuoi consumi.',actions:['pdf','contatti']},false);
  }
  if(onHome){
    const results=document.querySelector('.fornitori-consigliati-section');
    const updateAverage=()=>{
      if(!awaitingAverage)return;
      if(rankingCard()){awaitingAverage=false;pendingArrival=false;if(positionEpoch===averagePositionEpoch)scrollTo(rankingCard());if(!busy&&lastText===averagePending().text){const reply=averageReply();if(currentUtterance){show(reply,false);queuedRankingSpeech=reply.text;}else show(reply,true);}scheduleMic();}
      else if(document.getElementById('ol-external-average-status')&&!document.body.classList.contains('ol-landing-average-loading')){
        awaitingAverage=false;pendingArrival=false;show({text:'Il caricamento delle offerte richiede più tempo. Puoi riprovare o caricare la bolletta per un confronto personalizzato.',actions:['media','pdf','contatti']},true);scheduleMic();
      }
    };
    if(results)new MutationObserver(updateAverage).observe(results,{subtree:true,childList:true,attributes:true,attributeFilter:['style','hidden','class']});
    if(awaitingAverage){updateAverage();setTimeout(updateAverage,31000);}
  }
  syncMicUI();schedule();
  if(desiredOpen&&onHome&&!destination&&micEnabled&&speechEnabled&&lastSpoken)pendingArrival=true;
  if(desiredOpen&&destination&&lastSpoken&&!destination.startsWith('guided:')&&!['rank','start'].includes(destination)&&!currentUtterance&&!retryVoice)pendingArrival=true;
  if(pendingArrival&&!blocked&&!document.hidden&&isEngaged()){pendingArrival=false;speak(lastSpoken);}
  if(desiredOpen&&micEnabled&&!pendingArrival)scheduleMic();
  scheduleGreeting();
}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
}
