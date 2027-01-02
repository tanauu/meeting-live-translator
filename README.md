# Live Meeting Translator

[日本語](README.ja.md)

A single-file tool that turns the speech in Teams and other online meetings into live captions in another language.
Meeting and target languages: English, German, Spanish, French, Vietnamese, Chinese (Mandarin, Simplified), Korean and Japanese (default: English → Japanese).
It works with earphones on, because it captures the sound your PC plays.

- No installation and no API key. Just open `Live_Meeting_Translator.html` in Chrome. You can also [install it as an app](#install-as-an-app).
- Speech recognition and translation both run **on your PC**, using features built into Chrome. Meeting audio and text are not sent out.
- Captions can pop out into a small window that stays on top of Teams.
- At first, only what the other people say is translated. Turn on your microphone to translate your own speech too.
- The screen is in English or Japanese. Switch with the button at the top right.

![Main screen: Japanese speech with English captions](docs/main-en.png)

The small window that stays on top of Teams:

![Small window with captions](docs/window-en.png)

## Requirements

- A Windows PC with the latest Google Chrome (139 or later)
- First time only: a network connection and free disk space to download the speech and translation data

On a Mac, Chrome may not be able to capture the sound of the whole computer. Open Teams in a Chrome tab and share that tab instead.

## How to use

1. Download [Live_Meeting_Translator.html](Live_Meeting_Translator.html) ("Download raw file" on GitHub) and open it in Chrome. Always get it from this repository, not from a copy that someone sent you.
2. Choose the meeting language and the target language. The first time you use a language, press "Set up" and wait until the button says "Start". You may have to press it twice, once for translation and once for speech recognition. Do this before the meeting.
3. Press "Start", choose **"Entire screen"**, turn on **"Also share system audio"**, and share.
4. Press "Pop out captions" and place the small window near Teams.
5. Press "Stop" when you finish. Everything is gone when you close the page, so press "Save" first if you need the text.

Chrome says that you are sharing your screen, but only this page receives it. The other people in the meeting do not see it, and the video is not used.

### Install as an app

Instead of downloading the file, you can install the tool from its web page as a Chrome app. It then starts from the Start menu or the taskbar and opens in its own window.

1. Open <https://tanauu.github.io/meeting-live-translator/> in Chrome.
2. Press the install icon at the right end of the address bar (or the "⋮" menu → "Cast, save, and share" → "Install page as app").

- **Meeting content is handled in the same way as with the file.** Only the tool itself and the app's name and icon are loaded from the web. Speech recognition and translation run on your PC.
- You need a network connection to start it. A new version is loaded automatically the next time you open it.
- Languages and display settings are kept separately from the file version, so choose them again the first time.
- You still choose "Entire screen" each time you start. Installing does not remove this step.
- To remove it, use "⋮" in the app's window.

### Buttons

| Button | What it does |
|---|---|
| Options / Fold | While translating, the top panel shrinks to one line so that the captions get more space. Press "Options" to change languages, text size or settings. It returns to normal when you stop |
| Pause / Resume | Stops the captions while keeping the screen share. What is said while paused cannot be recovered. The small window has the same button |
| My microphone | Translates your own speech too. The icon is crossed out when off and filled in when on. See [Your microphone](#your-microphone) |
| Translation only | Hides the original text, in the small window too. The saved text still contains both |
| Compact mode | Shrinks the small window to a thin strip that shows only the translation of the current utterance (or the last one). Chrome does not allow the window to be transparent |
| Save | Saves the original and translated text as a text file, after asking you to confirm |
| Clear | Deletes all captions. Captions from the last meeting stay on screen, and go into the next saved file, until you press this or close the page |
| A− / A+ | Changes the text size |
| Settings | Frequent terms and names, joining split sentences, appearance (same as the PC, light or dark), and keyboard shortcuts |

### Reading the captions and the small window

- The bar on the left and the name tell speakers apart: **green for the others, blue for you**. On the main page, the time and the direction (such as `EN → JA`) are shown above each line. "Other" means everything heard from the meeting; individual speakers are not separated.
- The small window always shows only the microphone state, at the top right. Move the mouse over the window to show the buttons for text size, translation only, compact mode and pause. Press the microphone icon to turn it on or off.
- The first time you use the microphone, the permission prompt appears on the main page.
- In compact mode, your latest translation is shown under the other person's while the microphone is on. If the window is not tall enough, it is shown for 15 seconds only. Make the window taller to keep it visible.

### Your microphone

Press "My microphone" to turn it on. Your speech is then translated too, shown with a "You" label, and included in the saved text.

- **It is always off at first.** The tool does not remember that you turned it on, so it is off again each time you stop or open the page. Pausing keeps it on.
- **Your voice is captured even while you are muted in Teams.** Words you say to yourself, or people near you, may be captured too. Turn it off when you do not need it.
- The microphone is open only while translation is running. Pausing, stopping or turning it off closes it. While it is on, the microphone icon in the small window is filled in.
- In the one-line view while translating, the note about muting disappears after 10 seconds, and the microphone icon with "On" remains.
- The tool assumes that you speak the target language (such as Japanese) and translates it into the meeting language. If you speak the meeting language, change "I speak" next to the button (in the one-line view, only the language list is shown, once the microphone is on). You can change it while translating. Only the chosen language is recognized.
- The first time, you need to allow the microphone and download the data for your language. You may have to press the button twice. Do this before the meeting.
- **Push to talk**: tick this (under "Options" in the one-line view) and turn the microphone on, and your voice is captured only while you hold "Hold to talk" or the `V` key. While you are not holding it, the microphone stays open but no sound is received. It keeps listening for 0.3 seconds after you let go, so that your last word is not cut off.
  - Example: stay muted in Teams, say it in your own language, then read the translation aloud in the meeting.
  - The key does not work while you are using Teams, so "Hold to talk" in the small window is the reliable way.
- Use earphones. With speakers, the microphone picks up the other people and their words may appear twice.
- Two speech recognizers run at the same time, so the PC works harder. If your PC cannot do this, the microphone turns itself off and the meeting captions continue.
- The translation is not sent or read aloud to the other people.

### Good to know

- **Switching languages:** you can do this during a meeting, also with the ⇄ button. If the new language is already set up, you do not need to share again. Languages are not detected automatically.
- **Available languages:** on-device speech recognition depends on your Chrome version and PC. The page tells you if a language is not available.
- **Long meetings:** only recent captions stay on screen. Scroll up and press "Show earlier captions" for older ones. The saved text contains everything.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `P` | Pause / resume |
| `Shift` + `S` | Start / stop |
| `W` | Open / close the small window |
| `T` | Translation only |
| `C` | Compact mode |
| `M` | My microphone on / off |
| `V` | Talk while holding it (with "Push to talk") |
| `+` `-` | Text size |
| `Ctrl` + `S` | Save (asks first) |
| `?` | Show the list |

They work while this page or the small window is selected. They do not work while you are using Teams, so click the small window first. `Ctrl` + `S`, `?` and "Start" are not available in the small window, and `M` works there only after you have turned the microphone on once. "Clear" has no key, to avoid accidents. You can turn off the single-letter keys and `Shift` + `S` under "Settings".

### Updating

The version you are using is shown at the bottom right. The installed app updates itself the next time you open it. If you use the file, download the file again and replace the old one. Your languages and display settings are normally kept if the file name and folder stay the same. See [CHANGELOG.md](CHANGELOG.md) (Japanese) for the changes.

## How it works

The tool connects three features built into Chrome. The tool itself provides the glue between them and the caption screen.

![Structure: meeting audio is turned into text, translated and shown as captions inside the PC. The internet is used only to download language data the first time](docs/structure-en.png)

The diagram shows the tool used as a file. If you [installed it as an app](#install-as-an-app), the tool itself is loaded from the web when it starts.

| Step | What it uses | What it does |
|---|---|---|
| 1. Capture sound | Chrome screen sharing (`getDisplayMedia`) | Receives the sound going to your earphones, inside the PC. The video is not used |
| 2. Speech to text | Chrome speech recognition (`SpeechRecognition` with `processLocally = true`) | Turns speech into text in the meeting language |
| 3. Join sentences | This tool's own code | Joins sentences that were cut in the middle |
| 4. Translate | Chrome translation (`Translator`) | Turns that text into the target language |
| 5. Show captions | This tool's own code | Shows them on the main screen and in the small window. Writes a text file only when you press "Save" |

For the overall block diagram, a breakdown of each step and the data that comes from Google, see [How it works in detail](docs/details.md).

- **Steps 2 and 4 are AI models that run on your PC.** They are downloaded during the first setup and then run locally. No cloud AI is used, and there is no usage fee.
- **While someone is speaking, you see a provisional translation (in color), without waiting for step 3.** When the utterance ends, the whole of it is translated again and fixed. Between languages with different word order, the provisional text can change a lot.
- **Sentences that were cut in the middle are joined into one line and translated again.** A translation can change after it appears. See [How sentences are joined](#how-sentences-are-joined) for the rules.
- **Finished utterances are translated first, in order.** The latest unfinished one is translated only when nothing else is waiting, which helps to keep delays from building up.
- **If speech recognition stops, for example after silence, it reconnects by itself.** Unfinished speech is kept.
- **If a translation does not come back within 10 seconds, it is skipped.** That line says so, and the next one is translated.

### How sentences are joined

Speech recognition can end an utterance at a short pause, and translating the pieces separately gives poor results. The tool decides whether to join them from how the last utterance ended and how long the pause was. The first translation stays on screen until the new one is ready, so captions are not delayed.

| How the last utterance ended | Examples | Joined if more speech follows within |
|---|---|---|
| The sentence is over | `.` `?` `。`, Japanese です / ます, Vietnamese "ạ" / "nhé", Korean 니다 / 세요 | Never joined |
| More is coming | A comma or colon, "and", "the", French "de", Vietnamese "của", Japanese が / ので, English abbreviations ("Dr.", or "Fig." before a number) | 3 seconds |
| Neither | "next Tuesday" | 2 seconds (0.8 seconds if no punctuation has appeared yet) |

- **Speech that starts with a reply** ("No, …", "Okay, …" and so on) often comes from another person. It is joined only if the last utterance shows that more is coming, and only within 0.8 seconds. Corrections such as "No, wait" do not count as replies.
- Nothing is joined beyond 240 characters of original text (100 for Chinese, Japanese and Korean), or across a pause with the "Pause" button or a language switch.
- For Chinese, only punctuation, pauses and reply words are used.
- **The tool cannot tell speakers apart.** If words from different people are joined too often, turn off "Join split sentences" under "Settings".

### Limits of accuracy

Use the captions as an aid for following the conversation. Do not rely on them alone for numbers, dates, deadlines or negatives ("will" / "will not").

- Translation sees only the text, not the audio, so a mishearing in step 2 (such as "can" for "can't") is translated as it is. If a translation looks odd, check the original text shown below it.
- Each line is translated separately, without the earlier conversation. Speech with many words like "it" can come out unnatural.
- The models are small enough to run quickly on a PC, so they are weaker with technical terms and subtle wording.

## Processing status and version

The bottom of the page always shows:

| Item | Meaning |
|---|---|
| Speech recognition, Translation | The state of the processing on this PC (needs setup, ready, running, paused and so on). "2 waiting" means that translation is falling behind |
| Connections from this page | "blocked" means that this page cannot connect to anything outside. It is really checked each time the page opens. If it says "NOT blocked", the file may have been altered, so do not use it. A maliciously altered file could fake this display too, so also check where you got the file |
| Version | The version you are using |

Chrome's own traffic, such as downloading models, is not covered by this display.

## Troubleshooting

| Problem | What to do |
|---|---|
| "No sound for 20 seconds" (main page only) | Set both the default output device in Windows "Sound" settings and the speaker in Teams to the earphones you are using |
| "No audio was shared" | Choose "Entire screen" and turn on "Also share system audio" |
| "Not available" | Try another language and update Chrome. Your company's settings may also block the feature |
| "Stopped" in the small window | Look at the main page for the reason, then press "Start" and share again |
| "(could not be translated)" on a line | Only that line failed. Read the original text. If it keeps happening, reload the page (save first if you need the text) |
| Names and technical terms are misheard | Add them under "Settings", in the meeting language |
| Words from different people, or unrelated sentences, end up in one line | Turn off "Join split sentences" under "Settings" |
| The microphone turned itself off | Read the reason on the page and press "My microphone" again. If it says that the PC cannot recognize both at the same time, the microphone cannot be used on that PC |
| Other people's words also appear as "You" | The microphone is picking up your speakers. Use earphones |
| Other sounds are translated too | All sound from the PC is captured. Stop videos and music, or open Teams in a Chrome tab and share only that tab |

## How meeting content is handled

- The microphone is used only when you turn it on. Your voice is also recognized only on the PC, and no recording is kept.
- What people say is kept in memory only while the page is open. It is not written to `Live_Meeting_Translator.html` or to Chrome's saved data.
- The terms under "Settings" are not saved either. Only the chosen languages (meeting, target, screen) and the display settings (the language you speak, push to talk, text size, translation only, compact mode, appearance, joining sentences and shortcuts on or off) are kept.
- The page is not allowed to connect to anything outside (Content-Security-Policy). The only exception is reading the app's name and icon from the same site, for installing it as an app (not read when you open the file). This does not cover Chrome's own traffic, such as downloading the language data.
- Speech recognition always runs on the PC. There is no option to use cloud speech recognition.
- Spell check and writing suggestions are turned off in the terms box. With Chrome's enhanced spell check, typed text would be sent to Google.
- Chrome's "Translate this page" is turned off as well, so that captions are not sent to Google.
- Chrome extensions may be able to read the page, and this tool cannot stop them. Keep "Allow access to file URLs" off for your extensions.
- The file made by "Save" contains the full text and is not encrypted. Be careful where you keep it.
- Do not use "Save page as" in Chrome's menu. The captions on screen would be included in the HTML. (Ctrl+S opens this tool's own save confirmation instead.)
- If you share your own screen in the meeting, other people may see the captions.

Follow the rules of your company and of the other participants on transcribing and saving meetings.

## Tests

```bash
npm install
```

```bash
npm test
```

The tests replace speech recognition and translation with fakes, and check the display, reconnecting, saving and so on. They do not check recognition or translation quality.
The full list of test items, including manual tests on a real PC, is in [tests/README.md](tests/README.md) (Japanese).
