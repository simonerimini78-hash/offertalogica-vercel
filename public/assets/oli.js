// OLI 2.0 · 0.10.169 — local controller; Marin default with Safari gesture recovery.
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
const GREETING_DELAY = 5000;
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
  media: ['Fai una stima media', 'Userai un profilo medio: non è una stima personalizzata.'],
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
  if (/\b(classifica|ranking|offerte migliori|migliori offerte|risultati del confronto|offerte calcolate|card)\b/.test(n) ) return compareReply(true);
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
const marinEligible=text=>typeof text==='string'&&text.length>0&&text.length<=420&&!/[\d@<>]|https?:|www\./i.test(text);
function boot() {
  if (!ENABLED || window.OLI2) return;
  // Marin is the default; ?oli_voice=local is a session-scoped rollback.
  const voiceMode=new URLSearchParams(location.search).get('oli_voice');
  const voiceLocalKey='ol_oli_local_voice_v1';
  if(voiceMode==='local')storage.set(voiceLocalKey,'1');
  if(voiceMode==='marin')storage.remove(voiceLocalKey);
  const marinPilot=voiceMode!=='local'&&storage.get(voiceLocalKey)!=='1';
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  let voiceContext=null,voiceRequest=null,voiceSource=null,voiceGain=null,voicePrimed=false;
  const voiceCache=new Map();
  let pendingArrival=false,retryVoice=null;
  function ensureVoiceContext(){
    if(!marinPilot||!AudioContextClass)return null;
    try{
      if(!voiceContext||voiceContext.state==='closed'){voiceContext=new AudioContextClass();voicePrimed=false;}
      return voiceContext;
    }catch{return null;}
  }
  function resumeVoiceContext(prime=false){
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
  if(marinPilot&&AudioContextClass){
    const unlock=e=>{
      if(e.isTrusted===false||!speechEnabled||legacy||document.hidden)return;
      const epoch=speechEpoch;
      resumeVoiceContext(true).then(ready=>{
        if(!ready||epoch!==speechEpoch||!retryVoice||blocked||!isEngaged()||busy||currentUtterance)return;
        const retry=retryVoice;retryVoice=null;speak(retry);
      });
    };
    for(const event of ['touchend','pointerup','click','keydown'])document.addEventListener(event,unlock,true);
  }
  const homePanel=document.getElementById('guided-assistant-panel');
  const onHome=!!homePanel;
  const style=document.createElement('link');style.rel='stylesheet';style.href='/assets/oli.css?v=0.10.169';document.head.append(style);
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
  if(marinPilot)privacy.textContent+=' Voce Marin, generata da IA: il testo delle risposte può essere inviato a OpenAI per la sintesi vocale. Non vengono inviati audio del microfono o domande a questo servizio.';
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
  let micTimer=null, speechTimer=null, busy=false, blocked=false, navigating=false, awaitingAverage=false, micFailures=0;
  let invitation=null, firstGreetingSeen=!!storage.get(GREETING_SESSION), settingsOpen=false, greetingTimer=null;
  let desiredOpen=Number(storage.get(OPEN_SESSION)||0)>Date.now()-TTL, suspended=false, speechEpoch=0, currentUtterance=null;
  if(!desiredOpen){micEnabled=false;micUntil=0;}
  if(!micEnabled)storage.remove(MIC_SESSION);
  const speechSupported=!!window.speechSynthesis&&typeof window.SpeechSynthesisUtterance==='function';
  const speakButton=button(speechEnabled?'Silenzia voce':'Attiva voce',()=>{
    speechEnabled=!speechEnabled;storage.set(MUTE_SESSION,speechEnabled?'0':'1');
    speakButton.textContent=speechEnabled?'Silenzia voce':'Attiva voce';speakButton.setAttribute('aria-pressed',String(speechEnabled));
    if(speechEnabled)speak();else{pendingArrival=false;stopVoice();scheduleMic();}
  });speakButton.setAttribute('aria-pressed',String(speechEnabled));
  const stopButton=button('Stop voce',()=>{pendingArrival=false;stopVoice();scheduleMic();});
  const volumeLabel=make('label','Volume');volumeLabel.className='oli-volume';
  const slider=make('input');slider.type='range';slider.min='0';slider.max='1';slider.step='0.1';slider.value=String(volume);slider.setAttribute('aria-label','Volume voce');slider.addEventListener('input',()=>{volume=Number(slider.value);stopVoice();scheduleMic();});
  volumeLabel.append(slider);
  if(speechSupported||(marinPilot&&AudioContextClass)){controls.append(speakButton);}
  else notice.textContent='La voce in uscita non è disponibile in questo browser.';
  const mic=button('Attiva microfono',()=>toggleMic());mic.className='oli-mic';
  if(micSupported){
    mic.setAttribute('aria-pressed','false');controls.prepend(mic);
    privacy.textContent+=' Non dettare dati personali. Il browser può usare un servizio di trascrizione. Per interrompere l’ascolto, riapri Oli e disattiva il microfono.';
  } else {
    const msg=make('p',!micAllowed?'Microfono non abilitato sul sito: puoi scrivere.':'Microfono non disponibile in questo browser: puoi scrivere.','oli-note');
    form.append(msg);
  }
  const micState=make('p',null,'oli-mic-state');micState.setAttribute('role','status');
  const extras=make('details',null,'oli-options');extras.append(make('summary','Altre opzioni'));
  if(speechSupported||(marinPilot&&AudioContextClass))extras.append(stopButton,volumeLabel);
  const clear=button('Nuova conversazione',()=>{
    pendingArrival=false;requestId++;busy=false;awaitingAverage=false;storage.remove(SESSION);input.value='';send.disabled=false;stopVoice();disableMic();show({text:welcome()},false);input.focus();
  });
  const footer=make('div',null,'oli-footer');footer.append(extras);extras.append(clear);
  const mode=button('Usa la guida precedente',()=>{
    legacy=!legacy;container.classList.toggle('oli-legacy',legacy);schedule();mode.textContent=legacy?'Torna alla conversazione':'Usa la guida precedente';
    if(legacy){rememberOpen(false);requestId++;busy=false;send.disabled=false;input.value='';stopVoice();disableMic();document.querySelector('.oli-popup-guide')?.remove();}
  });

  const compactButton=button('Riduci',()=>setCompact(!panel.classList.contains('oli-compact')));
  controls.append(compactButton);
  const content=make('div',null,'oli-content');content.append(controls,micState,result,form,links,privacy,notice,footer);
  container.append(content);if(onHome){container.append(mode);mode.className='oli-legacy-switch'; // fallback always reachable
    const body=panel.querySelector('.guided-assistant-body');body.prepend(container);
  }else panel.append(container);
  function welcome(){return micSupported?'Ciao, sono Oli. Attiva il microfono e potremo parlare. Se preferisci, scrivimi.':'Ciao, sono Oli. Come posso aiutarti? Puoi scrivermi qui.';}
  let lastText='', lastSpoken='';
  function setCompact(value){
    panel.classList.toggle('oli-compact',value);
    compactButton.textContent=value?'Espandi':'Riduci';
  }
  function rememberOpen(value){
    desiredOpen=value;
    if(value)storage.set(OPEN_SESSION,String(Date.now()));else storage.remove(OPEN_SESSION);
    if(value){firstGreetingSeen=true;storage.set(GREETING_SESSION,'1');hideInvitation();}
  }
  function stopVoice(){
    if(speechTimer!==null){clearTimeout(speechTimer);speechTimer=null;}
    speechEpoch++;currentUtterance=null;retryVoice=null;
    if(voiceRequest){voiceRequest.abort();voiceRequest=null;}
    if(voiceSource){try{voiceSource.onended=null;voiceSource.stop();voiceSource.disconnect();}catch{}voiceSource=null;}
    if(voiceGain){try{voiceGain.disconnect();}catch{}voiceGain=null;}
    if(speechSupported)try{window.speechSynthesis.cancel();}catch{}
  }
  function speak(text=lastSpoken,greeting=false,acknowledgement=false){
    if(!speechEnabled||!text||(!isEngaged()&&!acknowledgement&&!(greeting&&invitation&&!invitation.hidden))||legacy||document.hidden||blocked){scheduleMic();return;}
    if(!marinPilot){notice.textContent='Voce del dispositivo';speakLocal(text,greeting,acknowledgement);return;}
    if(!ensureVoiceContext()){
      notice.textContent='Marin non supportata da questo browser: uso la voce del dispositivo.';
      speakLocal(text,greeting,acknowledgement);return;
    }
    stopVoice();stopMic();
    const epoch=speechEpoch,controller=new AbortController(),chunks=marinChunks(text);
    if(!chunks.length){scheduleMic();return;}
    voiceRequest=controller;currentUtterance={cloud:true};syncMicUI();
    const active=()=>epoch===speechEpoch&&speechEnabled&&!legacy&&!document.hidden&&!blocked&&(isEngaged()||acknowledgement||(greeting&&invitation&&!invitation.hidden));
    const finish=()=>{
      if(epoch!==speechEpoch)return;
      stopVoice();syncMicUI();scheduleMic();
    };
    let fallbackReason='servizio audio non disponibile';
    const fallback=i=>{
      if(epoch!==speechEpoch)return;
      if(!active()){finish();return;}
      notice.textContent='Voce del dispositivo · '+fallbackReason+'.';
      speakLocal(chunks.slice(i).join(' '),greeting,acknowledgement);
    };
    const prepare=async chunk=>{
      if(!active())return null;
      if(!marinEligible(chunk)){fallbackReason='lettura locale per precisione dei dati';return null;}
      if(voiceCache.has(chunk))return voiceCache.get(chunk);
      const request=new AbortController(),abort=()=>request.abort();
      controller.signal.addEventListener('abort',abort,{once:true});
      let timeout;
      const deadline=new Promise(resolve=>{timeout=setTimeout(()=>{fallbackReason='tempo di risposta di Marin superato';abort();resolve(null);},10000);});
      const load=async()=>{
      try{
        const response=await fetch('/api/health?oli_voice=1',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:chunk}),signal:request.signal});
        if(!response.ok||response.headers.get('X-Oli-Voice')!=='marin'){
          fallbackReason=response.status===429?'limite temporaneo della voce Marin':response.status===503?'Marin temporaneamente non disponibile':'risposta audio non valida';return null;
        }
        const bytes=await response.arrayBuffer();
        if(bytes.byteLength<44||bytes.byteLength>1152044||!active())return null;
        const decoded=await new Promise((resolve,reject)=>{
          try{const p=voiceContext.decodeAudioData(bytes,resolve,reject);if(p&&typeof p.then==='function')p.then(resolve,reject);}catch(e){reject(e);}
        });
        if(request.signal.aborted||!active()||!decoded.duration||decoded.duration>24.1)return null;
        if(voiceCache.size>=12)voiceCache.delete(voiceCache.keys().next().value);
        voiceCache.set(chunk,decoded);return decoded;
      }catch{return null;}
      };
      try{return await Promise.race([load(),deadline]);}
      finally{clearTimeout(timeout);controller.signal.removeEventListener('abort',abort);}
    };
    async function play(i,prepared){
      if(!active()){finish();return;}
      if(i>=chunks.length){finish();return;}
      notice.textContent='Marin sta preparando la voce…';
      const decoded=await prepared;
      if(!active()){finish();return;}
      if(!decoded){fallback(i);return;}
      if(voiceContext.state!=='running'){
        const ready=await waitForAudio();if(!active()){finish();return;}
        if(!ready){defer(i);return;}
      }
      try{
        const source=voiceContext.createBufferSource(),gain=voiceContext.createGain();
        voiceSource=source;voiceGain=gain;source.buffer=decoded;gain.gain.value=volume;source.connect(gain);gain.connect(voiceContext.destination);
        let next;
        source.onended=()=>{
          if(epoch!==speechEpoch)return;
          if(speechTimer!==null){clearTimeout(speechTimer);speechTimer=null;}
          voiceSource=null;voiceGain=null;try{source.disconnect();gain.disconnect();}catch{}
          play(i+1,next);
        };
        speechTimer=setTimeout(()=>{if(epoch===speechEpoch)fallback(i);},Math.ceil(decoded.duration*1000)+1500);
        source.start();
        notice.textContent='Voce Marin · generata da IA';
        next=i+1<chunks.length?prepare(chunks[i+1]):Promise.resolve(null);
      }catch{fallback(i);}
    }
    function defer(i){
      if(epoch!==speechEpoch)return;
      const remaining=chunks.slice(i).join(' ');
      finish();
      if(!speechEnabled||legacy||document.hidden||blocked)return;
      if(!greeting||isEngaged())retryVoice=remaining;
      notice.textContent='Tocca Oli per ascoltare Marin: il browser richiede un’interazione.';
    }
    async function waitForAudio(){
      if(voiceContext.state==='running')return true;
      let timer;
      try{return await Promise.race([resumeVoiceContext(),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1800);})]);}
      finally{clearTimeout(timer);}
    }
    // Do not fall back just because Safari's resume promise has not settled yet.
    notice.textContent='Marin sta preparando la voce…';
    const firstAudio=prepare(chunks[0]);
    const audioReady=waitForAudio();
    Promise.all([firstAudio,audioReady]).then(([decoded,ready])=>{
      if(!active()){finish();return;}
      if(!ready){defer(0);return;}
      play(0,Promise.resolve(decoded));
    }).catch(()=>{if(active())defer(0);else finish();});
  }
  function speakLocal(text=lastSpoken, greeting=false, acknowledgement=false){
    if(!speechEnabled||!text||(!isEngaged()&&!acknowledgement&&!(greeting&&invitation&&!invitation.hidden))||legacy||document.hidden||blocked){scheduleMic();return;}
    if(!speechSupported){notice.textContent='Voce non disponibile: la risposta resta leggibile.';if(marinPilot)retryVoice=text;scheduleMic();return;}
    stopVoice();stopMic();
    const epoch=speechEpoch,chunks=speechChunks(text);
    let voices=[];try{voices=window.speechSynthesis.getVoices().filter(v=>/^it(?:[-_]|$)/i.test(v.lang));}catch{}
    const italian=voices.find(v=>v.localService&&/premium|enhanced|natural|neural|avanzat|migliorat/i.test(v.name||''))||voices.find(v=>v.localService)||voices[0];
    if(!italian){notice.textContent='Voce italiana del dispositivo non disponibile. La risposta resta leggibile.';scheduleMic();return;}
    const finish=()=>{if(epoch===speechEpoch){if(speechTimer!==null){clearTimeout(speechTimer);speechTimer=null;}currentUtterance=null;syncMicUI();scheduleMic();}};
    function next(){
      if(epoch!==speechEpoch)return;
      if(speechTimer!==null){clearTimeout(speechTimer);speechTimer=null;}
      if(!speechEnabled||legacy||document.hidden||blocked||(!isEngaged()&&!acknowledgement&&!(greeting&&invitation&&!invitation.hidden))||!chunks.length){finish();return;}
      try{
        const u=new SpeechSynthesisUtterance(chunks.shift());currentUtterance=u;u.lang='it-IT';u.volume=volume;u.rate=0.96;
        if(italian)u.voice=italian;
        syncMicUI();
        const interrupted=()=>{
          if(epoch!==speechEpoch||currentUtterance!==u)return;
          const remaining=[u.text,...chunks].join(' ');
          stopVoice();notice.textContent='Riproduzione interrotta. Tocca Oli per riprovare.';
          if(marinPilot)retryVoice=remaining;
          syncMicUI();scheduleMic();
        };
        u.onstart=()=>{if(epoch===speechEpoch){clearTimeout(speechTimer);speechTimer=setTimeout(interrupted,Math.max(8000,u.text.length*110+3000));}};
        u.onend=next;
        u.onerror=e=>{if(epoch===speechEpoch){if(!['canceled','interrupted'].includes(e?.error))interrupted();else finish();}};
        speechTimer=setTimeout(interrupted,3500);
        window.speechSynthesis.speak(u);
      }catch{if(!greeting)notice.textContent='Voce non disponibile: la risposta resta leggibile.';finish();}
    }
    next();
  }
  function syncMicUI(){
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
    const active=recognition;recognition=null;listening=false;
    if(active)try{active.abort();}catch{}
    syncMicUI();
  }
  function disableMic(message=''){
    micEnabled=false;micUntil=0;settingsOpen=false;storage.remove(MIC_SESSION);stopMic();
    if(message){notice.textContent=message;if(!blocked&&!document.hidden){rememberOpen(true);restoreVisual();}}
    else if(!isOpen())rememberOpen(false);
  }
  function refreshMicConsent(){
    micUntil=Date.now()+TTL;storage.set(MIC_SESSION,String(micUntil));
  }
  function canListen(){
    return micEnabled&&micSupported&&micUntil>Date.now()&&desiredOpen&&!legacy&&!blocked&&!document.hidden&&!busy&&!navigating&&!currentUtterance&&!awaitingAverage&&!pendingArrival&&document.activeElement!==input;
  }
  function scheduleMic(delay=450){
    if(micTimer!==null){clearTimeout(micTimer);micTimer=null;}
    if(micEnabled&&micUntil<=Date.now()){disableMic('Il microfono è stato disattivato per inattività.');return;}
    if(!canListen()||recognition)return;
    micTimer=setTimeout(()=>{micTimer=null;if(canListen())startMic();},delay);
  }
  function toggleMic(){
    hideInvitation();
    if(micEnabled){disableMic();return;}
    if(!micSupported||!isOpen())return;
    micEnabled=true;settingsOpen=false;micFailures=0;rememberOpen(true);refreshMicConsent();notice.textContent='';
    stopVoice();input.blur();minimizeVoice();startMic();
  }
  function startMic(){
    if(!canListen()||recognition)return;
    let received=false;
    try{
      const r=new recognitionClass();recognition=r;r.lang='it-IT';r.interimResults=false;r.continuous=false;r.maxAlternatives=1;
      r.onstart=()=>{if(recognition===r){listening=true;syncMicUI();}};
      r.onresult=e=>{
        if(recognition!==r||received||!canListen())return;
        const entry=e.results?.[e.resultIndex||0];if(entry?.isFinal===false)return;
        const q=String(entry?.[0]?.transcript||'').trim().slice(0,180);
        if(!q)return;
        received=true;micFailures=0;
        if(/^(?:disattiva (?:il )?microfono|ferma (?:il )?microfono|smetti di ascoltare|non ascoltare piu)$/.test(norm(q))){
          disableMic();show({text:'Microfono disattivato. Puoi riattivarlo quando vuoi.'},false);speak(lastSpoken,false,true);return;
        }
        refreshMicConsent();stopMic();submitQuestion(q,true);
      };
      r.onerror=e=>{
        if(recognition!==r)return;
        const error=e?.error||'unknown';
        if(['not-allowed','service-not-allowed','audio-capture'].includes(error)){disableMic('Microfono non disponibile o permesso negato. Tocca Attiva microfono per riprovare, oppure scrivi.');return;}
        if(error==='no-speech'){stopMic();scheduleMic(900);return;}
        if(error==='aborted'){stopMic();scheduleMic(700);return;}
        if(++micFailures>=2){disableMic('Il riconoscimento vocale non è disponibile. Puoi riattivarlo o scrivere.');return;}
        stopMic();scheduleMic(1200);
      };
      r.onend=()=>{if(recognition===r){recognition=null;listening=false;syncMicUI();scheduleMic(700);}};
      r.start();syncMicUI();
    }catch{disableMic('Non riesco ad avviare il microfono. Tocca Attiva microfono per riprovare o scrivi.');}
  }
  function hideInvitation(){
    if(invitation&&!invitation.hidden){invitation.hidden=true;if(!isOpen())stopVoice();}
  }
  function openInvitation(withMic){
    hideInvitation();rememberOpen(true);restoreVisual();setCompact(false);
    show({text:welcome()},false);
    if(withMic&&micSupported){if(!micEnabled)toggleMic();else scheduleMic(0);}
    else speak(welcome());
  }
  function scheduleGreeting(delay=GREETING_DELAY){
    if(firstGreetingSeen||desiredOpen||greetingTimer!==null)return;
    greetingTimer=setTimeout(()=>{greetingTimer=null;maybeGreet();},delay);
  }
  function maybeGreet(){
    if(firstGreetingSeen||desiredOpen||isOpen()||legacy)return;
    if(document.hidden||blocked){scheduleGreeting(1500);return;}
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
  function scrollTo(el){if(visible(el)){el.scrollIntoView?.({behavior:'smooth',block:'start'});return true;}return false;}
  function gotoPublic(value,destination=''){
    const url=safeURL(value);if(!url)return false;
    rememberOpen(true);if(micEnabled)minimizeVoice();else setCompact(true);
    if(url.pathname===location.pathname&&url.search===location.search){
      const id=url.hash?.slice(1);
      if(id)scrollTo(document.getElementById(id));
      else if(url.pathname===CATALOG)scrollTo(document.getElementById('catalog-view-title'))||scrollTo(document.getElementById('catalog-filter-details'));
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
  const averageReply=()=>({text:'Ecco la classifica basata sui consumi medi ARERA. Per una classifica personalizzata e il tuo risparmio reale, carica la bolletta o chiedi assistenza gratuita.',spoken:'Ecco la classifica basata sui consumi medi ARERA. Per una classifica personalizzata e il tuo risparmio reale, carica la bolletta o chiedi assistenza gratuita.',actions:['pdf','contatti']});
  const averagePending=()=>({text:'Sto aprendo la classifica sui consumi medi ARERA. Per personalizzarla, carica la bolletta o chiedi assistenza.',spoken:'Userai un profilo medio: non è una stima personalizzata.',actions:['pdf','contatti']});
  function goHome(action){
    rememberOpen(true);if(micEnabled)minimizeVoice();storage.set(DESTINATION_SESSION,action==='rank'?'rank-average':action);
    storage.remove(REPLY_SESSION);
    if(action!=='start')storage.set('ol_guide_landing_action',action==='rank'?'media':action);
    navigating=true;stopVoice();stopMic();
    const fast={rank:'average',media:'average',pdf:'pdf',foto:'photo',manuale:'manual'};
    location.assign(HOME+(fast[action]?'&compare_start='+fast[action]:action==='start'?'#mobile-fast-start':''));

  }
  function ranking(read=true){
    if(!onHome||document.documentElement.classList.contains('social-entry-requested')){goHome('rank');return true;}
    const card=rankingCard();
    const average=document.getElementById('btn-attiva-medi')?.classList.contains('selected')||document.body.classList.contains('mobile-fast-mode-average')||new URLSearchParams(location.search).get('compare_start')==='average';
    if(card){if(micEnabled)minimizeVoice();else setCompact(true);scrollTo(card);show(average?averageReply():{text:'Ecco la classifica sui tuoi consumi. Controlla costi e condizioni; puoi chiedere assistenza.',actions:['contatti']},read);return true;}
    const personal=!!document.querySelector('#pdf-selected-files .pdf-file-item')||document.getElementById('btn-attiva-precisi')?.classList.contains('selected')||
      (typeof LEAD_STATE!=='undefined'&&!!LEAD_STATE.pdfDocuments?.length)||(typeof PDF_PENDING_FILES!=='undefined'&&!!PDF_PENDING_FILES.length);
    if(personal){setCompact(true);show({text:'Hai già iniziato a inserire i tuoi dati. Completali e avvia il confronto per vedere la tua classifica.',actions:['completa','avvia','contatti']},read);return true;}
    if(average&&document.body.classList.contains('ol-landing-average-loading')){awaitingAverage=true;show(averagePending(),read);return true;}
    goHome('rank');return true;
  }
  function dispatch(action){
    if(!Object.prototype.hasOwnProperty.call(actions,action))return;
    rememberOpen(true);if(micEnabled)minimizeVoice();stopVoice();stopMic();
    if(action==='offerte'){ranking();return;}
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
    lastText=String(reply.text||'');lastSpoken=lastText;
    // Reassure whenever Oli proposes our own energy consultant, never mislabel an external specialist.
    if(reply.action==='contatti'||reply.actions?.includes('contatti')||['pv','internet'].includes(reply.service)){
      if(!lastText.includes(CONSULT_ASSURANCE))lastText+=' '+CONSULT_ASSURANCE;
      if(!lastSpoken.includes(CONSULT_ASSURANCE))lastSpoken+=' '+CONSULT_ASSURANCE;
    }result.textContent=lastText;links.replaceChildren();
    const actionIds=[...new Set([...(reply.direct?[]:[reply.action]),...(reply.actions||[])].filter(a=>Object.prototype.hasOwnProperty.call(actions,a)))];
    for(const a of actionIds)links.append(button(actions[a][0],()=>dispatch(a)));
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
    if(read)speak();
  }
  function executeReply(reply,fromVoice=false){
    awaitingAverage=false;
    if(!reply.direct)return false;
    if(reply.action==='offerte'){ranking();return true;}
    if(['start','contatti','pdf','foto','manuale','media','business','completa','avvia'].includes(reply.action)){
      show(reply,false);
      if(fromVoice&&['pdf','foto'].includes(reply.action)){goHome(reply.action);return true;}
      dispatch(reply.action);if(!navigating&&!blocked&&isEngaged()&&!currentUtterance)speak();return true;
    }
    if(reply.service){show(reply,false);if(!serviceNavigate(reply))speak();return true;}
    if(reply.navigate){show(reply,false);if(!gotoPublic(reply.navigate,reply.navigate.startsWith(CATALOG)?'catalog':'guide'))speak();return true;}
    return false;
  }
  show({text:welcome()},false);
  async function submitQuestion(q,fromVoice=false){
    q=String(q||'').trim().slice(0,180);if(!q||legacy||!isEngaged()||busy)return;
    pendingArrival=false;const id=++requestId;busy=true;if(micEnabled)minimizeVoice();stopVoice();stopMic();send.disabled=true;input.blur();notice.textContent='';
    show({text:'Sto controllando…'},false);syncMicUI();
    let reply;try{reply=await answer(q,onHome);}catch{reply={text:'Non riesco a rispondere ora. Riprova.'};}
    if(id!==requestId)return;
    busy=false;send.disabled=false;input.value='';
    if(reply.filters&&lastCatalog)remember(reply.filters,lastCatalog);
    if(isEngaged()){rememberOpen(true);if(!executeReply(reply,fromVoice))show(reply);}else show(reply,false);
    syncMicUI();scheduleMic();
  }
  form.addEventListener('submit',e=>{e.preventDefault();if(e.isTrusted!==false&&speechEnabled)resumeVoiceContext(true);return submitQuestion(input.value);});
  input.addEventListener('focus',()=>{stopMic();});
  input.addEventListener('blur',()=>scheduleMic());
  function isOpen(){return onHome?panel.classList.contains('is-open'):opened;}
  function isEngaged(){return isOpen()||(micEnabled&&desiredOpen);}
  function minimizeVoice(){
    settingsOpen=false;
    if(isOpen()){
      if(onHome)window.chiudiAssistenteGuidato?.();
      else setGeneric(false);
    }
    syncMicUI();
  }
  function onPanelToggle(open){
    suspended=false;hideInvitation();
    if(micEnabled){
      settingsOpen=open;
      rememberOpen(true);
      if(open)setCompact(false);
      scheduleMic();
      return;
    }
    rememberOpen(open);
    if(open){setCompact(false);speak(retryVoice||welcome());}
    else{pendingArrival=false;stopVoice();disableMic();}
  }
  function setGeneric(open,user=false){
    opened=open;panel.hidden=!open;launcher.setAttribute('aria-expanded',String(open));
    if(user){onPanelToggle(open);if(open)close.focus({preventScroll:true});else launcher.focus({preventScroll:true});}
  }
  function restoreVisual(){
    if(micEnabled&&!settingsOpen){minimizeVoice();return;}
    if(onHome){if(!isOpen())window.apriAssistenteGuidato?.('',false);}
    else if(!isOpen())setGeneric(true);
    setCompact(!settingsOpen);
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
  function hideForModal(){
    const modal=[...document.querySelectorAll('[aria-modal="true"],dialog[open]')].some(el=>el!==panel&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
    const active=document.activeElement;
    const menuOpen=!!document.querySelector('#ol-menu-backdrop.is-open');
    const cookieOpen=[...document.querySelectorAll('#iubenda-cs-banner .iubenda-cs-content button')].some(visible);
    const editing=active&&!panel.contains(active)&&active.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable="true"]');
    const previousBlocked=blocked;blocked=modal||menuOpen||cookieOpen||editing||document.body.classList.contains('mobile-pdf-status-visible')||document.body.classList.contains('lead-modal-visible')||document.body.classList.contains('staff-preview-open');
    document.body.classList.toggle('oli-blocked',!legacy&&blocked);
    if(!legacy&&blocked){
      hideInvitation();stopVoice();stopMic();
      if(desiredOpen)suspended=true;
      if(isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}
    }else if(!legacy&&desiredOpen){
      if(!micEnabled||settingsOpen){if(suspended||!isOpen())restoreVisual();}
      else if(isOpen())minimizeVoice();
      suspended=false;
    }
    const panelVisible=!blocked&&isEngaged();
    if(wasVisible&&!panelVisible){stopVoice();stopMic();}
    wasVisible=panelVisible;
    if(panelVisible&&pendingArrival&&!document.hidden){pendingArrival=false;speak(awaitingAverage?averagePending().spoken:lastSpoken);}
    if(panelVisible&&(previousBlocked||(!recognition&&micTimer===null)))scheduleMic();
  }
  let queued=false;
  const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;hideForModal();});};
  const observers=new MutationObserver(records=>{if(records.some(r=>r.target===panel||r.target===document.body||r.target.matches?.('[aria-modal],dialog,#ol-menu-backdrop')))schedule();});
  observers.observe(document.body,{attributes:true,subtree:true,childList:true,attributeFilter:['class','style','hidden','open','aria-hidden']});
  document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!onHome&&opened){e.preventDefault();setGeneric(false,true);}else if(e.key==='Escape'&&onHome&&panel.contains(e.target))onPanelToggle(false);});
  const resize=()=>{if(window.visualViewport){const v=window.visualViewport;panel.style.setProperty('--oli-vh',v.height+'px');panel.style.setProperty('--oli-keyboard',Math.max(0,window.innerHeight-v.height-v.offsetTop)+'px');}};
  window.visualViewport?.addEventListener('resize',resize);window.visualViewport?.addEventListener('scroll',resize);resize();
  window.addEventListener('pagehide',()=>{navigating=true;stopVoice();stopMic();});
  window.addEventListener('pageshow',e=>{
    navigating=false;
    if(e.persisted){
      micUntil=Number(storage.get(MIC_SESSION)||0);
      desiredOpen=Number(storage.get(OPEN_SESSION)||0)>Date.now()-TTL;
      micEnabled=micSupported&&desiredOpen&&micUntil>Date.now();
      settingsOpen=false;stopMic();
      if(micEnabled)minimizeVoice();
      else if(!desiredOpen&&isOpen()){if(onHome)window.chiudiAssistenteGuidato?.();else setGeneric(false);}
    }
    schedule();scheduleMic();scheduleGreeting(1000);
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){hideInvitation();stopVoice();stopMic();}else{schedule();scheduleMic();scheduleGreeting(1000);}});
  window.OLI2=Object.freeze({
    shouldSuppressPopup:()=>!legacy&&(isOpen()||document.body.classList.contains('mobile-pdf-status-visible')||!!document.activeElement?.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable="true"]')),
    popupShown:()=>{
      if(legacy)return;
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
    if(destination==='rank-average'&&onHome){awaitingAverage=true;show(averagePending(),false);}
    else if(destination==='guide')show({text:arrivedReply||'Ecco la pagina richiesta. Dimmi pure se vuoi approfondire.'},false);
    else if(destination==='catalog')show({text:arrivedReply||'Puoi consultare le offerte qui. Per verificare quanto risparmi, confronta la tua bolletta.',actions:['pdf','contatti']},false);
    else if(destination?.startsWith('service:')||destination?.startsWith('consult:')){
      const [kind,k]=destination.split(':');const service=services[k];
      if(service&&location.pathname===service.path)show({text:kind==='consult'?service.consult:service.text,service:k,consult:kind==='consult',actions:['pv','internet'].includes(k)?[]:['pdf','contatti']},false);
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
      if(rankingCard()){awaitingAverage=false;pendingArrival=false;show(averageReply(),!currentUtterance);scheduleMic();}
      else if(document.getElementById('ol-external-average-status')&&!document.body.classList.contains('ol-landing-average-loading')){
        awaitingAverage=false;pendingArrival=false;show({text:'Il caricamento delle offerte richiede più tempo. Puoi riprovare o caricare la bolletta per un confronto personalizzato.',actions:['media','pdf','contatti']},true);scheduleMic();
      }
    };
    if(results)new MutationObserver(updateAverage).observe(results,{subtree:true,childList:true,attributes:true,attributeFilter:['style','hidden']});
    if(awaitingAverage){updateAverage();setTimeout(updateAverage,31000);}
  }
  syncMicUI();schedule();
  if(desiredOpen&&destination&&lastSpoken&&!['rank','start'].includes(destination)&&(awaitingAverage||!['rank-average','media'].includes(destination)))pendingArrival=true;
  if(desiredOpen&&micEnabled&&!pendingArrival&&!awaitingAverage)scheduleMic();
  scheduleGreeting();
}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
}
