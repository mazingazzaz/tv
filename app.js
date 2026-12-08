/*
 * LiveMena TV slide engine.
 * Written in plain ES2015 (no build step, no frameworks) so it runs on older Samsung TV browsers.
 *
 * Test helpers (add to the URL):
 *   ?demo=1          use sample-data.json instead of the backend
 *   ?slide=trivia    show only one slide type (morning, prayer, birthday, countdown, trivia, answer, tip, news, clock)
 *   ?fast=1          5-second slides
 *   ?night=1 / ?night=0   force night mode on / off
 *   ?now=14:59     pretend it's this time (Riyadh) to test the 3 PM trivia, night mode, etc.
 */
(function () {
  'use strict';

  var CFG = window.LMTV_CONFIG || {};
  var Q = parseQuery(location.search);
  var DEMO = Q.demo === '1';
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var PRAYERS = [
    { k: 'Fajr', ar: 'الفجر' }, { k: 'Dhuhr', ar: 'الظهر' }, { k: 'Asr', ar: 'العصر' },
    { k: 'Maghrib', ar: 'المغرب' }, { k: 'Isha', ar: 'العشاء' }
  ];
  var NEWS_CATS = [
    { k: 'platforms', title: '📣 Platform news' },
    { k: 'mena', title: '🌍 Saudi & MENA news' },
    { k: 'ai', title: '🤖 AI & agencies' }
  ];

  var DEFAULTS = {
    office_days: 'Sun,Mon,Tue,Wed,Thu', office_start: '08:00', office_end: '18:00',
    morning_minutes: 60, prayer_reminder_minutes: 10,
    seconds_default: 25, seconds_morning: 30, seconds_prayer: 20, seconds_birthday: 20,
    seconds_countdown: 20, seconds_trivia: 25, seconds_answer: 15, seconds_tip: 30, seconds_news: 25, seconds_clock: 20,
    enable_morning: true, enable_prayer: true, enable_birthdays: true, enable_countdowns: true,
    enable_trivia: true, enable_tips: true, enable_news: true,
    trivia_time: '15:00', trivia_question_minutes: 5, trivia_answer_minutes: 1, trivia_teaser_minutes: 60, news_max_age_days: 7, latitude: 21.54, longitude: 39.17
  };

  // ---------- state ----------
  var S = {
    data: load('lmtv_data'),
    weather: load('lmtv_weather'),
    prayer: load('lmtv_prayer'),
    lastOk: Number(localStorage.getItem('lmtv_last_ok') || 0)
  };
  var queue = [];
  var cycle = 0;
  var newsPage = {};
  var lastPrayerCard = { key: '', at: 0 };
  var timer = null;
  var currentEvent = '';
  var activeLayer = 0;
  var layers = [el('layer0'), el('layer1')];

  // TV code: typed once, either after # in the link or in the code box, then remembered on this device.
  // The code opens the sealed backend address and key (see tvcode.js), so the public page reveals nothing.
  function codeFromHash(h) {
    var s = String(h || '').replace(/^#/, '');
    try { s = decodeURIComponent(s); } catch (e) {}
    return LMTVCode.normalize(s.replace(/^key=/i, ''));
  }
  function remember(code) { try { localStorage.setItem('lmtv_code', code); } catch (e) {} }
  var hashCode = codeFromHash(location.hash);
  if (hashCode) {
    remember(hashCode);
    history.replaceState(null, '', location.pathname + location.search);
  }
  var CODE = localStorage.getItem('lmtv_code') || '';
  // A code typed into the address bar of an already-open page: reload to use it.
  window.addEventListener('hashchange', function () {
    var c = codeFromHash(location.hash);
    if (c) { remember(c); history.replaceState(null, '', location.pathname + location.search); location.reload(); }
  });

  // Opening the seal takes a second or two on a TV, so the result is kept until the code or seal changes.
  function openSealed(sealed, code) {
    if (!sealed || !code) return null;
    var c = load('lmtv_open');
    if (c && c.s === sealed && c.c === code && c.url) return c;
    var o = LMTVCode.unseal(sealed, code);
    if (!o) return null;
    c = { s: sealed, c: code, url: o.url, key: o.key };
    save('lmtv_open', c);
    try { localStorage.removeItem('lmtv_key'); } catch (e) {}   // the old long key is no longer used
    return c;
  }
  var OPENED = CFG.backendUrl ? null : openSealed(CFG.backendSealed, CODE);
  var BACKEND = CFG.backendUrl || (OPENED ? OPENED.url : '');
  var KEY = OPENED ? OPENED.key : (localStorage.getItem('lmtv_key') || '');

  // ---------- utils ----------
  function el(id) { return document.getElementById(id); }
  function parseQuery(s) {
    var o = {};
    s.replace(/^\?/, '').split('&').forEach(function (p) {
      if (!p) return;
      var kv = p.split('=');
      o[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
    });
    return o;
  }
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // Riyadh is UTC+3 all year (no DST). Use getUTC* on this shifted date.
  var TEST_OFFSET = 0;
  function rNow() { return new Date(Date.now() + 3 * 3600000 + TEST_OFFSET); }
  if (/^\d{1,2}:\d{2}$/.test(Q.now || '')) {
    var p0 = Q.now.split(':'), n0 = rNow();
    TEST_OFFSET = ((+p0[0]) * 60 + (+p0[1]) - (n0.getUTCHours() * 60 + n0.getUTCMinutes())) * 60000 - n0.getUTCSeconds() * 1000;
  }
  function ymd(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function minOfDay(d) { return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function hm(s) { var p = String(s).split(':'); return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0); }
  function fmtTime(d) { return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); }
  function fmtGreg(d) { return DAYS[d.getUTCDay()] + ' ' + pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }

  function setting(k) {
    var s = S.data && S.data.settings;
    if (s && s[k] !== undefined && s[k] !== null && s[k] !== '') return s[k];
    return DEFAULTS[k];
  }
  function num(k) { var n = parseFloat(setting(k)); return isNaN(n) ? Number(DEFAULTS[k]) : n; }
  function enabled(k) {
    var v = setting('enable_' + k);
    return !(v === false || /^(false|no|0|off)$/i.test(String(v)));
  }
  function seconds(type) {
    if (Q.fast === '1') return 5;
    var v = parseFloat(setting('seconds_' + type));
    return isNaN(v) ? num('seconds_default') : v;
  }
  function officeDays() {
    return String(setting('office_days')).split(',').map(function (s) {
      s = s.trim().slice(0, 3).toLowerCase();
      return s.charAt(0).toUpperCase() + s.slice(1);
    });
  }
  function isOfficeDay(d) { return officeDays().indexOf(DAYS[d.getUTCDay()]) >= 0; }
  function isNight(d) {
    if (Q.night === '1') return true;
    if (Q.night === '0') return false;
    var m = minOfDay(d);
    return !(isOfficeDay(d) && m >= hm(setting('office_start')) && m < hm(setting('office_end')));
  }

  function hijri(d) {
    try {
      var parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
        day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
      }).formatToParts(d);
      var get = function (t) { for (var i = 0; i < parts.length; i++) if (parts[i].type === t) return parts[i].value; return ''; };
      var y = parseInt(get('year'), 10);
      if (y > 1400 && y < 1600) return pad(parseInt(get('day'), 10)) + '/' + pad(parseInt(get('month'), 10)) + '/' + y + ' H';
    } catch (e) {}
    var h = S.prayer && S.prayer.date === ymd(d) && S.prayer.hijri;
    return h && h.m ? pad(Number(h.day)) + '/' + pad(Number(h.m)) + '/' + h.year + ' H' : '';
  }

  function ago(ts) {
    var m = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (m < 60) return m <= 1 ? 'just now' : m + 'm ago';
    var h = Math.round(m / 60);
    if (h < 24) return h + 'h ago';
    var dd = Math.round(h / 24);
    return dd + 'd ago';
  }

  function fetchJSON(url, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { done = true; reject(new Error('timeout')); }, ms || 25000);
      fetch(url, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        if (!done) { done = true; clearTimeout(t); resolve(j); }
      }).catch(function (e) {
        if (!done) { done = true; clearTimeout(t); reject(e); }
      });
    });
  }

  // ---------- data ----------
  function refreshData() {
    if (!DEMO && !BACKEND) { updateStatus(); return Promise.resolve(); }   // no key on this screen: no data
    var url = DEMO ? 'sample-data.json'
      : BACKEND + (BACKEND.indexOf('?') >= 0 ? '&' : '?') + 'key=' + encodeURIComponent(KEY);
    return fetchJSON(url).then(function (j) {
      if (!j || !j.ok) throw new Error(j && j.error || 'bad payload');
      if (j.demo) prepareDemo(j);
      S.data = j;
      S.lastOk = Date.now();
      save('lmtv_data', j);
      try { localStorage.setItem('lmtv_last_ok', String(S.lastOk)); } catch (e) {}
    }).catch(function (e) {
      if (window.console) console.warn('LiveMena TV: backend unavailable, using cached data.', e);
    }).then(updateStatus);
  }

  function prepareDemo(j) {
    // Fake names and re-dated headlines only on explicit ?demo=1 previews. A hosted page
    // without a backend shows the real headline ages and no made-up birthdays.
    if (Q.demo !== '1') { j.birthdays = []; return; }
    var shift = Date.now() - Date.parse(j.generated);
    (j.news || []).forEach(function (n) { n.ts += shift; });
    (j.birthdays || []).forEach(function (b) { b.date = ymd(rNow()); });
  }

  function updateStatus() {
    var dot = el('status-dot');
    var fresh = Date.now() - S.lastOk < 20 * 60000;
    dot.className = fresh ? 'ok' : 'stale';
  }

  function refreshWeather() {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + num('latitude') + '&longitude=' + num('longitude') +
      '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code' +
      '&timezone=Asia%2FRiyadh&forecast_days=1';
    return fetchJSON(url).then(function (j) {
      S.weather = {
        t: j.current.temperature_2m, code: j.current.weather_code,
        hi: j.daily.temperature_2m_max[0], lo: j.daily.temperature_2m_min[0], ts: Date.now()
      };
      save('lmtv_weather', S.weather);
      renderBar();
    }).catch(function () {});
  }

  function refreshPrayer() {
    var d = rNow();
    if (S.prayer && S.prayer.date === ymd(d)) return Promise.resolve();
    var ds = pad(d.getUTCDate()) + '-' + pad(d.getUTCMonth() + 1) + '-' + d.getUTCFullYear();
    var url = 'https://api.aladhan.com/v1/timings/' + ds + '?latitude=' + num('latitude') +
      '&longitude=' + num('longitude') + '&method=4';
    return fetchJSON(url).then(function (j) {
      var t = j.data.timings, times = {};
      PRAYERS.forEach(function (p) { times[p.k] = String(t[p.k]).slice(0, 5); });
      var h = j.data.date.hijri;
      S.prayer = { date: ymd(d), times: times, hijri: { day: h.day, m: h.month.number, year: h.year } };
      save('lmtv_prayer', S.prayer);
    }).catch(function () {});
  }

  // Prayer times from up to 3 days ago are still within a few minutes: better than nothing.
  function prayerTimes() {
    if (!S.prayer || !S.prayer.times) return null;
    var age = (Date.parse(ymd(rNow())) - Date.parse(S.prayer.date)) / 86400000;
    return age >= 0 && age <= 3 ? S.prayer.times : null;
  }

  function nextPrayer(d) {
    var t = prayerTimes();
    if (!t) return null;
    var m = minOfDay(d);
    for (var i = 0; i < PRAYERS.length; i++) {
      var pm = hm(t[PRAYERS[i].k]);
      if (pm > m) return { p: PRAYERS[i], time: t[PRAYERS[i].k], inMin: pm - m };
    }
    return null;
  }

  // ---------- weather ----------
  function wx(code) {
    var c = Number(code);
    if (c === 0) return ['☀️', 'Clear sky'];
    if (c <= 2) return ['🌤️', 'Mostly sunny'];
    if (c === 3) return ['☁️', 'Cloudy'];
    if (c === 45 || c === 48) return ['🌫️', 'Hazy'];
    if (c >= 51 && c <= 57) return ['🌦️', 'Drizzle'];
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return ['🌧️', 'Rain'];
    if (c >= 95) return ['⛈️', 'Thunderstorms'];
    return ['🌡️', ''];
  }
  function weatherFresh() { return S.weather && Date.now() - S.weather.ts < 6 * 3600000; }

  // ---------- top bar ----------
  function logoHTML() {
    if (CFG.logoUrl) return '<img class="custom" src="' + esc(CFG.logoUrl) + '" alt="LiveMena">';
    return '<div class="badge"><img src="assets/wordmark-white.svg" alt="LiveMena"></div><div class="tv"><i></i>TV</div>';
  }
  function renderBar() {
    var d = rNow();
    el('bar-time').textContent = fmtTime(d);
    el('greg').textContent = fmtGreg(d);
    var h = hijri(d);
    el('hijri').textContent = h;
    el('bar-date').querySelector('.sep').style.display = h ? '' : 'none';
    el('bar-temp').textContent = weatherFresh() ? wx(S.weather.code)[0] + ' ' + Math.round(S.weather.t) + '°' : '';
    if (el('night').className === 'on') {
      el('night-time').textContent = fmtTime(d);
      el('night-date').textContent = fmtGreg(d) + (h ? '  ·  ' + h : '');
    }
  }

  // ---------- playlist ----------
  function todaysCelebrations() {
    var today = ymd(rNow());
    return ((S.data && S.data.birthdays) || []).filter(function (b) { return b.date === today; });
  }
  function upcomingCountdowns() {
    var today = ymd(rNow());
    return ((S.data && S.data.countdowns) || []).filter(function (c) { return c.date >= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(0, 4);
  }
  function newsFor(cat) {
    var cutoff = Date.now() - num('news_max_age_days') * 86400000;
    return ((S.data && S.data.news) || []).filter(function (n) { return n.cat === cat && n.ts >= cutoff; })
      .sort(function (a, b) { return b.ts - a.ts; });
  }
  function inMorning(d) {
    var m = minOfDay(d), start = hm(setting('office_start'));
    return m >= start && m < start + num('morning_minutes');
  }

  function buildCycle() {
    cycle++;
    var d = rNow(), list = [];
    if (Q.slide) {
      var forced = { type: Q.slide };
      if (Q.slide === 'news') return NEWS_CATS.map(function (c) { return { type: 'news', cat: c.k }; });
      if (Q.slide === 'trivia' || Q.slide === 'answer') { var t = triviaOfDay(); return t ? [{ type: 'trivia', t: t }, { type: 'answer', t: t }] : [{ type: 'clock' }]; }
      return [forced];
    }

    if (enabled('morning') && inMorning(d)) list.push({ type: 'morning' });
    if (enabled('birthdays') && todaysCelebrations().length) list.push({ type: 'birthday' });

    var news = enabled('news') ? NEWS_CATS.filter(function (c) { return newsFor(c.k).length; }) : [];
    // Trivia is a once-a-day event (see triviaEvent). In the hour before, tease it.
    var minsToTrivia = hm(setting('trivia_time')) - minOfDay(d);
    var tease = enabled('trivia') && triviaOfDay() && minsToTrivia > 0 && minsToTrivia <= num('trivia_teaser_minutes');

    if (news[0]) list.push({ type: 'news', cat: news[0].k });
    if (tease) list.push({ type: 'teaser' });
    if (enabled('tips') && tipOfDay()) list.push({ type: 'tip' });
    if (news[1]) list.push({ type: 'news', cat: news[1].k });
    if (enabled('countdowns') && upcomingCountdowns().length) list.push({ type: 'countdown' });
    if (news[2]) list.push({ type: 'news', cat: news[2].k });
    if (enabled('birthdays') && todaysCelebrations().length && list.length > 5) list.push({ type: 'birthday' });

    if (!list.length) list.push({ type: 'clock' });
    return list;
  }

  // Working days since 1 Jan 2026: drives "of the day" content so every screen agrees.
  function workDayNumber() {
    var start = Date.UTC(2026, 0, 1), today = Date.parse(ymd(rNow())), n = 0;
    var days = officeDays();
    for (var t = start; t < today; t += 86400000) {
      if (days.indexOf(DAYS[new Date(t).getUTCDay()]) >= 0) n++;
    }
    return n;
  }

  function triviaOfDay() {
    var all = (S.data && S.data.trivia) || [];
    if (!all.length) return null;
    // Step through the list 37 at a time so categories mix (Saudi, marketing, tech).
    return all[(workDayNumber() * 37) % all.length];
  }

  function tipOfDay() {
    var tips = (S.data && S.data.tips) || [];
    return tips.length ? tips[workDayNumber() % tips.length] : null;
  }

  function niceTime(s) {
    var m = hm(s), h = Math.floor(m / 60), mm = m % 60;
    return (h % 12 || 12) + (mm ? ':' + pad(mm) : '') + (h < 12 ? ' AM' : ' PM');
  }

  function weekendCountdown(d) {
    var days = officeDays();
    var end = hm(setting('office_end'));
    for (var i = 0; i < 8; i++) {
      var day = new Date(Date.parse(ymd(d)) + i * 86400000);
      var next = new Date(day.getTime() + 86400000);
      var isWork = days.indexOf(DAYS[day.getUTCDay()]) >= 0;
      var nextWork = days.indexOf(DAYS[next.getUTCDay()]) >= 0;
      if (isWork && !nextWork) {
        var target = day.getTime() + end * 60000;
        var diff = target - d.getTime();
        if (diff <= 0) continue;
        var mins = Math.floor(diff / 60000), hrs = Math.floor(mins / 60), dd = Math.floor(hrs / 24);
        if (dd >= 1) return dd + 'd ' + (hrs % 24) + 'h';
        return hrs + 'h ' + (mins % 60) + 'm';
      }
    }
    return '';
  }

  // ---------- slide renderers (each returns HTML or '' to skip) ----------
  var R = {};

  R.morning = function () {
    var d = rNow();
    var w = weatherFresh() ? S.weather : null;
    var np = nextPrayer(d);
    var times = prayerTimes();
    var wk = weekendCountdown(d);
    var h = '<div class="slide morning">' +
      '<div class="kicker">Good morning <span class="ar">صباح الخير</span></div>' +
      '<h1>Good morning, LiveMena! ☀️</h1><div class="row">';
    if (w) {
      var x = wx(w.code);
      h += '<div class="card"><div class="label">Jeddah today</div>' +
        '<div class="big">' + x[0] + ' ' + Math.round(w.t) + '°<small>' + esc(x[1]) + '</small></div>' +
        '<div class="body muted">High ' + Math.round(w.hi) + '° · Low ' + Math.round(w.lo) + '°</div></div>';
    }
    if (wk) {
      h += '<div class="card"><div class="label">Weekend in</div><div class="big">' + wk + ' 🎉</div>' +
        '<div class="body muted">Hang in there!</div></div>';
    }
    h += '</div>';
    if (times) {
      h += '<div class="prayers">';
      var m = minOfDay(d);
      PRAYERS.forEach(function (p) {
        var cls = np && np.p.k === p.k ? ' next' : (hm(times[p.k]) <= m ? ' past' : '');
        h += '<div class="prayer' + cls + '"><div class="n">' + p.k + '</div><div class="t">' + esc(times[p.k]) + '</div></div>';
      });
      h += '</div>';
    }
    return h + '</div>';
  };

  R.prayer = function (s) {
    return '<div class="slide center prayer-card">' +
      '<div class="ar-big">' + s.p.ar + '</div>' +
      '<div class="big">' + s.p.k + ' in ' + s.inMin + ' min</div>' +
      '<div class="body muted">Prayer time ' + esc(s.time) + ' · Jeddah</div></div>';
  };

  R.birthday = function () {
    var list = todaysCelebrations();
    if (!list.length) return '';
    var b = list.filter(function (x) { return x.type === 'birthday'; });
    var a = list.filter(function (x) { return x.type === 'anniversary'; });
    var names = function (arr) { return arr.map(function (x) { return esc(x.name); }).join(' & '); };
    var h = '<div class="slide center celebrate">' + confetti();
    if (b.length) {
      h += '<div class="kicker">Happy birthday 🎂</div><div class="names">' + names(b) + '</div>' +
        '<div class="ar">كل عام وأنت بخير</div>';
    }
    if (a.length) {
      var parts = a.map(function (x) {
        return esc(x.name) + (x.years ? ': ' + x.years + (x.years === 1 ? ' year' : ' years') + ' at LiveMena' : '');
      });
      if (b.length) {
        h += '<div class="body" style="margin-top:60px">🎉 Work anniversary: ' + parts.join(' · ') + '</div>';
      } else {
        h += '<div class="kicker">Happy work anniversary 🎉</div><div class="names">' + names(a) + '</div>' +
          '<div class="body">' + (a.length === 1 && a[0].years ? a[0].years + (a[0].years === 1 ? ' year' : ' years') + ' at LiveMena. ' : '') + 'Thank you!</div>';
      }
    }
    return h + '</div>';
  };

  function confetti() {
    var colors = ['#00b287', '#ecc669', '#d4247b', '#565da5', '#f07230', '#7d509c'], h = '<div class="confetti">';
    for (var i = 0; i < 36; i++) {
      h += '<i style="left:' + Math.round(Math.random() * 100) + '%;background:' + colors[i % colors.length] +
        ';animation-duration:' + (6 + Math.random() * 6).toFixed(1) + 's;animation-delay:-' + (Math.random() * 10).toFixed(1) + 's"></i>';
    }
    return h + '</div>';
  }

  R.countdown = function () {
    var list = upcomingCountdowns();
    if (!list.length) return '';
    var today = Date.parse(ymd(rNow()));
    var h = '<div class="slide countdowns"><div class="kicker">Countdowns ⏳</div><h1>Coming up</h1><div class="cd-grid">';
    list.forEach(function (c) {
      var days = Math.round((Date.parse(c.date) - today) / 86400000);
      var label = days === 0 ? 'Today! <small>🎉</small>' : days === 1 ? 'Tomorrow' : days + '<small>days</small>';
      h += '<div class="card cd"><div class="emo">' + esc(c.emoji || '📅') + '</div><div>' +
        '<div class="days">' + label + '</div><div class="ev">' + esc(c.event) + '</div></div></div>';
    });
    return h + '</div></div>';
  };

  R.teaser = function () {
    var mins = hm(setting('trivia_time')) - minOfDay(rNow());
    if (mins <= 0) return '';
    return '<div class="slide center teaser"><div class="kicker">Coming up 🧠</div>' +
      '<h1>Trivia time at ' + niceTime(setting('trivia_time')) + '</h1>' +
      '<div class="body">One question. ' + num('trivia_question_minutes') + ' minutes to answer. Gather round the TV!</div>' +
      '<div class="pill-big">Starts in ' + (mins >= 60 ? Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm' : mins + ' min') + '</div></div>';
  };

  R.trivia = function (s) {
    if (!s.t) return '';
    var end = s.end || Date.now() + num('trivia_question_minutes') * 60000;
    return '<div class="slide trivia"><div class="kicker">🧠 Trivia time' + (s.t.cat ? ' · ' + esc(s.t.cat) : '') + '</div>' +
      '<div class="q mid">' + esc(s.t.q) + '</div>' +
      '<div class="foot-row"><div class="foot">Shout it out or post it in #livemena-tv</div>' +
      '<div class="pill-big">Answer in <span class="live-count" data-end="' + end + '">' + mmss(end - Date.now()) + '</span></div></div></div>';
  };

  R.answer = function (s) {
    if (!s.t) return '';
    return '<div class="slide trivia-a">' + confetti() + '<div class="kicker">The answer ✅</div>' +
      '<div class="mid"><div class="q">' + esc(s.t.q) + '</div><div class="answer">' + esc(s.t.a) + '</div></div>' +
      '<div class="foot">Who got it right? 🙌 New question tomorrow at ' + niceTime(setting('trivia_time')) + '</div></div>';
  };

  function mmss(ms) {
    var t = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(t / 60) + ':' + pad(t % 60);
  }
  function tickCountdowns() {
    var els = document.querySelectorAll('.layer.on .live-count');
    for (var i = 0; i < els.length; i++) els[i].textContent = mmss(Number(els[i].getAttribute('data-end')) - Date.now());
  }

  // The daily trivia moment: question takes over for N minutes, then the answer for M minutes.
  function triviaEvent(d) {
    if (!enabled('trivia') || Q.slide) return null;
    var t = triviaOfDay();
    if (!t) return null;
    var nowSec = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    var start = hm(setting('trivia_time')) * 60;
    var qEnd = start + num('trivia_question_minutes') * 60;
    var aEnd = qEnd + num('trivia_answer_minutes') * 60;
    if (nowSec < start || nowSec >= aEnd) return null;
    var midnight = Date.now() - nowSec * 1000 - (d.getTime() % 1000);
    if (nowSec < qEnd) return { type: 'trivia', t: t, end: midnight + qEnd * 1000, key: 'q' + ymd(d) };
    return { type: 'answer', t: t, end: midnight + aEnd * 1000, key: 'a' + ymd(d) };
  }

  R.tip = function () {
    var t = tipOfDay();
    if (!t) return '';
    return '<div class="slide tipslide"><div class="kicker">AI tip of the day 💡' + (t.cat ? ' · ' + esc(t.cat) : '') + '</div>' +
      '<div class="tip mid">' + esc(t.tip) + '</div>' +
      '<div class="foot">Try it today and share what worked in #livemena-tv</div></div>';
  };

  R.news = function (s) {
    var cat = s.cat || 'platforms';
    var meta = NEWS_CATS.filter(function (c) { return c.k === cat; })[0] || NEWS_CATS[0];
    var items = newsFor(cat);
    if (!items.length) return '';
    var per = items[0].why ? 1 : 3;   // stories with an insight get a slide each
    var pages = Math.ceil(items.length / per);
    var p = (newsPage[cat] || 0) % pages;
    newsPage[cat] = p + 1;
    var h = '<div class="slide news ' + cat + '"><h1>' + meta.title + '</h1>';
    if (per === 1) {
      var n = items[p];
      return h + '<div class="story"><div class="h">' + esc(n.title) + '</div>' +
        '<div class="why-label">💡 What it means for us</div><div class="why">' + esc(n.why) + '</div></div>' +
        '<div class="foot">' + esc(n.source) + ' · ' + ago(n.ts) + '</div></div>';
    }
    items.slice(p * 3, p * 3 + 3).forEach(function (n) {
      h += '<div class="news-item"><div class="h">' + esc(n.title) + '</div>' +
        '<div class="m">' + esc(n.source) + ' · ' + ago(n.ts) + '</div></div>';
    });
    return h + '</div>';
  };

  R.clock = function () {
    var d = rNow(), hj = hijri(d);
    return '<div class="slide center clock"><div class="t">' + fmtTime(d) + '</div>' +
      '<div class="d">' + fmtGreg(d) + (hj ? ' · ' + hj : '') + '</div></div>';
  };

  // ---------- engine ----------
  function prayerTakeover(d) {
    if (!enabled('prayer') || Q.slide) return null;
    var np = nextPrayer(d);
    if (!np || np.inMin > num('prayer_reminder_minutes')) return null;
    var key = ymd(d) + np.p.k;
    // Show it when the window opens, then again every ~4 minutes until prayer time.
    if (lastPrayerCard.key === key && Date.now() - lastPrayerCard.at < 4 * 60000) return null;
    lastPrayerCard = { key: key, at: Date.now() };
    return { type: 'prayer', p: np.p, time: np.time, inMin: np.inMin };
  }

  function forcedPrayer() {
    var np = nextPrayer(rNow());
    if (np) return { type: 'prayer', p: np.p, time: np.time, inMin: Math.min(np.inMin, 10) };
    return { type: 'prayer', p: PRAYERS[1], time: '12:10', inMin: 8 };
  }

  function show(html, secs) {
    var next = 1 - activeLayer;
    layers[next].innerHTML = html;
    layers[next].className = 'layer on';
    layers[activeLayer].className = 'layer';
    var old = layers[activeLayer];
    setTimeout(function () { if (old.className === 'layer') old.innerHTML = ''; }, 1500);
    activeLayer = next;

    var fill = el('progress-fill');
    fill.style.transition = 'none';
    fill.style.width = '0';
    void fill.offsetWidth;
    fill.style.transition = 'width ' + secs + 's linear';
    fill.style.width = '100%';
  }

  function setNight(on) {
    el('night').className = on ? 'on' : '';
    el('stage').style.visibility = on ? 'hidden' : '';
    el('bg').style.visibility = on ? 'hidden' : '';
    if (on) renderBar();
  }

  function next() {
    clearTimeout(timer);
    try {
      var d = rNow();
      if (isNight(d)) {
        setNight(true);
        queue = [];
        timer = setTimeout(next, 30000);
        return;
      }
      setNight(false);

      var pt = prayerTakeover(d);
      var ev = pt ? null : triviaEvent(d);
      if (ev) {
        var left = Math.max(1, (ev.end - Date.now()) / 1000);
        if (currentEvent !== ev.key) { show(ev.type === 'trivia' ? R.trivia(ev) : R.answer(ev), left); currentEvent = ev.key; }
        timer = setTimeout(next, Math.min(left, 20) * 1000);   // re-check so a prayer card can still cut in
        return;
      }
      currentEvent = '';

      for (var guard = 0; guard < 25; guard++) {
        var s = pt || prayerTakeover(d);
        pt = null;
        if (!s) {
          if (!queue.length) queue = buildCycle();
          s = queue.shift();
        }
        if (s.type === 'prayer' && !s.p) s = forcedPrayer();
        var fn = R[s.type];
        var html = '';
        try { html = fn ? fn(s) : ''; } catch (e) { if (window.console) console.error(e); }
        if (html) {
          var secs = seconds(s.type);
          show(html, secs);
          timer = setTimeout(next, secs * 1000);
          return;
        }
      }
      show(R.clock(), seconds('clock'));
      timer = setTimeout(next, seconds('clock') * 1000);
    } catch (e) {
      if (window.console) console.error(e);
      timer = setTimeout(next, 5000);
    }
  }

  // ---------- screen care ----------
  function fit() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    el('viewport').style.transform = 'translate(-50%, -50%) scale(' + s + ')';
  }

  function pixelShift() {
    var x = Math.round(Math.random() * 16 - 8), y = Math.round(Math.random() * 12 - 6);
    el('stage').style.transform = 'translate(' + x + 'px,' + y + 'px)';
    var ni = el('night-inner');
    ni.style.left = (35 + Math.random() * 30) + '%';
    ni.style.top = (35 + Math.random() * 30) + '%';
  }

  function safeReload() {
    // Only reload when the site is reachable, so the TV never lands on a browser error page.
    if (navigator.onLine === false) return;
    fetch(location.pathname + '?ping=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (r.ok) location.reload();
    }).catch(function () {});
  }

  // Every 2 minutes: if a newer version has been published, reload to pick it up.
  function checkForUpdate() {
    if (!window.LMTV_VERSION || navigator.onLine === false) return;
    fetch('version.txt?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.text() : '';
    }).then(function (v) {
      v = (v || '').trim();
      if (v && v !== window.LMTV_VERSION) location.replace(location.pathname + '?v=' + v + stripV(location.search));
    }).catch(function () {});
  }
  function stripV(search) {
    var rest = search.replace(/^\?/, '').split('&').filter(function (p) { return p && p.indexOf('v=') !== 0; }).join('&');
    return rest ? '&' + rest : '';
  }

  function keepAwake() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').catch(function () {});
      }
    } catch (e) {}
  }

  // ---------- boot ----------
  // Font: ?font=Name to try one on the TV, otherwise config.js.
  function loadFont() {
    var name = (Q.font || CFG.font || 'Poppins').replace(/[^A-Za-z0-9 ]/g, '');
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + name.replace(/ /g, '+') + ':wght@400;500;600;700;800&display=swap';
    document.head.appendChild(link);
    document.documentElement.style.setProperty('--font', "'" + name + "', 'Gotham', 'Segoe UI', Roboto, Arial, sans-serif");
  }

  // ---------- TV code box ----------
  // A screen without a working code shows only the clock. Press OK on the remote (or click) to type the code.
  function setupCodeBox() {
    if (DEMO || BACKEND || !CFG.backendSealed) return;
    var box = document.createElement('div');
    box.id = 'codebox';
    box.innerHTML = '<form id="codeform" autocomplete="off"><label for="codein">TV code</label>' +
      '<input id="codein" type="text" maxlength="24" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">' +
      '<button type="submit">OK</button><div id="codemsg"></div></form>';
    el('viewport').appendChild(box);
    var input = el('codein'), msg = el('codemsg');
    function open(text) {
      box.className = 'on';
      msg.textContent = text || '';
      setTimeout(function () { input.focus(); }, 50);
    }
    el('codeform').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = LMTVCode.normalize(input.value);
      if (!code) return;
      msg.textContent = 'Checking…';
      setTimeout(function () {   // let "Checking…" show before the slow part
        if (openSealed(CFG.backendSealed, code)) { remember(code); location.reload(); }
        else { msg.textContent = 'That code didn\'t work. Try again.'; input.select(); }
      }, 50);
    });
    document.addEventListener('keydown', function (ev) {
      if (box.className !== 'on' && (ev.keyCode === 13 || ev.key === 'Enter')) open();
    });
    document.addEventListener('click', function () { if (box.className !== 'on') open(); });
    if (CODE) open('This TV code no longer works. Type the new one.');
  }

  function boot() {
    loadFont();
    el('logo').innerHTML = logoHTML();
    el('night-logo').innerHTML = '<img src="assets/wordmark-white.svg" alt="LiveMena">';
    fit();
    window.addEventListener('resize', fit);
    updateStatus();
    setupCodeBox();
    renderBar();
    setInterval(renderBar, 5000);
    setInterval(tickCountdowns, 1000);
    setInterval(pixelShift, 120000);
    keepAwake();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) keepAwake(); });

    var refreshMs = (CFG.refreshMinutes || 5) * 60000;
    var started = false;
    var start = function () { if (!started) { started = true; next(); } };
    Promise.all([refreshData(), refreshPrayer(), refreshWeather()]).then(start, start);
    setTimeout(start, 8000); // don't wait forever on a slow network

    setInterval(refreshData, refreshMs);
    setInterval(refreshWeather, 30 * 60000);
    setInterval(refreshPrayer, 10 * 60000);
    setInterval(safeReload, (CFG.reloadMinutes || 60) * 60000);
    setInterval(checkForUpdate, 2 * 60000);
  }

  // For testing from the browser console: __lmtv.buildCycle()
  window.__lmtv = { buildCycle: buildCycle, state: S };

  boot();
})();
