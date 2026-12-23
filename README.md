# Life Utilities

A personal web app built for your phone. The main parts:

- **💛 People**: capture what friends tell you. The app sorts each thing into a category (food, place, dream vacation, long-held desire, gift idea…) and looks up details: a picture, the exact location on a map, places to try it. It also does bulk import of a big text dump, an at-a-glance overview of each person (what they're into, favourites, dreams, gift ideas, things to avoid, birthday, a photo mood board), duplicate detection, a randomized planner for birthdays, gifts, food and outings, an "Avoid" list for dislikes and allergies, and memories with photos.
- **🔑 Houses**: log each viewing with camera photos, GPS location, price, size, a checklist, pros and cons, and a rating. You get a map of everything you've seen and a summary report that compares the houses (written by Claude, printable as a PDF).
- **✈️ Trips**: plan a trip day by day and keep it up to date while you travel. It holds places, hotel and travel bookings with tickets, tips people gave you, a map, a journal, packing and expenses.
- **🧾 Docs**: snap a bill, invoice, warranty card or prescription, and Claude reads it and fills in the form (amount, vendor, warranty end date, medicines and dosage). The list is searchable, and the app warns you when a warranty is about to run out.
- **✍️ Signing receipts for claims**:
  - **Save your signature once:** Settings → *My signature*, or the first time you sign. Draw it with your finger on the large pad (sideways gives more room), in blue or black. You can add your printed name.
  - **Sign a bill:** on any bill or document with a photo or PDF, tap **✍️ Sign**. Your signature appears where you placed it last time; drag it, tap a spot to move it there, or drag the ◢ corner to resize. Add 📅 Date and 🔤 Name stamps if your office wants them, then **Save signed copy**. **Ink → Auto** keeps it readable on any receipt: white ink on dark backgrounds, a light outline on busy grey ones, normal ink on white paper, re-checked as you move it. You can also pick 🔵/⚫/⚪ yourself, add an **✨ Outline**, or a **▭ White patch** behind the signature. Photos get a signed copy next to the original; PDFs get the signature embedded in the PDF itself. **Several attachments?** Each one is signed: the signer steps through them ("Attachment 2 of 3"), and **Save and sign the other N the same way** does the rest in one tap. **🗐 Every page** puts the signature on every page of a multi-page PDF. A bill counts as signed only when all its attachments are ("✍️ 2 of 3 signed"), and **Share signed** combines all the signed attachments into one PDF. **📤 Share signed** sends it as a PDF.
  - **✍️ Sign a PDF** (Docs tab, or ＋ → *Sign a PDF*): for a letter or form you only need to sign and send back. Pick the PDF (or photos of the pages) and the signer opens straight away on the last page. Place your signature, tap **Save**, then **📤 Share signed PDF**. The letter is kept in Docs under ✉️ *Letter / form*, or tap **Remove it from the app** once it's sent. Close the signer without saving and it waits in Docs to sign later.
  - **On 💸 Reimbursements:** **✍️ Sign N receipts** goes through every unsigned claim one after another. **📎 Claim pack PDF** makes one file to submit: a cover page listing each receipt with the total, your signature and the date, then every signed receipt. It then offers to mark those claims as submitted.
  - **💸 Reimbursements**: tick *"I need to claim this back"* on any bill (or tap 💸 Reimbursements → ＋) to track purchases you'll get paid back for: who pays (employer, insurance, a friend), the claim deadline, and the status (⏳ To claim → 📨 Submitted → ✅ Received / Rejected). You see totals still to claim and awaiting payment, get reminders before the deadline, and can download a CSV for your expense report.

**Hosting:** the app is static files on GitHub Pages, with no build step and no server.
**Storage:** your data lives in a folder called `LifeUtilities` in **your own Google Drive**. It holds `db.json` with all the records, plus a `media/` folder for photos and files.
**AI:** your choice of **Claude** or **Gemini**, called directly from your browser with your own API key.

---

## Setup (about 15 minutes, one time)

### 1. Put it on GitHub Pages
1. Create a new GitHub repository, for example `life-utilities`. A private repo works if your plan supports Pages for private repos; otherwise make it public. There are no secrets in the code.
2. Upload every file in this folder to the repo root (`index.html`, `css/`, `js/`, `icons/`, `manifest.webmanifest`).
3. Go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute your app is at `https://<your-username>.github.io/life-utilities/`.

**Not seeing an update?** Open **⚙️ Settings → ♻️ Clear cache & reload**. It saves any pending changes, re-downloads the app past the browser cache, reloads your data fresh from Drive (or the device), and keeps your settings, sign-in and keys. The button also appears on the "Something went wrong" screen.

### 2. Let it use Google Drive (OAuth client ID)
1. Go to https://console.cloud.google.com/ and create a project (for example "Life Utilities").
2. Open **APIs & Services → Library**, search for **Google Drive API** and click **Enable**.
3. Open **APIs & Services → OAuth consent screen** (also called "Google Auth Platform"):
   - User type: **External**. Fill in an app name and your email.
   - Scopes: add `.../auth/drive.file`. This scope only lets the app see files the app created itself, not the rest of your Drive.
   - Under **Test users** (Audience), add your own Google account. You can leave the app in "Testing" mode. Nobody else needs access.
4. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized JavaScript origins: `https://<your-username>.github.io` (no path, no trailing slash). Also add `http://localhost:8000` if you want to run it locally.
   - You don't need any redirect URIs.
5. Copy the client ID (it ends in `.apps.googleusercontent.com`) into `js/config.js`:
   ```js
   googleClientId: '1234-abc.apps.googleusercontent.com',
   ```
   Commit that change. A client ID is not a secret, and putting it here means every device picks it up automatically.

### 3. Turn on the AI features (Claude or Gemini)
Pick either provider (you can switch any time):
- **Gemini:** create a key at https://aistudio.google.com/apikey. Google AI Studio has a free tier, which is plenty for personal use.
- **Claude:** create a key at https://console.anthropic.com/settings/keys and add some credit.

Then open **⚙️ Settings → AI assistant**, tap **Claude** or **Gemini**, paste the key, and tap **Test**. Optionally tick **Sync keys to my other devices**. Your keys are then saved inside your private Drive folder, so your laptop and phone both get them after you sign in.

**Never put an API key in `config.js`.** That file is public on GitHub Pages.

Both providers do the same jobs: sorting notes, web lookups (Claude uses its web search tool, Gemini uses Google Search), ideas, house reports, and reading photos and PDFs of bills.

### 4. Add it to your phone's home screen
Open the URL on your phone. On iPhone, tap Safari's **Share** button and choose **Add to Home Screen**. On Android, open Chrome's **⋮** menu and choose **Add to Home screen**. It then opens full-screen like a normal app.

---

## Using it

- **The big ＋** opens **Add**: meeting minutes, a note, a list, something about a person, plan something, a bill, a purchase to claim, a house viewing, a movie or show, a trip. The order fits the tab you're on, and during a trip it starts with *Trip update*, *I'm here* and *Add a place*. Your pinned lists are listed underneath for quick adding.
- **Deleting**: tap **⋯** on a card in Trips, Lists, Notes, Houses, Bills & docs or the Watchlist, or long-press the card (right-click on a computer). You get Open, Delete, and Pin/Archive where they apply. Deleting happens straight away with an **Undo** button for a few seconds. Attached photos and tickets are only removed after that, and deleting a house also removes its inspection and My home record (Undo brings them back). Blank notes you open by mistake are removed when you leave them.

- **Something about a person** (＋ → *Something about a person*): type or dictate (🎤) something like *"Meera's been obsessed with Korean corn dogs, and she said she'd love to do a pottery class someday. Her birthday is 3 Feb."* Tap **Sort it out**, check the cards, and save. Items marked "look up details" get pictures, maps and suggestions in the background (🔎 shows in the top bar while that runs).
- **Bulk import**: tap ＋ → **Paste a big dump**, or load a `.txt` file. The app splits it into batches, sorts every line, groups the results by person, and marks likely duplicates. You review everything before it's saved. A copy of the raw text is kept in `media/`.
- **Overview tab** (the first tab on a person): a short portrait built from what you've saved: what they're mostly into, favourites, dreams, open gift ideas, things to avoid, birthday and your last memory together. Below that are a photo mood board, interest bars (tap one to jump to that category in Likes) and recently added items. Tap any underlined item for details.
- **Duplicates**: when you save something that matches what you already have for that person, the review screen tells you ("Already saved" or "Looks similar to …"). Exact repeats start out skipped, and you can choose **Skip**, **Add to existing** (adds the new details to the old item) or **Save as new**. It also warns when something clashes with a dislike, e.g. "loves coriander chutney" when you'd saved "hates coriander". Matching runs on the phone (it ignores plurals, filler words and small typos), so it works without an AI key. Bulk import uses the same matching.
- **🍿 Watchlist** (People → Watchlist, the Home tile, or *Quick spin → 🍿 Watch*): movies and shows that you and the people you know want to watch. Tap ＋ and type a title: posters, year, genres and runtime come from TVmaze (shows) and the iTunes catalogue (movies), free and with no key needed. Mark who wants to watch it and where it's streaming. Anything people mention in your notes ("Meera wants to watch Past Lives") is added automatically.
  - **What should we watch?** Pick who's watching (and optionally movie/show or a mood) and tap **🎲 Suggest something**. It favours titles everyone there wants, notes who has already seen something, and avoids genres someone has said they dislike (e.g. horror). **✓ We watched it** records who watched it and a rating. A title stays on the list for anyone who hasn't seen it yet.
  - With an AI key, **✨ Fresh ideas** suggests new titles that suit the group.
- **✨ Plan something** (top of Home): describe what you want in your own words, e.g. *"take Varshu to the house this evening, get her some food and a small present"*. It understands who it's for (names or nicknames), what you want (food, a present, a movie, an outing, the house, a birthday), and when ("this evening", "tomorrow") and how much ("small", "under ₹1000").
  - **✨ Plan it (no AI needed):** you get a recommended plan with a **timeline**. The stops are in a sensible order: the present first since shops close earlier, then food picked up last near your destination so it's hot. Each step has map links and the reason for it, taken from what that person actually told you. After that come **Why this works**, **Little touches** (a movie from the watchlist, their music, your last memory together, a birthday coming up), a **checklist** (keys, picnic things if you haven't moved in, pending repairs, "no coriander"), two alternative plans, and which missing info would improve it.
  - **🧠 Detailed plan with Claude/Gemini:** a long written plan from the same saved info: real places near your home with Maps links, a timeline with costs, why it suits them, a budget table, backups if something goes wrong, alternatives and a checklist. It can look up places online (it retries without that if it fails). **Revise** lets you adjust it, e.g. "she's vegetarian" or "we only have 2 hours". If the AI fails, you get the no-AI plan instead.
