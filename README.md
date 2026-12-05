# Bouquet ASCII animato

Un grande bouquet fatto solo di caratteri colorati, che cresce nel browser:
la carta compare riga dopo riga, gli steli salgono, le foglie si aprono, i fiori
sbocciano a strati (rose a spirale, peonia, margherite, tulipani), poi arrivano
il fiocco e la dedica. Alla fine il bouquet ondeggia piano.

## Come avviarlo

Il modo più semplice: apri `index.html` con un doppio clic, oppure da PowerShell
(nella cartella del progetto):

```powershell
start index.html
```

In alternativa, con un piccolo server locale (come farà GitHub Pages):

```powershell
python -m http.server 8000
```

e poi apri http://localhost:8000 nel browser.

- **Clic** sul bouquet o **barra spaziatrice**: ricomincia l'animazione.
- **Dedica personalizzata**: aggiungi `?msg=` all'indirizzo, per esempio
  `index.html?msg=buon compleanno`.
- **Fermo immagine** (utile per provare): `?t=12` mostra il fotogramma al secondo 12.

## Musica

La canzone è **`song.mp3`**, in questa cartella. All'apertura la pagina mostra
"tocca per aprire": al primo clic (o tocco, o barra spaziatrice) partono insieme
musica e bouquet, e la musica ricomincia in loop. Si aspetta il clic perché i
browser bloccano l'audio finché il visitatore non interagisce con la pagina.
Senza `song.mp3` la pagina funziona lo stesso, in silenzio.

Attenzione: se pubblichi la pagina su GitHub Pages, chiunque potrà scaricare il
file audio. Usa una canzone che hai il diritto di condividere (tua, o con
licenza libera, per esempio da Pixabay Music o Free Music Archive).

## Come funziona (in breve)

- `bouquet.js` disegna ogni fotogramma in una griglia di 200 × 100 caratteri.
  Ogni oggetto (petalo, foglia, piega della carta) scrive nelle celle che copre,
  dal fondo verso il davanti, come un pittore che dipinge a strati.
- I **contorni** non sono disegnati a mano: dove due parti diverse si toccano,
  la parte davanti sceglie un carattere `( ) / \ | - _` in base alla direzione
  del bordo.
- Le **sfumature** le fa il colore; i caratteri di riempimento sono pochi
  (`@`, `%`, `#`) così le forme restano pulite.
- Le rose sono anelli di petali che si aprono dall'interno verso l'esterno; il
  cuore è fatto di petali "a spirale" che si avvolgono uno sull'altro.
- In cima al file ci sono le liste `FLOWERS`, `LEAVES` e `BABY_BREATH`: cambiando
  posizione (`cx`, `cy`), grandezza (`R`), colori o tempi (`start`) puoi
  ricomporre il bouquet.

## Pubblicarlo su GitHub Pages

La cartella contiene solo file statici (`index.html`, `bouquet.js`, `song.mp3`),
quindi GitHub Pages la può ospitare gratis in un repository pubblico.

1. Su github.com crea un repository pubblico vuoto, per esempio `ascii-bouquet`
   (senza README, senza .gitignore).
2. Da questa cartella:

   ```powershell
   git remote add origin https://github.com/TUO-UTENTE/ascii-bouquet.git
   git push -u origin main
   ```

   Al primo push si apre una finestra per accedere a GitHub.
3. Nel repository: **Settings → Pages → Build and deployment**, Source
   "Deploy from a branch", branch `main`, cartella `/ (root)`, **Save**.
4. Dopo un minuto o due la pagina è online su
   `https://TUO-UTENTE.github.io/ascii-bouquet/`.
