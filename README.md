# Live Meeting Translator

[日本語](README.ja.md)

A single-file tool that turns the speech in Teams and other online meetings into live captions in another language.
Meeting and target languages: English, French, Vietnamese, Chinese (Mandarin, Simplified) and Japanese (default: English → Japanese).
It works with earphones on: it captures the sound your PC plays, not the microphone.

- No installation and no API key. Just open `index.html` in Chrome.
- Speech recognition and translation both run **on your PC**, using features built into Chrome. Meeting audio and text are not sent out.
- Captions can pop out into a small window that stays on top of Teams.
- Your own voice is not translated, only what the other people say.
- The screen is in English or Japanese. Switch with the button at the top right.

## Requirements

- A Windows PC with the latest Google Chrome (139 or later)
- First time only: a network connection and free disk space to download the speech and translation data

On a Mac, Chrome may not be able to capture the sound of the whole computer. Open Teams in a Chrome tab and share that tab instead.

## How to use

1. Download [index.html](index.html) ("Download raw file" on GitHub) and open it in Chrome.
2. Choose the meeting language and the target language. The first time you use a language, press "Set up" and wait until the button says "Start". You may have to press it twice, once for translation and once for speech recognition. Do this before the meeting.
3. Press "Start", choose **"Entire screen"**, turn on **"Also share system audio"**, and share.
4. Press "Pop out captions" and place the small window near Teams.
5. Press "Stop" when you finish. Press "Save" to keep the original and translated text. Everything is gone when you close the page.

You can switch languages during a meeting. If the new language is already set up, you do not need to share again.
Languages are not detected automatically, so switch by hand in mixed-language meetings.

The languages available for on-device speech recognition depend on your Chrome version and PC. The page tells you if a language is not available.

Chrome says that you are sharing your screen, but only this page receives it. The other people in the meeting do not see it, and the video is not used.

## Troubleshooting

| Problem | What to do |
|---|---|
| "No sound for 20 seconds" | Set both the default output device in Windows "Sound" settings and the speaker in Teams to the earphones you are using |
| "No audio was shared" | Choose "Entire screen" and turn on "Also share system audio" |
| "Not available" | Try another language and update Chrome. Your company's settings may also block the feature |
| Names and technical terms are misheard | Add them under "Settings", in the meeting language |
| Other sounds are translated too | All sound from the PC is captured. Stop videos and music |

## How meeting content is handled

- What people say is kept in memory only while the page is open. It is not written to `index.html` or to Chrome's saved data.
- The terms under "Settings" are not saved either. Only the chosen languages (meeting, target, screen) and the text size are kept.
- The page is not allowed to connect to anything outside (Content-Security-Policy). This does not cover Chrome's own traffic, such as downloading the language data.
- Speech recognition always runs on the PC. There is no option to use cloud speech recognition.
- The file made by "Save" contains the full text and is not encrypted. Be careful where you keep it.
- Do not save the page with Ctrl+S. The captions on screen would be included in the HTML.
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
