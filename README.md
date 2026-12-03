# MBox Pro

WhatsApp, Messenger, Telegram, Teams and other chat apps in one Windows window, each with its own sign-in.

<p align="center"><img src="docs/screenshot.png" alt="MBox Pro" width="760"></p>

## Features

- 20+ built-in services, or any web app by address; the same service can be added twice.
- Native notifications with unread counts on icons and the taskbar.
- Calls with camera, microphone and screen sharing.
- PIN lock, hidden previews, do not disturb and quiet hours.
- Runs in the tray, starts with Windows; dark and light themes.

## Download

Get the latest version from **[Releases](https://github.com/mostakim99m/MBox-Pro/releases/latest)**:

| File | Description |
|---|---|
| `MBoxPro-Setup-x.y.z.exe` | Installer — per-user, no admin rights needed |
| `MBoxPro-Portable-x.y.z.zip` | Portable — keeps all data in its own `Data` folder |

Sign-ins and settings stay on your PC; there is no server or account.

> Windows SmartScreen may warn on first run because the app is not code-signed: choose **More info › Run anyway**.

## Getting started

1. Choose the apps you use and press **Continue**.
2. Sign in to each one (WhatsApp: scan the QR code with your phone).
3. Right-click an icon for reload, zoom, sound, pause, rename or remove.

## Building

Run **Actions › Build Windows › Run workflow** (tick *Update Electron* to use the latest Electron). To build locally, install Node.js LTS and run `update-and-build.bat`.

You can also upload a `.zip` of the updated source to the repo root (**Add file › Upload files**): it is unpacked into the repo, built and released automatically. Bump the version first.

---

Developed by **Mostakim Alam**
