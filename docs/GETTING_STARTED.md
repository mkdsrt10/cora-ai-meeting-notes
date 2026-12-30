# Getting started with Cora

From nothing to your first meeting notes in about 10 minutes, plus one model download.

## Before you start

- A Mac with Apple Silicon (M1 or later) on macOS 14 Sonoma or newer. Check: Apple menu › About This Mac
  shows "Chip: Apple M…". Intel Macs are not supported.
- 16 GB of memory or more is recommended. With 8 GB, Cora recommends **Cloud** processing, which needs
  your own Google Gemini key.
- About 6 GB of free disk space for the app and its models.

## 1. Install

Open **Terminal** (press ⌘Space, type `Terminal`, press Return), paste this and press Return:

```bash
curl -fsSL https://raw.githubusercontent.com/mkdsrt10/cora-ai-meeting-notes/production/scripts/install.sh | bash -s -- --open
```

It puts **Cora AI Meeting Notes** in Applications and opens it. Prefer the DMG? See
[INSTALL.md](INSTALL.md#install-the-dmg-by-hand); macOS shows a warning on that route.

## 2. Follow the setup screens

**Your name, meeting types and people.** Your name is how Cora labels you in transcripts. The rest is optional.

**Permissions.** Click each button, switch on **Cora AI Meeting Notes** in System Settings, and come back:

| Permission | Why |
|---|---|
| Microphone | Records your side of the call |
| Screen Recording | Records the other side's audio (no video is recorded) |
| Accessibility | Notices calls and sees who is speaking |

If one still says **Off** after you switched it on, click Cora's icon in the menu bar, choose **Quit Cora**,
and open Cora again. Setup continues where you left off. (⌘Q only hides Cora; it keeps running in the menu bar.)

**Processing & privacy.** Keep the card marked **Best for this Mac**. With either **Local** choice your
meetings stay on your Mac. For **Cloud**, click **Add Gemini key**, choose **Google AI Studio** and paste a key
from [aistudio.google.com/apikey](https://aistudio.google.com/apikey).

Click **Finish setup**. With Local, Cora downloads its models (about 3 GB, once). Home shows the
progress, and you can use Cora meanwhile.

## 3. If you join calls in a browser

Do this once per browser, so Cora can show people's names in Google Meet, Zoom or Slack:

1. In the browser's menu bar, turn on **Allow JavaScript from Apple Events**:
   - Chrome, Brave, Edge, Arc: **View › Developer**.
   - Safari: **Develop** (turn that menu on first in Safari › Settings › Advanced).
2. On your first call, macOS asks if Cora can control the browser. Click **OK**.

Without this, recordings still work, but people show as "Participant" and Slack huddles in a browser are
not noticed.

## 4. Record your first meeting

- Join a call. Cora asks **Start recording?** a few seconds later. Nothing records until you click.
- Or start any time with **New note** in Cora, or menu-bar icon › **Start Recording**.
- When you leave the call, the recording stops and Cora writes the transcript, summary and action items.
  Allow a few minutes for an hour-long call.

Let the others know you are recording; in many places you need their consent.

## Updating

Cora checks for a new release when it starts and every 6 hours. When one is out, a banner at the
top of the window says **Cora X.Y.Z is available**:

- **Update** downloads the new version, checks it against its published checksum, puts it in
  place and restarts Cora. If any step fails the banner shows why and the installed Cora is left
  as it was.
- **Later** hides the banner for 24 hours. If your version is no longer
  supported, there is no Later.
- While a meeting is being recorded, or a recording is still processing, **Update** is greyed out
  and the banner says why; it comes back when Cora is done. If a recording starts while the update
  is installing, Cora waits until it has ended and been processed before restarting.

Recordings, settings and permissions are kept. Under enterprise lockdown Cora does not check for
updates. If the banner never appears or an update fails, quit Cora from the menu bar and run the step 1 command again.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Cora is running" when installing | Menu-bar icon › **Quit Cora**, then run the command again |
| Cora isn't in the Screen Recording or Accessibility list | Click the button in Cora's setup again, or use **+** in System Settings and pick Cora from Applications |
| The other side is missing from the recording | System Settings › Privacy & Security › Screen & System Audio Recording: switch Cora on, then quit and reopen it |
| Cora doesn't offer to record | Check Accessibility is on. For browser calls, do step 3 (Arc isn't detected; start from the menu-bar icon) |
| Everyone is "Participant" | Step 3 for that browser, then rejoin the call |
| The model download stopped | Check your connection and free disk space, then click **Try again** on Home |
| "Gemini key was rejected" | Copy the key again from Google AI Studio |
| Something else | [Open an issue](https://github.com/mkdsrt10/cora-ai-meeting-notes/issues/new?template=bug_report.yml). Issues are public, so leave out meeting content |

Want action items in Notion? See [NOTION_SETUP.md](NOTION_SETUP.md).