- **🏡 My home**: on your finalised house, tap **Make this my home**. You get:
  - **📜 Rental agreement:** the signing date, start and end (11 months by default), rent with the yearly increase, security deposit, lock-in, notice period, maintenance and any important clauses. Attach the signed copy (photos of every page, or the PDF); it's saved in Docs and linked both ways. With an AI key, **✨ Fill from the agreement** reads the terms for you. You're reminded before the **notice deadline** and the **end date**, and both are in the calendar file with the lock-in end.
  - **💰 Paid to the owner:** record the token advance, security deposit, rent, brokerage, agreement charges and more, with the date, how you paid (UPI, bank transfer, cash, cheque) and the UTR or cheque number. **📷 Add receipt / screenshot** keeps the proof with that payment. **💬 Send confirmation** opens WhatsApp to the owner with "confirming I've paid ₹… as … by UPI (ref …)" written for you. A deposit tracker shows how much is with the owner against what was agreed; the advance counts towards it, and you can record the deposit being returned when you leave. Rent recorded here also marks that month paid. **📤 Share summary** lists everything paid. ＋ → *Payment to the owner* gets you there from anywhere.
  - **Rent:** due date, **Mark paid** and a payment history.
  - **Upkeep:** recurring jobs like AC service, purifier filter, chimney, pest control and deep clean, suggested from what your inspection found. **✓ Done** schedules the next one.
  - **Repairs:** issues from your move-in inspection are added automatically. **💬 Message owner** opens WhatsApp with the message written for you, and you can mark each one reported, then fixed.
  - **Useful contacts** and home notes.
  - **Reminders:** due items appear under Home → *Heads up*, and **📅 Add reminders to calendar** downloads a calendar file with rent and upkeep repeating, so your phone reminds you.
