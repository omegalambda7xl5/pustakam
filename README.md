<img src="icons/gate-512.png" width="168" alt="The Kakatiya Kala Thoranam of Warangal with the Thousand Pillar Temple's Nandi inside it">

# Pustakam

A reading app for the books in your Google Drive. It runs in Chrome on your Android phone and on your PC, installs with its own icon, and works offline for any book you have opened or marked **Keep offline**.

- Reads PDF, EPUB, MOBI, AZW, AZW3, FB2, CBZ, TXT and DOCX. DJVU, CBR, DOC and RTF files show up in the list and open in Google Drive.
- Reads any of them aloud, scanned Telugu pages included, and marks the sentence it is on.
- Reads a book for you and gives the main points, chapter notes, topics, people, dates, meanings and a quiz. This happens on your phone. No page of any book is sent to anyone.
- Finds your books by title in Telugu or in English letters (`mahaprasthanam` finds మహాప్రస్థానం), even offline.
- Opens big PDFs while they are still downloading, and saves them for next time.
- Keeps your page, highlights, notes, shelves and goals the same on your phone and PC through one small hidden file in your own Drive.
- Has no server. Your phone talks to Google directly, and the app can only *read* your Drive. The one exception is deleting copies of books: for that it asks Google for permission each time, moves them to Drive's bin and gives the permission up again.

**New in 4.1:** scans that hold two book pages side by side can be shown one page at a time, faded print gets black words on white paper, scrolling and going back are quicker, an A to Z strip runs beside long shelves, read aloud can repeat a sentence or pause after each one, and every book has a page about your time with it.

Setup takes about 15 minutes and you only do it once: put the app on GitHub Pages (free hosting), and create a Google "Client ID" so the app is allowed to read your Drive.

---

## Step 1. Put the app on GitHub Pages

