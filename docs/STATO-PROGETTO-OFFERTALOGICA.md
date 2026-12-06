# Stato progetto OffertaLogica

Aggiornato: 2026-12-06

## Architettura attiva

- Frontend statico in `public/`.
- 12 funzioni Vercel in `api/`.
- Redis/Upstash per OTP e stato temporaneo.
- Supabase per clienti, eventi e archivio PDF privato.
- OTP via email per selezione/offerta alternativa, consulenza e richiesta di assistenza; SMS per i percorsi che lo prevedono.
- Lettura nativa del PDF con modello OpenAI configurabile.
- Catalogo ARERA separato dai metadati commerciali partner.

## Lettore bollette

Il percorso attivo e esclusivamente:

`api/analyze-pdf.js` -> `lib/pdfPureAiReader.js`

Il PDF originale viene inviato al modello. Non sono attivi parser regex, OCR o
shadow reader. Restano separati:

- validazione del file;
- normalizzazione e contratto dati;
- stato e verificabilita dei campi;
- diagnostica;
- archivio PDF di test;
- autocompilazione frontend dopo conferma.

## Calcolatore e offerte

- Quando disponibili, i consumi reali dell'utente guidano il confronto.
- Filtri fisso/variabile e dual/separate non vanno sostituiti automaticamente.
- Le vere dual provengono dal catalogo dual ARERA.
- Le offerte partner restano distinte dalle offerte con consulente.
- Il catalogo ARERA fornisce dati economici; il catalogo partner aggiunge link,
  logo, stato commerciale e tracciamento.
- Le regole di accesso alle card e ai dati riservati sono definite nel frontend e nelle API correnti. Verificarle sul branch prima di modificare il flusso.

## Sicurezza e consensi

- Il consenso privacy abilita confronto e gestione richiesta.
- Il consenso partner precede la trasmissione a fornitore o partner.
- Chiavi OpenAI, Supabase service role, Redis e provider OTP sono server-side.
- Il percorso consulente verifica l'email prima di registrare la richiesta e comunicare il riferimento pratica.
- L'archivio PDF e privato, facoltativo e soggetto a retention.
- Gli eventi analytics non devono contenere dati personali o testo della
  bolletta.

## Procedure operative

- Aggiornamento ARERA: `scripts/update-arera-menu.py`.
- Verifica ambiente: `npm run lint`.
- Suite Node: `npm test`.
- Suite Python ARERA: `npm run test:python`.
- Verifica offerte: `npm run verify:offers`.
- Pannelli staff: `staff-leads.html`, `staff-analytics.html`,
  `staff-pdf.html`.

## Vincoli

- Mantenere esattamente 12 file in `api/`.
- Non modificare motore, aggiornamenti automatici o infrastruttura senza autorizzazione specifica. Non pubblicare durante audit o test senza autorizzazione.
- Non caricare uno ZIP completo su `main` senza confrontare prima i file ARERA.
- Ogni modifica deve dichiarare cosa cambia, cosa non cambia e come viene
  verificata.

## Report e documentazione

I report di audit e ranking generati dagli script vanno rigenerati sui dati correnti prima di usarli come prova di verifica; gli esiti storici restano consultabili nella cronologia Git. Le altre guide in `docs/` devono essere confrontate con il codice attuale prima di applicare istruzioni operative.
