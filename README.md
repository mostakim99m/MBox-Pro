# MBox Pro

A Windows app that puts WhatsApp, Messenger, imo, Telegram, Microsoft Teams and other chat apps in one window, each with its own sign-in.

**Download:** https://github.com/mostakim99m/MBox-Pro/releases

## Features

- **All chats in one place:** WhatsApp, Messenger, imo, Telegram, Teams (Skype's replacement), Discord, Google Messages, Snapchat, Facebook, Instagram, X, LinkedIn, TikTok, Threads, Reddit, Pinterest, Slack, Outlook, or any web app by address.
- **Separate sign-ins:** every app keeps its own login, so the same app can be added twice for two accounts.
- **Notifications:** Windows pop-ups with the sender and message; click one to open that chat. Unread counts on each icon and on the taskbar.
- **All chats page:** unread count per app and a list of recent messages (clear all, per app or one by one).
- **Calls:** camera, microphone and screen sharing, with a picker for which screen or window to share.
- **Tray:** starts with Windows in the background, keeps running when closed, opens instantly from the tray.
- **Comfort:** dark / light theme, compact sidebar, drag icons to reorder, zoom per app, pause apps you rarely use to save memory.
- **Privacy:** PIN lock (auto-lock when idle or when Windows locks), hide message previews, do not disturb and quiet hours.
- **Portable version:** runs from a folder such as `E:\MBoxPro`, keeps all data in `E:\MBoxPro\Data`.
- Shows a clear screen when there is no internet and reloads by itself when it is back.

## How to use

1. Download **MBoxPro-Setup-x.y.z.exe** from Releases and run it (no admin rights needed).
   Windows SmartScreen may warn because the app is not code-signed: **More info › Run anyway**.
2. Tick the apps you use and press **Continue**, then sign in to each one (WhatsApp: scan the QR code from your phone).
3. **Right-click** an icon for reload, zoom, sound, pause, rename or remove. **⚙️ Settings** for theme, sidebar size, notifications and more.

**Portable:** unzip **MBoxPro-Portable-x.y.z.zip** to a drive, e.g. `E:\`, and run `E:\MBoxPro\MBoxPro.exe`. To update, replace the files but keep the `Data` folder.

Shortcuts: `Ctrl+1…9` open an app, `Ctrl+Tab` next app, `Ctrl+R` reload, `Ctrl+= / −` zoom, `Ctrl+L` lock.

## Building

- **On GitHub:** Actions › **Build Windows** › **Run workflow** (tick *Update Electron* for the newest Electron). The Setup .exe and portable zip appear under the run's Artifacts. Pushing a tag like `v0.6.7` also publishes them as a Release.
- **On your PC:** install Node.js LTS and double-click `update-and-build.bat` — it updates Electron, runs the self-test (rolls back if it fails) and builds into `dist`.

Built with Electron; each app is its own official website. Update Electron every 2–3 months to stay secure and supported.

## Privacy

- Sign-ins and settings stay **only on your PC** (`%APPDATA%\MBox Pro`, or the `Data` folder of the portable version). No server, no account.
- Each app talks only to its own service (WhatsApp to WhatsApp, and so on). MBox Pro reads notifications only to show pop-ups and the recent-messages list, and keeps that list in memory only.
- The PIN is stored as a salted hash, never as plain text.

## বাংলায় সংক্ষেপে

WhatsApp, Messenger, imo, Telegram, Teams সহ সব চ্যাট অ্যাপ এক উইন্ডোতে চালানোর Windows অ্যাপ; প্রতিটা অ্যাপের লগইন আলাদা থাকে। Releases থেকে Setup .exe নামিয়ে ইনস্টল করুন, অথবা পোর্টেবল zip যেকোনো ড্রাইভে (যেমন E:\) extract করে চালান। সব তথ্য শুধু আপনার কম্পিউটারে থাকে।

---

Made by **Mostakim Alam**