- **Plan tab**: pick 🎂 Birthday, 🎁 Gift, 🍽️ Food, 🗺️ Go out or 🎲 Surprise, then tap **Shuffle**. You get three random picks from what you've saved. Things marked "✓ done/gifted" are skipped. **Fresh ideas from Claude** suggests new ideas based on the whole profile, optionally with live web search near your home city (set it in Settings).
- **Home → Quick spin**: pick a person (or 🎲 for a random one) and an occasion, all in one tap.
- **Houses**: tap ＋ during a viewing, use **📷 Camera** and **📍 I'm here now**, and fill in what you can. With **🖼️ Gallery** you first choose which photos to upload; ones you've already added are recognised and left out. Each photo appears straight away with its own progress, and a bar shows the overall progress. You can tap **Save house** while photos are still uploading: they keep going in the background (⬆️ in the top bar) and show up on the house as they finish. Tap any photo to open a full-screen viewer: swipe or use ← → to move between photos, and double-tap to zoom. Tap a checklist chip once for ✓, twice for ✕, three times to clear it. **📄 Summary report** gives a side-by-side table, photos, and a written report from Claude based on your priorities. Use **🖨️ Print** to save it as a PDF.
- **Move-in inspection**: on a house (prominent once it's 🔑 Finalised), tap **📋 Move-in inspection**.
  - **Set up:** choose how many of each room you have; it guesses from the configuration, e.g. 2BHK gives 2 bedrooms. Each room comes with a checklist of the usual fixtures: cabinet doors, hinges and handles, taps, door handles and locks, lights, fans, switches, wardrobe, floor, walls, geyser, WC and so on. There's also a **Meters & keys** room for meter readings and keys handed over.
  - **Checking a room:** go through each item and tap **Good / Fair / Damaged / Missing / N/A**. Tapping Fair or Damaged opens a note, a quantity and 📷 photos (photos upload in the background). **Mark the rest as Good** fills in everything you didn't flag. You can add, rename or remove items and rooms, and **Next →** walks you through the house.
  - **📄 Export report** comes in three formats, each shared as a PDF or image(s):
    - **Full report:** A4 pages with the date, who was present, totals, meter readings and keys, your overall notes, and a **Needs attention** list with photos. Then every room as a table with its photos, and signature lines for tenant and owner.
    - **One long page:** the same content as a single continuous page that's easy to scroll through on a phone.
    - **Summary:** one A4 page with no photos: totals and a colour bar, every room at a glance, what needs attention, meter readings and keys, notes, and signature lines.
- **Sharing a house**: on a house, tap **📤 Share**. You get a one-page summary with photos, price and key details, a small map with the house and your landmarks, distances, the checklist and pros/cons. Share it as an **image** (easiest to read in WhatsApp) or a **PDF** (with clickable Google Maps and listing links). Both come with a short text caption that includes the map link, and **💬 Copy text** gives just the text. Your private notes and the owner/broker contact are left out unless you tick them.
- **Owner / broker phone**: websites can't read your phone's call log, so instead:
  - copy the number from your call log and tap **📋 Paste**, which picks the number out of whatever you copied;
  - numbers from your other houses are suggested as you type, and choosing one fills in the name and role;
  - on Android Chrome, **📇 Contacts** opens your contact picker.
- **🛒 Shopping list for a house** (on the house page, on My home, or ＋ → *Something to buy*): what you need to buy to furnish it, room by room.
  - **Start from the starter list** (tick what you need; items your move-in inspection recorded as present show a small "in inspection" tag, but you can tick anything), or type or paste items for a room.
  - **Each item:** quantity, budget, must have or nice to have, a product link, notes, and **To buy → Ordered → Bought**. Tap the circle to mark it ordered or bought, with the price, store and date.
  - **Receipts and warranties:** when you buy something, **📷 Add receipt** or **🛡️ Add warranty slip** opens Docs pre-filled with the item, store, price and date. The document stays linked, so the item shows "🧾 2 · 🛡️ till Dec 2029" and Docs reminds you before the warranty ends. You can also link a bill that's already in Docs.
  - **Totals:** budget, spent and still to buy, with filters by room and status.
  - **Several houses:** each house has its own list. Switch between them at the top, move or copy an item to another house, or copy a whole list (optionally only what wasn't bought).
  - **⋯ menu:** share what's left to buy, download a spreadsheet (CSV), add from the starter list.
- **Setting a location** (houses and landmarks): **🗺️ Search / paste a link** opens a map with a pin. You can:
  - paste a **Google Maps link**, or the text you get from Google Maps → *Share*;
  - paste **coordinates** (`12.9784, 77.6408` or `12°58'42"N 77°38'27"E`) or a **plus code** (`WJ8R+9C Bengaluru`);
  - paste an Apple Maps or OpenStreetMap link;
  - type a place name and pick the right result from the list;
  - or just tap the map, drag the pin, or use **📍 I'm here**.

  Short `maps.app.goo.gl` links can't be opened from inside the app on their own. Paste the whole shared text, or the coordinates (in Google Maps, long-press the spot and tap the coordinates at the top to copy them).
- **Landmarks**: on **Houses → 🗺️ Map**, tap **＋ Landmark** and set the spot as above. Pick an icon (🏢 office, 🏫 school, 👪 family, 🚇 metro…) and a name. Landmarks show on the map with labels and sync like everything else. Each house then shows its distance to them: on the house cards, on the house page (with a **Route** link to Google Maps directions), in the map popups (and a landmark's popup lists the closest houses) and as columns in the summary report. The AI report also takes them into account. Distances are straight-line, not travel time. Tap a landmark to **Edit**, **Move** (then drag it) or delete it.
- **Trips** (✈️ tab): tap ＋, enter where you're going and the dates. The cover photo comes from Wikipedia.
  - **🗓️ Plan:** each day lists its places (sights, food, cafés, beaches…), each with an optional time, notes, a location (paste a Google Maps link, search, or drop a pin) and tips. **💭 Ideas** holds places you haven't put on a day yet. Reorder with ▲▼ and tick ✓ when you've been. Hotel check-ins and flights appear on their days automatically.
  - **During the trip:** a **☀️ Today** card shows where you're staying, your next booking and today's progress. **📍 I'm here** finds where you are and offers to mark a nearby planned place as visited, add the spot to today, or post an update from there. Home shows "Day 2 · Next: Thalassa (8 pm)".
  - **🗺️ Map:** places numbered in order (orange = planned, green = visited), the route between them, 🏨 stays and 📝 updates. Filter by day; **Show me** adds your position.
  - **🎫 Bookings:** stays, flights, trains, buses, cabs, ferries and tickets, with times, PNR (tap to copy), cost, location and the ticket itself (photo or PDF). With an AI key it can fill this in from the ticket or a pasted confirmation email.
  - **💡 Tips:** for the whole trip or a specific place, with who told you. It also shows related things people mentioned in your notes.
  - **📝 Journal:** updates with photos, tagged with where you were. Photos upload in the background, and updates show on the map.
  - **⬆️ Import a trip file** (bottom of the Trips tab): load a ready-made itinerary, e.g. [`samples/honeymoon-feb-2027.trip.json`](samples/honeymoon-feb-2027.trip.json). Importing the same file again updates that trip without touching your journal or expenses. Settings → Import JSON also accepts these files.
  - **⋯ More:** packing checklist (one tap adds the usual essentials), expenses by category alongside what's already booked, trip dates, and **📤 Share itinerary** (day-by-day text with map links).
- **📋 Lists** (Home → *Lists*, or *All lists*): quick lists you keep.
  - **Guest lists:** who you've invited, each with an RSVP (📝 To invite → ✉️ Invited → ✅ Coming / 🤔 Maybe / ❌ Can't come) and a party size. A summary shows the counts and the headcount (with and without maybes); tap a box to filter. Add guests by typing or pasting names ("Meera, Arjun +1, Ramesh (3)"), or tap the name buttons. Names are linked to your People (nicknames work), duplicates are caught, and each person's Overview shows the lists they're on.
  - **Checklists:** shopping, to-dos, things to bring. Paste several lines at once, tick things off, clear ticked items or untick all.
  - **⋯ menu:** share as text, rename, change the emoji, date and place, pin to Home, duplicate (a copied guest list resets everyone to "to invite"), archive, delete.
- **📝 Notes & meeting minutes** (Home → *Notes*): tap **🗓️ Meeting minutes** during a meeting. Date and time are filled in. Add where, and the attendees (tap your People or type names; nicknames work). Then type, or **🎤 Dictate**, in the big notes box. It saves as you type, even if you leave the page mid-sentence.
  - **Shorthand while you type:**
    - `Action: send the quote @Ramesh by Friday`
    - `[ ] book the plumber - tomorrow`
    - `Varshu to share the paint shades next week`
    - `Decision: go with the white tiles`

    **⇣ Pull out actions & decisions** turns these into action items (with who and when) and decisions. With an AI key, **✨ Tidy into minutes** also writes a summary.
  - Tick action items as they're done. **↪︎ Follow-up meeting** starts the next one with the same people and moves the unfinished items across. **📤 Share** sends formatted minutes.
  - **All notes → ✅ Action items** shows everything open across meetings. Items due today or tomorrow (or overdue) appear under Home → *Heads up*, and a person's Overview shows the items assigned to them.
  - Plain **📝 Notes** are also there for anything else, with search.
- **Docs**: tap ＋, **📷 Snap** or attach a PDF, check the form Claude filled in, and save.
- **Reimbursements**: Docs → **💸 Reimbursements** (also shown under *Heads up* on Home). Each claim has one-tap buttons for the next step: **Mark submitted** (with an optional reference number), then **Got paid** (enter the amount if it was less than you claimed) or **Rejected**. Filter by status or by who pays, and use **⬇ CSV** to export what's on screen.

## Good to know

- **App lock (passcode / Face ID)**: Settings → **🔒 App lock**. Set a passcode (4+ characters; digits-only gives you a number pad), and optionally unlock with Face ID or your fingerprint. Choose when it locks after you leave the app: immediately, or after 1, 5 or 15 minutes. After 5 wrong tries it makes you wait, and the wait gets longer each time. The lock applies **per device**, so turn it on separately on your phone and laptop. The passcode itself is never stored, only a salted hash. **Forgot it?** Tap *Forgot passcode?* on the lock screen to erase this device's copy of the app. Drive data is untouched; you just sign in again. In on-device mode this deletes your data, so export a backup first. This is a screen lock that keeps out someone who picks up your phone. It does not encrypt the data your browser keeps for offline use.

- **Staying connected to Drive:** browser-only Google sign-in lasts an hour and can only be renewed from a tap. The app does that by itself: when the hour is nearly up, or has run out (e.g. you reopen the app later), your next tap anywhere renews it. Google's window usually opens and closes on its own because the app remembers your account. Meanwhile your edits are kept on the phone, and the top bar shows "🔄 Saved on phone · tap to sync".
- **Several devices**: each save checks whether another device has saved since, and if so merges the two record by record (the newest edit wins).
- **Deleting** a photo or file moves it to your Drive trash, so you can recover it for 30 days.
- **Try it without Drive**: the welcome screen has "Start on this device". You can move everything, photos included, to Drive later under Settings.
- **Backups**: Settings → **Export JSON**. Photos are already files in your Drive folder.
- **Models**: each provider has a "fast" model (sorting, lookups) and a "smart" one (bulk import, ideas, reports, bills). The defaults are `claude-haiku-5-5` / `claude-sonnet-5-5` for Claude and `gemini-flash-lite-latest` / `gemini-flash-latest` for Gemini. The `-latest` names automatically follow Google's newest Flash models. You can change any of them in Settings.
- **Costs**: sorting a note costs a fraction of a cent on Claude and is usually free on Gemini's free tier. Note that Google may use free-tier requests to improve its products; the paid tier doesn't.
- **Without an API key, or when the AI fails** (e.g. a Gemini free-tier quota error), everything still works. Sorting falls back to keyword rules, which still pick out short titles ("Korean corn dogs"), categories, birthdays ("her birthday is 3 Feb") and relations ("my colleague Arjun"), and follow "she/he/they" back to the last person named. *Look up details* falls back to free sources: a summary and picture from Wikipedia, a strip of openly licensed photos from Openverse / Wikimedia Commons (tap one to make it the picture), a map pin from OpenStreetMap for places, and search links (Google Maps near your home city, YouTube, Goodreads, shopping). The details sheet tells you when this happened and why.
- Pictures come from Wikipedia, Openverse and Wikimedia Commons, and coordinates come from OpenStreetMap (all free). The maps use OpenStreetMap too.

## Files

```
index.html            app shell
css/app.css           styles (light + dark mode, print styles for reports)
js/config.js          ← your Google client ID goes here
js/main.js            routing, boot, sync status
js/state.js           data, settings, autosave
js/storage.js         Google Drive + on-device backends, merging
js/ai.js              Claude/Gemini calls and prompts, Wikipedia + OpenStreetMap lookups
js/enrich.js          background lookup queue
js/connect.js         sign-in, moving data to Drive
js/uploads.js         background photo upload queue
js/sign.js            signature pad, signing photos/PDFs, claim pack PDF
js/houseshare.js      one-page house summary (image / PDF) for sharing
js/inspectreport.js   move-in condition report (A4 pages → PDF / images)
js/geo.js             map links & coordinates, place search, pick-on-map
js/views/ask.js       'Plan something' (offline plans + optional AI with your saved context)
js/views/buys.js      shopping list per house: items by room, budget/spent, linked receipts & warranties
js/views/myhome.js    My home: rent, upkeep, repairs, contacts, calendar reminders
js/views/tenancy.js   My home: rental agreement terms and payments to the owner (advance, deposit…)
js/views/notes.js     notes & meeting minutes: autosave, dictation, actions/decisions, follow-ups
js/views/lists.js     quick lists: checklists and guest lists with RSVPs
js/views/trips.js     trips: itinerary, today mode, map, bookings & tickets, tips, journal, packing, expenses
js/lock.js            app lock screen (passcode, Face ID / fingerprint, auto-lock)
js/views/*.js         home, people, capture/import, houses, docs, reimbursements, settings
```

## Run locally
```
python3 -m http.server 8000
```
Then open http://localhost:8000. Add `http://localhost:8000` to the OAuth origins if you want to use Drive locally.
