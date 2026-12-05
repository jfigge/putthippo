# Publishing Putt Hippo on the App Store

This runbook takes Putt Hippo onto the App Store: the iPhone (and iPad) app,
and the Mac app on the Mac App Store. Both are listed under **Games**, which is
also what puts Putt Hippo in Apple's Games app on iOS 26 and macOS 26. No
further work is needed for that. Game Center isn't used.

You need a paid Apple Developer Program membership (team `2C564TQ2FY`) and a
Mac with Xcode. None of this is required for the DMG, Windows, Linux or web
releases, which `make release` ships as before.

Every field's text is in [`store/listing.md`](store/listing.md), checked
against its length limit: copy it from there.

## First release, step by step

Tick these off in order; each links to its section.

- [x] **Release 1.0.2.** Done on 3 December 2026: the desktop and web versions
      are out, the privacy page says 3 December, and the iPhone build is in
      App Store Connect as 1.0.2 (263371802). The store should get this, not
      1.0.1, whose share links are thousands of characters long and are cut
      short in Messages. If 1.0.1 is already with App Review, take it out of
      review first (its version page ▸ **Remove from Review**).
- [x] **The listing.** `store/listing.md` is corrected for 1.0.2.
- [ ] **The portals**, once: agreements, the app record (with macOS added),
      App Information, age rating, App Privacy, price. If App Privacy was
      filled in for 1.0.1, add shared rounds to it. [Section 1](#1-one-time-setup-in-apples-portals).
- [ ] **iPhone and iPad:** fill in the listing, try the TestFlight build on a
      real phone (and an iPad), submit. [Section 2](#2-the-iphone-and-ipad-app).
- [ ] **Mac:** test the sandbox with `make mas-dev`, then `make mas` and
      `make mas-upload` from the v1.0.2 tag, fill in the listing, submit.
      [Section 3](#3-the-mac-app). Don't upload the 1.0.0 and 1.0.1 `.pkg`s
      left in `dist/mas-universal/`: they predate the short links.
- [ ] **After approval:** release, then the website. [Section 4](#4-after-approval).

Already done for the first release: the certificates, the two provisioning
profiles (the App Store one expires on 7 July 2027) and the API key. The match
server, both boards and shared rounds are live.

## How the pieces fit

| Store | Built by | Uploaded by | Submitted by |
| --- | --- | --- | --- |
| iPhone and iPad | `make ios-archive` (Capacitor, Xcode) | the Release workflow on a tag, or `make ios-upload` | `make ios-submit`, or the web console |
| Mac App Store | `make mas` (Electron, `build.mas`), run by `make release` | `make mas-upload`, run by `make release`, or Transporter | the web console |

There is **one App Store Connect record**, bundle ID `com.putthippo.app`, with
two platforms, iOS and macOS. Because the bundle ID is shared, getting it on
one platform covers the other ("universal purchase").

The Mac App Store app runs the same code as the DMG. Electron sets
`process.mas` in a store build, and that one flag switches off:

- the auto-updater (`app/updater.js`), because the App Store does the updating
- Help ▸ Check for Updates… (`app/main.js`) and the Updates row in Settings
  (`web/scripts/updates.js`)
- the sponsor link in About (`web/scripts/about.js`). Guideline 3.1.1 bars links
  to payment outside the app, and the iPhone app leaves it off for the same
  reason.

Every store build made here bakes in the match server: `NET_URL`, or
`STORE_NET_URL` (the deployed server) when `NET_URL` is empty, so a store build
never ships without multi-player and the boards. The Release workflow has no
such fallback: it uses the repository variable `NET_URL` (set), and only warns
when that's empty.

## 1. One-time setup in Apple's portals

1. **Agreements.** In [App Store Connect](https://appstoreconnect.apple.com) ▸
   Business, accept the current agreements. For a free app that's enough. To
   charge, you also need the Paid Apps agreement, tax forms and banking.
2. **App ID.** In [developer.apple.com](https://developer.apple.com/account) ▸
   Certificates, Identifiers & Profiles ▸ Identifiers, check that
   `com.putthippo.app` is listed. One App ID serves iOS and macOS.
3. **API key.** The herd has one: Chip Hippo's and Duel Hippo's,
   `~/.appstoreconnect/private_keys/AuthKey_X3M2YK7357.p8` (`ASC_KEY_ID`,
   `ASC_ISSUER_ID` in the Makefile). `make ios-upload`, `make ios-submit` and
   `make mas-upload` use it, so there's nothing to do. To use another, put
   these in `release.env` (git-ignored; or the one `RELEASE_ENV` names):

   ```sh
   APPLE_API_KEY=/path/to/AuthKey_<KEYID>.p8
   APPLE_API_KEY_ID=<KEYID>
   APPLE_API_ISSUER=<the issuer id shown above the keys>
   ```

   It needs the **App Manager** role. Keep the file's name as Apple gave it:
   `make mas-upload` finds the key by that name.
4. **The app record.** In App Store Connect ▸ Apps, open Putt Hippo. If the
   sidebar shows only iOS, add macOS from the **+** next to the platform list.
   (From scratch: **+** ▸ New App, platforms **iOS** and **macOS**, name
   **Putt Hippo**, primary language English, bundle ID `com.putthippo.app`, any
   SKU.)
5. **App Information** (shared by both platforms), from the listing:
   - **Subtitle** and **Privacy Policy URL**
     (`https://hippoherd.com/putthippo/privacy.html`; the console keeps it
     under App Privacy).
   - **Category:** primary **Games**, with game subcategories **Sports** and
     **Puzzle**. The Mac build's `LSApplicationCategoryType` is
     `public.app-category.sports-games`.
   - **Age rating:** answer from the listing's table. Four answers there are
     marked **decide**: user-generated content, messaging and chat, weapons
     and contests. Apple's questionnaire changes, so read its own definitions
     as you go.
   - **Content rights:** the game contains no third-party content.
6. **App Privacy.** Answer from
   [privacy.html](https://hippoherd.com/putthippo/privacy.html), which is the
   policy of record:
   - **Identifiers ▸ User ID.** The random player id, used for App
     Functionality. Not linked to identity, not used for tracking.
   - **User Content ▸ Gameplay Content.** The initials and strokes the daily
     and weekly boards keep, and each shared round, with the name on its card,
     kept for three days. Used for App Functionality. Not linked to identity,
     not used for tracking.
   - Nothing else: no accounts, ads, analytics or tracking.

   Press **Publish** when it's filled in: unpublished answers block review.
7. **Pricing and Availability:** Free (or your price), in all territories. If
   the EU is among them, the console also asks for your trader status under
   the Digital Services Act.

Export compliance is already answered: both builds carry
`ITSAppUsesNonExemptEncryption = false`. The game uses only HTTPS and WSS,
which are exempt.

## 2. The iPhone and iPad app

1. **Store listing.** Open the iOS version page. Its number must be the
   version being released: if it says anything earlier, change it to
   `1.0.2`.
   - **Screenshots.** Landscape, since the game is landscape only. Each slot
     refuses any size but its own. They go in the listing's order, not their
     numbers':
     - iPhone 6.9": `store/PuttHippo-AppStore/iphone/` (2868×1320)
     - iPhone 6.1" or 6.3": `store/PuttHippo-AppStore/iphone-6.3/` (2622×1206)
     - iPad 13": `store/PuttHippo-AppStore/ipad/` (2752×2064), required because
       the app runs on iPad too (`TARGETED_DEVICE_FAMILY = 1,2`)
   - **Promotional text, description and keywords**, from the listing.
   - **Support URL** (`https://hippoherd.com/putthippo/about/`) and copyright
     (`2026 Jason Figge`).
   - **App Review Information.** Your contact details, **Sign-in required:
     No**, and the listing's iOS note for the reviewer.
   - **Version release.** Choose **Manually release** if you want both
     platforms to go live together.
2. **Get the build number.** The tag's Release run has uploaded the build. Its
   summary page (GitHub ▸ Actions ▸ Release ▸ the v1.0.2 run) says which, and
   gives the command for step 5. For 1.0.2 it is `263371802`.

   If that job failed or was skipped, upload by hand from the tag. It prints
   the number too:

   ```sh
   git checkout v1.0.2
   make ios-upload
   ```

   Signing is automatic, with the API key.
3. **Wait for processing.** Apple processes the build, usually in 5 to 30
   minutes, and emails when it's done.
4. **Play it from TestFlight** (internal testers need no review), on a real
   iPhone and, if you can, an iPad, since a reviewer may use either. Check:
   - Today's course plays from tee to card, with sound; AIM and VIEW work.
   - **Share** opens the share sheet, at most one tap later ("Ready. Tap Share
     again"). In Messages the whole link is underlined, and it opens the
     challenge in Safari, with your ball as the ghost.
   - In airplane mode, **Share** sends the card without a challenge.
   - The daily and weekly boards load, and your initials go on.
   - A room with a browser on hippoherd.com joins and plays a hole.
   - In airplane mode, Today's course still plays.
   - About shows no sponsor link; Settings has no Updates row.
5. **Submit:**

   ```sh
   make ios-submit BUILD_NUMBER_SUBMIT=263371802
   ```

   Run it on the tag, as the version comes from `src/package.json`.
   `src/tools/asc-submit.mjs` waits for processing, attaches the build to the
   iOS version and submits it. If something in the listing is missing, it
   prints Apple's own list. Fill those in and run it again. In the web
   console, choosing the build and **Add for Review** ▸ **Submit** does the
   same.

   It keeps the release choice of a version page that exists. One it has to
   create goes live by itself on approval.

## 3. The Mac app

### Certificates and profiles, once

The Mac App Store needs certificates that the DMG's **Developer ID
Application** can't stand in for. From Xcode ▸ Settings ▸ Accounts ▸ (your
team) ▸ Manage Certificates ▸ **+**:

- **Apple Distribution**, which signs the `.app`.
- **Mac Installer Distribution**, which signs the `.pkg`. The keychain calls it
  *3rd Party Mac Developer Installer: Jason Figge (2C564TQ2FY)*.
- **Apple Development**, which `make mas-dev` uses.

Check that all three are there:

```sh
security find-identity -v | grep -E "Apple Distribution|3rd Party Mac Developer Installer|Apple Development"
```

Then two provisioning profiles for `com.putthippo.app`, from
developer.apple.com ▸ Profiles ▸ **+**:

- Distribution ▸ **Mac App Store Connect**, with the Apple Distribution
  certificate: save it as **`src/packaging/embedded.provisionprofile`**.
- Development ▸ **macOS App Development**, with the Apple Development
  certificate and this Mac: save it as
  **`src/packaging/development.provisionprofile`**. Register the Mac first,
  under Devices ▸ **+**, platform macOS, by its Provisioning UDID (System
  Information ▸ Hardware).

Both are git-ignored (`*.provisionprofile`). Without them, `make mas` and
`make mas-dev` print a message and do nothing. A profile names the certificate
it authorises, so regenerate both whenever a certificate is re-issued: the
build would still succeed, then fail App Store validation (or, for mas-dev, be
killed at launch).

### Test the sandbox first

```sh
git checkout v1.0.2
make mas-dev
open "dist/mas-dev-arm64/Putt Hippo.app"     # the folder's name follows this Mac's arch
```

The sandbox is the one real difference from the DMG, and this build is the
only place to see what it refuses. Check:

- Today's course plays, with sound, by mouse and by keyboard, and fullscreen
  (View menu) works.
- The daily and weekly boards load. This proves the `network.client`
  entitlement.
- A room with a browser on hippoherd.com joins and plays a hole.
- **Share** copies the card, it pastes into another app, and its short link
  (`?s=…`) opens the challenge in the browser.
- Quit and relaunch: initials, settings and days played are still there, and a
  Weekly tour left part way picks up where it was.
- About shows no sponsor link; its Privacy link opens the browser. Settings
  has no Updates row; the Help menu has no Check for Updates….

### Build, check and upload

```sh
make mas
```

This writes `dist/mas-universal/Putt-Hippo-<version>-universal.pkg`, signed,
with build number `BUILD_NUMBER` (yyDDDHHMM, as the iPhone build uses). Check
it before uploading:

```sh
APP="dist/mas-universal/Putt Hippo.app"
codesign -dvvv "$APP" 2>&1 | grep -E "Authority=Apple Distribution|TeamIdentifier=2C564TQ2FY"
codesign -d --entitlements - --xml "$APP"     # see below
lipo -archs "$APP/Contents/MacOS/Putt Hippo"  # x86_64 arm64
pkgutil --check-signature "dist/mas-universal/Putt-Hippo-1.0.2-universal.pkg"
```

The entitlements are ours (`app-sandbox`, `cs.allow-jit`, `network.client`)
plus what signing adds from the profile: the application and team identifiers
and an `application-groups` entry, which Electron needs under the sandbox.
`pkgutil` may call the installer certificate "issued by Apple (Development)";
that's a quirk of Mac Installer Distribution, not a wrong certificate.

Then upload the newest `.pkg`:

```sh
make mas-upload
```

or drag it into Apple's **Transporter** app, free on the Mac App Store. Go back
to `main` when you're done (`git checkout main`).

### Store listing and submit

On the **macOS** version page (the same version number as `src/package.json`):

1. **Screenshots** at 16:10: the six in `store/PuttHippo-AppStore/mac/`
   (2880×1800), in the listing's order.
2. **Promotional text, description, keywords, URLs and copyright**, as the iOS
   page's, with the listing's macOS note for the reviewer and **Sign-in
   required: No**. The two pages don't share these fields: paste them again.
3. Once processing is done, choose the build under **Build**, then **Add for
   Review** ▸ **Submit**.

## 4. After approval

- If you chose **Manually release**, release each platform from its version
  page. Once a version is live, Putt Hippo appears in the Games app.
- Only once each app is live, put it on hippoherd.com's Putt Hippo page
  (CLAUDE.md asks for that order): in hippoherd's `content/hippos.mjs`, the
  badge in `stores` (`APP_STORE(…)` or `MAS(…)`), and for the iPhone app
  `"iOS"` in `platforms`. The comment there and this repository's CLAUDE.md
  say the iPhone app isn't released; change those too.
- **Every later release:**
  1. `make release VERSION=x.y.z`: desktop, web, the iPhone build to
     TestFlight, and (from your Mac, right after the push) the Mac App Store
     build to App Store Connect. If that last step fails, fix it and run
     `make mas mas-upload` from the release commit.
  2. Create version `x.y.z` on the iOS page and fill in **What's New**, which
     updates must have. Then `make ios-submit BUILD_NUMBER_SUBMIT=…`, with the
     number from the Release run's summary.
  3. Create `x.y.z` on the macOS page, with its **What's New**, choose the
     build `make release` uploaded, and submit.

  A store version's number must match `src/package.json`. Build numbers take
  care of themselves.

## If a review is refused

Read the message in the version page's **App Review** section and answer it
there; most need a reply or a changed field, and a metadata refusal needs no
new build. A code change needs a new version, or a new build of the same one:
fix it, then repeat the upload and submit steps.

- **4.2, minimum functionality** sometimes catches apps built on web views.
  Putt Hippo is a full game that plays offline (a day's course is laid out on
  the device), so it should pass; point that out.
- **1.2, user-generated content.** Say that rooms are private (a four-letter
  code), that quick chat is eight set lines with no typing or voice, that
  initials are three letters with rude ones refused, and that
  hippoherd@gmail.com takes requests to remove a score. A shared round is seen
  only by whoever has its link, and is deleted after three days. Names in a
  room or on a card are free text and aren't filtered, so don't say they are.

## Things to know

- **GPL and the App Store.** The App Store's terms are widely held to conflict
  with the GPL's. As the sole copyright holder you can publish your own work
  there anyway. Outside contributions would need their authors' permission
  for store distribution.
- **Progress doesn't carry over to the Mac App Store app.** The sandboxed app
  keeps its data in its own container, so initials, settings and days played
  from the DMG don't move across. The two can be installed side by side.
- **Card links last three days.** A reviewer who opens one later sees "That
  challenge has expired", so don't put one in the notes for the reviewer.
- **Card links open the browser game,** not the installed app: there are no
  universal links. The listing says "in their browser"; keep it so.
- **Course #1's rule still holds.** Players on an older store version share
  the boards with everyone else, and updates reach them late, so a generator
  change can't assume everyone has it (CLAUDE.md, the invariant).
- **CI.** The Mac App Store build is made by `make release` on your Mac, not
  in CI: the certificates and profile are only in your keychain and
  `src/packaging/`. To move it to CI, model Chip Hippo's `store-mas` job
  (`../chiphippo`, its `release.yml`); the Makefile already keeps `CSC_LINK`
  when `MAS_PROVISIONING_PROFILE_BASE64` is set.
