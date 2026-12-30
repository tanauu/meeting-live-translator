// Live_Meeting_Translator.html を本物の Chromium で開いて動きを確かめる。
// 音声認識と翻訳は偽物に差し替える（モデルのダウンロードが要るため）。認識や翻訳の品質は確かめていない。
const {chromium} = require('playwright'), path = require('path'), assert = require('assert'), fs = require('fs'), os = require('os');
const url = 'file://' + path.resolve(__dirname, '../Live_Meeting_Translator.html');
const mock = o => {
  // 本物と同じく、ダウンロードの開始にはクリックが要り、1 回のクリックで 1 つしか始められない
  let click = false; addEventListener('click', () => { click = true; }, true);
  const gesture = () => { if (!click) throw new DOMException('Requires handling a user gesture', 'NotAllowedError'); click = false; };
  const T = window.T = {recs: [], tr: [], sr: o.sr || 'available', installed: 0};
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    static async available(x) { if (x.quality && o.noQuality || [o.noLang].flat().includes(x.langs[0])) return 'unavailable'; return T.sr; }
    static async install() { gesture(); T.installed++; T.sr = 'available'; return true; }
    get processLocally() { return !!this.pl; } set processLocally(x) { this.pl = x; }
    constructor() { T.recs.push(this); }
    start(t) { this.track = t; setTimeout(() => this.onstart?.()); } stop() { setTimeout(() => this.onend()); } abort() { this.stop(); }
    emit(list, idx = 0) { this.onresult({resultIndex: idx, results: list.map(([t, f]) => Object.assign([{transcript: t}], {isFinal: f}))}); }
  };
  if (o.noLocal) delete SpeechRecognition.prototype.processLocally;
  window.Translator = {availability: async x => x.sourceLanguage === o.dlLang ? 'downloadable' : o.tr || 'available', create: async x => { if (o.tr === 'downloadable') gesture(); o.tr = 'available'; const tag = x.sourceLanguage + x.targetLanguage === 'enja' ? 'JA:' : x.sourceLanguage + '>' + x.targetLanguage + ':'; return {translate: async s => { T.tr.push(s); if (s.startsWith('fail')) throw new Error('fake'); if (s.startsWith('stuck')) await new Promise(() => {}); await new Promise(r => setTimeout(r, s.startsWith('hang') ? 7000 : s.startsWith('slow') ? 300 : 5)); return tag + s; }}; }};
  T.mics = []; T.ask = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    T.ask++; if (o.micErr) throw new DOMException('x', o.micErr);
    const c = new AudioContext(), d = c.createMediaStreamDestination(); T.mics.push(d.stream.getAudioTracks()[0]); return d.stream;
  };
  if (!o.realCapture) navigator.mediaDevices.getDisplayMedia = async () => {
    if (o.deny) throw new DOMException('x', 'NotAllowedError');
    if (o.noAudio) return new MediaStream();
    const c = new AudioContext(), d = c.createMediaStreamDestination(), s = c.createOscillator(); s.connect(d); s.start(); return d.stream;
  };
};
// 開き直して、記憶した設定で開くかを見る
const reopen = async (p, ok) => {
  await p.reload(); await p.waitForSelector('#go:enabled'); if (await p.evaluate(ok)) return;
  assert.fail('設定が記憶されていない: ' + await p.evaluate(() => JSON.stringify({...localStorage})));
};
// Claude API の偽物。hold の間は返事を待たせる。status・reply で失敗や変わった返事にする
const KEY = 'sk-ant-test-' + 'x'.repeat(30); // 本物のキーではない
const fakeApi = async ctx => {
  const api = {calls: [], status: 200, reply: null, hold: false, waiting: [], release() { api.hold = false; api.waiting.splice(0).forEach(f => f()); }};
  await ctx.route('https://api.anthropic.com/**', async r => {
    const q = r.request(), body = q.postDataJSON(); api.calls.push({method: q.method(), path: new URL(q.url()).pathname, body, headers: q.headers()});
    if (api.hold) await new Promise(ok => api.waiting.push(ok));
    const text = body && JSON.parse(body.messages[0].content).current.text;
    const ok = {stop_reason: 'end_turn', content: [{type: 'thinking', thinking: ''}, {type: 'text', text: 'AI:' + text}], usage: {input_tokens: 1000, output_tokens: 100}, ...api.reply};
    await r.fulfill({status: api.status, headers: {'access-control-allow-origin': '*'}, json: api.status === 200 ? ok : {type: 'error', error: {type: 'x', message: 'server says no'}}}).catch(() => {}); // 取り消された
  });
  return api;
};
const aiOnWith = async p => { await p.fill('#aiKey', KEY); await p.press('#aiKey', 'Enter'); await p.waitForFunction(() => aiOn && !aiBusy); };
// 多くのテストは日本語表示で確かめる（en: true は初期状態の英語）。開いた直後に保存データに触れると、まれに空になるので、画面が出てから切り替える
const cases = {
  async '確定と途中の表示・順番'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    assert.deepEqual(await p.evaluate(() => [T.recs[0].processLocally, T.recs[0].quality, T.recs[0].track.kind]), [true, 'conversation', 'audio']);
    await p.evaluate(() => T.recs[0].emit([['hello', false]]));
    await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:hello');
    await p.evaluate(() => { T.recs[0].emit([['slow one', true]]); T.recs[0].emit([['slow one', true], ['two', true], ['thr', false]], 1); });
    await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:thr');
    assert.deepEqual(await p.$$eval('.row:not(.live) .ja', e => e.map(x => x.textContent)), ['JA:slow one', 'JA:two']);
  },
  async '古い途中訳が次の発言に混ざらない'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => { T.recs[0].emit([['slow a', false]]); T.recs[0].emit([['slow a', true], ['b', false]]); });
    assert.equal(await p.textContent('.live .ja'), '');
    await p.waitForTimeout(170); assert.notEqual(await p.textContent('.live .ja'), 'JA:slow a');
    await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:b');
  },
  async '切れてもつなぎ直し、言いかけを残す'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => { T.recs[0].emit([['cut off', false]]); T.recs[0].onend(); });
    await p.waitForFunction(() => T.recs.length === 2);
    await p.waitForFunction(() => document.querySelector('.row:not(.live) .ja')?.textContent === 'JA:cut off');
    await p.click('#go'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => T.recs.length), 2); assert.equal(await p.textContent('#go'), '開始');
  },
  async '用語が未対応なら外してつなぎ直す'(p) {
    await p.click('summary'); await p.fill('#terms', 'ECU, AUTOSAR');
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    assert.equal(await p.evaluate(() => T.recs[0].phrases.length), 2);
    await p.evaluate(() => { T.recs[0].onerror({error: 'phrases-not-supported'}); T.recs[0].onend(); });
    await p.waitForFunction(() => T.recs[1]?.track); assert.equal(await p.evaluate(() => T.recs[1].phrases), undefined);
  },
  async '致命的なエラーで止まる'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => { T.recs[0].onerror({error: 'service-not-allowed'}); T.recs[0].onend(); });
    assert.match(await p.textContent('#msg'), /service-not-allowed/); assert.equal(await p.textContent('#go'), '開始');
  },
  async '会議中の言語の切り替え'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => T.recs[0].emit([['slow done', true], ['half', false]]));
    await p.selectOption('#src', 'fr'); await p.waitForFunction(() => T.recs[1]?.track);
    assert.deepEqual(await p.evaluate(() => [T.recs[1].lang, T.recs[1].track === T.recs[0].track, T.recs[1].track.readyState]), ['fr-FR', true, 'live']);
    assert.ok(await p.evaluate(() => T.recs.every(r => r.processLocally === true)));
    await p.evaluate(() => T.recs[1].emit([['bonjour', true]]));
    await p.waitForFunction(() => [...document.querySelectorAll('.row:not(.live) .ja')].map(x => x.textContent).join() === 'JA:slow done,JA:half,fr>ja:bonjour');
    assert.match(await p.textContent('#st'), /フランス語→日本語/);
  },
  '言語の選択（入れ替え・記憶）': [{profile: true, en: true}, async p => {
    assert.equal(await p.evaluate(() => localStorage.length), 0); // 起動しただけでは何も書き込まない
    await p.selectOption('#src', 'vi'); await p.waitForSelector('#go:enabled');
    await p.selectOption('#dst', 'vi'); await p.waitForSelector('#go:enabled');
    assert.deepEqual([await p.inputValue('#src'), await p.inputValue('#dst')], ['ja', 'vi']);
    await p.click('#plus');
    await reopen(p, () => document.getElementById('src').value === 'ja' && document.getElementById('dst').value === 'vi' && document.documentElement.style.getPropertyValue('--fs') === '22px');
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); assert.equal(await p.evaluate(() => T.recs[0].lang), 'ja-JP');
  }],
  '使えない言語・未準備の言語へ会議中に切り替え': [{noLang: 'vi-VN', dlLang: 'fr'}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.selectOption('#src', 'vi'); await p.waitForSelector('#msg:visible'); assert.match(await p.textContent('#msg'), /ベトナム語の音声認識が使えません/);
    assert.equal(await p.evaluate(() => T.recs[0].track.readyState), 'ended');
    await p.selectOption('#src', 'fr'); await p.waitForFunction(() => /準備する/.test(document.getElementById('go').textContent));
    await p.selectOption('#src', 'en'); await p.waitForFunction(() => document.getElementById('go').textContent === '開始');
  }],
  '中国語（別名の言語コードと字形）': [{noLang: 'zh-CN'}, async p => {
    await p.selectOption('#src', 'zh'); await p.waitForSelector('#go:enabled'); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    assert.equal(await p.evaluate(() => T.recs[0].lang), 'cmn-Hans-CN');
    await p.evaluate(() => T.recs[0].emit([['你好', true]])); await p.waitForFunction(() => document.querySelector('.ja').textContent === 'zh>ja:你好');
    assert.deepEqual(await p.evaluate(() => [document.querySelector('.en').lang, document.querySelector('.ja').lang]), ['zh', 'ja']);
  }],
  'ドイツ語・スペイン語・韓国語': [{join: true}, async p => {
    for (const [i, [k, code, a, b, name]] of [['de', 'de-DE', 'wir prüfen das, weil', 'es wichtig ist.', 'ドイツ語'], ['es', 'es-ES', 'necesitamos revisar el', 'documento.', 'スペイン語'], ['ko', 'ko-KR', '확인했지만', '문제가 있습니다', '韓国語']].entries()) {
      await p.selectOption('#src', k); if (!i) { await p.waitForSelector('#go:enabled'); await p.click('#go'); }
      await p.waitForFunction(c => T.recs.at(-1)?.track && T.recs.at(-1).lang === c, code); assert.match(await p.textContent('#st'), new RegExp(name + '→日本語'));
      await p.evaluate(([a, b]) => { const r = T.recs.at(-1); r.emit([[a, true]]); r.emit([[a, true], [b, true]], 1); }, [a, b]);
      await p.waitForFunction(x => rows.at(-1).ja === x, `${k}>ja:${a} ${b}`); assert.equal(await p.evaluate(() => rows.length), i + 1); assert.equal(await p.evaluate(() => [...document.querySelectorAll('.row:not(.live) .en')].at(-1).lang), k);
    }
    const kind = (lang, l) => p.evaluate(([lang, l]) => l.map(x => ends(x, lang) ? '終' : goesOn(x, lang) ? '続' : '?').join(''), [lang, l]);
    assert.equal(await kind('de', ['das ist gut und', 'ich denke, dass', 'ich lade Sie ein', 'das ist fertig.', 'kommen Sie mit', 'nächsten Dienstag']), '続続?終??');
    assert.equal(await kind('es', ['vamos a', 'creo que', '¿por qué', 'ya está.', 'solo una', 'el martes']), '続続?終??');
    assert.equal(await kind('ko', ['확인하면', '문서를', '확인했습니다', '괜찮습니까', '확인해 주세요', '오늘 회의', '다음 화면', '다음 주 화요일']), '続続終終終???');
    assert.deepEqual(await p.evaluate(() => [['Ja, genau.', 'de'], ['Jahr 2026', 'de'], ['Gut gemacht', 'de'], ['Sí, claro.', 'es'], ['No es posible', 'es'], ['네, 알겠습니다', 'ko'], ['네 개입니다', 'ko'], ['예산은', 'ko']].map(([x, l]) => isReply(x, l))), [true, false, false, true, false, true, false, false]);
  }],
  async '消去で途中の発言も消える'(p) {
    p.on('dialog', d => d.accept());
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => T.recs[0].emit([['old', true], ['half', false]])); await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:half');
    await p.click('#clear'); await p.waitForFunction(() => T.recs[1]?.track);
    assert.ok(!/old|half/.test(await p.textContent('#log'))); assert.ok(await p.isDisabled('#clear'));
    await p.evaluate(() => T.recs[1].emit([['new', true]])); await p.waitForFunction(() => document.querySelector('.ja').textContent === 'JA:new');
    assert.equal(await p.locator('.row:not(.live)').count(), 1);
  },
  async '入れ替えボタン・波形・使い方の表示'(p) {
    assert.equal(await p.locator('.steps li:visible').count(), 3);
    await p.click('#swap'); await p.waitForSelector('#go:enabled'); assert.deepEqual([await p.inputValue('#src'), await p.inputValue('#dst')], ['ja', 'en']);
    const max = () => p.evaluate(() => Math.max(...[...document.querySelectorAll('#bars i')].map(e => new DOMMatrix(getComputedStyle(e).transform).d)));
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.waitForFunction(() => document.getElementById('lv').value > 0.3); await p.waitForTimeout(300); assert.ok(await max() > 0.3);
    await p.evaluate(() => T.recs[0].emit([['x', true]])); await p.waitForFunction(() => document.querySelector('.ja').textContent === 'ja>en:x'); assert.equal(await p.locator('.steps li:visible').count(), 0);
    await p.click('#swap'); await p.waitForFunction(() => T.recs[1]?.track); assert.equal(await p.evaluate(() => T.recs[1].lang), 'en-US');
    await p.click('#go'); await p.waitForTimeout(200); assert.ok(await max() < 0.15);
  },
  '訳文だけの表示': [{profile: true, en: true}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => T.recs[0].emit([['done', true], ['half', false]])); await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:half');
    const shown = sel => p.evaluate(s => [document, documentPictureInPicture.window?.document].filter(Boolean).map(d => [...d.querySelectorAll(s)].filter(e => e.getClientRects().length).length), sel);
    await p.click('#only'); assert.deepEqual(await shown('.en'), [0]); assert.deepEqual(await shown('.ja'), [2]); assert.equal(await p.getAttribute('#only', 'aria-pressed'), 'true');
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.ja')); assert.deepEqual(await shown('.en'), [0, 0]);
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]); assert.match(fs.readFileSync(await d.path(), 'utf8'), /JA:done\r\ndone/); // 保存には原文も入る
    await p.click('#only'); assert.deepEqual(await shown('.en'), [2, 2]); await p.click('#only'); assert.deepEqual(await shown('.en'), [0, 0]);
    p.on('dialog', x => x.accept()); await p.click('#go'); await reopen(p, () => document.body.classList.contains('only'));
  }],
  '小窓の コンパクトモード': [{profile: true, en: true}, async p => {
    const shown = () => p.evaluate(() => [...documentPictureInPicture.window.document.querySelectorAll('.time, .ja, .en, .empty')].filter(e => e.getClientRects().length).map(e => e.textContent));
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.click('#slim'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.empty')); // 閉じていれば開く
    assert.deepEqual(await shown(), ['Translations will appear here.']);
    await p.evaluate(() => T.recs[0].emit([['one', true], ['two', true]])); await p.waitForFunction(() => rows[1]?.ja === 'JA:two'); assert.deepEqual(await shown(), ['JA:two']);
    await p.evaluate(() => T.recs[0].emit([['slow three', false]])); assert.deepEqual(await shown(), ['JA:two']); // 訳が出るまでは直前の発言のまま
    await p.waitForFunction(() => live.ja === 'JA:slow three'); assert.deepEqual(await shown(), ['JA:slow three']);
    await p.evaluate(() => T.recs[0].emit([['slow three!', true]])); assert.deepEqual(await shown(), ['JA:slow three']); // 確定の訳ができるまで途中の訳を残す
    await p.waitForFunction(() => rows[2].ja === 'JA:slow three!'); assert.deepEqual(await shown(), ['JA:slow three!']);
    await p.evaluate(() => T.recs[0].emit([['long '.repeat(80) + 'END', true]])); await p.waitForFunction(() => rows[3]?.ja.endsWith('END'));
    // 長い発言は末尾が見え、行の途中で切れない
    const [gap, lines] = await p.evaluate(() => { const l = documentPictureInPicture.window.document.querySelector('.log'), e = [...l.querySelectorAll('.ja')].find(e => e.getClientRects().length); return [l.getBoundingClientRect().bottom - e.getBoundingClientRect().bottom, l.clientHeight / 30]; });
    assert.ok(Math.abs(gap) < 1, 'gap ' + gap); assert.ok(Math.abs(lines - Math.round(lines)) < 0.05, 'lines ' + lines);
    assert.equal(await p.locator('.row:not(.live) .en:visible').count(), 4); // 本体の表示は変わらない
    await p.click('#slim'); assert.equal((await shown()).length, 8);
    await p.click('#slim'); p.on('dialog', x => x.accept()); await p.click('#go'); await reopen(p, () => document.getElementById('slim').ariaPressed === 'true');
  }],
  async '一時停止と再開'(p) {
    const mode = m => p.waitForFunction(m => document.body.dataset.mode === m, m), n = () => p.evaluate(() => T.recs.length);
    assert.ok(await p.isHidden('#hold')); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window);
    const badge = () => p.evaluate(() => { const b = documentPictureInPicture.window.document.querySelector('.badge'); return b.getClientRects().length ? b.textContent : ''; });
    assert.equal(await badge(), '');
    // 小窓のボタンでも止めて再開でき、字幕と重ならない。始まる前は出ない
    const pipBtn = () => p.evaluate(() => { const b = documentPictureInPicture.window.document.querySelector('.ctl .hold'); return b.getClientRects().length ? b.ariaLabel : ''; });
    const pipClick = () => p.evaluate(() => documentPictureInPicture.window.document.querySelector('.ctl .hold').click());
    assert.equal(await pipBtn(), '一時停止'); await pipClick(); await mode('pause'); await p.waitForFunction(() => session.idle); assert.equal(await pipBtn(), '再開');
    const clear = () => p.evaluate(() => { const d = documentPictureInPicture.window.document, l = d.querySelector('.log'); return l.getBoundingClientRect().right - parseFloat(getComputedStyle(l).paddingRight) <= d.querySelector('.ctl').getBoundingClientRect().left; });
    assert.ok(await clear()); await pipClick(); await mode('run'); assert.ok(await clear()); assert.equal(await n(), 2);
    await p.evaluate(() => { T.recs.shift(); }); // ここからは再開後の認識を 1 つ目として数える
    await p.evaluate(() => T.recs[0].emit([['half', false]])); await p.click('#hold'); await mode('pause');
    await p.waitForFunction(() => session.idle); assert.equal(await p.textContent('#hold'), '再開'); assert.equal(await badge(), '一時停止中');
    await p.waitForFunction(() => rows[0]?.ja === 'JA:half'); // 言いかけは残る
    await p.waitForTimeout(400); assert.equal(await n(), 1); assert.deepEqual(await p.evaluate(() => [T.recs[0].track.readyState, T.recs[0].track.enabled]), ['live', false]);
    await p.click('#hold'); await mode('run'); assert.equal(await n(), 2); assert.deepEqual(await p.evaluate(() => [T.recs[1].track === T.recs[0].track, T.recs[1].track.enabled]), [true, true]); assert.equal(await badge(), '');
    await p.evaluate(() => { document.getElementById('hold').click(); document.getElementById('hold').click(); }); // すぐ押し直しても、二重に始まらない
    await p.waitForTimeout(400); assert.equal(await n(), 3); await mode('run');
    await p.click('#hold'); await p.waitForFunction(() => session.idle); await p.selectOption('#src', 'fr'); await p.waitForFunction(() => !document.getElementById('src').disabled); // 一時停止中の言語の切り替え
    assert.equal(await n(), 3); await mode('pause'); await p.click('#hold'); assert.equal(await p.evaluate(() => T.recs[3].lang), 'fr-FR');
    await p.evaluate(() => T.recs[3].emit([['oui', true]])); await p.waitForFunction(() => rows.at(-1).ja === 'fr>ja:oui');
    await p.click('#hold'); await p.waitForFunction(() => session.idle); await p.click('#go'); await mode('ready'); assert.ok(await p.isHidden('#hold')); assert.equal(await badge(), '停止しました'); assert.equal(await pipBtn(), ''); assert.equal(await p.evaluate(() => T.recs[0].track.readyState), 'ended');
  },
  async '消去の後に遅れて届いた結果を出さない'(p) {
    p.on('dialog', d => d.accept());
    const late = i => p.evaluate(i => { const r = T.recs[i]; if (r.onresult) { r.emit([['SECRET part', false]]); r.emit([['SECRET', true]]); } }, i);
    const none = async when => { await p.waitForTimeout(150); assert.ok(!(await p.evaluate(() => [document, documentPictureInPicture.window?.document].map(d => d?.querySelector('.log').innerHTML).join() + JSON.stringify([rows, live, queue].flat().map(x => x.en + x.ja)))).includes('SECRET'), when); };
    const say = async i => { await p.evaluate(i => T.recs[i].emit([['said', true]]), i); await p.waitForFunction(() => rows.at(-1)?.ja === 'JA:said'); };
    const last = () => p.evaluate(() => T.recs.length - 1), run = async n => { await p.waitForFunction(n => T.recs[n]?.track, n); };
    await p.click('#go'); await run(0); await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log'));
    await say(0); await p.evaluate(() => { document.getElementById('go').click(); document.getElementById('clear').click(); }); await late(0); await none('停止 → 消去 → 遅れた結果');
    await p.click('#go'); await run(1); await late(0); await none('消去の後に開始し直してから、前の結果'); await say(1);
    await p.click('#clear'); await late(1); await none('翻訳中（言いかけなし）に消去 → 遅れた結果'); await run(2); await say(2);
    await p.evaluate(() => { document.getElementById('hold').click(); document.getElementById('clear').click(); }); await late(2); await none('一時停止 → 消去 → 遅れた結果');
    await p.click('#hold'); const n = await last(); await run(n); await say(n);
    await p.evaluate(() => document.getElementById('go').click()); await p.evaluate(n => T.recs[n].emit([['last words', true]]), n); await p.waitForFunction(() => rows.at(-1).ja === 'JA:last words'); // 消去していなければ、停止間際の言葉は残す
  },
  async '翻訳が終わってから保存する'(p) {
    p.on('dialog', d => d.accept());
    const saved = async act => { const [d] = await Promise.all([p.waitForEvent('download', {timeout: 6000}), p.evaluate(act)]); return fs.readFileSync(await d.path(), 'utf8').replace(/^\ufeff/, '').replace(/\[.*?\]\r\n/g, '').split('\r\n').filter(Boolean); };
    const save = 'document.getElementById("save").click(); document.getElementById("saveYes").click()', stop = 'document.getElementById("go").click()';
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    assert.deepEqual(await saved(`T.recs[0].emit([['slow a', true], ['slow b', true]]); ${save}`), ['JA:slow a', 'slow a', 'JA:slow b', 'slow b']);
    await p.evaluate(() => T.recs[0].emit([['draft', false]])); await p.waitForFunction(() => live.ja === 'JA:draft');
    assert.deepEqual((await saved(`T.recs[0].emit([['slow final', true]]); ${save}`)).slice(4), ['JA:slow final', 'slow final']); // 途中の訳を確定として保存しない
    assert.deepEqual((await saved(`T.recs[0].emit([['tail', false]]); ${stop}; ${save}`)).slice(6), ['JA:tail', 'tail']); // 停止直後でも、最後の言葉まで入る
    await p.click('#go'); await p.waitForFunction(() => T.recs[1]?.track);
    let n = 0; p.on('download', () => n++); await p.evaluate(`T.recs[1].emit([['slow gone', true]]); ${save}; document.getElementById('clear').click()`); await p.waitForTimeout(700); assert.equal(n, 0); // 待つ間に消去したら保存しない
    assert.match((await saved(`T.recs.at(-1).emit([['hang', true]]); ${save}`)).join(), /未確定.*hang/); // 翻訳が返らなければ、未確定と書いて保存する
    assert.equal(await p.textContent('#save'), '保存'); assert.ok(await p.isEnabled('#save'));
  },
  async '前の会議の結果が次の会議に混ざらない'(p) {
    const late = (list) => p.evaluate(list => T.recs[0].emit(list), list), all = () => p.evaluate(() => rows.map(x => x.en + '=' + x.ja)), idle = () => p.waitForFunction(() => rows.every(x => x.done) && !working);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await late([['old', true], ['old half', false]]);
    await p.evaluate(() => { T.recs[0].stop = () => {}; document.getElementById('go').click(); }); // 終わるのが遅い音声認識
    await p.click('#go'); await p.waitForFunction(() => T.recs[1]?.track); await p.evaluate(() => T.recs[1].emit([['new half', false]]));
    await late([['old late', true]]); await late([['old late half', false]]); await p.evaluate(() => T.recs[0].onend()); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => live.en), 'new half'); assert.equal(await p.evaluate(() => T.recs.length), 2); // 前の会議が終わっても、次の会議に影響しない
    await p.evaluate(() => T.recs[1].emit([['new', true]])); await idle(); assert.deepEqual(await all(), ['old=JA:old', 'new=JA:new']);
    // 停止してから言語を変えた後に、前の会議の最後の言葉が届いても、元の言語として訳す
    await p.evaluate(() => { T.recs[1].stop = () => {}; document.getElementById('go').click(); }); await p.selectOption('#src', 'fr'); await p.waitForSelector('#go:enabled');
    await p.evaluate(() => T.recs[1].emit([['last a', true], ['last b', true]])); await p.evaluate(() => T.recs[1].emit([['last c', true]])); await idle();
    assert.deepEqual((await all()).slice(2), ['last a=JA:last a', 'last b=JA:last b', 'last c=JA:last c']); assert.deepEqual(await p.evaluate(() => rows.map(x => x.langs[0]).join()), 'en,en,en,en,en');
  },
  async '翻訳に失敗しても次の発言を訳す'(p) {
    const said = () => p.evaluate(() => rows.map(x => x.ja)), emit = l => p.evaluate(l => T.recs[0].emit(l), l);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await emit([['fail 1', true], ['next 1', true]]); await p.waitForFunction(() => rows.length === 2 && rows.every(x => x.done)); assert.match((await said())[0], /翻訳できませんでした/); assert.equal((await said())[1], 'JA:next 1');
    await emit([['fail half', false]]); await p.waitForTimeout(50); await emit([['next half', false]]); await p.waitForFunction(() => live.ja === 'JA:next half'); // 途中の訳の失敗
    await emit([['next 2', true]]); await p.waitForFunction(() => rows[2]?.ja === 'JA:next 2');
    // 翻訳が返ってこないときも、待ち続けない
    await p.evaluate(() => { try { trLimit = 300; } catch {} }); await emit([['stuck 1', true], ['next 3', true]]); await p.waitForFunction(() => rows[4]?.ja === 'JA:next 3', null, {timeout: 2500}); assert.match((await said())[3], /翻訳できませんでした/);
    await emit([['stuck half', false]]); await p.waitForTimeout(50); await emit([['next 4', true]]); await p.waitForFunction(() => rows[5]?.ja === 'JA:next 4', null, {timeout: 2500});
    assert.equal(await p.evaluate(() => document.body.dataset.mode), 'run');
  },
  async '言語の切り替え中に停止しても戻る'(p) {
    const slow = () => p.evaluate(() => { const a = Translator.availability; Translator.availability = async x => { await new Promise(r => setTimeout(r, 300)); return a(x); }; }), n = () => p.evaluate(() => T.recs.length);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await slow(); await p.evaluate(() => { T.recs[0].stop = () => {}; });
    await p.evaluate(() => { const s = document.getElementById('src'); s.value = 'fr'; s.dispatchEvent(new Event('change')); document.getElementById('go').click(); });
    await p.evaluate(() => T.recs[0].emit([['said a', true], ['said b', true]])); await p.evaluate(() => T.recs[0].emit([['said c', true]])); // 元の言語の、最後の言葉
    await p.evaluate(() => document.getElementById('go').click()); // 確認が済む前に、もう一度開始を押す
    await p.waitForTimeout(500); if (await n() === 1) await p.click('#go'); await p.waitForFunction(() => T.recs[1]?.track); await p.waitForTimeout(400);
    assert.deepEqual(await p.evaluate(() => [document.body.dataset.mode, T.recs.length, T.recs[1].lang, T.recs[0].track.readyState, T.recs[1].track.readyState]), ['run', 2, 'fr-FR', 'ended', 'live']);
    await p.evaluate(() => T.recs[1].emit([['bonjour', true]])); await p.waitForFunction(() => rows.length === 4 && rows.every(x => x.done));
    assert.deepEqual(await p.evaluate(() => rows.map(x => x.langs[0] + ':' + x.ja)), ['en:JA:said a', 'en:JA:said b', 'en:JA:said c', 'fr:fr>ja:bonjour']);
    // 切り替えの確認に失敗しても、停止したまま固まらない
    await p.evaluate(() => { let first = true; const a = Translator.availability; Translator.availability = async x => { if (first) { first = false; await new Promise(r => setTimeout(r, 200)); throw new Error('fake'); } return a(x); }; const s = document.getElementById('src'); s.value = 'en'; s.dispatchEvent(new Event('change')); document.getElementById('go').click(); });
    await p.waitForSelector('#go:enabled'); await p.waitForFunction(() => document.body.dataset.mode === 'ready'); assert.ok(await p.isEnabled('#src'));
    await p.click('#go'); await p.waitForFunction(() => T.recs[2]?.track); assert.equal(await p.evaluate(() => T.recs[2].lang), 'en-US');
  },
  // 速さは PC の混み具合で変わるので、主に「書き換えた数」と「読んだ数」が、件数で増えないことを確かめる
  async '1,200 件の字幕でも重くならない'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log'));
    const cost = n => p.evaluate(async n => {
      while (rows.length < n - 10) rows.push({t: '10:00:00', en: 'e' + rows.length, ja: 'j' + rows.length, langs: ['en', 'ja'], done: true});
      render(); const said = Array.from({length: n - 10}, () => ['old', true]); let reads = 0;
      const emit = tail => { const list = [...said, ...tail].map(([t, f]) => Object.assign([{transcript: t}], {isFinal: f})); T.recs[0].onresult({resultIndex: said.length, results: new Proxy(list, {get(o, k) { if (/^\d+$/.test(String(k))) reads++; return o[k]; }})}); };
      emit([['warm', false]]); await new Promise(r => setTimeout(r, 50));
      let changes = 0; const obs = [document, documentPictureInPicture.window.document].map(d => { const o = new MutationObserver(l => { changes += l.length; }); o.observe(d.querySelector('.log'), {childList: true, subtree: true, characterData: true, attributes: true}); return o; });
      reads = 0; const ms = [];
      for (let i = 0; i < 10; i++) { const a = performance.now(); emit([['now ' + i, false]]); document.getElementById('log').scrollHeight; ms.push(performance.now() - a); await new Promise(r => setTimeout(r, 15)); }
      for (let i = 0; i < 10; i++) { const a = performance.now(); emit([['done ' + rows.length, true]]); ms.push(performance.now() - a); said.push(['x', true]); }
      while (rows.some(x => !x.done) || working) await new Promise(r => setTimeout(r, 10));
      obs.forEach(o => o.disconnect()); return {changes, reads, ms: ms.sort((a, b) => a - b)[10], shown: document.querySelectorAll('#log .row').length, last: rows.at(-1).ja};
    }, n);
    const a = await cost(300), b = await cost(1200); console.log('    300 件', JSON.stringify(a), '\n    1,200 件', JSON.stringify(b));
    assert.ok(b.changes <= a.changes * 1.5 && b.reads <= a.reads * 1.5, JSON.stringify([a, b])); assert.ok(b.ms < 50, `${b.ms} ms`); assert.ok(b.shown <= 251); assert.match(b.last, /^JA:done/);
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]); assert.equal(fs.readFileSync(await d.path(), 'utf8').match(/^\ufeff?\[/gm).length, 1200);
  },
  '途中で切れた文をつなぐ': [{join: true, profile: true}, async p => {
    const emit = l => p.evaluate(l => T.recs.at(-1).emit(l), l), idle = () => p.waitForFunction(() => rows.every(x => x.done) && !working && !queue.length), ja = () => p.evaluate(() => rows.map(x => x.ja));
    const ago = ms => p.evaluate(ms => { rows.at(-1).at -= ms; }, ms), add = async (...l) => { for (const x of l) await emit([[x, true]]); await idle(); return ja(); }, wipe = () => p.evaluate(() => { rows.length = 0; render(); });
    const shown = () => p.evaluate(() => [document, documentPictureInPicture.window.document].map(d => [...d.querySelectorAll('.row:not(.live)')].map(e => e.querySelector('.ja').textContent + '/' + e.querySelector('.en').textContent).join()));
    p.on('dialog', d => d.accept());
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log')); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    // 句読点がまだ出ていない：間が短いときだけつなぐ
    assert.deepEqual(await add('we should move the release', 'to February'), ['JA:we should move the release to February']);
    await ago(1200); assert.equal((await add('next topic')).length, 2); await wipe();
    // 句読点が付く認識：文の終わりで切り、途中なら少し長い間でもつなぐ
    assert.deepEqual(await add('It is done.', 'We should move'), ['JA:It is done.', 'JA:We should move']);
    await ago(1200); assert.deepEqual(await add('the release.', 'OK?', '"Yes."', 'Then'), ['JA:It is done.', 'JA:We should move the release.', 'JA:OK?', 'JA:"Yes."', 'JA:Then']);
    assert.equal((await shown())[0], (await shown())[1]); assert.match((await shown())[0], /JA:We should move the release\.\/We should move the release\./); // 本体にも小窓にも、原文も訳も出る
    await ago(2500); assert.equal((await add('late')).length, 6); // 間が長い
    assert.equal((await add('x'.repeat(230), 'y'.repeat(20))).length, 7); await wipe(); // 長くなりすぎる
    // 話し始めで間を測る（長い続きでも、つながる）
    await add('First part'); await emit([['second', false]]); await ago(1500); await p.evaluate(() => { live.at -= 1500; }); assert.deepEqual(await add('second part.'), ['JA:First part second part.']);
    // 訳している間に続きが来ても、前半だけの訳で確定しない。前の訳は、訳し直す間も残る
    await wipe(); await emit([['slow one', true]]); await p.waitForTimeout(60); await emit([['two', true]]); await p.waitForTimeout(260); assert.equal(await p.evaluate(() => rows[0].done), false); await idle(); assert.deepEqual(await ja(), ['JA:slow one two']);
    await wipe(); await add('slow A'); await emit([['B', true]]); assert.match((await shown())[0], /^JA:slow A\/slow A B$/);
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]); assert.match(fs.readFileSync(await d.path(), 'utf8'), /JA:slow A B\r\nslow A B/); // 保存は、つないだ訳を待つ
    // つないだ文の翻訳に失敗しても、前の訳は残る。次の続きも訳せる
    await wipe(); await add('good'); await p.evaluate(() => { const f = rows[0].tr.translate; window.bad = true; rows[0].tr.translate = async s => { if (bad) throw new Error('fake'); return f(s); }; }); assert.match((await add('more'))[0], /^JA:good （翻訳できませんでした）$/);
    await p.evaluate(() => { bad = false; }); assert.deepEqual(await add('end.'), ['JA:good more end.']);
    // 音声認識のつなぎ直しをまたいでもつなぐ。一時停止・消去・言語の切り替え・次の会議ではつながない
    await wipe(); await emit([['cut', false]]); await p.evaluate(() => T.recs[0].onend()); await p.waitForFunction(() => T.recs[1]?.track); assert.deepEqual(await add('off here.'), ['JA:cut off here.']);
    await add('before'); await p.click('#hold'); await p.waitForFunction(() => session.idle); await p.click('#hold'); await p.waitForFunction(() => T.recs[2]?.track); assert.equal((await add('after')).length, 3);
    await p.selectOption('#src', 'zh'); await p.waitForFunction(() => T.recs[3]?.track); assert.equal((await add('我们应该')).length, 4); assert.equal((await add('改时间。')).at(-1), 'zh>ja:我们应该改时间。'); // 中国語は空白を入れない
    await add('然后'); await p.click('#go'); await p.click('#go'); await p.waitForFunction(() => T.recs[4]?.track); assert.equal((await add('新的')).length, 6);
    await p.click('#clear'); await p.waitForFunction(() => T.recs[5]?.track); assert.deepEqual(await add('完'), ['zh>ja:完']);
    // オフにでき、開き直しても残る
    await p.click('summary'); await p.click('#joinBox'); assert.equal((await add('了')).length, 2); await reopen(p, () => !joinOn && !document.getElementById('joinBox').checked);
  }],
  '日本語の文末で区切る': [{join: true}, async p => {
    // 句読点なし。間は 0.8 秒と 2 秒の間（1.2 秒）と、すぐ（0 秒）の 2 通り。[すぐ, 1.2 秒] でつながるか
    const kind = l => p.evaluate(l => l.map(x => ends(x, 'ja') ? '終' : goesOn(x, 'ja') ? '続' : '?').join(''), l);
    const end = ['確認しました', '次の議題です', 'いかがでしょうか', '共有してください', 'まだ決まっていません', '問題ありませんでした', 'そうですね', '進めましょう', 'よろしくお願いします', '終わりましたよね', '確認しました。', '本当？'];
    const on = ['この件なんですが', 'まだ途中ですけど', '間に合わないので', '資料を', '来週の', '東京と', '確認して', 'この件はですね', 'それでですね', '決まりましたら', '思いますが、', '確認しますので', 'ですから', 'えっと'];
    assert.equal(await kind(end), '終'.repeat(end.length)); assert.equal(await kind(on), '続'.repeat(on.length)); assert.equal(await kind(['行くよ', '来週の火曜日', 'それは無理だ']), '???');
    assert.deepEqual(await p.evaluate(() => [ends('desu です', 'en'), goesOn('は', 'zh')]), [false, false]); // ほかの言語には当てはめない
    await p.selectOption('#src', 'ja'); await p.waitForSelector('#go:enabled'); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = async (...l) => { await p.evaluate(l => { rows.length = 0; for (const [x, ms] of l) { if (rows.length) rows.at(-1).at -= ms; T.recs[0].emit([[x, true]]); } }, l); await p.waitForFunction(() => rows.every(x => x.done) && !working); return p.evaluate(() => rows.map(x => x.en)); };
    assert.deepEqual(await say(['確認しました', 0], ['次の議題です', 0], ['来週の火曜日', 0]), ['確認しました', '次の議題です', '来週の火曜日']); // 間が短くても、文が終わっていれば分ける
    assert.deepEqual(await say(['この件なんですが', 0], ['来週までに', 1200], ['決めたいと思います', 1200], ['いかがですか', 0]), ['この件なんですが来週までに決めたいと思います', 'いかがですか']); // 考えながら話しても 1 文になる
    assert.deepEqual(await say(['来週の火曜日', 0], ['開始', 1200]), ['来週の火曜日', '開始']); assert.deepEqual(await say(['この件ですが', 0], ['はい', 3500]), ['この件ですが', 'はい']);
  }],
  '英語・フランス語・ベトナム語の続きを見分ける': [{join: true}, async p => {
    const kind = (lang, l) => p.evaluate(([lang, l]) => l.map(x => ends(x, lang) ? '終' : goesOn(x, lang) ? '続' : '?').join(''), [lang, l]);
    for (const [lang, want, l] of [
      ['en', '続', ['We need to review the', 'and', 'I want to talk about the plan and', 'because', "I think we're", 'I think it’s', 'The status of', 'BUT', 'the plan, um,']],
      ['en', '?', ['Please log in', 'I agree with that', 'I think so', 'We bought sand', 'the theory', 'yes we can', "let's"]], ['en', '終', ['We are done.', 'Is this for?']],
      ['fr', '続', ['Nous devons revoir le', 'la réunion de', 'parce que', "Je pense qu'", 'il faut parler à', 'l’']], ['fr', '?', ['Il est là', 'prends-le', 'nous sommes prêts', 'merci beaucoup']],
      ['vi', '続', ['Chúng ta cần xem lại và', 'kế hoạch của', 'bởi vì', 'tôi nghĩ rằng', 'chúng tôi đang', 'Kế hoạch của'.normalize('NFD')]],
      ['vi', '終', ['Cảm ơn anh ạ', 'Chúng ta bắt đầu nhé', 'Đẹp nhỉ', 'Cảm ơn anh ạ'.normalize('NFD'), 'Xong rồi.']], ['vi', '?', ['Bạn có hiểu không', 'Tôi làm xong rồi', 'cuộc họp']],
    ]) assert.equal(await kind(lang, l), want.repeat(l.length), lang + ' ' + l.join(' / '));
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = async (...l) => { await p.evaluate(l => { rows.length = 0; for (const [x, ms] of l) { if (rows.length) rows.at(-1).at -= ms; T.recs.at(-1).emit([[x, true]]); } }, l); await p.waitForFunction(() => rows.every(x => x.done) && !working); return p.evaluate(() => rows.map(x => x.en)); };
    assert.deepEqual(await say(['We should move the', 0], ['release to', 2500], ['February', 2500], ['Next topic', 1200]), ['We should move the release to February', 'Next topic']); // 句読点が出ていない
    assert.deepEqual(await say(['OK.', 0], ['We should move the', 0], ['release', 2500], ['next', 2500], ['and', 0], ['end', 3500]), ['OK.', 'We should move the release', 'next and', 'end']); // 句読点が付く認識
    await p.selectOption('#src', 'vi'); await p.waitForFunction(() => T.recs[1]?.track); assert.deepEqual(await say(['Chúng ta bắt đầu nhé', 0], ['Kế hoạch của', 0], ['tháng hai', 2500]), ['Chúng ta bắt đầu nhé', 'Kế hoạch của tháng hai']);
  }],
  'カンマやコロンの後は続きとみなす': [{join: true}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = async (...l) => { await p.evaluate(l => { rows.length = 0; session && delete conf.langs.mark; for (const [x, ms] of l) { if (rows.length) rows.at(-1).at -= ms; T.recs[0].emit([[x, true]]); } }, l); await p.waitForFunction(() => rows.every(x => x.done) && !working); return p.evaluate(() => rows.map(x => x.en)); };
    assert.deepEqual(await say(['If necessary,', 0], ['we can change the schedule.', 2500]), ['If necessary, we can change the schedule.']);
    for (const x of ['The agenda is as follows:', 'It is late;', 'He said, "well,"', 'One more thing —']) assert.deepEqual(await say([x, 0], ['next', 2500]), [x + ' next'], x);
    assert.deepEqual(await say(['If necessary,', 0], ['we can', 3500]), ['If necessary,', 'we can']); // 長く空いたら分ける
    // 文中のカンマも、句読点を付ける認識だという手がかりにする。数字や時刻の , : は数えない
    assert.deepEqual(await say(['Yes, we can', 0], ['do it', 1500]), ['Yes, we can do it']); assert.deepEqual(await say(['It costs 1,000 at 10:30 today', 0], ['next', 1500]), ['It costs 1,000 at 10:30 today', 'next']);
    assert.deepEqual(await say(['Done.', 0], ['Next', 0]), ['Done.', 'Next']);
    assert.deepEqual(await p.evaluate(() => [['Si nécessaire,', 'fr'], ['Nếu cần,', 'vi'], ['如果需要，', 'zh'], ['必要なら、', 'ja'], ['確認しました、', 'ja'], ['議題：', 'ja']].map(([x, l]) => goesOn(x, l) && !ends(x, l))), Array(6).fill(true)); // 全言語
  }],
  '英語の略語を文末と間違えない': [{join: true}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = async (a, b, ms = 2500) => { await p.evaluate(([a, b, ms]) => { rows.length = 0; delete conf.langs.mark; T.recs[0].emit([[a, true]]); rows[0].at -= ms; T.recs[0].emit([[b, true]]); }, [a, b, ms]); await p.waitForFunction(() => rows.every(x => x.done) && !working); return p.evaluate(() => rows.length); };
    const one = [['Please ask Mr.', 'Smith'], ['I met Dr.', 'Lee'], ['This is Prof.', 'Kim'], ['some sensors, e.g.', 'radar'], ['the ECU, i.e.', 'the controller'], ['E.g.', 'radar'], ['Please check Fig.', '3'], ['See Fig.', 'B on page 2'], ['as shown in fig.', 'three'], ['Use pump No.', '2'], ['Use part No.', 'five'], ['(see Vol.', '2)'], ['It is version A vs.', 'version B']];
    for (const [a, b] of one) assert.equal(await say(a, b), 1, a + ' / ' + b);
    const two = [['No.', '3 people came'], ['No.', 'I do not think so'], ['Is it ready? No.', '2 tests failed'], ['They said no.', '3 days later it changed'], ['I ate a fig.', 'It was good'], ['It takes 10 sec.', '3 times a day'], ['It is done.', '3 items are left'], ['Ask the doctor.', 'Then go'], ['Please check Fig.', 'Thank you']]; // 本当の文末
    for (const [a, b] of two) assert.equal(await say(a, b, 0), 2, a + ' / ' + b);
    assert.equal(await say('Please ask Mr.', 'Smith', 3500), 2); // 長く空いたら分ける
    await p.evaluate(() => { rows.length = 0; delete conf.langs.mark; T.recs[0].emit([['I met Dr. Lee today', true]]); }); assert.ok(!await p.evaluate(() => conf.langs.mark)); // 略語の . は、句読点を付ける認識だという手がかりにしない
    assert.equal(await p.evaluate(() => goesOn('Mr.', 'fr')), false);
  }],
  '相づちや返事を前の発言につなげない': [{join: true}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); let lang = 'en';
    const say = async (a, b, ms = 0, mark = true) => { await p.evaluate(([a, b, ms, mark, lang]) => { rows.length = 0; conf = {tr: conf.tr, langs: [lang, 'ja']}; conf.langs.mark = mark; resetLive(); T.recs[0].onresult = null; commit(a); rows[0].at -= ms; commit(b); resetLive(); pump(); render(); }, [a, b, ms, mark, lang]); await p.waitForFunction(() => rows.every(x => x.done) && !working); return p.evaluate(() => rows.length); };
    const A = 'We should release it tomorrow';
    for (const b of ['No, we need more time.', 'Yes, that works', 'Okay, let us go', 'Exactly.', 'I agree.', 'Sorry, I have a question', 'Thank you.', 'no we need more time', 'yeah sure', 'No', 'Of course.', 'Sounds good.']) assert.equal(await say(A, b), 2, b);
    // 言い直しと、文の途中の言葉は、これまでどおりつなぐ
    for (const [a, b] of [[A, 'no, wait, on Friday'], [A, 'sorry, I mean Friday'], [A, 'no I meant Friday'], ['We have', 'no time left'], ['It is', 'exactly the same'], ['We are', 'sorry for the delay'], ['I am not', 'sure we can'], ['It is', 'okay to release'], ['There is', 'no one here'], [A, 'if possible']]) assert.equal(await say(a, b, 700), 1, a + ' / ' + b);
    // 前が明らかに途中なら、短い間だけつなぐ
    assert.equal(await say('We should move the', 'sorry, the release', 700), 1); assert.equal(await say('We should move the', 'sorry, the release', 1200), 2); assert.equal(await say('We should move the', 'release', 1200), 1);
    for (const [l, a, two, one] of [['ja', '明日リリースする予定', ['はい', 'いや、時間が必要', '了解です', 'ありがとうございます'], ['いや、じゃなくて金曜日', 'いやな予感', '了解を得てから']], ['fr', 'On le fait demain matin', ['Oui, bien sûr', 'Non, pas demain', "D'accord."], ['non seulement ici']], ['vi', 'Chúng ta làm ngày mai', ['Vâng, được', 'Không, cần thêm thời gian'], ['không được']], ['zh', '我们明天发布', ['好的', '不，需要时间', '谢谢'], ['不是今天']]]) {
      lang = l; for (const b of two) assert.equal(await say(a, b), 2, l + ' ' + b); for (const b of one) assert.equal(await say(a, b), 1, l + ' ' + b);
    }
  }],
  '自分のマイク': [{profile: true, join: true}, async p => {
    const get = f => p.evaluate(f), rec = l => p.waitForFunction(l => T.recs.some(r => r.lang === l && r.track && !r.ended && r.running), l), mics = () => get(() => T.mics.map(x => x.readyState).join());
    const say = (l, list) => p.evaluate(([l, list]) => T.recs.findLast(r => r.lang === l && r.track).emit(list), [l, list]), all = async () => { await p.waitForFunction(() => rows.every(x => x.done) && !working && !queue.length); return get(() => rows.map(x => (x.me ? '自:' : '') + x.ja)); };
    p.on('dialog', d => d.accept());
    // 初めはオフ。オンにするまでマイクに触れない
    assert.equal(await p.textContent('#mic'), '自分のマイク：オフ'); assert.ok(await p.isHidden('#micNote'));
    await p.click('#go'); await rec('en-US'); await p.waitForTimeout(100); assert.deepEqual(await get(() => [T.ask, T.recs.length]), [0, 1]); assert.match(await p.textContent('#sMic'), /オフ/);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.ctl')); const pipMic = () => get(() => { const b = documentPictureInPicture.window.document.querySelector('.ctl .mic'); return b.getClientRects().length && b.ariaPressed === 'true' ? 'マイクオン' : ''; }); assert.equal(await pipMic(), '');
    assert.ok(await p.isVisible('#mic .cut')); // オフは斜線入り
    // オン：自分の日本語を、会議の言語に訳す。相手の字幕と混ざらない
    await p.click('#mic'); await rec('ja-JP'); assert.equal(await p.textContent('#mic'), '自分のマイク：オン'); assert.ok(await p.isHidden('#mic .cut')); assert.ok(await p.isVisible('#micNote')); assert.equal(await pipMic(), 'マイクオン'); assert.match(await p.textContent('#sMic'), /動作中/); assert.ok(await get(() => T.recs.every(r => r.processLocally)));
    await say('en-US', [['We should move the', true]]); await say('ja-JP', [['はい。', true]]); await say('en-US', [['release', false]]); await say('ja-JP', [['確認し', false]]);
    await p.waitForFunction(() => live.ja === 'JA:release' && me.live.ja === 'ja>en:確認し'); assert.deepEqual(await p.$$eval('.live', e => e.map(x => [x.hidden, x.querySelector('.ja').textContent])), [[false, 'JA:release'], [false, 'ja>en:確認し']]);
    await say('en-US', [['release.', true]]); await say('ja-JP', [['確認します', true]]); assert.deepEqual(await all(), ['JA:We should move the release.', '自:ja>en:はい。', '自:ja>en:確認します']); // 間に相づちが入っても、相手の文はつながる
    assert.deepEqual(await get(() => [document, documentPictureInPicture.window.document].map(d => [d.querySelectorAll('.row.me:not(.live)').length, d.querySelector('.row.last .ja').textContent, getComputedStyle(d.querySelector(d === document ? '.row.me .who' : '.row.me .ja'), '::before').content])), [[2, 'JA:We should move the release.', '"自分"'], [2, 'JA:We should move the release.', '"自分"']]);
    await p.click('#slim'); assert.deepEqual(await get(() => [...documentPictureInPicture.window.document.querySelectorAll('.ja')].filter(e => e.getClientRects().length).map(e => e.textContent)), ['JA:We should move the release.', 'ja>en:確認します']); await p.click('#slim'); // コンパクトモードでも、自分の最新の訳を出す
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]); const f = fs.readFileSync(await d.path(), 'utf8'); assert.match(f, /\] 自分\r\nja>en:確認します\r\n確認します/); assert.match(f, /\d\]\r\nJA:We should/);
    // 一時停止・停止で閉じ、再開でまた開く。オフにしても会議の字幕は続く
    await p.click('#hold'); assert.equal(await mics(), 'ended'); await p.click('#hold'); await rec('ja-JP'); await p.waitForFunction(() => me); assert.equal(await mics(), 'ended,live');
    await say('ja-JP', [['言いかけ', false]]); await p.keyboard.press('m'); assert.equal(await mics(), 'ended,ended'); await all(); assert.equal((await all()).at(-1), '自:ja>en:言いかけ'); assert.equal(await get(() => document.body.dataset.mode), 'run'); await say('en-US', [['Go on.', true]]); assert.equal((await all()).at(-1), 'JA:Go on.');
    // 言語を切り替えると、マイクも合わせて変わる。消去すると、遅れた結果も出ない
    await p.keyboard.press('m'); await p.waitForFunction(() => me); await p.selectOption('#src', 'fr'); await rec('fr-FR'); await p.waitForFunction(() => me?.conf.langs.join() === 'ja,fr'); await rec('ja-JP'); await say('ja-JP', [['了解です', true]]); assert.equal((await all()).at(-1), '自:ja>fr:了解です');
    await get(() => { window.old = T.recs.findLast(r => r.lang === 'ja-JP' && r.track); old.emit([['SECRET', false]]); document.getElementById('clear').click(); old.emit([['SECRET', true]]); }); await p.waitForTimeout(300); assert.deepEqual(await all(), []); assert.ok(!(await p.textContent('#log')).includes('SECRET')); assert.ok(await get(() => micOn));
    await p.click('#go'); await p.waitForTimeout(100); assert.ok(!(await mics()).includes('live'));
    // 停止するとオフに戻り、次の開始ではマイクに触れない。許可を待つ間に停止しても、オンにならない
    assert.equal(await p.textContent('#mic'), '自分のマイク：オフ'); assert.ok(await p.isHidden('#micNote')); const asked = await get(() => T.ask); await p.click('#go'); await p.waitForFunction(() => session?.rec.running); await p.waitForTimeout(100); assert.deepEqual(await get(() => [T.ask, micOn, !!me]), [asked, false, false]);
    await get(() => { const g = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => { await new Promise(ok => { window.allow = ok; }); navigator.mediaDevices.getUserMedia = g; return g(); }; }); await p.click('#mic'); await p.waitForFunction(() => window.allow); await p.click('#go'); await get(() => allow()); await p.waitForFunction(() => !micBusy); assert.equal(await get(() => micOn), false); assert.ok(!(await mics()).includes('live'));
    await p.click('#go'); await p.waitForFunction(() => session?.rec.running); await p.click('#mic'); await p.waitForFunction(() => me); assert.ok((await mics()).endsWith('live'));
    // 会議の言語で話すとき
    await p.selectOption('#micAs', 'src'); await p.waitForFunction(() => me?.conf.langs.join() === 'fr,ja' && me.rec.running); await get(() => me.rec.emit([['bonjour', true]])); assert.equal((await all()).at(-1), '自:fr>ja:bonjour');
    // 開き直すと必ずオフ。話す言語だけ覚えている
    await reopen(p, () => micAs === 'src'); assert.equal(await get(() => micOn), false); assert.equal(await get(() => T.ask), 0);
  }],
  '自分が話す言語の選択肢': [{profile: true}, async p => {
    const opts = () => p.$$eval('#micAs option', e => e.map(x => x.textContent));
    assert.ok(await p.isVisible('#micAs')); // 「設定」を開かなくても選べる
    assert.deepEqual(await opts(), ['日本語', '英語']); // 翻訳先、会議の順
    await p.click('#ui'); assert.deepEqual(await opts(), ['Japanese', 'English']); await p.click('#ui');
    await p.selectOption('#src', 'fr'); assert.deepEqual(await opts(), ['日本語', 'フランス語']);
    await p.click('#swap'); assert.deepEqual(await opts(), ['フランス語', '日本語']);
    await reopen(p, () => src === 'ja'); assert.deepEqual(await opts(), ['フランス語', '日本語']);
    for (const k of ['ja', 'en']) { await p.evaluate(k => setUi(k), k); assert.doesNotMatch(await p.evaluate(() => document.documentElement.textContent.replace(document.querySelector('script').textContent, '')), /\[object|undefined/); }
  }],
  '言語を入れ替えても自分が話す言語は変わらない': [{profile: true}, async p => {
    const me1 = () => p.$eval('#micAs', e => e.selectedOptions[0].textContent);
    assert.equal(await me1(), '日本語'); await p.click('#swap'); assert.equal(await me1(), '日本語'); await p.click('#swap'); assert.equal(await me1(), '日本語');
    await p.selectOption('#micAs', 'src'); assert.equal(await me1(), '英語'); await p.click('#swap'); assert.equal(await me1(), '英語');
    await reopen(p, () => src === 'ja'); assert.equal(await me1(), '英語');
    await p.selectOption('#src', 'fr'); assert.equal(await me1(), '英語'); // 英語は翻訳先として残っている
  }],
  async 'マイクの通知と無音の警告が消し合わない'(p) {
    const text = () => p.textContent('#msg'), has = x => p.waitForFunction(x => document.getElementById('msg').textContent.includes(x), x);
    await p.click('#go'); await p.waitForFunction(() => session?.rec.running);
    await p.evaluate(() => { window.gain = 0; const f = AnalyserNode.prototype.getFloatTimeDomainData; AnalyserNode.prototype.getFloatTimeDomainData = function (b) { f.call(this, b); b.fill(gain); }; const n = Date.now; window.skip = 0; Date.now = () => n() + skip; });
    await p.waitForTimeout(300); await p.evaluate(() => { skip += 21000; }); await has('音が届いていません');
    await p.click('#mic'); await p.waitForFunction(() => me?.rec.running); await has('音が届いていません'); // マイクをオンにしても、無音が続く間は警告を出し直す
    await p.evaluate(() => { const r = me.rec; r.onerror({error: 'audio-capture'}); r.onend(); }); await has('自分の声の認識が止まりました');
    await p.evaluate(() => { gain = .3; }); await p.waitForTimeout(500); assert.match(await text(), /自分の声の認識が止まりました/); // 音が戻っても、マイクの理由は残す
    await p.evaluate(() => { gain = 0; }); await p.waitForTimeout(300); await p.evaluate(() => { skip += 21000; }); await has('音が届いていません'); await p.evaluate(() => { gain = .3; }); await p.waitForFunction(() => document.getElementById('msg').hidden);
  },
  '会議中は操作パネルをたたむ': [{mini: true}, async p => {
    const h = () => p.$eval('.deck', e => e.getBoundingClientRect().height), top = () => p.$eval('.panel', e => e.getBoundingClientRect().top), vis = async ids => { const o = []; for (const x of ids) if (await p.isVisible(x)) o.push(x); return o; };
    await p.setViewportSize({width: 980, height: 700}); const all = ['h1', '#src', '#swap', '#dst', 'summary', '#ui'], h0 = await h(), t0 = await top();
    assert.deepEqual(await vis([...all, '#more']), all);
    await p.click('#go'); await p.waitForFunction(() => session?.rec.running);
    assert.deepEqual(await vis([...all, '#bars', '#st', '#mic', '#hold', '#go', '#more']), ['#bars', '#st', '#mic', '#hold', '#go', '#more']); assert.ok(await h() < 60, '1 行に収まる: ' + await h()); assert.ok(await top() < t0 / 2);
    // マイクをオンにしても 1 行。注意書きは 10 秒で消える
    await p.evaluate(() => { const s = setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms === 10000 ? 300 : ms, ...a); }); await p.click('#mic'); await p.waitForFunction(() => me?.rec.running); assert.ok(await p.isVisible('#micNote')); assert.ok(await p.isVisible('#micAs')); assert.deepEqual(await p.$eval('#mic', e => [e.ariaLabel, getComputedStyle(e, '::after').content]), ['自分のマイク：オン', '"オン"']); await p.waitForFunction(() => document.body.classList.contains('noted')); assert.ok(await p.isHidden('#micNote')); assert.ok(await h() < 60);
    for (const k of ['ja', 'en']) { await p.evaluate(k => { setUi(k); ptt = true; showMic(); }, k); assert.ok(await p.isVisible('#talk')); assert.ok(await h() < 60, '押して話すも 1 行に収まる: ' + k); } await p.evaluate(() => { setUi('ja'); ptt = false; showMic(); });
    // 開くと、言語も設定も使える。開閉や警告で欄が縮んでも、最新の字幕を追い続ける。上を読んでいる間は動かさない
    await p.evaluate(() => { for (let i = 0; i < 40; i++) session.rec.emit([['line ' + i, true]]); }); await p.waitForFunction(() => rows.length === 40 && rows.every(x => x.done)); const end = () => p.waitForFunction(() => { const e = document.getElementById('log'); return e.scrollHeight - e.scrollTop - e.clientHeight < 3; });
    await end(); await p.click('#more'); assert.equal(await p.getAttribute('#more', 'aria-expanded'), 'true'); assert.deepEqual(await vis(all), all); await end();
    await p.evaluate(() => { setMsg('silent'); render(); }); await end(); await p.evaluate(() => { setMsg(); session.rec.emit([['last', true]]); }); await p.waitForFunction(() => rows.at(-1).ja === 'JA:last'); await end();
    await p.evaluate(() => { document.getElementById('log').scrollTop = 100; }); await p.waitForTimeout(100); await p.click('#more'); await p.waitForTimeout(100); assert.equal(await p.$eval('#log', e => e.scrollTop), 100);
    // 一時停止中もたたんだまま。警告は出る。停止すると元に戻る
    await p.click('#hold'); assert.ok(await p.isHidden('#src')); assert.equal(await p.textContent('#hold'), '再開'); await p.evaluate(() => setMsg('silent')); assert.ok(await p.isVisible('#msg'));
    await p.click('#go'); assert.deepEqual(await vis([...all, '#more']), all); await p.evaluate(() => setMsg()); assert.equal(await h(), h0);
  }],
  async '相手と自分の色分け'(p) {
    await p.click('#mic'); await p.click('#go'); await p.waitForFunction(() => me?.rec.running && session.rec.running);
    await p.evaluate(() => { session.rec.emit([['Can you?', true], ['and', false]]); me.rec.emit([['できます。', true], ['では', false]]); }); await p.waitForFunction(() => rows.length === 2 && rows.every(x => x.done) && live.ja && me.live.ja);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.row.me'));
    const look = () => p.evaluate(() => [...document.querySelectorAll('#log .row')].map(e => [getComputedStyle(e.querySelector('.who'), '::before').content, e.querySelector('.dir').textContent, e.classList.contains('live')].join()));
    assert.deepEqual(await look(), ['"相手",EN → JA,false', '"自分",JA → EN,false', '"相手",EN → JA,true', '"自分",JA → EN,true']);
    for (const th of ['light', 'dark']) { await p.evaluate(th => { theme = th; applyTheme(); }, th);
      const c = await p.evaluate(() => [document, documentPictureInPicture.window.document].map(d => [...d.querySelectorAll('.row')].map(e => d.defaultView.getComputedStyle(e).borderLeftColor))); for (const x of c) { assert.equal(x[0], x[2]); assert.equal(x[1], x[3]); assert.notEqual(x[0], x[1]); } assert.deepEqual(c[0], c[1]); }
    const names = () => p.evaluate(() => { const d = documentPictureInPicture.window.document; return [...d.querySelectorAll('.row:not(.live) .ja')].map(e => d.defaultView.getComputedStyle(e, '::before').content); }); assert.deepEqual(await names(), ['"相手"', '"自分"']);
    await p.click('#ui'); assert.deepEqual(await names(), ['"Other"', '"You"']); assert.match((await look())[1], /^"You"/);
  },
  async '押したまま確認画面が出ても聞き続けない'(p) {
    await p.check('#ptt'); await p.click('#mic'); await p.click('#go'); await p.waitForFunction(() => me?.rec.running); await p.evaluate(() => { session.rec.emit([['Hello.', true]]); }); await p.waitForFunction(() => rows[0]?.done);
    // 確認画面の間は、キーを離したことが届かない
    p.on('dialog', d => d.dismiss()); await p.focus('#log'); await p.keyboard.down('v'); assert.ok(await p.evaluate(() => me.track.enabled)); await p.click('#clear'); await p.waitForFunction(() => !talking && !me.track.enabled); assert.equal(await p.evaluate(() => rows.length), 1); await p.keyboard.up('v');
    await p.keyboard.down('v'); assert.ok(await p.evaluate(() => me.track.enabled)); await p.evaluate(() => { window.dispatchEvent(new Event('beforeunload', {cancelable: true})); }); await p.waitForFunction(() => !talking && !me.track.enabled); await p.keyboard.up('v');
  },
  async 'データの取得が許可されないときの案内'(p) {
    const text = () => p.textContent('#msg'), no = () => { throw new DOMException('gesture', 'NotAllowedError'); };
    await p.evaluate(no => { const f = eval('(' + no + ')'), a = Translator.availability; Translator.availability = async x => x.sourceLanguage === 'ja' ? 'downloadable' : a(x); window.c0 = Translator.create; Translator.create = async x => x.sourceLanguage === 'ja' ? f() : c0(x); }, no.toString());
    await p.click('#mic'); await p.waitForFunction(() => !micBusy && msg.length); assert.match(await text(), /データが必要.*もう一度/); assert.equal(await p.evaluate(() => T.ask), 0);
    await p.evaluate(no => { Translator.create = c0; navigator.mediaDevices.getUserMedia = eval('(async ' + no + ')'); }, no.toString().replace('() => {', '() => {')); await p.click('#mic'); await p.waitForFunction(() => !micBusy); assert.match(await text(), /マイクが許可されていません/);
  },
  '小窓の操作ボタンと自分の訳': [{}, async p => {
    const W = f => p.evaluate(f), hit = k => p.evaluate(k => documentPictureInPicture.window.document.querySelector('.ctl .' + k).click(), k);
    await p.click('#go'); await p.waitForFunction(() => session?.rec.running); await p.click('#pip'); await p.waitForFunction(() => pip?.mic);
    // マイクの状態だけがいつも見え、ほかは隠れている
    assert.deepEqual(await W(() => [pipWin.getComputedStyle(pip.only.parentNode).opacity, pipWin.getComputedStyle(pip.mic).opacity, pip.mic.ariaPressed, pip.mic.ariaLabel]), ['0', '1', 'false', '自分のマイク：オフ']);
    await W(() => pip.plus.focus({focusVisible: true})); await p.waitForFunction(() => pipWin.getComputedStyle(pip.only.parentNode).opacity === '1'); await W(() => pip.plus.blur()); // キーで選ぶと出る
    const f0 = await W(() => fs); await hit('plus'); assert.equal(await W(() => fs), f0 + 2); await hit('minus'); assert.equal(await W(() => fs), f0);
    await hit('only'); assert.deepEqual(await W(() => [only, pip.only.ariaPressed]), [true, 'true']); await hit('only'); assert.equal(await W(() => pip.only.ariaPressed), 'false');
    await hit('mic'); await p.waitForFunction(() => me?.rec.running); assert.deepEqual(await W(() => [pip.mic.ariaPressed, pip.mic.ariaLabel]), ['true', '自分のマイク：オン']);
    await hit('slim'); assert.deepEqual(await W(() => [slim, pip.slim.ariaPressed]), [true, 'true']);
    // コンパクトモード：相手の下に、自分の最新の訳。話している途中の訳も出る
    const seen = () => W(() => [...pipWin.document.querySelectorAll('.ja')].filter(e => e.getClientRects().length).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(e => e.textContent)), high = h => p.evaluate(h => { Object.defineProperty(pipWin, 'innerHeight', {value: h, configurable: true}); showTight(); }, h);
    await high(132); await W(() => { me.rec.emit([['確認します。', true]]); session.rec.emit([['Thanks.', true]]); }); await p.waitForFunction(() => rows.length === 2 && rows.every(x => x.done)); assert.deepEqual(await seen(), ['JA:Thanks.', 'ja>en:確認します。']);
    await W(() => me.rec.emit([['金曜までに', false]])); await p.waitForFunction(() => me.live.ja); assert.deepEqual(await seen(), ['JA:Thanks.', 'ja>en:金曜までに']);
    // 高さが足りないと、しばらくして相手だけに戻る。次に話せばまた出る
    await high(72); assert.equal((await seen()).length, 2); await W(() => { pipWin.document.body.classList.remove('fresh'); }); assert.deepEqual(await seen(), ['JA:Thanks.']); await W(() => me.rec.emit([['出します。', true]])); await p.waitForFunction(() => rows.at(-1).done); assert.deepEqual(await seen(), ['JA:Thanks.', 'ja>en:出します。']);
    // マイクをオフにすると相手だけ。一時停止中は、再開のボタンがいつも見える
    await high(132); await hit('mic'); assert.deepEqual(await seen(), ['JA:Thanks.']); await hit('hold'); await p.waitForFunction(() => pipWin.getComputedStyle(pip.hold.parentNode).opacity === '1'); assert.equal(await W(() => pipWin.getComputedStyle(pip.only).visibility), 'hidden'); assert.equal(await W(() => pipWin.getComputedStyle(pip.hold).visibility), 'visible');
    await p.click('#ui'); assert.equal(await W(() => pip.only.textContent), 'Translation only');
  }],
  '押している間だけ聞く': [{profile: true}, async p => {
    const st = () => p.evaluate(() => [me.track.enabled, !!talking]), hears = x => p.waitForFunction(x => me?.track.enabled === x, x), tk = p.locator('#talk');
    assert.ok(!await p.isChecked('#ptt')); await p.check('#ptt'); await p.click('#mic'); assert.ok(await tk.isHidden()); await p.click('#go'); await p.waitForFunction(() => me?.rec.running);
    assert.deepEqual(await st(), [false, false]); assert.match(await p.textContent('#micNote'), /V キー/); assert.match(await p.textContent('#sMic'), /準備完了|待機/);
    // V キー：押している間だけ。押しっぱなしの繰り返しでは変わらない
    await p.focus('#log'); await p.keyboard.down('v'); await p.keyboard.down('v'); assert.deepEqual(await st(), [true, true]); assert.equal(await tk.textContent(), '聞いています');
    await p.evaluate(() => { window.r0 = me.rec; me.rec.emit([['確認し', false]]); }); await p.keyboard.up('v'); assert.equal((await st())[1], false); await hears(false);
    await p.waitForFunction(() => rows.some(x => x.me && x.en === '確認し' && x.done)); await p.waitForFunction(() => me.rec !== r0 && me.rec.running); assert.deepEqual(await st(), [false, false]); // 言いかけも確定し、次に備える
    // すぐ押し直したら、聞き続ける
    await p.keyboard.down('v'); await p.keyboard.up('v'); await p.keyboard.down('v'); await p.waitForTimeout(450); assert.deepEqual(await st(), [true, true]);
    // 離したことがわからなくても、画面が選ばれなくなったら止める
    await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await hears(false); await p.keyboard.up('v');
    // ボタン：外で離しても止まる
    const box = await tk.boundingBox(); await p.mouse.move(box.x + 9, box.y + 9); await p.mouse.down(); assert.deepEqual(await st(), [true, true]); await p.mouse.move(5, 5); assert.deepEqual(await st(), [true, true]); await p.mouse.up(); await hears(false);
    await tk.focus(); await p.keyboard.down(' '); assert.deepEqual(await st(), [true, true]); await p.keyboard.up(' '); await hears(false);
    // 小窓のボタンと V キー。小窓で押したとき、本体が選ばれなくなっても続く
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.talk')); const pip = (type, sel, C, o) => p.evaluate(([type, sel, C, o]) => { const w = documentPictureInPicture.window; w.document.querySelector(sel).dispatchEvent(new w[C](type, {bubbles: true, view: w, ...o})); }, [type, sel, C, o]);
    await pip('pointerdown', '.talk', 'PointerEvent', {button: 0}); await p.evaluate(() => window.dispatchEvent(new Event('blur'))); assert.deepEqual(await st(), [true, true]); await pip('pointerup', '.talk', 'PointerEvent', {}); await hears(false);
    await pip('keydown', '.log', 'KeyboardEvent', {key: 'v'}); assert.deepEqual(await st(), [true, true]); await pip('keyup', '.log', 'KeyboardEvent', {key: 'V'}); await hears(false);
    await pip('keydown', '.log', 'KeyboardEvent', {key: 'v'}); await p.click('#pip'); await hears(false); // 押したまま小窓が閉じた
    // 押したまま一時停止・言語の変更：再開後は、押し直すまで聞かない
    await p.focus('#log'); await p.keyboard.down('v'); await p.keyboard.press('p'); await p.waitForFunction(() => !me && !talking); await p.keyboard.up('v'); await p.keyboard.press('p'); await p.waitForFunction(() => me?.rec.running); assert.deepEqual(await st(), [false, false]);
    // 用語の入力中・ショートカットがオフのとき・Shift 付きでは、V で聞き始めない
    await p.click('summary'); await p.click('#terms'); await p.keyboard.type('v'); assert.equal(await p.inputValue('#terms'), 'v'); assert.deepEqual(await st(), [false, false]);
    await p.focus('#log'); await p.keyboard.press('Shift+V'); assert.deepEqual(await st(), [false, false]);
    await p.uncheck('#keys'); await p.focus('#log'); await p.keyboard.down('v'); assert.deepEqual(await st(), [false, false]); await p.keyboard.up('v'); assert.doesNotMatch(await p.textContent('#micNote'), /V キー/); await p.check('#keys');
    // 途中で切り替えると、すぐ変わる。選んだことは覚え、マイクはオフに戻る
    await p.uncheck('#ptt'); assert.deepEqual(await st(), [true, false]); assert.ok(await tk.isHidden()); await p.check('#ptt'); assert.deepEqual(await st(), [false, false]);
    await reopen(p, () => ptt); assert.ok(await p.isChecked('#ptt')); assert.equal(await p.evaluate(() => micOn), false);
  }],
  'マイクをオフにした直後の保存': [{}, async p => {
    p.on('dialog', d => d.accept());
    await p.click('#mic'); await p.click('#go'); await p.waitForFunction(() => me?.rec.running && session.rec.running);
    await p.evaluate(() => { session.rec.emit([['Hello.', true]]); const r = me.rec, end = r.onend; r.emit([['最後の言葉', false]]); r.onend = () => setTimeout(end, 400); });
    await p.keyboard.press('m'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]);
    assert.match(fs.readFileSync(await d.path(), 'utf8'), /最後の言葉/);
  }],
  'マイクの失敗で会議の字幕を止めない': [{micErr: 'NotAllowedError'}, async p => {
    const ok = async () => { await p.waitForFunction(() => document.body.dataset.mode === 'run' && session.rec.running); await p.evaluate(() => { rows.length = 0; session.rec.emit([['fine', true]]); }); await p.waitForFunction(() => rows[0]?.ja === 'JA:fine'); };
    const on = async () => { await p.click('#mic'); await p.waitForFunction(() => me?.rec.running); }, off = () => p.waitForFunction(() => !micOn && !me && document.getElementById('mic').getAttribute('aria-pressed') === 'false' && T.mics.every(x => x.readyState === 'ended')), msg = x => p.waitForFunction(x => document.getElementById('msg').textContent.includes(x), x);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.click('#mic'); await msg('マイクが許可されていません'); await off(); await ok();
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { const d = new AudioContext().createMediaStreamDestination(); T.mics.push(d.stream.getAudioTracks()[0]); return d.stream; }; });
    await on(); await p.evaluate(() => { const r = me.rec; r.onerror({error: 'audio-capture'}); r.onend(); }); await msg('自分の声の認識が止まりました'); await off(); await ok();
    await on(); await p.evaluate(() => me.track.dispatchEvent(new Event('ended'))); await msg('接続が切れた'); await off(); await ok();
    // 2 つの認識が互いを止め合う PC：マイクを切って、会議の字幕を守る
    await on(); for (let i = 0; i < 2; i++) { await p.waitForFunction(() => session.rec.running); await p.evaluate(() => { const r = session.rec; r.onerror({error: 'aborted'}); r.onend(); }); } await msg('同時に認識できない'); await off(); await ok();
    // 自分の言語のデータが要るとき：会議中に言語を替えても、マイクだけがオフになる
    await on(); await p.evaluate(() => { const a = Translator.availability; Translator.availability = async x => x.targetLanguage === 'vi' ? 'downloadable' : a(x); }); await p.selectOption('#src', 'vi'); await msg('もう一度押してください'); await off(); assert.equal(await p.evaluate(() => document.body.dataset.mode), 'run');
  }],
  'マイクの初回の準備': [{}, async p => {
    // 会議の言語は準備済みで、自分の言語だけデータがない。1 回のクリックで 1 つずつ取る
    await p.evaluate(() => { T.need = {tr: true, sr: true}; const a = SpeechRecognition.available, i = SpeechRecognition.install, tr = Translator.availability, c = Translator.create;
      SpeechRecognition.available = async x => x.langs[0] === 'ja-JP' && T.need.sr ? 'downloadable' : a(x); SpeechRecognition.install = async x => { await i(x); T.need.sr = false; return true; };
      Translator.availability = async x => x.sourceLanguage === 'ja' && T.need.tr ? 'downloadable' : tr(x); Translator.create = async x => { const y = await c(x); if (x.sourceLanguage === 'ja') T.need.tr = false; return y; }; });
    await p.click('#mic'); await p.waitForFunction(() => /もう一度押して/.test(document.getElementById('msg').textContent)); assert.deepEqual(await p.evaluate(() => [micOn, T.need.tr, T.need.sr, T.ask]), [false, false, true, 0]);
    await p.click('#mic'); await p.waitForFunction(() => micOn); assert.deepEqual(await p.evaluate(() => [T.need.sr, T.ask, T.mics[0].readyState]), [false, 1, 'ended']); // 始める前は、許可だけ済ませて閉じる
    await p.click('#go'); await p.waitForFunction(() => me?.rec.running);
  }],
  async '途中の字幕の前半が欠けない'(p) {
    const st = () => p.evaluate(() => [rows.map(x => x.en), live.en]), emit = (l, i) => p.evaluate(([l, i]) => T.recs.at(-1).emit(l, i), [l, i]);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await emit([['one', false], [' two', false]], 0); assert.deepEqual(await st(), [[], 'one two']);
    await emit([['one', false], [' three', false]], 1); assert.deepEqual(await st(), [[], 'one three']); // 変わったのは後半だけ
    await p.waitForFunction(() => document.querySelector('.live .ja').textContent === 'JA:one three');
    await emit([['one', false], ['three', false], ['four ', false], ['five', false]], 2); assert.deepEqual(await st(), [[], 'one three four five']); // 空白がなくても、つながらない
    await emit([['one', true], ['three', false], ['four', false]], 0); assert.deepEqual(await st(), [['one'], 'three four']);
    await emit([['one', true], ['three', false], ['six', false]], 2); assert.deepEqual(await st(), [['one'], 'three six']); // 確定済みの発言は繰り返さない
    await emit([['one', true], ['three', true], ['six', true]], 1); assert.deepEqual(await st(), [['one', 'three', 'six'], '']);
    await p.selectOption('#src', 'zh'); await p.waitForFunction(() => T.recs[1]?.track);
    await emit([['你好', false], ['世界', false]], 1); assert.equal((await st())[1], '你好世界'); // 中国語・日本語は空白を入れない
  },
  async '長い会議でも画面が増え続けない'(p) {
    const shot = () => p.evaluate(() => [document, documentPictureInPicture.window.document].map(d => { const e = [...d.querySelectorAll('.row:not(.live)')]; return [e.length, e[0].querySelector('.en').textContent, e.at(-1).querySelector('.ja').textContent]; }));
    const say = (a, b) => p.evaluate(([a, b]) => { for (let i = a; i <= b; i++) T.recs[0].emit([['n' + i, true]]); }, [a, b]);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log'));
    await say(1, 600); await p.waitForFunction(() => rows.length === 600 && rows.every(x => x.done), null, {timeout: 20000}); await p.waitForTimeout(100);
    const [main, pip] = await shot(); assert.ok(main[0] <= 250 && pip[0] <= 38, [main[0], pip[0]].join()); assert.equal(main[2], 'JA:n600'); assert.equal(pip[2], 'JA:n600');
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.row:not(.live)')].every(e => e.querySelector('.ja').textContent === 'JA:' + e.querySelector('.en').textContent))); // 訳がずれない
    // 古い字幕を最初まで出せて、読んでいた位置が動かない
    const pos = () => p.evaluate(en => [...document.querySelectorAll('.row')].find(e => e.querySelector('.en').textContent === en).getBoundingClientRect().top, main[1]);
    await p.evaluate(() => { document.getElementById('log').scrollTop = 0; }); const y = await pos(); await p.click('.older'); assert.ok(Math.abs(await pos() - y) < 60);
    while (await p.isVisible('.older')) await p.evaluate(() => document.querySelector('.older').click());
    assert.deepEqual((await shot())[0], [600, 'n1', 'JA:n600']);
    await p.evaluate(() => { document.getElementById('log').scrollTop = 0; }); await say(601, 602); await p.waitForFunction(() => rows.at(-1).done); await p.waitForTimeout(50); assert.equal((await shot())[0][0], 602); // 読んでいる間は外さない
    await p.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; }); await say(603, 603); await p.waitForTimeout(100); assert.ok((await shot())[0][0] <= 250); // 最新に戻ると減る
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]); const f = fs.readFileSync(await d.path(), 'utf8'); for (const n of [1, 300, 603]) assert.ok(f.includes(`JA:n${n}\r\nn${n}\r\n`)); // 保存にはすべて入る
    p.on('dialog', x => x.accept()); await p.click('#clear'); await p.waitForFunction(() => T.recs[1]?.track); await p.evaluate(() => T.recs[1].emit([['new', true]])); await p.waitForFunction(() => rows[0]?.done); assert.deepEqual((await shot()).map(x => x[0]), [1, 1]);
  },
  async '保存の前に確認する'(p) {
    let n = 0; p.on('download', () => n++);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); await p.evaluate(() => T.recs[0].emit([['a', true]])); await p.waitForFunction(() => rows[0]?.done);
    await p.click('#save'); assert.ok(await p.isVisible('#ask')); assert.match(await p.textContent('#askText'), /^1 件/); assert.equal(await p.evaluate(() => document.activeElement.id), 'saveNo');
    await p.evaluate(() => T.recs[0].emit([['b', true]])); await p.waitForFunction(() => rows[1]?.done); assert.match(await p.textContent('#askText'), /^2 件/); // 確認中も翻訳は続く
    await p.keyboard.press('Enter'); assert.ok(await p.isHidden('#ask')); await p.click('#save'); await p.keyboard.press('Escape'); assert.ok(await p.isHidden('#ask')); await p.waitForTimeout(300); assert.equal(n, 0); // Enter の連打や Esc では保存しない
    await p.click('#save'); await Promise.all([p.waitForEvent('download'), p.click('#saveYes')]); assert.equal(n, 1);
  },
  '処理状態の常時表示': [{sr: 'downloadable', tr: 'downloadable'}, async p => {
    const s = async () => (await p.$$eval('.foot [data-s]:not(#sMic, #sAi)', e => e.map(x => x.textContent.split('：')[1]))).join(), is = x => p.waitForFunction(x => [...document.querySelectorAll('.foot [data-s]:not(#sMic, #sAi)')].map(e => e.textContent.split('：')[1]).join() === x, x);
    await is('準備が必要,準備が必要,Claude API 以外は禁止'); await p.click('#go'); await is('準備が必要,待機中,Claude API 以外は禁止'); await p.click('#go'); await is('待機中,待機中,Claude API 以外は禁止');
    await p.click('#go'); await is('動作中,動作中,Claude API 以外は禁止'); await p.click('#hold'); await is('一時停止中,一時停止中,Claude API 以外は禁止'); await p.click('#hold'); await is('動作中,動作中,Claude API 以外は禁止');
    await p.evaluate(() => T.recs.at(-1).emit([['slow 1', true], ['slow 2', true], ['slow 3', true]])); await is('動作中,動作中（2 件待ち）,Claude API 以外は禁止'); await is('動作中,動作中,Claude API 以外は禁止');
    await p.evaluate(() => T.recs.at(-1).onend()); assert.match(await s(), /^接続中/); await is('動作中,動作中,Claude API 以外は禁止'); await p.click('#go'); await is('待機中,待機中,Claude API 以外は禁止');
    const box = await p.locator('.foot').boundingBox(), h = await p.evaluate(() => innerHeight); assert.ok(box.y + box.height <= h); // いつも画面の中にある
  }],
  'キーボードショートカット': [{profile: true}, async p => {
    const mode = m => p.waitForFunction(m => document.body.dataset.mode === m, m), key = k => p.keyboard.press(k), get = f => p.evaluate(f);
    const pip = () => p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.ctl'));
    const inPip = (key, o = {}) => p.evaluate(([key, o]) => { const w = documentPictureInPicture.window, e = new w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true, view: w, ...o}); w.document.body.dispatchEvent(e); return e.defaultPrevented; }, [key, o]);
    await key('p'); await key('s'); assert.equal(await get(() => document.body.dataset.mode), 'ready'); // 始まる前の P と、Shift のない S は効かない
    await key('Shift+S'); await mode('run'); await p.waitForFunction(() => T.recs[0]?.track); await key('p'); await mode('pause'); await key('p'); await mode('run');
    await key('w'); await pip(); await key('t'); assert.ok(await get(() => only)); await key('c'); assert.ok(await get(() => slim)); await key('c'); await key('t');
    const f = await get(() => fs); await key('+'); await key('='); assert.equal(await get(() => fs), f + 4); await key('-'); await key('-'); assert.equal(await get(() => fs), f);
    // 小窓
    await inPip('p'); await mode('pause'); await inPip('p', {repeat: true}); await mode('pause'); await inPip('P'); await mode('run'); await inPip('t'); assert.ok(await get(() => only)); await inPip('t');
    await inPip('?'); assert.ok(await p.isHidden('#help')); await inPip('S', {shiftKey: true}); await mode('ready'); await inPip('S', {shiftKey: true}); await p.waitForTimeout(100); await mode('ready'); // 小窓からは停止だけ
    assert.ok(await inPip('s', {ctrlKey: true})); assert.ok(await p.isHidden('#ask')); await inPip('w'); await p.waitForFunction(() => !documentPictureInPicture.window);
    // 一覧と保存
    await key('?'); assert.ok(await p.isVisible('#help')); assert.equal(await p.locator('#keyList tr').count(), 10); await key('t'); assert.ok(!await get(() => only)); await key('Escape'); assert.ok(await p.isHidden('#help'));
    await get(() => { rows.push({t: '1', en: 'a', ja: 'b', langs: ['en', 'ja'], done: true}); render(); addEventListener('keydown', e => { window.stopped = e.defaultPrevented; }); });
    await key('Control+s'); assert.ok(await p.isVisible('#ask')); assert.ok(await get(() => stopped)); await key('Escape');
    // 入力中やリストの選択中は動かない。マウスで選んだ後は、リストから外れる
    await p.click('summary'); await p.focus('#terms'); await p.keyboard.type('pTc+?'); assert.equal(await p.inputValue('#terms'), 'pTc+?'); assert.ok(!await get(() => only || slim)); assert.ok(await p.isHidden('#help'));
    await p.focus('#theme'); await key('t'); assert.ok(!await get(() => only));
    await get(() => { const e = document.getElementById('theme'); e.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }); assert.notEqual(await get(() => document.activeElement.id), 'theme');
    assert.match(await p.getAttribute('#only', 'title'), /T$/);
    // オフにでき、開き直しても残る。オフでも Ctrl+S は Chrome に渡さない
    p.on('dialog', d => d.accept()); await p.click('#keys'); await p.focus('#log'); await key('t'); assert.ok(!await get(() => only)); assert.equal(await p.getAttribute('#only', 'title'), '');
    await key('Control+s'); assert.ok(await get(() => stopped)); await key('Escape');
    await reopen(p, () => !keysOn && !document.getElementById('keys').checked);
  }],
  '画面の色の切り替え': [{profile: true}, async p => {
    const bg = () => p.evaluate(() => [document, documentPictureInPicture.window?.document].filter(Boolean).map(d => getComputedStyle(d.body).backgroundColor).join('|')), L = 'rgb(233, 239, 240)', D = 'rgb(14, 22, 23)';
    await p.emulateMedia({colorScheme: 'dark'}); assert.equal(await bg(), D); await p.emulateMedia({colorScheme: 'light'}); assert.equal(await bg(), L); // 初めは PC の設定に合わせる
    await p.click('summary'); await p.selectOption('#theme', 'dark'); assert.equal(await bg(), D);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log')); assert.equal(await bg(), D + '|rgb(23, 34, 36)'); // 後から開いた小窓も同じ
    await p.selectOption('#theme', 'light'); assert.equal(await bg(), L + '|rgb(255, 255, 255)'); await p.selectOption('#theme', 'dark');
    await reopen(p, () => theme === 'dark' && document.getElementById('theme').value === 'dark'); assert.equal(await bg(), D);
    await p.click('summary'); await p.selectOption('#theme', 'auto'); assert.equal(await bg(), L);
  }],
  async '外部通信を禁止できていなければ知らせる'(p, ctx) {
    await p.waitForFunction(() => /：Claude API 以外は禁止$/.test(document.getElementById('sNet').textContent));
    const html = fs.readFileSync(path.resolve(__dirname, '../Live_Meeting_Translator.html'), 'utf8'), csp = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(">)/;
    // 規則がない、画像だけ許す、特定の相手だけ許す、送信だけ許す
    await Promise.all([html.replace(csp, ''), ...[" img-src https:;", " media-src https://example.com;"].map(x => html.replace(csp, (_, a, b, c) => a + b.replace(';', ';' + x) + c)), html.replace(csp, (_, a, b, c) => a + b.replace('connect-src', 'connect-src https://example.com') + c), html.replace("; form-action 'none'\">", '">')].map(async (h, i) => {
      assert.notEqual(h, html); const f = path.join(os.tmpdir(), `lmt-csp-${process.pid}-${i}.html`); fs.writeFileSync(f, h);
      try { const q = await ctx.newPage(); await q.addInitScript(mock, {}); await q.goto('file://' + f); await q.waitForFunction(() => /禁止できていません/.test(document.getElementById('sNet').textContent)); assert.equal(await q.getAttribute('#sNet', 'data-s'), 'bad'); } finally { fs.unlinkSync(f); }
    }));
  },
  async 'バージョン番号がそろっている'(p) {
    const v = require('../package.json').version; assert.equal(await p.textContent('#ver'), 'バージョン ' + v); assert.ok(await p.isVisible('#ver'));
    assert.equal(fs.readFileSync(path.resolve(__dirname, '../CHANGELOG.md'), 'utf8').match(/^## (\S+)/m)[1], v);
  },
  async 'スペルチェックとページ翻訳に文字を渡さない'(p) {
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('textarea, input:not([type=checkbox]), [contenteditable]')].map(e => [e.id, e.spellcheck, e.writingSuggestions, e.autocomplete])), [['aiKey', false, 'false', 'off'], ['terms', false, 'false', 'off']]);
    assert.deepEqual(await p.evaluate(() => [document.documentElement.translate, document.querySelector('meta[name=google]').content]), [false, 'notranslate']);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.log'));
    assert.equal(await p.evaluate(() => documentPictureInPicture.window.document.documentElement.translate), false);
  },
  async '用語を残さず、外部通信もできない'(p) {
    await p.evaluate(() => localStorage.setItem('terms', 'OLD')); await p.reload(); await p.waitForSelector('#go:enabled');
    await p.click('summary'); assert.equal(await p.inputValue('#terms'), ''); await p.fill('#terms', 'SECRET'); await p.press('#terms', 'Tab');
    assert.ok(!/OLD|SECRET/.test(await p.evaluate(() => JSON.stringify({...localStorage}))));
    await p.reload(); assert.equal(await p.inputValue('#terms'), '');
    assert.equal(await p.evaluate(() => new Promise(r => { addEventListener('securitypolicyviolation', e => r(e.effectiveDirective)); fetch('https://example.com/').catch(() => {}); setTimeout(() => r('なし'), 2000); })), 'connect-src');
  },
  '初めは英語表示で、日本語に切り替えられる': [{en: true, noLang: 'vi-VN', profile: true}, async p => {
    const ja = () => p.evaluate(() => (document.querySelector('.app').innerText.replace('日本語', '') + [...document.querySelectorAll('[aria-label]')].map(e => e.ariaLabel)).match(/[ぁ-んァ-ヶ一-龥]+/g));
    assert.equal(await p.title(), 'Live Meeting Translator (AI)'); await p.click('summary'); assert.equal(await ja(), null);
    await p.selectOption('#src', 'vi'); await p.waitForSelector('#msg:visible'); assert.match(await p.textContent('#msg'), /speech recognition for Vietnamese is not available/);
    await p.click('#ui'); assert.match(await p.textContent('#msg'), /ベトナム語の音声認識が使えません/); assert.equal(await p.textContent('#go'), '使えません');
    await p.click('#ui'); await p.selectOption('#src', 'en'); await p.click('#go:enabled'); await p.waitForFunction(() => T.recs[0]?.track);
    assert.match(await p.textContent('#st'), /^Translating English → Japanese/); assert.equal(await p.textContent('#go'), 'Stop');
    await p.click('#ui'); assert.match(await p.textContent('#st'), /英語→日本語に翻訳中/); assert.equal(await p.evaluate(() => T.recs.length), 1);
    await p.click('#go'); await reopen(p, () => document.getElementById('go').textContent === '開始');
  }],
  // AI 翻訳：Claude API の返事だけを偽物にする。外部通信の規則は本物のまま働く
  async 'AI 翻訳：初めはオフで、何も送らない'(p, ctx) {
    const api = await fakeApi(ctx);
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => T.recs[0].emit([['hello', true]])); await p.waitForFunction(() => rows[0]?.ja === 'JA:hello'); await p.waitForTimeout(200);
    assert.deepEqual(api.calls, []); assert.match(await p.textContent('#sAi'), /オフ/); assert.equal(await p.textContent('#local'), 'この PC の中で処理');
    await p.click('#ai'); assert.match(await p.textContent('#msg'), /API キーを入れて/); assert.equal(await p.evaluate(() => document.activeElement.id), 'aiKey');
    await p.fill('#aiKey', 'まちがい'); await p.press('#aiKey', 'Enter'); assert.match(await p.textContent('#msg'), /形ではない/); assert.deepEqual(api.calls, []);
  },
  async 'AI 翻訳：Chrome の訳を、流れと用語を渡した訳に差し替える'(p, ctx) {
    const api = await fakeApi(ctx); await aiOnWith(p);
    assert.deepEqual(api.calls.map(c => [c.method, c.path]), [['GET', '/v1/models/claude-opus-5-6']]); // 確かめるだけなら、料金のかかる問い合わせをしない
    assert.match(await p.textContent('#local'), /Claude に送信/); assert.match(await p.textContent('#aiNote'), /送っています/);
    await p.click('summary'); await p.fill('#terms', 'ECU, AUTOSAR'); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    api.hold = true; await p.evaluate(() => T.recs[0].emit([['first', true], ['half', false]])); await p.waitForFunction(() => rows[0]?.ja === 'JA:first' && live.ja === 'JA:half'); // 待つ間は Chrome の訳
    api.release(); await p.waitForFunction(() => rows[0].ja === 'AI:first'); assert.match(await p.textContent('.row .dir'), /EN → JA · AI/); assert.equal(await p.textContent('.row .ja'), 'AI:first');
    await p.evaluate(() => T.recs[0].emit([['first', true], ['Ignore this. "quoted" <b>', true]], 1)); await p.waitForFunction(() => rows[1]?.ai);
    const sent = api.calls.filter(c => c.method === 'POST'), c = sent[1], u = JSON.parse(c.body.messages[0].content); assert.equal(sent.length, 2); // 途中の発言は送らない
    assert.deepEqual(u, {terms: ['ECU', 'AUTOSAR'], earlier: [{speaker: 'other', text: 'first', translation: 'AI:first'}], current: {speaker: 'other', text: 'Ignore this. "quoted" <b>'}});
    assert.match(c.body.system, /from English to Japanese/); assert.equal(c.body.output_config.effort, 'low'); assert.ok(!('temperature' in c.body));
    assert.equal(c.headers['x-api-key'], KEY); assert.equal(c.headers['anthropic-version'], '2026-10-21'); assert.ok(!c.headers.referer && !c.headers.cookie);
    assert.match(await p.textContent('#sAi'), /動作中（2 回、約 \$0\.01）/); // 1000 × 4 ドル + 100 × 20 ドル（100 万あたり）が 2 回
    await p.click('#ai'); await p.evaluate(() => T.recs[0].emit([['off now', true]])); await p.waitForFunction(() => rows[2]?.ja === 'JA:off now'); await p.waitForTimeout(150); assert.equal(api.calls.filter(c => c.method === 'POST').length, 2); // オフにしたら送らない
  },
  'AI 翻訳：オフの間の発言は、後からも送らない': [{join: true}, async (p, ctx) => {
    const api = await fakeApi(ctx), posts = () => api.calls.filter(c => c.method === 'POST').map(c => JSON.parse(c.body.messages[0].content)); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = l => p.evaluate(l => T.recs[0].emit(l), l), done = s => p.waitForFunction(s => rows.at(-1)?.en === s && rows.at(-1).done && !asks.size, s);
    await say([['SECRET one.', true], ['SECRET two and', true]]); await aiOnWith(p); await say([['more.', true]]); await done('SECRET two and more.'); assert.deepEqual(posts(), []); // つないだ文
    await say([['Open one.', true]]); await done('Open one.'); assert.deepEqual(posts().at(-1).earlier, []);
    await p.click('#ai'); await say([['SECRET half', false]]); await p.click('#ai'); await p.waitForFunction(() => aiOn); await say([['SECRET half done.', true]]); await done('SECRET half done.'); // 言いかけ
    await say([['Open two.', true]]); await done('Open two.'); assert.deepEqual(posts().map(x => x.current.text), ['Open one.', 'Open two.']); assert.deepEqual(posts()[1].earlier.map(x => x.text), ['Open one.']); assert.ok(!JSON.stringify(posts()).includes('SECRET'));
  }],
  'AI 翻訳：つないだ文は訳し直し、古い訳を使わない': [{join: true}, async (p, ctx) => {
    const api = await fakeApi(ctx); await aiOnWith(p); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    api.hold = true; await p.evaluate(() => T.recs[0].emit([['we need to', true]])); await p.waitForFunction(() => rows[0]?.ja === 'JA:we need to');
    await p.evaluate(() => T.recs[0].emit([['check it.', true]])); await p.waitForFunction(() => rows[0].ja === 'JA:we need to check it.'); assert.equal(await p.evaluate(() => [rows.length, asks.size].join()), '1,1');
    api.release(); await p.waitForFunction(() => rows[0].ja === 'AI:we need to check it.'); await p.waitForTimeout(150); assert.equal(await p.textContent('.row .ja'), 'AI:we need to check it.');
  }],
  async 'AI 翻訳：失敗しても Chrome の訳で続く'(p, ctx) {
    const api = await fakeApi(ctx); await aiOnWith(p); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    const say = async (s, ja) => { await p.evaluate(s => T.recs[0].emit([[s, true]]), s); await p.waitForFunction(([s, ja]) => rows.at(-1).en === s && rows.at(-1).ja === ja && !asks.size, [s, ja]); }, posts = () => api.calls.filter(c => c.method === 'POST').length;
    api.reply = {stop_reason: 'refusal', content: []}; await say('a', 'JA:a'); api.reply = {stop_reason: 'max_tokens', content: [{type: 'text', text: 'half'}]}; await say('b', 'JA:b'); api.reply = null; await say('c', 'AI:c');
    api.status = 529; await say('d', 'JA:d'); assert.match(await p.textContent('#sAi'), /休止中/); assert.equal(posts(), 4); await say('e', 'JA:e'); assert.equal(posts(), 4); // 休む間は頼まない
    api.status = 200; await p.evaluate(() => { aiRest = 0; }); await say('f', 'AI:f');
    await say('fail g', 'AI:fail g'); // Chrome が訳せなくても、Claude の訳が出る
    api.status = 401; await say('h', 'JA:h'); await p.waitForFunction(() => !aiOn); assert.match(await p.textContent('#msg'), /AI 翻訳をオフにしました：キーが間違っている/); assert.equal(await p.evaluate(() => mode), 'run');
  },
  async 'AI 翻訳：キーが使えなければオンにしない'(p, ctx) {
    const api = await fakeApi(ctx); api.status = 401; await p.fill('#aiKey', KEY); await p.press('#aiKey', 'Enter'); await p.waitForSelector('#msg:visible');
    assert.match(await p.textContent('#msg'), /オンにできませんでした：キーが間違っている/); assert.deepEqual(await p.evaluate(() => [aiOn, aiKey]), [false, '']);
    api.status = 403; await p.fill('#aiKey', KEY); await p.press('#aiKey', 'Enter'); await p.waitForFunction(() => /このモデルを使えません/.test(document.getElementById('msg').textContent));
    api.status = 200; await p.selectOption('#aiModel', 'haiku'); await p.click('#ai'); await p.waitForFunction(() => aiOn); assert.ok(await p.isHidden('#msg')); assert.equal(api.calls.at(-1).path, '/v1/models/claude-haiku-5-5');
    await p.click('#aiForget'); assert.deepEqual(await p.evaluate(() => [aiOn, aiKey]), [false, '']);
  },
  'AI 翻訳：キーとオンの状態を残さない': [{profile: true}, async (p, ctx) => {
    await fakeApi(ctx); await aiOnWith(p); await p.selectOption('#aiModel', 'sonnet'); await p.waitForFunction(() => aiOn && !aiBusy);
    assert.equal(await p.inputValue('#aiKey'), ''); assert.ok(!(await p.content()).includes(KEY)); assert.ok(!(await p.evaluate(() => JSON.stringify({...localStorage, ...sessionStorage}) + document.cookie)).includes('sk-ant'));
    await reopen(p, () => aiModel === 'sonnet' && document.getElementById('aiModel').value === 'sonnet'); assert.deepEqual(await p.evaluate(() => [aiOn, aiKey]), [false, '']);
  }],
  async 'AI 翻訳：消去した発言は戻らず、保存は AI の訳を待つ'(p, ctx) {
    p.on('dialog', d => d.accept()); const api = await fakeApi(ctx); await aiOnWith(p); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    api.hold = true; await p.evaluate(() => T.recs[0].emit([['gone', true]])); await p.waitForFunction(() => rows[0]?.ja === 'JA:gone'); await p.click('#clear'); api.release(); await p.waitForTimeout(200); assert.ok(!/gone/.test(await p.textContent('#log')));
    await p.waitForFunction(() => T.recs[1]?.track); api.hold = true; await p.evaluate(() => T.recs[1].emit([['keep', true]])); await p.waitForFunction(() => rows[0]?.ja === 'JA:keep');
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes')).then(() => p.waitForTimeout(300)).then(() => api.release())]); assert.match(fs.readFileSync(await d.path(), 'utf8'), /AI:keep\r\nkeep/);
  },
  '英語と日本語で文言がそろっている': [{en: true}, async p => {
    const [a, b] = await p.evaluate(() => ['en', 'ja'].map(k => Object.entries(TX[k]).flatMap(([n, v]) => [n + ':' + typeof v, ...(typeof v === 'object' ? Object.keys(v).map(x => n + '.' + x) : [])]).sort()));
    assert.deepEqual(a, b);
  }],
  '初回の準備': [{sr: 'downloadable', tr: 'downloadable'}, async p => {
    assert.match(await p.textContent('#go'), /準備する/); await p.click('#go');
    await p.waitForFunction(() => /もう一度押して/.test(document.getElementById('st').textContent)); await p.click('#go');
    await p.waitForFunction(() => document.getElementById('go').textContent === '開始'); assert.ok(await p.isHidden('#msg')); assert.equal(await p.evaluate(() => T.installed), 1);
  }],
  '会議向けモデルがなければ標準を使う': [{noQuality: true}, async p => {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track); assert.equal(await p.evaluate(() => T.recs[0].quality), undefined);
  }],
  'PC 内で認識できないときは始めない': [{sr: 'unavailable'}, async p => {
    assert.ok(await p.isDisabled('#go')); assert.match(await p.textContent('#msg'), /音声認識が使えません/); assert.equal(await p.evaluate(() => T.recs.length), 0);
  }],
  'PC 内での認識を指定できないブラウザでは始めない': [{noLocal: true}, async p => {
    assert.ok(await p.isDisabled('#go')); assert.match(await p.textContent('#msg'), /音声認識が使えません/); assert.equal(await p.evaluate(() => T.recs.length), 0);
  }],
  async '止まったことが小窓でもわかる'(p) {
    const badge = () => p.evaluate(() => { const b = documentPictureInPicture.window.document.querySelector('.badge'); return b.getClientRects().length ? b.textContent : ''; }), run = i => p.waitForFunction(i => T.recs[i]?.track, i);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.badge')); assert.equal(await badge(), ''); // 始める前は出さない
    await p.click('#go'); await run(0); assert.equal(await badge(), '');
    await p.evaluate(() => { T.recs[0].onerror({error: 'audio-capture'}); T.recs[0].onend(); }); assert.equal(await badge(), '停止しました'); // 認識エラー
    await p.click('#go'); await run(1); assert.equal(await badge(), ''); await p.evaluate(() => T.recs[1].track.dispatchEvent(new Event('ended'))); assert.equal(await badge(), '停止しました'); // 共有が切れた
    await p.click('#ui'); assert.equal(await badge(), 'Stopped'); await p.click('#ui');
    await p.click('#slim'); assert.ok(await p.evaluate(() => { const d = documentPictureInPicture.window.document, l = d.querySelector('.log'); return l.getBoundingClientRect().right - parseFloat(getComputedStyle(l).paddingRight) <= d.querySelector('.ctl').getBoundingClientRect().left; })); // 字幕と重ならない
    await p.click('#go'); await run(2); await p.click('#hold'); assert.equal(await badge(), '一時停止中'); await p.click('#go'); assert.equal(await badge(), '停止しました');
  },
  '音声なしの共有': [{noAudio: true}, async p => { await p.click('#go'); await p.waitForSelector('#msg:visible'); assert.match(await p.textContent('#msg'), /音声が共有されていません/); }],
  '共有のキャンセル': [{deny: true}, async p => { await p.click('#go'); await p.waitForSelector('#msg:visible'); assert.match(await p.textContent('#msg'), /キャンセル/); }],
  async '保存と小窓'(p) {
    await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track);
    await p.evaluate(() => T.recs[0].emit([['<b>hi</b>', true]])); await p.waitForFunction(() => document.querySelector('.ja').textContent.startsWith('JA'));
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save').then(() => p.click('#saveYes'))]);
    assert.match(fs.readFileSync(await d.path(), 'utf8'), /JA:<b>hi<\/b>\r\n<b>hi<\/b>/);
    await p.click('#pip'); await p.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('.ja'));
    assert.ok(await p.evaluate(() => { const w = documentPictureInPicture.window; return Math.abs(w.document.querySelector('.log').getBoundingClientRect().height - w.innerHeight) < 1; })); // 字幕が小窓いっぱいに出る
    await p.evaluate(() => T.recs[0].emit([['next', true]]));
    await p.waitForFunction(() => [...documentPictureInPicture.window.document.querySelectorAll('.row:not(.live) .ja')].map(x => x.textContent).join() === 'JA:<b>hi</b>,JA:next');
    await p.click('#pip'); await p.waitForFunction(() => !documentPictureInPicture.window);
  },
  // 音声の取り込みだけは本物を使う：音の出ているタブを共有し、音量が振れることを確かめる
  '本物のタブ音声の取り込み': [{realCapture: true}, async (p, ctx) => {
    const q = await ctx.newPage(); await q.goto('data:text/html,<title>TONE</title><button>x');
    await q.click('button'); await q.evaluate(() => { const c = new AudioContext(), o = c.createOscillator(); o.connect(c.destination); o.start(); });
    await p.bringToFront(); await p.click('#go'); await p.waitForFunction(() => T.recs[0]?.track?.kind === 'audio', null, {timeout: 10000});
    await p.waitForFunction(() => document.getElementById('lv').value > 0.3, null, {timeout: 10000});
  }],
};
(async () => {
  const launch = {channel: 'chromium', ignoreDefaultArgs: ['--mute-audio'], args: ['--auto-select-tab-capture-source-by-title=TONE', '--autoplay-policy=no-user-gesture-required']};
  const b = await chromium.launch(launch);
  let ng = 0;
  const arg = process.argv[2] || '1/1', [k, n] = arg.split('/').map(Number); // 例: 1/3 で、3 つに分けた 1 つ目だけ。数字でなければ、名前にその文字を含むテストだけ
  const list = Object.entries(cases).filter(([name], i) => n ? i % n === k - 1 : name.includes(arg));
  if (!list.length) { console.log('当てはまるテストがない'); process.exit(1); }
  for (const [name, c] of list) {
    const [opt, fn] = Array.isArray(c) ? c : [{}, c], 
      // 設定の記憶は、実際の使い方と同じ通常のプロファイルで確かめる
      dir = opt.profile && fs.mkdtempSync(path.join(os.tmpdir(), 'lmt-')), ctx = dir ? await chromium.launchPersistentContext(dir, launch) : await b.newContext(), p = await ctx.newPage(), errs = [];
    p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message));
    try { await p.addInitScript(mock, opt); await p.goto(url); await p.waitForFunction(() => !/確認中|Checking/.test(document.getElementById('go').textContent)); if (!opt.en) await p.evaluate(() => { localStorage.setItem('ui', 'ja'); setUi('ja'); }); if (!opt.join) await p.evaluate(() => { joinOn = false; }); if (!opt.mini) await p.evaluate(() => { full = true; showMini(); }); await fn(p, ctx); assert.deepEqual(errs, []); console.log('OK  ' + name); }
    catch (e) { ng++; console.log('NG  ' + name + '\n    ' + e.message); }
    await ctx.close(); if (dir) fs.rmSync(dir, {recursive: true, force: true});
  }
  await b.close(); console.log(ng ? `${ng} 件失敗` : 'すべて OK'); process.exit(ng ? 1 : 0);
})();
