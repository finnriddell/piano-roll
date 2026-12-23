# Piano roll

A small static web app for practising piano: falling notes beside scrolling sheet music, with a piano sound. Load your own MusicXML, MIDI or (vector) PDF scores; they are stored only on your device.

Open it in Safari on iPhone, then Share > Add to Home Screen.

No build step, no server. Serve this folder with any static host (it is deployed with GitHub Pages).

Once opened, it works offline (`sw.js` saves every file up front). When you change a file, raise `V` in `sw.js`; when you add one, list it there too.

## Credits
- Font: Schibsted Grotesk, SIL Open Font License 1.1.
- Piano samples: Salamander Grand Piano (Alexander Holm), CC BY 3.0.
- Sheet music rendering: OpenSheetMusicDisplay. PDF reading: pdf.js.
- Bundled scores are public-domain compositions; several are encoded by the dacapo project (MIT).
