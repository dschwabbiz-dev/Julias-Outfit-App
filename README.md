# Outfit heute

Eine Android-App für Julias Kleiderschrank: Kleidung abfotografieren, von der KI (Claude) erkennen lassen und jeden Tag mit Wunschfarben, Anlass und Wetter ein Outfit vorgeschlagen bekommen.

## App aufs Handy holen

1. Auf dem Handy diese Seite öffnen: **https://github.com/dschwabbiz-dev/julias-outfit-app/releases/latest**
2. `Outfit-heute.apk` antippen und herunterladen.
3. Die Datei öffnen. Beim ersten Mal fragt Android, ob der Browser Apps installieren darf: erlauben („Unbekannte Apps installieren“).
4. App öffnen, oben auf das Zahnrad tippen und den API-Schlüssel von console.anthropic.com eintragen.

Für ein Update einfach die neue APK genauso installieren; der Kleiderschrank bleibt erhalten.

## Wie es funktioniert

- Kleiderschrank und Fotos werden nur auf dem Handy gespeichert (IndexedDB in der App).
- Die KI-Anfragen gehen direkt vom Handy an die Anthropic-API, mit dem eigenen Schlüssel der Person (`src/ai.js`, Modell `claude-opus-5-5`).
- Bei jedem Push auf `main` baut GitHub Actions die APK (`.github/workflows/android.yml`) und stellt sie als Release „app“ bereit.

## Entwickeln

```bash
npm install
npm run dev            # Web-Version im Browser
npm run android:sync   # Web-Version bauen und in das Android-Projekt kopieren
```

Die App ist mit [Capacitor](https://capacitorjs.com) gebaut. Der Signier-Schlüssel `android/app/outfit-heute.keystore` liegt bewusst im Repository, damit jede neue APK als Update über die alte installiert werden kann. Er ist kein Geheimnis und dient nur dieser privaten App.
