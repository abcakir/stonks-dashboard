# Stonks – persönliches Aktien-Dashboard

Stonks zeigt US-Aktien, ETFs und Bitcoin in USD mit Marktdaten von Alpaca. Beim Öffnen ist NVIDIA im Monatschart ausgewählt. Die App hat keine Anmeldung, keine Orderfunktionen und keinen Zugriff auf Kontostände oder Positionen. Alle Alpaca-HTTP-Aufrufe verwenden GET.

## Schlüssel eintragen und starten

Voraussetzung ist Docker Desktop mit Linux-Containern und aktuellem Docker Compose. Beide Dienste laufen in Docker. Eine lokale Node.js- oder Datenbankinstallation ist nicht nötig.

1. Öffne den Projektordner in PowerShell. Auf diesem Rechner ist das `C:\Users\busin\Desktop\stonks-dashboard`.
2. Öffne **`.env` direkt neben `compose.yaml`**. Falls die Datei nach einem frischen Klonen fehlt, erstelle sie einmal mit `Copy-Item .env.example .env`.
3. Trage die Key ID und den zugehörigen Secret Key aus deinem Alpaca-Dashboard jeweils direkt hinter dem Gleichheitszeichen ein. Für Paper-Schlüssel bleibt `ALPACA_ENV=paper` eingestellt. Nur bei Schlüsseln der Live-Umgebung setzt du `ALPACA_ENV=live`. Das wählt den Host für Börsenkalender, Uhr und Wertpapierverzeichnis. Auch dann bleibt der Zugriff ausschließlich lesend.

```dotenv
APCA_API_KEY_ID=
APCA_API_SECRET_KEY=
ALPACA_ENV=paper
```

4. Speichere die Datei und führe im Projektordner diesen Befehl aus, auch nach jeder Schlüsseländerung.

```powershell
docker compose up --build -d
```

