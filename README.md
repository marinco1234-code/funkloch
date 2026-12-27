# Funkloch

Private Offline-Musik-App fürs iPhone (Web-App für den Home-Bildschirm).

- `docs/` ist die fertige App. Diesen Ordner muss der Webserver ausliefern.
- `src/app.js` ist der Quellcode. Nach Änderungen: `npm install && npm run build`
  und in `docs/sw.js` die Nummer bei `CACHE` erhöhen.

Die Musik liegt nur auf dem Gerät (IndexedDB), nie in diesem Repo.
Löscht man das Icon vom Home-Bildschirm, ist sie in der App weg.
