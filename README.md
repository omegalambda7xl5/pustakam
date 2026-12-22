# Pustakam

A reading app for the books in your Google Drive. It runs in Chrome on your Android phone and on your PC, installs with its own icon, and works offline for any book you have opened or marked **Keep offline**.

- Reads PDF, EPUB, MOBI, AZW, AZW3, FB2, CBZ, TXT and DOCX. DJVU, CBR, DOC and RTF files show up in the list and open in Google Drive.
- Scans the Drive folders you choose (subfolders included), so all your books can be searched by title, even offline.
- Downloads only the book you open. Recently opened books are kept up to a storage limit you choose (512 MB to start); books you mark **Keep offline** are never removed.
- Remembers your page and syncs it between your phone and PC through a small private file in your own Drive.
- Has no server. Your phone talks to Google directly, and the app can only *read* your Drive. It can't change or delete anything.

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

- **Open a book:** tap it. The first time, it downloads (only that book). After that it opens instantly, even offline.
- **Before a trip:** long-press a book → **Keep offline**, or open a folder in the Drive tab → **Keep offline** to save every book in it.
- **Book menu:** long-press a cover (or tap ⋮ in a list) for Keep offline, Remove from this device, Start from the beginning, and Open in Google Drive.
- **While reading:** tap the middle of the page to show the bars. The **Aa** button changes page colour (Day, Sepia, Night or Auto) and text size, or zoom for PDFs. The list button opens the table of contents. In PDFs, pinch or double-tap to zoom. In EPUB and other ebooks, swipe or tap the left or right edge to turn pages.
- **Change the look:** Settings → **Look** has 12 styles (Liquid Glass, Material 3 Expressive, Aurora, Claymorphism, Neumorphism, Wooden shelf, Bento, Neubrutalism, Editorial, Data-dense, Chrome and AMOLED black). Tap one and the whole app changes at once. Each device keeps its own choice.
- **Bookmarks:** tap the bookmark at the top of the page. See them all with the contents button (next to it), on the **Bookmarks** tab. They sync between your devices.
- **Search inside a book:** contents button → **Search**. Works in PDFs that have real text (not scanned pages), EPUBs and text books.
- **Go to a page:** tap the page number at the bottom left. After any jump, the message at the bottom has **Go back** to return to where you were.
- **Read aloud:** tap the headphones at the bottom. Pause, change the speed or set a sleep timer (15 to 60 minutes) from the small player. For Telugu, install the Telugu voice on your phone: Settings → Text-to-speech → Speech Services by Google → Install voice data.
- **Night reading:** **Aa** has Brightness (dims below your phone's lowest setting), Warm light, Keep screen on and Full screen.
- **Finished books:** reaching the last page marks a book finished (green tick). Long-press a cover to mark or unmark it. Sort by **Last read** to see what you read most recently. Home shows your reading time today and your streak.
- **Open files from outside:** on the laptop, drag a book onto Pustakam, or right-click a file → Open with → Pustakam (after installing it). On Android, share a PDF or EPUB from WhatsApp or Files to Pustakam.
- **Laptop keys:** arrows, Space or Page Up/Down turn pages, **B** bookmarks, **F** full screen, **/** searches, **Esc** goes back.
- **Phone storage:** the **Offline** tab shows what's saved and how much space it uses. Change the limit in **Settings**.
- **New books added to Drive:** Settings → **Scan all again**.
- **"Reconnect Drive" button:** without a server, Google signs the app out every hour. Tap the button when it appears (a Google window flashes for a second). Downloaded books never need this.

## Updating the app

Upload the new files over the old ones in your GitHub repository (Add file → Upload files). The next time the app is opened online it shows **A new version is ready → Update**.

## If something goes wrong

| What you see | What to do |
|---|---|
| `Error 400: origin_mismatch` | The address under *Authorized JavaScript origins* must be exactly `https://YOUR-GITHUB-USERNAME.github.io`. Fix it, wait a few minutes, try again. |
| `Access blocked` or `access_denied` | Add your Gmail under **Audience → Test users** in Google Cloud. |
| Sign-in window doesn't open | Allow pop-ups for the site in Chrome's site settings. |
| A book won't open offline | It was never downloaded on this device. Open it once while online, or use **Keep offline**. |
| A PDF opens slowly | Very large scanned PDFs (hundreds of MB) take a while to download the first time. After that they open from the phone. |

## Want a real .apk file?

Once the site is live, go to **pwabuilder.com**, enter your app's address and choose **Android**. It wraps the same app into an installable Android package. You don't need this for normal use: the installed web app already works like an app.

---

Built with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT), [mammoth.js](https://github.com/mwilliamson/mammoth.js) (BSD), [Lucide](https://lucide.dev) icons (ISC) and the Hind Guntur and Kalam fonts (SIL Open Font License). Their licence files are in the `vendor` folder.