5. Öffne [localhost:5173](http://localhost:5173). Die [Statusseite des Backends](http://localhost:3000/api/health) zeigt unter `configured`, ob beide Werte gesetzt sind. Die Authentifizierung prüft Alpaca beim Datenabruf. Bei ungültigen Werten zeigt das Dashboard eine Meldung.

Die echte `.env` ist von Git und vom Docker-Build ausgeschlossen. Compose übergibt die beiden Werte ausschließlich an das Backend. Die Vorlage `.env.example` bleibt leer. Verwende keine `VITE_*`-Variablen für Zugangsdaten. Teile weder die `.env` noch die Ausgabe von `docker compose config` oder `docker inspect`, da diese Werte enthalten können.

## Bedienung

- Die Suche findet aktive US-Wertpapiere und Bitcoin über Ticker und Namen. Tippe `/` oder `Strg+K` und wähle mit den Pfeiltasten und Eingabe einen Treffer. Ohne Suchbegriff erscheinen die bereits geladenen Werte.
- Klicke auf das **Plus neben „Watchlist“**, suche nach Name oder Ticker und wähle „Hinzufügen“ oder drücke die Eingabetaste. Der Wert wird direkt gespeichert und in der Liste hervorgehoben. Bereits gespeicherte Treffer tragen einen Haken.
- Bei **Standard** kannst du die Zeilen mit der Maus verschieben. Auf dem Touchscreen ziehst du am Logo oder am Griff daneben. Mit der Tastatur fokussierst du eine Zeile und drückst **Alt + ↑** oder **Alt + ↓**. Die Reihenfolge bleibt in SQLite gespeichert, auch wenn du zwischendurch nach Ticker, Gewinnern oder Verlierern sortierst.
- Die normale Suche öffnet den Chart. Mit dem Lesezeichen neben dem Namen nimmst du einen Wert in die Watchlist auf oder entfernst ihn. Die Auswahl bleibt in SQLite gespeichert. Auf kleinen Bildschirmen öffnet das Menü die Liste. Sonne und Mond schalten das Farbschema um.
- Die Standardliste enthält unter anderem Anthropic (`ANT`), Micron (`MU`), Cloudflare (`NET`), SpaceX (`SPCX`) und Bitcoin (`BTC/USD`). Für den S&P 500 und den Nasdaq 100 zeigt die App die ETF-Kurse von `SPY` und `QQQ` in USD. Der FTSE All-World ist nicht enthalten.
- Die Watchlist zeigt die Änderung zum vorigen Handelsschluss. Im Chart ist der erste Kurs des gewählten Zeitraums die 0-%-Linie. YTD beginnt beim letzten Schlusskurs des Vorjahres, soweit verfügbar.
- Neben dem USD-Kurs siehst du den ungefähren Euro-Gegenwert samt Datum des [EZB-Referenzkurses](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.de.html). Beim Bewegen über den Chart wird auch der historische USD-Wert mit dem zuletzt verfügbaren EZB-Tageskurs umgerechnet. Der Devisenkurs ist kein Echtzeitkurs. Das Backend teilt den USD-Betrag durch den Kurs in USD je Euro und speichert den Tageskurs in SQLite. Bei Ausfall kennzeichnet es den gespeicherten Stand oder meldet den fehlenden Wechselkurs.
- Beim Überfahren der Linie siehst du die Uhrzeit, den Kurs und die prozentuale Änderung. Alle Uhrzeiten werden in deutscher Ortszeit (`Europe/Berlin`) dargestellt. Intraday-Balken tragen die Startzeit ihres Intervalls, abgeschlossene Tagesbalken die Schlusszeit der Börse. Bei Live-Updates gilt die Zeit des letzten empfangenen Geschäfts.
- Zoome per Mausrad oder mit zwei Fingern und ziehe den Chart zum Verschieben. Ein Doppelklick setzt die Ansicht zurück. Unter dem Chart schaltest du Volumen und Großansicht ein. `Esc` verlässt die Großansicht.

## Top 50 nach Marktkapitalisierung

Über **Top 50** neben dem Marktstatus öffnest du die [weltweite Rangliste](http://localhost:5173/#top-50). Rechts daneben wechselst du zu den [USA](http://localhost:5173/#top-50/usa). Der Filter durchsucht Namen, Ticker, Land und Börsenplatz. Klicke auf eine Spaltenüberschrift, um die Reihenfolge zu ändern. Die Rangnummer bezieht sich immer auf den Börsenwert.

- Unternehmen mit passendem US-Listing lassen sich direkt im Chart öffnen und über das Lesezeichen in der Watchlist speichern. Der Aufruf der Rangliste allein ändert die Watchlist nicht.
- Rang und Börsenwert stammen aus den öffentlichen Tabellen von [CompaniesMarketCap für die USA](https://companiesmarketcap.com/usa/largest-companies-in-the-usa-by-market-cap/) und [weltweit](https://companiesmarketcap.com/). Die Quelle aktualisiert die Rangfolge täglich. Das Backend prüft die Liste bei Nutzung alle sechs Stunden und speichert sie in SQLite. „Abgerufen am“ bezeichnet den Zeitpunkt dieses Abrufs.
- Für US-Listings liefert Alpaca die splitbereinigten Tagesbalken gesammelt über IEX. Die Seite aktualisiert die Kurse während des Haupthandels ungefähr einmal pro Minute und benötigt dafür keine zusätzlichen WebSocket-Abos. Die Kurse können vom Dashboard abweichen, da dieses auch Vor- und Nachbörse zeigt. Das Volumen umfasst nur IEX. Der Vergleich über 21 Handelstage benötigt 22 Tageskurse.
- Ein Stern am Kurs kennzeichnet den verzögerten USD-Kurs aus der Rangliste, falls IEX keine Daten liefert. Fehlende Kennzahlen erscheinen als Strich. Bei Ausfällen bleibt der letzte gespeicherte Stand mit Hinweis verfügbar.

## Daten und Aktualisierung

Der kostenlose [Alpaca-Basic-Tarif](https://docs.alpaca.markets/us/docs/about-market-data-api) liefert US-Echtzeitkurse über IEX. IEX ist ein einzelner Handelsplatz. Preise und insbesondere Volumen können von konsolidierten US-Börsendaten abweichen.

An US-Handelstagen zeigt das Dashboard für Aktien und ETFs das Zeitfenster **07:30 bis 23:00 Uhr deutscher Zeit**. Die Ansicht `1T` nennt die Grenzen für Vorbörse, Haupthandel und Nachbörse. Üblicherweise läuft der Haupthandel von 15:30 bis 22:00 Uhr. Während der unterschiedlichen Zeitumstellungen in den USA und Europa und an verkürzten Handelstagen gelten die tatsächlichen Börsenzeiten laut Alpaca-Kalender.

- Vor und nach dem Haupthandel ergänzen konsolidierte SIP-Kurse die IEX-Daten. [Alpaca Basic erlaubt SIP-Abfragen mit mindestens 15 Minuten Verzögerung](https://docs.alpaca.markets/us/docs/market-data-faq). Eine Uhr in der Watchlist und ein Hinweis beim Kurs markieren die laufende Verzögerung. Der erste SIP-Minutenbalken ab 07:30 ist frühestens gegen 07:46 sichtbar. Sobald die letzten Daten für das Zeitfenster vorliegen, steht am geschlossenen Markt „Letzter Kurs“ mit Quelle und Zeitstempel. Ein neuerer IEX-Abschluss ersetzt einen älteren SIP-Kurs sofort. Für Minuten ohne Umsatz wird kein Kurs erfunden.
- `1T`, `1W`, `1M` und `3M` zeigen die erweiterten Zeiten. Für längere Zeiträume bleiben die historischen Tagesbalken auf Basis des regulären IEX-Handels erhalten. Der letzte Punkt folgt dem aktuellsten verfügbaren Kurs. Nach Handelsschluss steht der letzte reguläre IEX-Kurs zusätzlich unter „Schluss (IEX)“. Tageshoch, Tagestief und Volumen umfassen bei den US-Werten die angezeigten Zeitfenster mit den jeweils verwendeten Datenquellen.

| Zeitraum | Auflösung | Beginn |
| --- | --- | --- |
| 1T | 1 Minute | Aktuelle oder letzte abgeschlossene Handelssitzung |
| 1W | 5 Minuten | Beginn der letzten fünf Handelstage |
| 1M | 15 Minuten | Vor einem Kalendermonat |
| 3M | 30 Minuten | Vor drei Kalendermonaten |
| 6M | 1 Tag | Vor sechs Kalendermonaten |
| YTD | 1 Tag | Letzter Handelsschluss im Vorjahr |
| 1J und 5J | 1 Tag | Vor einem bzw. fünf Jahren |
| MAX | 1 Tag | Verfügbare IEX-Historie ab 2016 bzw. späterem Börsenstart |

**Bitcoin** nutzt rund um die Uhr die Alpaca-Endpunkte für Krypto-Kursbalken und Snapshots sowie einen eigenen [Krypto-WebSocket](https://docs.alpaca.markets/us/docs/real-time-crypto-pricing-data). Das Abo belegt keinen IEX-Platz. `1T` umfasst die vergangenen 24 Stunden, `1W` die vergangenen sieben Kalendertage und `MAX` die verfügbare Bitcoin-Historie. Für die Tageswerte und den Vergleich zum Vortag gilt Mitternacht UTC. Die Anzeige bleibt in deutscher Ortszeit. Das Volumen ist in BTC angegeben.

### US-Aktien und ETFs

- Die [Historical Bars API](https://docs.alpaca.markets/us/reference/stockbars) liefert splitbereinigte Kurse und Volumina. Das Backend folgt allen Seitentokens und speichert erst das vollständige Ergebnis. [Latest Trades](https://docs.alpaca.markets/us/reference/stocklatesttrades-1) ergänzt die Kursbalken um das letzte verfügbare IEX-Geschäft. Bei unterbrochenem Stream, einem SIP-Kurs oder mehr als zehn Sekunden ohne aktuellen IEX-Kurs prüft das Backend im Handelsfenster alle fünf Sekunden per Sammelabfrage, ob ein neuerer IEX-Abschluss vorliegt. Das Intervall garantiert keinen Umsatz.
- [Market Clock](https://docs.alpaca.markets/us/reference/legacyclock) und [Handelskalender](https://docs.alpaca.markets/us/reference/legacycalendar) berücksichtigen Wochenenden, Feiertage, verkürzte Tage und US-Sommerzeit. Bei geschlossenem Markt bleibt die letzte Handelssitzung sichtbar. Ohne bestätigten Status steht dort „Markt unbekannt“.
- Alle Tabs teilen sich einen [IEX-WebSocket](https://docs.alpaca.markets/us/docs/streaming-market-data) unter `wss://stream.data.alpaca.markets/v2/iex`. Bei mehr als 30 Titeln haben die zuletzt geöffneten Charts Vorrang, danach folgt die Watchlist. Das Backend wartet auf die Bestätigung einer Abmeldung, bevor es Plätze neu belegt. Bei Verbindungsabbruch verbindet es sich mit zunehmenden Wartezeiten erneut.
- Das Backend überträgt die jeweils letzten Kurse per Server-Sent Events an den Browser. Der Chart aktualisiert den letzten Punkt, ohne den Zoom bei jedem Tick zurückzusetzen. Der Browser fragt den Marktstatus und die Watchlist etwa alle 30 Sekunden ab. Historie und Volumen werden regelmäßig mit den REST-Daten abgeglichen. Der lokale Schutz begrenzt die Anwendung auf 180 REST-Anfragen je 60 Sekunden und berücksichtigt HTTP 429.
- Die [US-Aktienliste](https://docs.alpaca.markets/us/reference/get-v2-assets-1) wird bei der Suche geladen und bis zu 24 Stunden lokal gespeichert. OTC-Werte sind ausgeschlossen. Für selten gehandelte Titel kann es bei IEX Datenlücken geben.

## Speicher und Fehlerbehandlung

Nur zwei Container laufen, beide über lokale Loopback-Ports. Das React-Frontend nutzt Vite, Tailwind CSS, Lucide und [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) mit BaselineSeries. Der Copyright-Hinweis steht in [NOTICE](NOTICE). Vite leitet `/api` an Express auf Node.js 24 weiter. Die Firmenzeichen stammen überwiegend von Simple Icons. Das [Micron-Logo](https://commons.wikimedia.org/wiki/File:Micron_Technology_logo_2024.svg) von Micron Technology ist lokal als SVG eingebunden.

Die SQLite-Datei `/data/stock-dashboard.db` im Backend liegt im benannten Volume `dashboard-data`. Sie enthält Watchlist, Wertpapierverzeichnis, Kalender, historische Balken und letzte Kurse. Bei Ausfällen zeigt die App gespeicherte Kurse mit Warnung und Zeitstempel an. Ohne Schlüssel und ohne gespeicherte Daten bleiben die Kursfelder leer. Es gibt keinen Kursgenerator.

| Problem | Vorgehen |
| --- | --- |
| Schlüssel fehlen | Speicherort und Dateiendung prüfen, dann den Startbefehl erneut ausführen. |
| Zugriff verweigert | Zusammengehörige Schlüssel, Umgebung und IEX-Zugang prüfen. |
| Live-Verbindung unterbrochen | Prüfen, ob ein weiteres Programm den Alpaca-Stream belegt. Die App verbindet sich automatisch erneut. |
| Anfragelimit erreicht | Die Sperrfrist abwarten. Regelmäßige Abrufe laufen anschließend weiter. |
| Port belegt | `FRONTEND_PORT` oder `BACKEND_PORT` in `.env` ändern und mit Compose neu starten. |

## Entwicklung und Tests

Die Quellordner sind direkt eingebunden. Vite und Nodemon erkennen Änderungen unter Windows per Polling.

```powershell
docker compose ps
docker compose logs --tail=50
docker compose exec backend npm run typecheck
docker compose exec backend npm test
docker compose exec frontend npm run build
docker compose down
```

Die automatisierten Tests nutzen isolierte Antworten und separate SQLite-Datenbanken. Sie funktionieren ohne Alpaca-Konto. Für einen Ende-zu-Ende-Test mit deinem Konto öffne die Anwendung, suche eine weitere US-Aktie und prüfe Kurs, Zeitstempel und YTD. Kursänderungen erscheinen während der Sitzung, sobald IEX ein Geschäft meldet.

`docker compose down` behält das Volume. **`docker compose down -v` löscht Watchlist und Cache.**