1. Sign in at **github.com** (create a free account if you don't have one).
2. Click **+** (top right) → **New repository**. Name it `pustakam`, choose **Public**, and click **Create repository**. (GitHub Pages is free only for public repositories. Your books are not in it, only the app's code.)
3. On the new, empty repository page, click **uploading an existing file**.
4. Unzip `pustakam.zip` on your PC. Open the `pustakam` folder, select **everything inside it** (Ctrl+A, including the `vendor`, `js` and `icons` folders and the small `.nojekyll` file) and drag it all into the GitHub page. Wait for the files to finish uploading, then click **Commit changes**.
5. Go to **Settings → Pages**. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose **main** and **/ (root)**, and click **Save**.
6. After a minute or two, your app is live at:
   `https://YOUR-GITHUB-USERNAME.github.io/pustakam/`

## Step 2. Create your Google Client ID

Use the same Google account that holds your books.

1. Open **console.cloud.google.com**. At the top, click the project picker → **New project**, name it `Pustakam`, and click **Create**. Make sure the new project is selected.
2. Turn on the Drive API: open **APIs & Services → Library**, search for **Google Drive API**, open it and click **Enable**.
3. Open **Google Auth Platform** (search for it in the top search bar) and click **Get started**:
   - App name: `Pustakam`. User support email: your Gmail.
   - Audience: **External**.
   - Contact email: your Gmail. Agree to the policy and click **Create**.
4. Go to **Audience → Test users → Add users**, add your own Gmail address and save. (The app stays in "Testing", which is fine for personal use.)
5. Go to **Clients → Create client**:
   - Application type: **Web application**. Name: `Pustakam web`.
   - Under **Authorized JavaScript origins**, click **Add URI** and enter exactly
     `https://YOUR-GITHUB-USERNAME.github.io`
     (no `/pustakam` at the end, no slash). The app's setup screen shows this address too.
   - You don't need any redirect URIs. Click **Create**.
6. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). You don't need the client secret.

Google says changes here can take from 5 minutes to a few hours to start working.

> If the console offers **Personal mode** (a quick setup for an app only you will use), you can try that instead of steps 3 to 5. If you do, you still need a Web application client with the origin above.

## Step 3. Give the app your Client ID

Do this once, in GitHub, so every device gets it automatically:

1. In your `pustakam` repository, open `config.js` and click the pencil (Edit).
2. Paste your Client ID between the quotes on the line `export const CLIENT_ID = ''`.
3. Click **Commit changes**. Wait a minute for the site to update.

(Or skip this and paste the ID into the app's setup screen. Then you have to paste it on each device.)

## Step 4. Install it on your phone and PC

**Android phone:** open `https://YOUR-GITHUB-USERNAME.github.io/pustakam/` in Chrome, tap **⋮ → Add to Home screen** (or **Install app**), then **Install**.

**Windows PC:** open the same address in Chrome or Edge and click the install icon at the right end of the address bar.

## Step 5. First run

1. Open Pustakam and tap **Connect Google Drive**. Pick your account.
2. Google will say the app isn't verified (because you made it yourself). Tap **Continue** (or **Advanced → Go to Pustakam**), then allow access.
3. Open the **Drive** tab → **My Drive**, go into a folder with books (for example *Books* or *Telugu Books*) and tap **Add to library**. Do this for each top-level book folder. Subfolders are included automatically. Scanning thousands of books takes a minute or two.
4. Go back to **Library** and search or browse.

## Everyday use

**Library**

- Tap a book to open it. Long-press it for Read, Listen, Summary, Shelf, Keep offline, Mark as finished and Open in Google Drive.
- Before a trip: long-press a book and choose **Keep offline**, or open a folder in the Drive tab and keep all of it. The Offline tab shows what is saved, and has one button that downloads the dictionary and the scanned-page reader.
- **Filter** narrows the list by unread, Telugu, PDF, already on this device, or possible copies. The shuffle button picks a book for you.
- New books you add to those folders in Drive appear by themselves the next time you open the app.

**Reading** (tap the middle of the page to show the buttons)

- **Contents** has chapters, bookmarks, notes and small pictures of every page. If a PDF has no chapter list, the app looks for the headings and makes one.
- **Search** finds words inside the book. A scanned book can be searched once its pages have been read (see Summary).
- **Listen** reads aloud from the top of the page. Pause, skip a sentence or a chapter, change speed and voice, set a sleep timer. Page numbers and running heads are left out. For Telugu, install the voice once on your phone: Settings, Text-to-speech, Speech Services by Google, Install voice data, Telugu.
- **Summary** has five tabs: Points, Chapters, Topics, Ask and Quiz. Every point has a page number you can tap. On scanned books it first reads the words from the pictures, which takes a few seconds a page; you can choose a quick look or the whole book, and keep using the phone while it works.
- **Display** changes page colour, brightness, warm light, fonts, spacing, margins, scrolling or swiping, and plain text for small screens. Each book remembers its own settings.
- Long-press a word, drag, and pick a colour to highlight it. The same bar has Note, Meaning, Translate, Listen, Copy and Find.
- The menu at the top right has speed reading, auto-scroll, a reading ruler, full screen and rotation lock.

**Notes tab.** All highlights, notes and saved words from every book, a short daily review of what you marked, and a button that saves everything as a Word file.

**Reading history.** Tap the minutes under your library's name (or Settings, **Reading history**). It shows today against your goal, this week, the last 18 weeks and the books you spent most time with. Tap a day to see its minutes.

**Icon and opening.** The icon is the Kakatiya Kala Thoranam from Warangal Fort with the Nandi of the Thousand Pillar Temple sitting in it, painted the way Cheriyal scrolls are: red ground, flat colours, dark brush outlines. The Nandi's horns and ear, broken on the real one, are whole here. Two bathukammas stand beside the pillars, a palapitta flies through, and the ground is a Pochampally saree border. When the app starts, the gate opens into your library. It takes about a second and a half, or under a second if you were in the app within the last half hour. Tap to skip it, or switch it off under **Settings, Opening gate**.

**The border.** An open book stands inside the same gate: the beam with its swans and lotus buds across the top, pillars down the sides, and a Nandi in each lower corner with the page number between them. Tap the right Nandi to go on and the left one to go back. Swipes that start on the border move the page as usual. On a wide screen you see the whole monument, with both pillars and the curved brackets. On dark pages the gold dims and the Nandis turn grey. To read without it, tap **Display** and switch off **Kakatiya border**.

**Looks.** Settings has 17. Five were drawn for this app and change as you read:

- *Cheriyal*: every cover is a line drawing in the style of a Cheriyal scroll, and reading paints it in from the left. The garland at the top gets one marigold for each minute you read today.
- *Muggu*: every book has its own muggu, and the line is drawn as far as you have read. It is filled with colour when you finish. The one at the top is today's, and it is done when you reach your daily goal.
- *Full tank*: books stand in water as deep as you have read them. The gauge at the top is today's reading.
- *Station*: a station name board in three scripts, books as enamel plates with the line you have travelled, and the list as a departures board.
- *Palm leaf*: a tied manuscript. Ink fills each title from the left as you read.

**On a laptop.** Drag a book onto the window, or right-click a file and open it with Pustakam. Arrows, Space and Page Up/Down turn pages, **B** bookmarks, **F** is full screen, **/** searches, **?** lists all keys, **Esc** goes back.

**"Reconnect Drive".** Without a server, Google signs the app out every hour. Tap the button when it appears; a Google window flashes for a second. Books on your device never need this.

## Privacy

Your browser is told which addresses this app may contact, and it refuses all others: this site, Google sign-in and Google Drive. That holds even for a book with hidden code inside it. Settings, **Privacy** shows every request made since you opened the app.

Books, recognised text, summaries and notes stay in the browser on your device. Only your reading places, bookmarks, notes, shelves and goals go to a hidden file in your own Drive, and you can switch that off. Camera, microphone, location, USB and motion sensors are switched off inside the app. You can add a PIN or your fingerprint.

A PIN keeps people out of the app on your phone. It does not encrypt the files on the phone's storage.

## Before you share it

The site is public, so anyone with the address can open the app. Without being on your list of test users they can't sign in to Google with it, and your books, notes and library list are never on the site.

- Keep books, scans, book covers and shared Drive links out of the repository, screenshots included.
- Leave `LICENSES.txt` where it is, also inside an APK. The free parts this app is built from ask for their notices to travel with it.
- Don't use Google's logo for the app, or write that Google made or approved it.
- The Client ID in `config.js` is meant to be public. The client *secret* is not: never put it in a file here.
- While the Google project says *Testing*, only the people under **Audience, Test users** can sign in, 100 at most. Opening it to everybody needs a review by Google, because the app reads Drive files.
- If you make an APK, keep its signing key file on your own computer. Whoever has that key can publish updates as you.
- Before giving an APK to others, look at Android's rules for registered developers: [developer.android.com/developer-verification](https://developer.android.com/developer-verification).

The app's own code has no open licence. If you want others to reuse it, add a licence file of your choice.

## Updating the app

1. Unzip the new version on your PC and open the `pustakam` folder inside it.
2. In your GitHub repository: **Add file → Upload files**. Select everything inside the folder (Ctrl+A), drag it in, wait for the list to finish, then **Commit changes**.
3. After a minute or two, open the app while online. It says **A new version is ready**. Tap **Update**. Your library, pages, notes and downloads stay.

## If something goes wrong

| What you see | What to do |
|---|---|
| `Error 400: origin_mismatch` | The address under *Authorized JavaScript origins* must be exactly `https://YOUR-GITHUB-USERNAME.github.io`. Fix it, wait a few minutes, try again. |
| `Access blocked` or `access_denied` | Add your Gmail under **Audience → Test users** in Google Cloud. |
| Sign-in window doesn't open | Allow pop-ups for the site in Chrome's site settings. |
| A book won't open offline | It was never downloaded on this device. Open it once while online, or use **Keep offline**. |
| A PDF opens slowly | If Google refuses to send a file in parts, the app downloads the whole file first. After that it opens from the phone. |
| The home-screen icon is still the old one | Chrome looks for a new icon about once a day when you open the app, and changes it later, while the phone is charging on Wi-Fi. It may ask you to accept it. To do it sooner, type `chrome://webapks` in Chrome's address bar, find Pustakam, tap **Update**, and close the app. |
| No Telugu voice | Install Telugu under Speech Services by Google on the phone, then reopen the app. |
| "Reading scanned pages" is slow | It is your phone doing the work. Leave the screen on, or let it finish a few pages at a time; it keeps what it has read. |

## The Android app (Pustakam.apk)

From 4.0 there is also a real Android app, for Android 8 and later. It is the same Pustakam without a browser: it signs in with the Google account on the phone and stays signed in, reads aloud with the screen off, shows the player on the lock screen, and has three home-screen widgets, volume buttons that turn pages, a reading reminder and fingerprint lock.

1. [Download Pustakam.apk](https://github.com/omegalambda7xl5/pustakam/raw/main/Pustakam.apk) on the phone, open it and allow the install when Android asks.
2. Tell Google about the app, once. In Google Cloud, in the same project as your web client, choose **Clients**, **Create client**, **Android**. Package name: `app.pustakam.reader`. The SHA-1 fingerprint is shown in the app when sign-in fails, and under Settings, On this phone.
3. Wait five minutes, open the app and tap **Connect Google Drive**.

Folders, reading places, notes and shelves come over through your Drive. Books saved in the browser version have to be saved again.

It can only reach `www.googleapis.com`. `droid/` in `source.zip` holds its source, and `droid/build.sh` builds it. The signing key is not in there, and must never be put on GitHub: whoever has it can publish a fake update.

## Changing the code

`source.zip` in this folder has the readable source. Unzip it into a new folder next to `packs`, open that folder in a terminal, and run `npm install`, then `npm run build`. The finished site is written to `dist`. The icon and the opening are painted by the scripts in `build/icon` (`python3 export.py ../../src/icons`; it needs Pillow and `rsvg-convert`). `build/make_looks.py` writes the classic looks, `build/cheri.py` draws the Cheriyal covers, and `build/licenses.py` writes `LICENSES.txt`.

---

Made with pdf.js, foliate-js, mammoth.js, Tesseract, WordNet, Lucide icons and open fonts. `LICENSES.txt` has the details.
