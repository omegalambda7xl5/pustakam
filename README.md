<p align="center"><img src="icons/gate-512.png" width="160" alt="Kakatiya Kala Thoranam with the Thousand Pillar Temple's Nandi"></p>

<h1 align="center">Pustakam</h1>

<p align="center">A reading app for the books in my Google Drive, in Telugu and English.</p>

I keep my books in Google Drive because my phone has no space for them. Pustakam opens them straight from there and saves the ones I read, so they also open without internet. It works in Chrome on a phone or PC, and there is an Android app.

## What it does

- Opens PDF, EPUB, MOBI, AZW3, FB2, CBZ, TXT and DOCX files
- Finds Telugu titles typed in English letters: `mahaprasthanam` finds మహాప్రస్థానం
- Reads books aloud, including scanned Telugu pages
- Makes summaries, chapter notes and quizzes on the device
- Shows one page at a time when a scan holds two, and darkens faded print
- Keeps highlights, notes, bookmarks and a reading history
- Syncs your place in each book between devices through your own Drive
- Comes in 17 looks, five of them drawn for this app: Cheriyal, Muggu, Full tank, Station and Palm leaf

## Android app

Download [Pustakam.apk](https://github.com/omegalambda7xl5/pustakam/raw/main/Pustakam.apk). It needs Android 8 or later.

This is a personal app, so Google sign-in works only for accounts on its test list. Anyone can still open a book file saved on their own phone or PC.

## Files that must stay

| File | Why |
|---|---|
| `config.js` | The website won't start without it. The Client ID inside is meant to be public. |
| `index.html`, `app.css`, `sw.js`, `auth.html`, `manifest.webmanifest` | The website itself |
| `js`, `icons`, `looks`, `packs`, `vendor` | Code, pictures, fonts and the scanned-page reader |
| `LICENSES.txt` | Notices for the free parts the app is built from |

`source.zip` holds the readable code. To change it, unzip it into a new folder beside `packs`, then run `npm install` and `npm run build`. `npm test` checks that nothing broke.

Never add a Google client secret or the app's signing key to this repository.

## Privacy

There is no server behind the app. It contacts only the site it is hosted on and Google, for sign-in and Drive. Book text and summaries stay on the device. Reading places, bookmarks, notes and shelves are saved in a hidden file in your own Drive, and you can switch that off.

The app asks for permission to read Drive. It asks separately before moving duplicate books to Drive's bin.

The PIN lock keeps people out of the app. It does not encrypt saved books.

## Credits

Built with pdf.js, foliate-js, mammoth.js, Tesseract, WordNet and Lucide icons. Their notices are in [LICENSES.txt](LICENSES.txt). The app's own code has no open licence.
