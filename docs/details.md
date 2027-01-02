# How it works in detail

[日本語](details.ja.md) | [Back to the README](../README.md#how-it-works)

This page shows the inputs, processing and outputs of the whole tool, then breaks down steps 1 to 5, as of version 1.12.0.

**Meeting audio and text are not sent to Google or any other outside server.**

## Overall functional block diagram

[![Inputs, steps 1 to 5, outputs and the data from Google](overview-en.png)](overview-en.png)

Click the diagram to enlarge it.

In the tables below, "Code" gives the function names in `Live_Meeting_Translator.html`.

## Before you start

| Process | What it does | Code |
|---|---|---|
| Check the browser | Checks that Chrome has speech recognition, translation and screen sharing. If not, the tool does not start | `check` |
| Check the languages | Checks whether the chosen languages are ready, need a download or are not available, for speech recognition and translation separately. For speech, the model made for conversations comes first, then the standard one | `look`, `checkLocal` |
| Download | Each press of "Set up" downloads one set of data, because Chrome allows only one per press | `prepare` |
| Check connections | Really tries to connect, to confirm that the page cannot reach anything outside | `checkNet` |

## 1. Capture sound

**In:** the sound the PC plays, your microphone. **Out:** audio (it is not recorded).

| Process | What it does | Code |
|---|---|---|
| Receive the meeting sound | "Start" opens Chrome's screen sharing and receives the system audio. Video comes with it but is not used (audio is not available without it, so it is set to one frame per second) | `start` |
| Leave the sound as it is | No noise suppression, echo cancellation or automatic volume is applied to the meeting sound | `start` |
| Check for audio | If the share has no audio, the tool tells you and does not start | `start` |
| Watch the level | Measures the level every 0.12 seconds and draws it. After 20 seconds without sound, a warning appears | `watchLevel` |
| Receive the microphone | Opened separately, and only when you turn it on. With push to talk, no sound is received while you are not holding the button (it listens for 0.3 seconds after you let go) | `micStart`, `talk`, `hush` |
| Stop the sound | Pausing stops receiving the meeting sound and closes the microphone. Stopping ends both the share and the microphone | `pause`, `rest`, `stop` |

## 2. Speech to text

**In:** the audio from step 1. **Out:** text in the meeting language, both unfinished and finished.

| Process | What it does | Code |
|---|---|---|
| Recognize on the PC | Requires processing on the PC. If that setting does not take effect, the tool does not start | `listen` |
| Receive two kinds of results | Unfinished text keeps changing while someone speaks. It becomes final when the speech breaks off | `hear` |
| Use your terms as hints | Passes up to 100 terms from "Settings" as hints. Not used if the model does not support them | `addTerms` |
| Reconnect | If recognition ends, for example after silence, it starts again after 0.1 seconds. Unfinished speech is kept as final | `listen` |
| After a failure | Tries again after 1, 2, then 4 seconds and so on (10 at most). After six failures in a row, it stops and shows the reason | `listen` |
| Keep your voice separate | A second recognizer handles the microphone at the same time. On a PC where the two stop each other, the microphone turns off and the meeting captions continue | `listenMic`, `clashed` |

## 3. Join sentences

**In:** the finished text from step 2. **Out:** one line of speech.

Unfinished text skips this step and goes straight to step 4.

| Process | What it does | Code |
|---|---|---|
| Find the previous speech | Looks through the last four lines for one from the same side (the others or you) in the same language | `joinable` |
| See how it ended | Uses punctuation and the last word to sort it into "finished", "more is coming" or "neither". The period in an abbreviation such as "Dr." does not count as an ending | `ends`, `goesOn` |
| Measure the pause | Takes the time from when the previous speech became final to when the next one began. Joins within 3, 2 or 0.8 seconds, depending on the ending | `joinable` |
| Recognize replies | Speech that starts with "Okay", "No" and so on is treated as another person, so it is less likely to be joined | `isReply` |
| Limit the length | Does not join if the original would exceed 240 characters (100 in Chinese, Japanese and Korean) | `joinable` |
| Queue for translation | Puts the joined or new line in the queue. The earlier translation stays until the new one is ready | `commit` |

The full rules are in [How sentences are joined](../README.md#how-sentences-are-joined). You can turn this off in "Settings".

## 4. Translate

**In:** the lines from step 3 and the unfinished text from step 2. **Out:** text in the target language.

| Process | What it does | Code |
|---|---|---|
| Finished speech first | Translates the queue in order, one at a time | `pump` |
| Unfinished speech | Only when the queue is empty, translates the latest text as a provisional translation. The others come before you | `pump` |
| Drop outdated results | If more speech was joined during translation, that result is dropped and the joined text is translated again | `pump` |
| Limit the time | After 10 seconds without a result, gives up, says so on that line and moves on | `translate` |
| Keep the direction right | Each line remembers the languages it was heard in, so changing languages does not affect earlier lines. Your own speech can be translated the other way | `getTranslator`, `changeLang` |

Chrome's translation receives one line at a time. It does not get the previous lines or the terms from "Settings".

## 5. Show captions

**In:** the original and the translation. **Out:** the main screen, the small window and a text file.

| Process | What it does | Code |
|---|---|---|
| Main screen | Shows the translation, original, time and direction. Green for the others, blue for you. Provisional translations are in color | `render`, `makeRow` |
| Follow the latest | Scrolls down when a caption appears, but not while you are reading further up | `render` |
| Stay light in long meetings | Keeps about 200 lines on the main screen and 30 in the small window. Older ones stay in memory, and a button on the main screen brings them back | `build`, `showOlder` |
| Small window | Shows the same captions in a window that stays on top. Compact mode shows only the translation of the current speech | `openPip`, `applyOnly` |
| Save | After you confirm, waits up to 4 seconds for final translations, then writes the time, translation and original to a text file | `download` |
| Clear | "Clear" discards the captions and the audio being recognized. Late results are ignored. Closing the page erases everything | `hear`, `listen` |

Captions are not written to the HTML file or to Chrome's saved data.

## Data from Google

Steps 2 and 4 use data that Chrome downloads from Google. No meeting audio or text is sent in return.

Their contents, size and location are in the "Data kept by Chrome" part of the [overall diagram](#overall-functional-block-diagram).

The file and folder names come from the Chromium source code and have not been checked on a real PC.
