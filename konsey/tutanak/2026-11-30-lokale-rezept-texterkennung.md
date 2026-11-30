# Muster 13 ohne Barcode · 30.11.2026

Melih bat nach Testimporten mit unlesbarem und fehlendem Barcode um eine automatische Erfassung.

## Beschluss

PDF-Textschicht und gedruckte Angaben einer Muster-13-Vorderseite im Browser lesen. Der PDF417-Weg hat Vorrang. Bei Bedarf erkennt ein separater Worker den Text aus den Bildpixeln. Die bevorzugte Darstellung vorhandener Werte ist die bestehende Muster-13-Maske mit Dokumentvorschau und Pflichtbestätigung. Unklare Angaben bleiben offen. Die Praxis wählt den Patienten bewusst aus.

- **fonksiyon-ustasi** · Bestehende Maske, Vorschau, Bestätigung und Speichern wiederverwenden.
- **legal-de** · Separate Worker-CSP mit WASM-Freigabe und gesperrtem Netzwerk. Das Dokument und der unbestätigte Entwurf werden durch den Scanner im Browser gehalten. C5-Entscheidungen für Cloud-OCR bleiben geschlossen.
- **muhalif** · Formular und Seite eindeutig erkennen, Texterkennung begrenzen und abbrechbar machen, Änderungen erneut bestätigen lassen.
- **deger-mi** · Enge erste Fassung für gedrucktes Muster 13. Handschrift, Mehrfacheingabe und schwache Bildqualität bleiben manuelle Fälle.

## Abnahme

Klares Text-PDF ohne Barcode und schräger Scan mit 150 dpi als Positivfälle, 60 dpi und amtlicher Leervordruck als Negativfälle. Barcode-PDFs, alte Fehlerfälle, Abbruch und Speichern mit Bestätigung gegenprüfen. Synthetische Angaben verwenden. Live-Auslieferung benötigt einen gesonderten Auftrag.
