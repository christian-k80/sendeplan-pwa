# Sendeplan-Generator (PWA)

Erzeugt aus einer Titelliste sieben Tages-Playlisten (Montag bis Sonntag).

## Eingabe
**MP3-Ordner** (inkl. Unterordner): ID und ZZW aus dem Dateinamen, Länge aus
der Datei (ausgelegt auf MPEG-1 Layer III mit konstanter Bitrate).

**Oder TXT-Datei:**
Eine Zeile pro Titel: `Dateiname;Länge`
- Dateiname: 11-stellige ID in eckigen Klammern am Ende, z. B.
  `33africa_Cpg Zagreb_[92026002892].mp3`
- Länge: `mm:ss`, `hh:mm:ss` oder Sekunden, optional mit Nachkommastellen

## Ausgabe
- Dateiname: `MJJMMDD.G324` (Endung einstellbar)
- Zeile: `Wochentag;Stunde;Minute;ID`, 1 = Montag, Zeilenende CRLF
- Jeder Tag beginnt um 00:00. Der letzte Titel startet vor 24:00 und darf überlaufen.

## Reihenfolge
Zufällige Rotation: Alle Titel laufen einmal, bevor sich einer wiederholt.
Zwischen zwei Einsätzen liegt mindestens etwa der halbe Titelpool.

## Weihnachtstitel
Dateinamen, die mit `ZZW` beginnen. Je Wochentag einstellbar:
- Zahl ab 1: nach so vielen anderen Titeln folgt ein Weihnachtstitel
- 0: nur Weihnachtstitel
- leer: keine Weihnachtstitel

Beide Gruppen rotieren getrennt.

## Anschluss an die Vorwoche
Beim Herunterladen wird der Rotationsstand der Woche im Browser gespeichert
(nur dieses Gerät und dieser Browser, max. 12 Wochen). Eine spätere Woche
setzt dort fort. "Verlauf löschen" beginnt von vorn.

## Updates
Die App zeigt "Neue Version laden", sobald eine neue Fassung bereitliegt.

## Starten
Die App braucht HTTPS oder localhost (nicht per Doppelklick öffnen):

    python -m http.server 8000

Dann http://localhost:8000 aufrufen. Für den Betrieb z. B. in einen
Unterordner auf GitHub Pages legen. Nach Änderungen die Cache-Version in
`sw.js` hochzählen.
