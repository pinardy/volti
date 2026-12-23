# Volti

A sheet music reader for tablets. Open PDF scores, mark them up, and turn pages by tap, swipe or pedal. It runs entirely in the browser: your scores stay on the device and the app works offline.

The name comes from *volti subito* (V.S.), the marking that tells you to turn the page quickly.

<p align="center">
  <img src="docs/screenshot.png" width="480" alt="Volti on a tablet in portrait: a page of a Bach cello suite with bowings, fingerings, a highlighted passage and the annotation palette">
</p>

## Features

- 📖 **Read**: scores open in tabs, with half-page turns, two-page view, or a scrolling layout with auto-scroll.
- 👆 **Turn pages** by tapping, swiping, a Bluetooth pedal, or turning your head.
- ✏️ **Annotate** with a pen, highlighter, shapes, text and music stamps, using a stylus while your palm rests on the screen. Touch the page with the stylus and it writes at once; the tools float at the bottom, left or right edge, whichever suits your hand. Draw a line, arrow, box or circle and hold still at the end to make it a clean one, press and hold a marking to pick it up and move it, tap the page with two fingers to undo, and pick a colour to recolour whatever is selected. A stylus that hovers shows where and how big the mark will be, and lines can be made fainter with an opacity slider. Longer comments go in notes that fold into a small icon. Text can run over several lines, and with a keyboard every tool has a key (P pen, H highlighter, E eraser, S stamps, T text, L lines and shapes, V select, B copy bars, K jump link, N note, C cut, M bars and letters; 1 to 3 for colours).
- 🗂️ **Layers**: keep your markings, your teacher's and performance notes
  apart, and share them with someone who has the same PDF.
- ✂️ **Edit pages**: crop margins, drag pages into a new order, rotate, delete or insert pages.
- 📥 **Open with Volti**: once installed, open PDFs from the file manager (Chrome or Edge on a computer) or send them from the share sheet (Android). A PDF already in the library opens instead of being added twice.
- 📚 **Library**: search, folders, setlists, bookmarks and jump links for repeats. Covers or a list with every name in full.
- ↩️ **Back** on Android closes what is open (the tools, a panel, a menu) before it leaves the app.
- 🎼 **Try it** without a PDF to hand: a short sample score comes with the app, with its letters and bars marked. **Take the tour** walks through five things on it: turning, marking, going to a letter, fixing a bad page turn and flagging a spot.
- 🆕 **Updates** say when a new version is ready, with a button to reload when it suits you.
- 💡 **Tips** lists every gesture and key (⋯ > Tips, or ? on a keyboard).
- 📷 **Scan** paper music with the camera into a PDF score.
- 🎵 **Practice tools**: metronome, tuner and drone.
- 🔒 **Performance lock**: only page turns work until you unlock it.
- 🎯 **Go to a bar or letter**: mark the rehearsal letters or the first bar of each page once, then “from C” or “bar 112” is a tap or two away (G on a keyboard). Bars in between are worked out.
- ↩ **Back to where you were**: after going to a bar, a bookmark, a search result or any other page, one button returns to the page you left.
- ⏩ **From one piece into the next**: at the end of a score, the first turn says which open score comes next and the second goes there, so a stray tap does not change piece.
- 🧽 **White-out**: paint over what is printed, such as an old fingering or a cue, and write on top. The PDF is not changed, and the eraser brings the print back.
- 🌫️ **Clean up a faint copy**: a switch for each score that shows a grey photocopy with whiter paper and darker notes.
- 🔁 **Replace the PDF** of a score with a corrected part or a cleaner copy. Markings, bookmarks, flags and setlists stay.
- 📤 **Send bars as a picture**: box some bars with Copy bars and send them, markings included, to any chat or mail.
- 🔂 **Play order**: say once which pages are repeated, and every turn forward goes to the next page that is played. No turning back for a repeat, D.S. or coda.
- 🧭 **A map of the piece** along the page slider: rehearsal letters to tap, with flags, bookmarks and cut pages marked.
- ♩ **Tempo marks**: put a tempo where it starts, then tap it while reading to start the metronome at that speed.
- 🖋️ **Your own stamps**: select something you drew, save it as a stamp, and put it down again with one tap in any score.
- ⏭️ **Cuts**: drag a box over what is not played to grey it out. Turning pages skips a page that is cut whole.
- ↪️ **Turn early**: for a page turn that comes while both hands are busy, box the last bars of the page from an earlier rest onward. They also show at the top of the next page, so you turn at the rest and read on.
- 🚩 **Flag it for later**: press and hold a finger where something went wrong. The list of flags, across all your scores, is there to tick off when you practise.
- 🔎 **Find** words in a score: its printed text (when it is not a scan), and the text and notes you wrote. A **magnifying glass** enlarges a cramped passage without zooming the page.
- 🔒 **Password-protected PDFs** open once you give the password. Volti keeps an unlocked copy on the device.
- 💾 **Backup** the whole library to one zip file, export a PDF with the markings drawn in, or print it.

## Run it

Requires Node 20 or newer.

```bash
npm install
npm run dev        # development server
npm run build      # production build in dist/
npm run preview    # serve the production build locally
```

## Put it on a tablet

1. Build, then host the `dist/` folder on any static host with HTTPS.
2. Open the address on the tablet.
3. Install it: Share > Add to Home Screen in Safari, or Install app in Chrome.

On an iPad or iPhone, do this before you add your music. Safari may clear a site's scores after about a week without a visit, which does not happen to an app on the Home Screen, and the Home Screen app has a library of its own that starts empty. To move scores you already added in Safari, back them up there and restore the backup in the app (Library > Backup).

## Your data

Everything is stored in the browser on the device, and nothing syncs. Clearing site data or removing the app deletes it all, so keep a recent backup from Library > Backup.

## Checks

```bash
npx playwright install chromium   # once, for the browser tests
npm run check                     # types, lint, unit tests, build, browser tests
```

Pull requests run the same checks, and a push to `main` is only published once they pass.

## Licence

Volti is under the [MIT licence](LICENSE). It is built on PDF.js (Apache-2.0), pdf-lib (MIT), React (MIT), zustand (MIT), idb (ISC), perfect-freehand (MIT), fflate (MIT), @vladmandic/face-api (MIT, with TensorFlow.js, Apache-2.0).
