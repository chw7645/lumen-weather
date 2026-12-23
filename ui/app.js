/* Lumen Weather — 前端渲染与交互 */
(function () {
  'use strict';

  var T = window.__TAURI__;
  var invoke = T && T.core ? T.core.invoke : null;
  var IS_MOBILE = /Android/i.test(navigator.userAgent) || document.documentElement.classList.contains('is-mobile');
  var appWindow = null;
  var APP_VERSION = '2.0.0';

  var DEFAULT_PLACE = { name: '常州市', admin: '江苏省', country: '中国', lat: 31.8118, lon: 119.9703 };
  var QUICK = ['北京市', '上海市', '南京市', '常州市', '苏州市', '杭州市', '广州市', '深圳市', '成都市', '西安市', '三亚市', '香港'];
  var LS_PLACE = 'lumen.place.v1';
  var LS_FAV = 'lumen.favorites.v1';
  var LS_SETTINGS = 'lumen.settings.v1';
  var LS_CACHE_OLD = 'lumen.cache.v1';
  var LS_CACHE = 'lumen.cache.v2';
  var LS_NOTIFIED = 'lumen.notified.v1';
  var LS_NOTIF_ASK = 'lumen.notifAsk.v1';
  var LS_THEME = 'lumen.theme.v1';
  var LS_BLOCKS = 'lumen.blocks.v1';
  var LS_EXTRA = 'lumen.extra.v1';
  var MAX_FAV = 8;
  var CACHE_MAX = 12;
  var DEFAULT_SETTINGS = {
    tempUnit: 'c', windUnit: 'kmh', hour12: false,
    precipUnit: 'mm', pressureUnit: 'hpa', distanceUnit: 'km',
    notifyAlerts: true, notifyRain: true,
    notifyDaily: false, dailyTime: '07:30', notifyTomorrow: false, tomorrowTime: '20:30',
  };
  var BLOCK_DEFS = [
    { id: 'hourly', cn: '逐时趋势', en: 'Hourly' },
    { id: 'forecast', cn: '十日预报 · 空气 · 日月', en: 'Ten Days' },
    { id: 'insights', cn: '实况洞察', en: 'Conditions' },
    { id: 'nowcast', cn: '分钟级降水', en: 'Nowcast' },
    { id: 'extended', cn: '11–16 日延伸', en: 'Extended' },
    { id: 'life', cn: '生活指数', en: 'Daily Index' },
  ];
  var WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  var WEEK_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var state = {
    place: null,
    weather: null,
    loading: false,
    error: null,
    lastFetch: 0,
    cacheTs: 0,
    fromCache: false,
    favorites: [],
    activeKey: '',
    settings: null,
    reqSeq: 0,
    selectedHour: 0,
    hourlyTab: 'temp',
    dailyTab: 'temp',
    openDay: -1,
    extra: { air: null, meteo: null, normals: null },
    extraSeq: 0,
    extraTimer: null,
    sectionSeq: 0,
    detailKind: null,
  };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    sheet: $('#sheet'), page: $('#page'), overlay: $('#loc-overlay'),
    settingsOverlay: $('#settings-overlay'), aboutOverlay: $('#about-overlay'),
    detailOverlay: $('#detail-overlay'),
    btnRefresh: $('#btn-refresh'), btnLocation: $('#btn-location'), btnSettings: $('#btn-settings'),
    btnTheme: $('#btn-theme'), themeIc: $('#theme-ic'), themeLabel: $('#theme-label'),
    themeMenu: $('#theme-menu'), themeWrap: $('#theme-wrap'),
    ptr: $('#ptr'), ptrText: $('#ptr-text'), ptrIc: $('#ptr-ic'),
    bootMsg: $('#boot-msg'),
  };

  var THEME_MODES = [
    { id: 'system', cn: '跟随系统', en: 'System', icon: 'auto' },
    { id: 'light', cn: '浅色', en: 'Light', icon: 'sun' },
    { id: 'dark', cn: '深色', en: 'Dark', icon: 'moon' },
  ];
  var mqDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var nativeSystemDark = null;
  var themeMode = 'system';

  /* ================================================================ 小工具 */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function minus(str) { return String(str).replace(/^-/, '−'); }

  function fmtInt(v) {
    if (v == null || isNaN(v)) return '—';
    return minus(String(Math.round(v)));
  }

  function fmtNum(v, digits) {
    if (v == null || isNaN(v)) return '—';
    var n = Number(v);
    var s = digits ? n.toFixed(digits) : String(Math.round(n));
    return minus(s.replace(/\.?0+$/, function (m) { return m.indexOf('.') === 0 ? '' : m; }));
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function parseIso(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return null;
    return { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
  }
  function parseHM(s) {
    var m = /^(\d{1,2}):(\d{2})/.exec(s || '');
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  function dateParts(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '');
    if (!m) return null;
    return { y: +m[1], mo: +m[2], d: +m[3], wd: new Date(+m[1], +m[2] - 1, +m[3]).getDay() };
  }
  function todayCN() {
    var n = new Date();
    return n.getFullYear() + '年' + (n.getMonth() + 1) + '月' + n.getDate() + '日 · ' + WEEK[n.getDay()];
  }

  /* ------------------------------------------------ 单位与格式设置 */

  function readSettings() {
    var s = {};
    try {
      var raw = JSON.parse(localStorage.getItem(LS_SETTINGS));
      if (raw && typeof raw === 'object') s = raw;
    } catch (e) { s = {}; }
    var out = {};
    for (var k in DEFAULT_SETTINGS) out[k] = (s[k] === undefined) ? DEFAULT_SETTINGS[k] : s[k];
    if (out.tempUnit !== 'f') out.tempUnit = 'c';
    if (out.windUnit !== 'ms' && out.windUnit !== 'mph') out.windUnit = 'kmh';
    if (out.precipUnit !== 'in') out.precipUnit = 'mm';
    if (out.pressureUnit !== 'inhg' && out.pressureUnit !== 'mmhg') out.pressureUnit = 'hpa';
    if (out.distanceUnit !== 'mi') out.distanceUnit = 'km';
    out.hour12 = !!out.hour12;
    out.notifyAlerts = !!out.notifyAlerts;
    out.notifyRain = !!out.notifyRain;
    out.notifyDaily = !!out.notifyDaily;
    out.notifyTomorrow = !!out.notifyTomorrow;
    if (!/^\d{2}:\d{2}$/.test(out.dailyTime || '')) out.dailyTime = '07:30';
    if (!/^\d{2}:\d{2}$/.test(out.tomorrowTime || '')) out.tomorrowTime = '20:30';
    return out;
  }
  function saveSettings() {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(state.settings)); } catch (e) { /* ignore */ }
  }

  function readBlocks() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_BLOCKS)); } catch (e) { saved = null; }
    var out = [];
    var seen = {};
    if (Array.isArray(saved)) {
      saved.forEach(function (b) {
        if (!b || !b.id || seen[b.id]) return;
        for (var i = 0; i < BLOCK_DEFS.length; i++) {
          if (BLOCK_DEFS[i].id === b.id) {
            out.push({ id: b.id, on: b.on !== false });
            seen[b.id] = true;
            break;
          }
        }
      });
    }
    BLOCK_DEFS.forEach(function (d) {
      if (!seen[d.id]) out.push({ id: d.id, on: true });
    });
    return out;
  }
  function saveBlocks(list) {
    try { localStorage.setItem(LS_BLOCKS, JSON.stringify(list)); } catch (e) { /* ignore */ }
  }
  function tempUnitLetter() { return state.settings.tempUnit === 'f' ? 'F' : 'C'; }
  function tempConv(v) {
    if (v == null || isNaN(v)) return null;
    var n = Number(v);
    return state.settings.tempUnit === 'f' ? n * 9 / 5 + 32 : n;
  }
  function tDeg(v) {
    var n = tempConv(v);
    return n == null ? '—' : fmtInt(n) + '°';
  }
  function windInfo() {
    var u = state.settings.windUnit;
    if (u === 'ms') return { factor: 1 / 3.6, unit: 'm/s', digits: 1 };
    if (u === 'mph') return { factor: 0.621371, unit: 'mph', digits: 0 };
    return { factor: 1, unit: 'km/h', digits: 0 };
  }
  function fmtWind(v) {
    if (v == null || isNaN(v)) return '—';
    var wi = windInfo();
    return fmtNum(Number(v) * wi.factor, wi.digits) + ' ' + wi.unit;
  }
  function fmtWindNum(v) {
    if (v == null || isNaN(v)) return '—';
    return fmtNum(Number(v) * windInfo().factor, windInfo().digits);
  }
  /* 降水量 / 气压 / 能见度单位换算 */
  function precipUnitLabel() { return state.settings.precipUnit === 'in' ? 'in' : 'mm'; }
  function precipConv(mm) {
    if (mm == null || isNaN(mm)) return null;
    var n = Number(mm);
    return state.settings.precipUnit === 'in' ? n / 25.4 : n;
  }
  function fmtPrecip(mm, digits) {
    var v = precipConv(mm);
    if (v == null) return '—';
    var d = state.settings.precipUnit === 'in' ? 2 : (digits == null ? 1 : digits);
    return fmtNum(v, d) + ' ' + precipUnitLabel();
  }
  function pressureInfo() {
    var u = state.settings.pressureUnit;
    if (u === 'inhg') return { factor: 0.02953, unit: 'inHg', digits: 2 };
    if (u === 'mmhg') return { factor: 0.750062, unit: 'mmHg', digits: 0 };
    return { factor: 1, unit: 'hPa', digits: 0 };
  }
  function pressureConv(hpa) {
    if (hpa == null || isNaN(hpa)) return null;
    return Number(hpa) * pressureInfo().factor;
  }
  function fmtPressure(hpa, withUnit) {
    var v = pressureConv(hpa);
    if (v == null) return '—';
    var pi = pressureInfo();
    return fmtNum(v, pi.digits) + (withUnit === false ? '' : ' ' + pi.unit);
  }
  function distUnitLabel() { return state.settings.distanceUnit === 'mi' ? 'mi' : 'km'; }
  function distConv(km) {
    if (km == null || isNaN(km)) return null;
    var n = Number(km);
    return state.settings.distanceUnit === 'mi' ? n * 0.621371 : n;
  }
  function fmtDist(km, withUnit) {
    var v = distConv(km);
    if (v == null) return '—';
    return fmtNum(v, 1) + (withUnit === false ? '' : ' ' + distUnitLabel());
  }
  function clockHM(hm) {
    if (!hm || hm === '—') return '—';
    if (!state.settings.hour12) return hm;
    var m = /^(\d{1,2}):(\d{2})/.exec(hm);
    if (!m) return hm;
    var h = +m[1], mi = m[2];
    var suffix = h < 12 ? 'AM' : 'PM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + mi + ' ' + suffix;
  }
  function hhmm(iso) {
    var p = parseIso(iso);
    return p ? clockHM(pad2(p.h) + ':' + pad2(p.mi)) : '—';
  }
  function localClock(ts) {
    var d = new Date(ts);
    return clockHM(pad2(d.getHours()) + ':' + pad2(d.getMinutes()));
  }
  function hourLabel(timeStr, isNow) {
    if (isNow) return '现在';
    var p = parseIso(timeStr);
    return p ? clockHM(pad2(p.h) + ':' + pad2(p.mi)) : '—';
  }

  function aqiInfo(a) {
    if (a == null || isNaN(a)) return { label: '暂无数据', color: '#8b8474', en: 'Unknown' };
    if (a <= 50) return { label: '优', color: '#6f9b7c', en: 'Excellent' };
    if (a <= 100) return { label: '良', color: '#c2a94c', en: 'Good' };
    if (a <= 150) return { label: '轻度污染', color: '#c98a4b', en: 'Lightly Polluted' };
    if (a <= 200) return { label: '中度污染', color: '#b2432a', en: 'Moderately Polluted' };
    if (a <= 300) return { label: '重度污染', color: '#8a4a66', en: 'Heavily Polluted' };
    return { label: '严重污染', color: '#5e3350', en: 'Severely Polluted' };
  }

  var AQI_BANDS = [
    { w: 50, c: '#6f9b7c' }, { w: 50, c: '#c2a94c' }, { w: 50, c: '#c98a4b' },
    { w: 50, c: '#b2432a' }, { w: 100, c: '#8a4a66' }, { w: 100, c: '#5e3350' },
  ];

  function uvInfo(v) {
    if (v == null || isNaN(v)) return { label: '—', en: 'Unknown', color: '#8b8474', advice: '暂无紫外线数据。' };
    var n = Number(v);
    if (n <= 2) return { label: '低', en: 'Low', color: '#6f9b7c', advice: '紫外线较弱，日常户外活动无需特别防护。' };
    if (n <= 5) return { label: '中等', en: 'Moderate', color: '#c2a94c', advice: '建议佩戴太阳镜，使用 SPF 15+ 防晒，正午尽量寻找阴凉。' };
    if (n <= 7) return { label: '高', en: 'High', color: '#c98a4b', advice: '建议使用 SPF 30+ 防晒霜、遮阳帽与太阳镜，减少正午暴晒。' };
    if (n <= 10) return { label: '很高', en: 'Very High', color: '#b2432a', advice: '尽量避开 10–16 时户外活动，需采取全面防晒措施。' };
    return { label: '极高', en: 'Extreme', color: '#7c4a8a', advice: '短时间暴露也可能晒伤，尽量留在室内并做好严密防护。' };
  }

  var BEAUFORT = [
    [1, '无风', 'Calm'], [6, '软风', 'Light air'], [12, '轻风', 'Light breeze'],
    [20, '微风', 'Gentle breeze'], [29, '和风', 'Moderate breeze'], [39, '清劲风', 'Fresh breeze'],
    [50, '强风', 'Strong breeze'], [62, '疾风', 'Near gale'], [75, '大风', 'Gale'],
    [89, '烈风', 'Strong gale'], [103, '狂风', 'Storm'], [118, '暴风', 'Violent storm'], [9999, '飓风', 'Hurricane'],
  ];
  function beaufort(kmh) {
    if (kmh == null || isNaN(kmh)) return { level: 0, cn: '无风', en: 'Calm' };
    var n = Math.max(0, Number(kmh));
    for (var i = 0; i < BEAUFORT.length; i++) {
      if (n < BEAUFORT[i][0]) return { level: i, cn: BEAUFORT[i][1], en: BEAUFORT[i][2] };
    }
    return { level: 12, cn: '飓风', en: 'Hurricane' };
  }
  var DIRS_CN = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
  function windDirFromDeg(deg) {
    if (deg == null || isNaN(deg)) return '';
    var i = Math.round(((Number(deg) % 360) + 360) % 360 / 45) % 8;
    return DIRS_CN[i];
  }

  function pressureInfoLevel(hpa) {
    if (hpa == null || isNaN(hpa)) return { label: '—', en: 'Unknown' };
    var n = Number(hpa);
    if (n < 980) return { label: '很低', en: 'Very low' };
    if (n < 1000) return { label: '偏低', en: 'Low' };
    if (n < 1010) return { label: '略低', en: 'Slightly low' };
    if (n <= 1025) return { label: '正常', en: 'Normal' };
    if (n <= 1040) return { label: '偏高', en: 'High' };
    return { label: '很高', en: 'Very high' };
  }
  function pressureTrend(w) {
    if (!w || !w.now || w.now.pressure == null) return null;
    var hrs = w.hourly || [];
    for (var i = 1; i < hrs.length; i++) {
      if (hrs[i].pressure != null) {
        var delta = Number(hrs[i].pressure) - Number(w.now.pressure);
        var mins = i;
        var txt = Math.abs(delta) < 1 ? '稳定' : (delta > 0 ? '上升' : '下降');
        var arrow = Math.abs(delta) < 1 ? '→' : (delta > 0 ? '↑' : '↓');
        return { delta: delta, label: txt, arrow: arrow, hours: mins };
      }
    }
    return null;
  }

  function visibilityInfo(km) {
    if (km == null || isNaN(km)) return { label: '—', en: 'Unknown', color: '#8b8474' };
    var n = Number(km);
    if (n < 1) return { label: '很差 · 浓雾', en: 'Very poor', color: '#8a4a66' };
    if (n < 4) return { label: '较差 · 雾', en: 'Poor', color: '#b2432a' };
    if (n < 10) return { label: '一般 · 轻雾', en: 'Moderate', color: '#c98a4b' };
    if (n < 20) return { label: '良好', en: 'Good', color: '#c2a94c' };
    if (n < 40) return { label: '很好', en: 'Very good', color: '#6f9b7c' };
    return { label: '极佳 · 通透', en: 'Perfect', color: '#5f8f72' };
  }

  function humidityInfo(rh, dew) {
    var d = dew != null && !isNaN(dew) ? Number(dew) : null;
    var r = rh != null && !isNaN(rh) ? Number(rh) : null;
    var label = '舒适', en = 'Comfortable', advice = '湿度适中，体感舒适。';
    if (d != null) {
      if (d < 10) { label = '偏干'; en = 'Dry'; advice = '空气较干，注意补水与皮肤保湿。'; }
      else if (d <= 16) { label = '舒适'; en = 'Comfortable'; advice = '露点适中，大多数人都感到舒适。'; }
      else if (d <= 21) { label = '微潮'; en = 'Slightly humid'; advice = '略带黏腻感，敏感人群可能觉得闷。'; }
      else if (d <= 24) { label = '潮湿'; en = 'Humid'; advice = '闷热潮湿，注意通风与补水。'; }
      else { label = '非常闷湿'; en = 'Oppressive'; advice = '闷热感明显，减少剧烈户外活动。'; }
    } else if (r != null) {
      if (r < 30) { label = '干燥'; en = 'Dry'; advice = '相对湿度偏低，注意补水。'; }
      else if (r <= 60) { label = '舒适'; en = 'Comfortable'; advice = '相对湿度适中，体感舒适。'; }
      else if (r <= 80) { label = '偏潮'; en = 'Humid'; advice = '空气偏潮，衣物不易干爽。'; }
      else { label = '潮湿'; en = 'Very humid'; advice = '湿度很高，体感闷热。'; }
    }
    return { label: label, en: en, advice: advice };
  }

  function moonIllumination(angle) {
    if (angle == null || isNaN(angle)) return null;
    var a = ((Number(angle) % 360) + 360) % 360;
    var illum = (1 - Math.cos(a * Math.PI / 180)) / 2 * 100;
    var names = [
      [22.5, '新月', 'New Moon'], [67.5, '娥眉月', 'Waxing Crescent'], [112.5, '上弦月', 'First Quarter'],
      [157.5, '盈凸月', 'Waxing Gibbous'], [202.5, '满月', 'Full Moon'], [247.5, '亏凸月', 'Waning Gibbous'],
      [292.5, '下弦月', 'Last Quarter'], [337.5, '残月', 'Waning Crescent'], [360.1, '新月', 'New Moon'],
    ];
    var nm = names[0];
    for (var i = 0; i < names.length; i++) { if (a < names[i][0]) { nm = names[i]; break; } }
    return { angle: a, illumination: Math.round(illum), cn: nm[1], en: nm[2] };
  }

  function setSpinning(on) {
    if (el.btnRefresh) el.btnRefresh.classList.toggle('spinning', !!on);
  }

  function normalizePlace(p) {
    p = p || {};
    return {
      name: String(p.name || ''),
      admin: String(p.admin || ''),
      country: String(p.country || ''),
      lat: Number(p.lat),
      lon: Number(p.lon),
    };
  }
  function placeKey(p) {
    return Number(p.lat).toFixed(4) + ',' + Number(p.lon).toFixed(4);
  }
  function samePlace(a, b) {
    return a && b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;
  }

  /* ------------------------------------------------ 收藏 / 当前城市 / 缓存 */

  function readSavedPlace() {
    try {
      var p = JSON.parse(localStorage.getItem(LS_PLACE));
      if (p && typeof p.lat === 'number' && typeof p.lon === 'number' && p.name) return normalizePlace(p);
    } catch (e) { /* ignore */ }
    return null;
  }
  function savePlace(p) {
    try { localStorage.setItem(LS_PLACE, JSON.stringify(normalizePlace(p))); } catch (e) { /* ignore */ }
  }
  function readFavorites() {
    var list = [];
    try {
      var raw = JSON.parse(localStorage.getItem(LS_FAV));
      if (Array.isArray(raw)) {
        raw.forEach(function (p) {
          if (p && typeof p.lat === 'number' && typeof p.lon === 'number' && p.name) {
            var np = normalizePlace(p);
            if (!list.some(function (x) { return placeKey(x) === placeKey(np); }) && list.length < MAX_FAV) list.push(np);
          }
        });
      }
    } catch (e) { list = []; }
    return list;
  }
  function saveFavorites() {
    try { localStorage.setItem(LS_FAV, JSON.stringify(state.favorites)); } catch (e) { /* ignore */ }
  }
  function isFavorite(p) {
    var k = placeKey(p);
    return state.favorites.some(function (x) { return placeKey(x) === k; });
  }
  function addFavorite(p) {
    if (!p || !isFinite(p.lat) || !isFinite(p.lon) || !p.name) return false;
    var np = normalizePlace(p);
    var k = placeKey(np);
    for (var i = 0; i < state.favorites.length; i++) {
      if (placeKey(state.favorites[i]) === k) {
        state.favorites[i].name = np.name;
        state.favorites[i].admin = np.admin || state.favorites[i].admin;
        saveFavorites();
        return true;
      }
    }
    if (state.favorites.length >= MAX_FAV) return false;
    state.favorites.push(np);
    saveFavorites();
    return true;
  }
  function removeFavorite(key) {
    state.favorites = state.favorites.filter(function (x) { return placeKey(x) !== key; });
    saveFavorites();
  }
  function moveFavorite(idx, delta) {
    var j = idx + delta;
    if (idx < 0 || j < 0 || idx >= state.favorites.length || j >= state.favorites.length) return;
    var tmp = state.favorites[idx];
    state.favorites[idx] = state.favorites[j];
    state.favorites[j] = tmp;
    saveFavorites();
  }

  function readCacheMap() {
    var map = {};
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(LS_CACHE)); } catch (e) { raw = null; }
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && !raw.w) {
      map = raw;
    } else if (raw && raw.w && raw.place) {
      map[placeKey(raw.place)] = raw;
      try { localStorage.setItem(LS_CACHE, JSON.stringify(map)); localStorage.removeItem(LS_CACHE_OLD); } catch (e) { /* ignore */ }
      return map;
    }
    // 迁移旧版单城市缓存
    if (!Object.keys(map).length) {
      try {
        var old = JSON.parse(localStorage.getItem(LS_CACHE_OLD));
        if (old && old.w && old.place && old.place.name) {
          map[placeKey(old.place)] = { place: normalizePlace(old.place), w: old.w, ts: old.ts || Date.now() };
          localStorage.setItem(LS_CACHE, JSON.stringify(map));
        }
      } catch (e) { /* ignore */ }
    }
    return map;
  }
  function getCached(place) {
    if (!place) return null;
    var map = readCacheMap();
    var c = map[placeKey(place)];
    if (c && c.w && c.w.now && typeof c.w.now.temp === 'number') return c;
    return null;
  }
  function putCache(place, w, ts) {
    try {
      var map = readCacheMap();
      var key = placeKey(place);
      map[key] = { place: normalizePlace(place), w: w, ts: ts || Date.now() };
      var keys = Object.keys(map);
      if (keys.length > CACHE_MAX) {
        keys.sort(function (a, b) { return (map[a].ts || 0) - (map[b].ts || 0); });
        keys.slice(0, keys.length - CACHE_MAX).forEach(function (k) { delete map[k]; });
      }
      localStorage.setItem(LS_CACHE, JSON.stringify(map));
    } catch (e) { /* 存储已满时忽略缓存失败 */ }
  }
  function clearOldCache() {
    try { localStorage.removeItem(LS_CACHE_OLD); } catch (e) { /* ignore */ }
  }

  function freshLabel(ts) {
    if (!ts) return '尚未更新';
    var sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 60) return '刚刚更新';
    var min = Math.floor(sec / 60);
    if (min < 60) return min + ' 分钟前更新';
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + ' 小时前更新';
    return Math.floor(hr / 24) + ' 天前更新';
  }

  /* ------------------------------------------------ 本地通知去重 */

  function readNotified() {
    var n = { alerts: {}, lastRainAt: 0 };
    try {
      var raw = JSON.parse(localStorage.getItem(LS_NOTIFIED));
      if (raw && typeof raw === 'object') {
        if (raw.alerts && typeof raw.alerts === 'object') n.alerts = raw.alerts;
        n.lastRainAt = Number(raw.lastRainAt) || 0;
      }
    } catch (e) { /* ignore */ }
    return n;
  }
  function saveNotified(n) {
    try { localStorage.setItem(LS_NOTIFIED, JSON.stringify(n)); } catch (e) { /* ignore */ }
  }
  function notifyNative(title, body, kind) {
    if (!invoke) return;
    try {
      var p = invoke('notify', { title: title, body: body, kind: kind || 'general' });
      if (p && p.catch) p.catch(function () { /* ignore */ });
    } catch (e) { /* ignore */ }
  }

  function maybeNotify(w) {
    if (!invoke || !state.settings) return;
    var s = state.settings;
    if (!s.notifyAlerts && !s.notifyRain) return;
    var n = readNotified();
    var now = Date.now();
    var changed = false;
    var alerts = w.alerts || [];
    var curAlertKeys = alerts.map(function (a) {
      return (a.title || a.event || '气象预警') + '|' + (a.start || '');
    });

    if (s.notifyAlerts) {
      var fresh = [];
      alerts.forEach(function (a) {
        var title = a.title || a.event || '气象预警';
        var key = title + '|' + (a.start || '');
        if (!n.alerts[key]) {
          n.alerts[key] = now;
          fresh.push({ title: title, guide: a.guide || a.shortCap || '' });
          changed = true;
        }
      });
      var keys = Object.keys(n.alerts);
      if (keys.length > 60) {
        keys.sort(function (a, b) { return n.alerts[a] - n.alerts[b]; });
        keys.slice(0, keys.length - 60).forEach(function (k) { delete n.alerts[k]; });
        changed = true;
      }
      fresh.slice(0, 2).forEach(function (it) {
        var body = (it.guide && it.guide !== it.title) ? it.title + '：' + String(it.guide).slice(0, 110) : it.title;
        notifyNative('气象预警 · ' + (w.loc.name || ''), body, 'alert');
      });
    }

    if (s.notifyRain && w.nowcast && w.nowcast.has_data && w.nowcast.precipitation && w.nowcast.precipitation.length) {
      var arr = w.nowcast.precipitation;
      var rainingNow = !!w.nowcast.is_raining || ((arr[0] || 0) > 0.08);
      if (!rainingNow) {
        var step = w.nowcast.minutesBetween || 4;
        var win = Math.max(2, Math.min(arr.length, Math.ceil(30 / step) + 1));
        var first = -1, maxFuture = 0;
        for (var i = 1; i < win; i++) {
          if ((arr[i] || 0) > maxFuture) maxFuture = arr[i] || 0;
          if ((arr[i] || 0) >= 0.1 && first < 0) first = i;
        }
        if (maxFuture >= 0.1 && first >= 0 && (now - (n.lastRainAt || 0)) > 2 * 3600 * 1000) {
          var msg = w.nowcast.summary || w.nowcast.shortSummary || ('约 ' + Math.round(first * step) + ' 分钟后有降水，请带好雨具');
          notifyNative('降雨提醒 · ' + (w.loc.name || ''), msg, 'rain');
          n.lastRainAt = now;
          changed = true;
        }
      }
    }

    if (changed) saveNotified(n);
    if (IS_MOBILE && (s.notifyAlerts || s.notifyRain)) {
      try {
        var p2 = invoke('mark_notified', { alertKeys: curAlertKeys, lastRainAt: n.lastRainAt || 0 });
        if (p2 && p2.catch) p2.catch(function () {});
      } catch (e) { /* ignore */ }
    }
  }

  /* ------------------------------------------------ 桌面端每日 / 明日预报提醒（应用运行期间） */

  var LS_DAILY = 'lumen.dailyNotify.v1';
  function readDailyNotify() {
    var o = { today: '', tomorrow: '' };
    try {
      var raw = JSON.parse(localStorage.getItem(LS_DAILY));
      if (raw && typeof raw === 'object') { o.today = raw.today || ''; o.tomorrow = raw.tomorrow || ''; }
    } catch (e) { /* ignore */ }
    return o;
  }
  function saveDailyNotify(o) {
    try { localStorage.setItem(LS_DAILY, JSON.stringify(o)); } catch (e) { /* ignore */ }
  }
  function maybeNotifyDaily(w) {
    if (!invoke || IS_MOBILE || !state.settings || !w || !w.daily || !w.daily.length) return;
    var s = state.settings;
    if (!s.notifyDaily && !s.notifyTomorrow) return;
    var now = new Date();
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var dstr = localDateStr(now);
    var rec = readDailyNotify();
    var changed = false;
    var city = (w.loc && w.loc.name) || '';
    if (s.notifyDaily && s.dailyTime && nowMin >= parseHM(s.dailyTime) && rec.today !== dstr) {
      var d0 = w.daily[0];
      var bits = [d0.dayCap || d0.symbol || '今日天气'];
      if (d0.high != null || d0.low != null) bits.push('最高 ' + tDeg(d0.high) + ' / 最低 ' + tDeg(d0.low));
      if (d0.pop != null) bits.push('降水概率 ' + fmtInt(d0.pop) + '%');
      notifyNative('今日天气 · ' + city, bits.join('，'), 'general');
      rec.today = dstr;
      changed = true;
    }
    if (s.notifyTomorrow && s.tomorrowTime && nowMin >= parseHM(s.tomorrowTime) && rec.tomorrow !== dstr && w.daily[1]) {
      var d1 = w.daily[1];
      var bits2 = ['明天' + (d1.dayCap || d1.symbol || '')];
      if (d1.high != null || d1.low != null) bits2.push('最高 ' + tDeg(d1.high) + ' / 最低 ' + tDeg(d1.low));
      if (d1.pop != null) bits2.push('降水概率 ' + fmtInt(d1.pop) + '%');
      if (d1.nightCap && d1.nightCap !== d1.dayCap) bits2.push('夜间转' + d1.nightCap);
      notifyNative('明日天气 · ' + city, bits2.join('，'), 'general');
      rec.tomorrow = dstr;
      changed = true;
    }
    if (changed) saveDailyNotify(rec);
  }

  /* ------------------------------------------------ Android 小组件与后台配置 */

  function syncAndroidConfig() {
    if (!IS_MOBILE || !invoke || !state.settings) return;
    var p = state.place || DEFAULT_PLACE;
    try {
      var pr = invoke('configure_background', {
        alerts: !!state.settings.notifyAlerts,
        rain: !!state.settings.notifyRain,
        daily: !!state.settings.notifyDaily,
        dailyTime: state.settings.dailyTime || '07:30',
        tomorrow: !!state.settings.notifyTomorrow,
        tomorrowTime: state.settings.tomorrowTime || '20:30',
        placeName: p.name || '',
        lat: Number(p.lat) || 0,
        lon: Number(p.lon) || 0,
        tempUnit: state.settings.tempUnit,
      });
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) { /* ignore */ }
  }

  function syncAndroidWidget(w) {
    if (!IS_MOBILE || !invoke || !w || !w.now) return;
    try {
      var snap = {
        name: w.loc.name || '',
        temp: w.now.temp,
        high: w.now.high,
        low: w.now.low,
        cap: w.now.cap || '',
        symbol: w.now.symbol || '',
        updated: w.updated || '',
        ts: Date.now(),
        alertCount: (w.alerts || []).length,
      };
      var pr = invoke('sync_weather_widget', { payload: JSON.stringify(snap) });
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) { /* ignore */ }
  }

  function requestNotificationPermission() {
    if (!IS_MOBILE || !invoke) return;
    try {
      var pr = invoke('request_notification_permission');
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) { /* ignore */ }
  }

  function afterWeatherLoaded(w) {
    if (!state.place) {
      state.place = normalizePlace({ name: w.loc.name, admin: w.loc.admin, country: w.loc.country, lat: w.loc.lat, lon: w.loc.lon });
    }
    loadExtras(state.place);
    syncAndroidWidget(w);
    maybeNotify(w);
    maybeNotifyDaily(w);
  }

  /* ------------------------------------------------ 补充数据（Open-Meteo / MET Norway） */

  function readExtraStore() {
    var store = {};
    try {
      var raw = JSON.parse(localStorage.getItem(LS_EXTRA));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) store = raw;
    } catch (e) { store = {}; }
    return store;
  }
  function saveExtraStore(store) {
    try {
      var keys = Object.keys(store);
      if (keys.length > 8) {
        keys.sort(function (a, b) {
          var ta = Math.max((store[a].air && store[a].air.ts) || 0, (store[a].meteo && store[a].meteo.ts) || 0, (store[a].normals && store[a].normals.ts) || 0);
          var tb = Math.max((store[b].air && store[b].air.ts) || 0, (store[b].meteo && store[b].meteo.ts) || 0, (store[b].normals && store[b].normals.ts) || 0);
          return ta - tb;
        });
        keys.slice(0, keys.length - 8).forEach(function (k) { delete store[k]; });
      }
      localStorage.setItem(LS_EXTRA, JSON.stringify(store));
    } catch (e) { /* ignore */ }
  }
  function readCachedExtras(place) {
    var store = readExtraStore();
    var e = store[placeKey(place)] || {};
    return {
      air: (e.air && e.air.data) || null,
      meteo: (e.meteo && e.meteo.data) || null,
      normals: (e.normals && e.normals.data) || null,
    };
  }
  function storeExtraPart(place, part, data) {
    var store = readExtraStore();
    var k = placeKey(place);
    if (!store[k]) store[k] = {};
    store[k][part] = { ts: Date.now(), data: data };
    saveExtraStore(store);
  }
  function localDateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function tzOffsetStr(d) {
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var a = Math.abs(off);
    return sign + pad2(Math.floor(a / 60)) + ':' + pad2(a % 60);
  }
  function scheduleExtraRender() {
    if (state.extraTimer) return;
    state.extraTimer = setTimeout(function () {
      state.extraTimer = null;
      if (state.weather) render({ keepScroll: true });
    }, 60);
  }
  function loadExtras(place) {
    if (!place || !invoke) return;
    var key = placeKey(place);
    var seq = ++state.extraSeq;
    var store = readExtraStore();
    var entry = store[key] || {};
    var now = Date.now();
    var cached = readCachedExtras(place);
    var hasCached = !!(cached.air || cached.meteo || cached.normals);
    state.extra = cached;
    if (hasCached) scheduleExtraRender();

    function fresh(part, ttl) {
      return !!(entry[part] && entry[part].data && (now - (entry[part].ts || 0)) < ttl);
    }
    function accept(part, data) {
      if (seq !== state.extraSeq) return;
      if (!state.place || placeKey(state.place) !== key) return;
      state.extra[part] = data;
      storeExtraPart(place, part, data);
      scheduleExtraRender();
    }
    function ignore() { /* 静默降级，保留 MSN 主数据 */ }

    if (!fresh('air', 30 * 60 * 1000)) {
      try {
        var p1 = invoke('get_air_detail', { lat: Number(place.lat), lon: Number(place.lon) });
        if (p1 && p1.then) p1.then(function (d) { if (d && d.now) accept('air', d); }).catch(ignore);
      } catch (e) { /* ignore */ }
    }
    if (!fresh('meteo', 3 * 3600 * 1000)) {
      try {
        var nd = new Date();
        var p2 = invoke('get_meteo_extra', {
          lat: Number(place.lat), lon: Number(place.lon),
          date: localDateStr(nd), offset: tzOffsetStr(nd),
        });
        if (p2 && p2.then) p2.then(function (d) { if (d && (d.days || d.moon)) accept('meteo', d); }).catch(ignore);
      } catch (e) { /* ignore */ }
    }
    if (!fresh('normals', 30 * 24 * 3600 * 1000)) {
      try {
        var month = new Date().getMonth() + 1;
        var p3 = invoke('get_climate_normals', { lat: Number(place.lat), lon: Number(place.lon), month: month });
        if (p3 && p3.then) p3.then(function (d) { if (d && d.month) accept('normals', d); }).catch(ignore);
      } catch (e) { /* ignore */ }
    }
  }

  /* ================================================================ 数据加载 */

  async function loadWeather(place, opts) {
    opts = opts || {};
    if (!invoke) { state.error = '当前不在 Tauri 应用环境中运行'; render(); return false; }
    place = normalizePlace(place);
    var seq = ++state.reqSeq;
    state.loading = true;
    state.error = null;
    setSpinning(true);
    if (!state.weather) render();
    try {
      var w = await invoke('get_weather', {
        lat: place.lat, lon: place.lon,
        name: place.name || '', admin: place.admin || '',
      });
      if (seq !== state.reqSeq) return false;
      if (!w || !w.now) throw new Error('返回的数据不完整');
      var finalPlace = normalizePlace({
        name: (w.loc && w.loc.name) || place.name,
        admin: (w.loc && w.loc.admin) || place.admin || '',
        country: (w.loc && w.loc.country) || place.country || '',
        lat: place.lat, lon: place.lon,
      });
      var ts = Date.now();
      state.place = finalPlace;
      state.activeKey = placeKey(finalPlace);
      state.weather = w;
      state.lastFetch = ts;
      state.cacheTs = ts;
      state.fromCache = false;
      state.error = null;
      state.loading = false;
      state.selectedHour = 0;
      savePlace(finalPlace);
      putCache(finalPlace, w, ts);
      setSpinning(false);
      render();
      afterWeatherLoaded(w);
      return true;
    } catch (err) {
      if (seq !== state.reqSeq) return false;
      state.error = typeof err === 'string' ? err : (err && err.message) ? err.message : String(err);
      state.loading = false;
      state.fromCache = !!state.weather;
      setSpinning(false);
      render({ keepScroll: !!state.weather });
      return false;
    }
  }

  async function selectPlace(place, opts) {
    opts = opts || {};
    place = normalizePlace(place);
    if (!place.name || !isFinite(place.lat) || !isFinite(place.lon)) return false;
    if (opts.addFav !== false) addFavorite(place);
    state.activeKey = placeKey(place);
    savePlace(place);
    state.selectedHour = 0;
    state.openDay = -1;
    state.extra = readCachedExtras(place);
    var cached = getCached(place);
    if (cached && cached.w) {
      state.place = normalizePlace(cached.place || place);
      state.weather = cached.w;
      state.cacheTs = cached.ts;
      state.lastFetch = cached.ts;
      state.fromCache = true;
      state.error = null;
      render({ toTop: true });
    } else {
      state.place = place;
      state.weather = null;
      state.cacheTs = 0;
      state.lastFetch = 0;
      state.fromCache = false;
      state.error = null;
      render({ toTop: true });
    }
    syncAndroidConfig();
    if (state.weather) loadExtras(state.place);
    var ok = await loadWeather(state.place);
    return ok || !!cached;
  }

  async function switchFavorite(key) {
    var p = null;
    for (var i = 0; i < state.favorites.length; i++) {
      if (placeKey(state.favorites[i]) === key) { p = state.favorites[i]; break; }
    }
    if (!p) return;
    if (samePlace(p, state.place) && state.weather) {
      loadWeather(state.place);
      return;
    }
    await selectPlace(p, { addFav: false });
  }

  function toggleFavoriteCurrent() {
    if (!state.place) return;
    var k = placeKey(state.place);
    if (isFavorite(state.place)) {
      removeFavorite(k);
    } else {
      if (state.favorites.length >= MAX_FAV) {
        showSheetToast('最多收藏 ' + MAX_FAV + ' 个城市，请先在位置面板移除一个');
        return;
      }
      addFavorite(state.place);
    }
    render({ keepScroll: true });
  }

  var toastTimer = null;
  function showSheetToast(msg) {
    var t = $('#sheet-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'sheet-toast';
      t.className = 'sheet-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ================================================================ 页面渲染 */

  function secHead(_no, en, cn, note) {
    state.sectionSeq += 1;
    var no = pad2(state.sectionSeq);
    return '<div class="sec-head">' +
      '<span class="sec-no">' + no + '</span>' +
      '<span class="sec-name">' + en + '</span>' +
      '<span class="sec-cn">' + cn + '</span>' +
      (note ? '<span class="sec-note">' + esc(note) + '</span>' : '') +
      '</div>';
  }

  function cityBarHTML() {
    var chips = state.favorites.map(function (p) {
      var active = state.place && placeKey(p) === placeKey(state.place);
      return '<button class="city-chip' + (active ? ' active' : '') + '" data-fav-id="' + esc(placeKey(p)) + '" title="' + esc((p.admin ? p.admin + ' · ' : '') + p.name) + '">' +
        '<span class="city-chip-tx">' + esc(p.name) + '</span></button>';
    }).join('');
    return '<div class="city-bar" id="city-bar">' +
      '<span class="city-bar-label">Cities</span>' +
      '<div class="city-chips">' + chips +
      '<button class="city-chip add" id="city-add" title="添加或管理收藏城市">' + WX.ui('cross', 11, 1.6) + '<span>添加城市</span></button>' +
      '</div></div>';
  }

  function heroHTML(w) {
    var now = w.now, d0 = (w.daily && w.daily[0]) || {};
    var summary = '';
    if (d0.summary) summary = d0.summary;
    else if (w.nowcast && (w.nowcast.summary || w.nowcast.shortSummary)) summary = w.nowcast.summary || w.nowcast.shortSummary;
    var admin = w.loc.admin || w.loc.country || '';
    var hl = '';
    if (now.high != null || now.low != null) {
      hl = '<div class="cond-hl">' +
        (now.high != null ? '<span>最高<b>' + tDeg(now.high) + '</b></span>' : '') +
        (now.low != null ? '<span>最低<b>' + tDeg(now.low) + '</b></span>' : '') +
        '</div>';
    }
    var fav = isFavorite(state.place || w.loc);
    var favTxt = state.fromCache ? '缓存 · ' : '';
    return '<section class="hero reveal">' +
      '<div class="hero-main">' +
        '<div class="hero-loc">' +
          '<span class="loc-name">' + esc(w.loc.name) + '</span>' +
          '<button id="btn-fav" class="fav-btn' + (fav ? ' on' : '') + '" title="' + (fav ? '从收藏中移除' : '收藏这座城市') + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '" aria-pressed="' + (fav ? 'true' : 'false') + '">' + WX.ui(fav ? 'starFill' : 'star', 14, 1.5) + '</button>' +
          (admin ? '<span class="loc-admin">' + esc(admin) + '</span>' : '') +
          '<span class="loc-date">' + esc(todayCN()) + ' · ' + hhmm(w.updated) + ' 更新 · <span id="fresh-label" class="fresh">' + esc(favTxt + freshLabel(state.cacheTs)) + '</span></span>' +
        '</div>' +
        '<div class="temp-row">' +
          '<div class="temp-big">' + fmtInt(tempConv(now.temp)) + '<span class="deg">°' + tempUnitLetter() + '</span></div>' +
          '<div class="temp-side">' +
            '<div class="cond-cn">' + esc(now.cap || '—') + '</div>' +
            hl +
            '<div class="cond-feels">体感温度 ' + tDeg(now.feels) + '</div>' +
          '</div>' +
        '</div>' +
        (summary ? '<p class="hero-summary">' + esc(summary) + '</p>' : '') +
      '</div>' +
      '<div class="hero-art">' +
        '<div class="art-medallion">' + WX.icon(now.symbol, 176, 1.45, now.isNight) + '</div>' +
        '<div class="art-caption">MSN 天气 · ' + (now.isNight ? '夜' : '昼') + '</div>' +
      '</div>' +
    '</section>';
  }

  function fact(kEn, kCn, valueHTML, sub, detail) {
    var isCn = /^cn:/.test(valueHTML);
    var val = isCn ? valueHTML.slice(3) : valueHTML;
    var tag = detail ? 'button' : 'div';
    var attrs = detail ? ' type="button" data-detail="' + esc(detail) + '" aria-label="查看' + esc(kCn) + '详情"' : '';
    return '<' + tag + ' class="fact' + (detail ? ' fact-btn' : '') + '"' + attrs + '>' +
      '<div class="k">' + kEn + '<i>' + kCn + '</i></div>' +
      '<div class="v' + (isCn ? ' cn' : '') + '">' + val + '</div>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') +
      '</' + tag + '>';
  }

  function factsHTML(w) {
    var now = w.now, facts = [];
    var u = tempUnitLetter();

    facts.push(fact('Feels Like', '体感', fmtInt(tempConv(now.feels)) + '<small>°' + u + '</small>',
      now.dewPoint != null ? '露点 ' + tDeg(now.dewPoint) : '', 'feels'));

    if (now.humidity != null) {
      facts.push(fact('Humidity', '湿度', fmtInt(now.humidity) + '<small>%</small>',
        now.cloudCover != null ? '云量 ' + fmtInt(now.cloudCover) + '%' : '相对湿度', 'humidity'));
    }

    if (now.windSpeed != null || now.windDir) {
      var windLabel = ((now.windDir || '') + ' ' + (now.windLevel || '')).trim() || '—';
      facts.push(fact('Wind', '风', 'cn:' + esc(windLabel),
        now.windSpeed != null ? '风速 ' + fmtWind(now.windSpeed) : '', 'wind'));
    }

    if (now.windGust != null) {
      facts.push(fact('Gusts', '阵风', fmtWindNum(now.windGust) + '<small>' + windInfo().unit + '</small>', '最大瞬时风速', 'wind'));
    }

    if (now.pressure != null) {
      facts.push(fact('Pressure', '气压', fmtPressure(now.pressure, false) + '<small>' + pressureInfo().unit + '</small>', pressureInfoLevel(now.pressure).label + '气压', 'pressure'));
    }

    if (now.visibility != null) {
      facts.push(fact('Visibility', '能见度', fmtDist(now.visibility, false) + '<small>' + distUnitLabel() + '</small>', visibilityInfo(now.visibility).label, 'visibility'));
    }

    if (now.uv != null) {
      var uvi = uvInfo(now.uv);
      facts.push(fact('UV Index', '紫外线', fmtInt(now.uv) + '<small>' + esc(now.uvDesc || uvi.label) + '</small>',
        now.uv <= 2 ? '强度较弱' : now.uv <= 5 ? '强度中等' : now.uv <= 7 ? '强度较强' : '强度很强', 'uv'));
    }

    if (now.precipChance != null) {
      facts.push(fact('Precipitation', '降水概率', fmtInt(now.precipChance) + '<small>%</small>', '当前时段', 'precip'));
    }

    if (now.aqi != null) {
      var ai = aqiInfo(now.aqi);
      facts.push(fact('Air Quality', '空气质量', fmtInt(now.aqi) + '<small>' + esc(ai.label) + '</small>',
        now.primaryPollutant || now.aqiSeverity || 'AQI 指数', 'aqi'));
    }

    if (w.sun && w.sun.moonPhase) {
      facts.push(fact('Moon Phase', '月相', 'cn:' + esc(w.sun.moonPhase),
        (w.sun.sunrise ? '日出 ' + clockHM(w.sun.sunrise) : '') + (w.sun.sunrise && w.sun.sunset ? ' · ' : '') + (w.sun.sunset ? '日落 ' + clockHM(w.sun.sunset) : ''), 'sunmoon'));
    }

    if (!facts.length) return '';
    return '<div class="facts reveal">' + facts.join('') + '</div>';
  }

  function alertsHTML(w) {
    if (!w.alerts || !w.alerts.length) return '';
    return w.alerts.map(function (a) {
      var meta = [];
      if (a.credit) meta.push(a.credit);
      if (a.start) meta.push(hhmm(a.start) + ' 发布');
      if (a.end) meta.push('生效至 ' + hhmm(a.end));
      return '<div class="alert-strip reveal">' +
        '<div class="alert-badge">' + WX.ui('alert', 15, 1.6) + '<span>气象预警</span></div>' +
        '<div class="alert-title">' + esc(a.title || a.event) + (meta.length ? '<small>' + esc(meta.join(' · ')) + '</small>' : '') + '</div>' +
        (a.guide ? '<div class="alert-text">' + esc(a.guide) + '</div>' : '') +
        '</div>';
    }).join('');
  }

  /* ------------------------------------------------ 逐时预报 + 曲线 */

  function hourlyChartSVG(hours, colW, selected) {
    var n = hours.length, W = n * colW, H = 112;
    var temps = hours.map(function (h) { return tempConv(h.temp); });
    var valid = temps.filter(function (v) { return v != null && isFinite(v); });
    if (!valid.length) return '';
    var min = Math.min.apply(null, valid), max = Math.max.apply(null, valid);
    var span = Math.max(max - min, 1);
    var top = 24, bottom = 68, popBase = 104, popMax = 22;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var x = i * colW + colW / 2;
      var v = temps[i] == null ? (i > 0 ? temps[i - 1] : min) : temps[i];
      if (v == null || !isFinite(v)) v = min;
      var y = bottom - ((v - min) / span) * (bottom - top);
      pts.push({ x: x, y: y, v: v });
    }
    var lineD = pts.map(function (p, idx) { return (idx ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
    var areaD = lineD + ' L' + pts[pts.length - 1].x.toFixed(1) + ' ' + bottom + ' L' + pts[0].x.toFixed(1) + ' ' + bottom + ' Z';

    var s = '';
    s += '<rect class="h-band" x="' + (selected * colW).toFixed(1) + '" y="0" width="' + colW + '" height="' + H + '"/>';
    s += '<line class="h-base" x1="0" y1="' + bottom + '" x2="' + W + '" y2="' + bottom + '"/>';
    // 降水概率柱
    for (var j = 0; j < n; j++) {
      var pop = Math.max(0, Math.min(100, Number(hours[j].pop) || 0));
      if (pop < 3) continue;
      var ph = Math.max(2, (pop / 100) * popMax);
      s += '<rect class="h-pop' + (pop >= 50 ? ' wet' : '') + '" x="' + (j * colW + colW / 2 - 2.5).toFixed(1) + '" y="' + (popBase - ph).toFixed(1) + '" width="5" height="' + ph.toFixed(1) + '" rx="1.2"/>';
    }
    s += '<path class="h-area" d="' + areaD + '"/>';
    s += '<path class="h-line" d="' + lineD + '"/>';
    for (var k = 0; k < n; k++) {
      s += '<circle class="h-dot' + (k === selected ? ' selected' : '') + '" cx="' + pts[k].x.toFixed(1) + '" cy="' + pts[k].y.toFixed(1) + '" r="' + (k === selected ? 3.6 : 2.2) + '"/>';
      if (k === 0 || k === n - 1 || k % 3 === 0) {
        var ly = Math.max(11, pts[k].y - 8);
        s += '<text class="h-txt" x="' + pts[k].x.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle">' + fmtInt(pts[k].v) + '°</text>';
      }
    }
    for (var r = 0; r < n; r++) {
      s += '<rect class="h-hit" data-hidx="' + r + '" x="' + (r * colW).toFixed(1) + '" y="0" width="' + colW + '" height="' + H + '" fill="transparent"/>';
    }
    return '<svg class="hourly-chart" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + s + '</svg>';
  }

  function hourDetailHTML(hours, idx) {
    var h = hours[idx] || hours[0];
    if (!h) return '';
    var label = hourLabel(h.time, idx === 0);
    var bits = [tDeg(h.temp), h.cap || '—'];
    if (h.pop != null) bits.push('降水 ' + fmtInt(h.pop) + '%');
    if (h.windDir || h.windSpeed != null) {
      bits.push(((h.windDir || '') + ' ' + (h.windSpeed != null ? fmtWind(h.windSpeed) : '')).trim());
    }
    return '<span class="hd-k">' + esc(label) + '</span>' +
      '<span class="hd-main">' + esc(bits[0]) + ' · ' + esc(bits[1]) + '</span>' +
      '<span class="hd-extra">' + esc(bits.slice(2).join(' · ')) + '</span>';
  }

  var HOURLY_TABS = [
    { id: 'temp', cn: '综合', en: 'Overview' },
    { id: 'precip', cn: '降水', en: 'Precip' },
    { id: 'wind', cn: '风', en: 'Wind' },
    { id: 'feels', cn: '体感', en: 'Feels' },
    { id: 'uv', cn: '紫外线', en: 'UV' },
    { id: 'humidity', cn: '湿度', en: 'Humidity' },
    { id: 'pressure', cn: '气压', en: 'Pressure' },
    { id: 'cloud', cn: '云量', en: 'Cloud' },
    { id: 'visibility', cn: '能见度', en: 'Visibility' },
    { id: 'aqi', cn: '空气质量', en: 'Air' },
  ];

  function hourlyAqiSeries(w) {
    var hours = (w.hourly || []).slice(0, 24);
    var extraHours = (state.extra.air && state.extra.air.hourly) || [];
    var map = {};
    extraHours.forEach(function (eh) {
      if (eh && eh.time) map[String(eh.time).slice(0, 13)] = eh.eu_aqi;
    });
    var anyMsn = hours.some(function (h) { return h.aqi != null && h.aqi > 0; });
    var values = hours.map(function (h) {
      if (h.aqi != null && h.aqi > 0) return h.aqi;
      var t = String(h.time || '').slice(0, 13);
      var v = map[t];
      return (v == null || isNaN(v)) ? null : Number(v);
    });
    return { values: values, source: anyMsn ? 'MSN 天气' : 'Open-Meteo（欧洲 AQI）' };
  }

  function hourlyTrendData(w, tab) {
    var hours = (w.hourly || []).slice(0, 24);
    if (!hours.length || tab === 'temp') return null;
    var wi = windInfo();
    var pi = pressureInfo();
    if (tab === 'precip') {
      var pd = state.settings.precipUnit === 'in' ? 2 : 1;
      var pv = hours.map(function (h) { return precipConv((Number(h.rain) || 0) + (Number(h.snow) || 0)); });
      var pmax = Math.max.apply(null, pv.map(function (v) { return v || 0; }));
      return {
        kind: 'bar', vals: pv, min: 0, max: Math.max(pmax * 1.25, pd === 2 ? 0.05 : 1),
        label: function (v) { return fmtNum(v, pd); },
        colorFn: function (v, i) { return (hours[i].snow > 0 && !(hours[i].rain > 0)) ? '#b9cbd2' : (v > 0 ? '#7fa3af' : 'transparent'); },
        detail: function (h) {
          var parts = [];
          if (h.pop != null) parts.push('概率 ' + fmtInt(h.pop) + '%');
          if (h.rain > 0) parts.push('雨 ' + fmtPrecip(h.rain, pd));
          if (h.snow > 0) parts.push('雪 ' + fmtPrecip(h.snow, pd));
          return { main: '降水 ' + fmtPrecip((Number(h.rain) || 0) + (Number(h.snow) || 0), pd), extra: parts.join(' · ') };
        },
      };
    }
    if (tab === 'wind') {
      var wv = hours.map(function (h) { return h.windSpeed != null ? h.windSpeed * wi.factor : null; });
      var gv = hours.map(function (h) { return h.windGust != null ? h.windGust * wi.factor : null; });
      if (!wv.some(function (v) { return v != null; })) return null;
      var wmax = Math.max.apply(null, wv.concat(gv).filter(function (v) { return v != null; }).concat([1]));
      return {
        kind: 'bar', vals: wv, line2: gv, min: 0, max: wmax * 1.15,
        label: function (v) { return fmtWindNum(v == null ? null : v / wi.factor); },
        colorFn: function (v, i) {
          var b = beaufort(hours[i].windSpeed);
          return b.level >= 7 ? '#a85a4a' : b.level >= 5 ? '#c08a4b' : b.level >= 3 ? '#7f9fa8' : '#9db5b0';
        },
        detail: function (h) {
          var b = beaufort(h.windSpeed);
          var dir = h.windDir || windDirFromDeg(h.windDeg) || '';
          var extra = [];
          if (h.windGust != null) extra.push('阵风 ' + fmtWind(h.windGust));
          extra.push(b.level + ' 级 · ' + b.cn);
          return { main: (dir + ' ' + (h.windSpeed != null ? fmtWind(h.windSpeed) : '—')).trim(), extra: extra.join(' · ') };
        },
      };
    }
    if (tab === 'feels') {
      var fv = hours.map(function (h) { return tempConv(h.feels != null ? h.feels : h.temp); });
      var tv = hours.map(function (h) { return tempConv(h.temp); });
      return {
        kind: 'line', vals: fv, line2: tv, label: function (v) { return fmtInt(v) + '°'; },
        detail: function (h) {
          var diff = (h.feels != null && h.temp != null) ? Number(h.feels) - Number(h.temp) : null;
          var extra = ['实际 ' + tDeg(h.temp)];
          if (diff != null) extra.push(Math.abs(diff) < 0.5 ? '体感接近实际' : ('体感比实际' + (diff > 0 ? '高 ' : '低 ') + fmtInt(Math.abs(diff)) + '°'));
          if (h.dewPoint != null) extra.push('露点 ' + tDeg(h.dewPoint));
          return { main: '体感 ' + tDeg(h.feels != null ? h.feels : h.temp), extra: extra.join(' · ') };
        },
      };
    }
    if (tab === 'uv') {
      var uv = hours.map(function (h) { return h.uv != null ? Number(h.uv) : null; });
      if (!uv.some(function (v) { return v != null; })) return null;
      return {
        kind: 'bar', vals: uv, min: 0, max: 11,
        label: function (v) { return fmtInt(v); },
        colorFn: function (v) { return uvInfo(v).color; },
        detail: function (h) {
          var ui = uvInfo(h.uv);
          var extra = [];
          if (h.uv != null && h.uv > 0) extra.push('敏感肌约 ' + Math.max(5, Math.round(200 / h.uv)) + ' 分钟晒伤');
          if (h.cloudCover != null) extra.push('云量 ' + fmtInt(h.cloudCover) + '%');
          return { main: '紫外线 ' + fmtInt(h.uv) + ' · ' + ui.label, extra: extra.join(' · ') };
        },
      };
    }
    if (tab === 'humidity') {
      var hv = hours.map(function (h) { return h.humidity != null ? Number(h.humidity) : null; });
      if (!hv.some(function (v) { return v != null; })) return null;
      return {
        kind: 'line', vals: hv, clampMin: 0, clampMax: 100, label: function (v) { return fmtInt(v) + '%'; },
        detail: function (h) {
          var hi = humidityInfo(h.humidity, h.dewPoint);
          var extra = [];
          if (h.dewPoint != null) extra.push('露点 ' + tDeg(h.dewPoint));
          if (h.cloudCover != null) extra.push('云量 ' + fmtInt(h.cloudCover) + '%');
          return { main: '湿度 ' + fmtInt(h.humidity) + '% · ' + hi.label, extra: extra.join(' · ') };
        },
      };
    }
    if (tab === 'pressure') {
      var pv2 = hours.map(function (h) { return pressureConv(h.pressure); });
      if (!pv2.some(function (v) { return v != null; })) return null;
      return {
        kind: 'line', vals: pv2, label: function (v) { return fmtNum(v, pi.digits); },
        detail: function (h) {
          var lvl = pressureInfoLevel(h.pressure);
          return { main: '气压 ' + fmtPressure(h.pressure) + ' · ' + lvl.label, extra: '本站气压 · ' + pi.unit };
        },
      };
    }
    if (tab === 'cloud') {
      var cv = hours.map(function (h) { return h.cloudCover != null ? Number(h.cloudCover) : null; });
      if (!cv.some(function (v) { return v != null; })) return null;
      return {
        kind: 'bar', vals: cv, min: 0, max: 100, label: function (v) { return fmtInt(v) + '%'; },
        colorFn: function (v) { return v >= 80 ? '#9a9b96' : v >= 40 ? '#b0b4b1' : '#c9cfcb'; },
        detail: function (h) { return { main: '云量 ' + fmtInt(h.cloudCover) + '%', extra: h.cap || '' }; },
      };
    }
    if (tab === 'visibility') {
      var vv = hours.map(function (h) { return distConv(h.visibility); });
      if (!vv.some(function (v) { return v != null; })) return null;
      return {
        kind: 'line', vals: vv, clampMin: 0, label: function (v) { return fmtNum(v, 1); },
        detail: function (h) {
          var vi = visibilityInfo(h.visibility);
          return { main: '能见度 ' + fmtDist(h.visibility) + ' · ' + vi.label, extra: '水平能见距离' };
        },
      };
    }
    if (tab === 'aqi') {
      var as = hourlyAqiSeries(w);
      if (!as.values.some(function (v) { return v != null; })) return null;
      var amax = Math.max.apply(null, as.values.filter(function (v) { return v != null; }).concat([100]));
      return {
        kind: 'bar', vals: as.values, min: 0, max: Math.max(amax * 1.2, 100),
        label: function (v) { return fmtInt(v); },
        colorFn: function (v) { return aqiInfo(v).color; },
        detail: function (h) {
          var a = as.values[hours.indexOf(h)];
          var ai = aqiInfo(a);
          return { main: 'AQI ' + fmtInt(a) + ' · ' + ai.label, extra: '来源：' + as.source };
        },
      };
    }
    return null;
  }

  function hourlyTrendSVG(cfg, hours, selected, colW) {
    var n = hours.length, W = n * colW, H = 150;
    var vals = cfg.vals || [];
    var valid = vals.filter(function (v) { return v != null && isFinite(v); });
    if (!valid.length) return '';
    var min, max;
    if (cfg.kind === 'bar') {
      min = cfg.min != null ? cfg.min : 0;
      max = Math.max(cfg.max != null ? cfg.max : 1, Math.max.apply(null, valid));
      if (max <= min) max = min + 1;
    } else {
      min = cfg.min != null ? cfg.min : Math.min.apply(null, valid);
      max = cfg.max != null ? cfg.max : Math.max.apply(null, valid);
      var span = max - min;
      var pad = span === 0 ? Math.max(Math.abs(max) * 0.02, 1) : span * 0.2;
      min -= pad; max += pad;
      if (cfg.clampMin != null) min = Math.max(cfg.clampMin, min);
      if (cfg.clampMax != null) max = Math.min(cfg.clampMax, max);
      if (max <= min) max = min + 1;
    }
    var top = 20, bottom = 100, axisY = 128;
    function yy(v) { return bottom - ((v - min) / (max - min)) * (bottom - top); }
    var s = '';
    s += '<rect class="t-band" x="' + (selected * colW).toFixed(1) + '" y="0" width="' + colW + '" height="' + H + '"/>';
    s += '<line class="t-grid" x1="0" y1="' + top + '" x2="' + W + '" y2="' + top + '"/>';
    s += '<line class="t-grid" x1="0" y1="' + bottom + '" x2="' + W + '" y2="' + bottom + '"/>';
    if (cfg.kind === 'bar') {
      var barW = Math.min(26, colW * 0.38);
      for (var i = 0; i < n; i++) {
        var v = vals[i];
        var cx = i * colW + colW / 2;
        if (v != null && isFinite(v) && v > min) {
          var hgt = Math.max(2, ((v - min) / (max - min)) * (bottom - top));
          var color = cfg.colorFn ? cfg.colorFn(v, i) : 'var(--accent)';
          s += '<rect class="t-bar" x="' + (cx - barW / 2).toFixed(1) + '" y="' + (bottom - hgt).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="4" fill="' + color + '"/>';
          s += '<text class="t-val" x="' + cx.toFixed(1) + '" y="' + Math.max(11, bottom - hgt - 6).toFixed(1) + '" text-anchor="middle">' + esc(cfg.label(v, i)) + '</text>';
        } else {
          s += '<text class="t-val dim" x="' + cx.toFixed(1) + '" y="' + (bottom - 6).toFixed(1) + '" text-anchor="middle">' + esc(cfg.label(0, i)) + '</text>';
        }
      }
    } else {
      var pts = [];
      for (var k = 0; k < n; k++) {
        var v2 = vals[k];
        if (v2 == null || !isFinite(v2)) continue;
        pts.push({ x: k * colW + colW / 2, y: yy(v2), v: v2, i: k });
      }
      if (pts.length) {
        var lineD = pts.map(function (p, idx) { return (idx ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        var areaD = lineD + ' L' + pts[pts.length - 1].x.toFixed(1) + ' ' + bottom + ' L' + pts[0].x.toFixed(1) + ' ' + bottom + ' Z';
        if (cfg.line2) {
          var p2 = [];
          for (var q = 0; q < n; q++) {
            var v3 = cfg.line2[q];
            if (v3 == null || !isFinite(v3)) continue;
            p2.push({ x: q * colW + colW / 2, y: yy(Math.max(min, Math.min(max, v3))) });
          }
          if (p2.length) {
            s += '<path class="t-line2" d="' + p2.map(function (p, idx) { return (idx ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ') + '"/>';
          }
        }
        s += '<path class="t-area" d="' + areaD + '"/>';
        s += '<path class="t-line" d="' + lineD + '"/>';
        pts.forEach(function (p) {
          s += '<circle class="t-dot' + (p.i === selected ? ' selected' : '') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (p.i === selected ? 3.6 : 2.2) + '"/>';
          var ly = Math.max(11, p.y - 8);
          s += '<text class="t-val' + (p.i === selected ? ' sel' : '') + '" x="' + p.x.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle">' + esc(cfg.label(p.v, p.i)) + '</text>';
        });
      }
    }
    for (var r = 0; r < n; r++) {
      var lbl = hourLabel(hours[r].time, r === 0);
      s += '<text class="t-axis" x="' + (r * colW + colW / 2).toFixed(1) + '" y="' + axisY + '" text-anchor="middle">' + esc(lbl) + '</text>';
      s += '<rect class="t-hit" data-hidx="' + r + '" x="' + (r * colW).toFixed(1) + '" y="0" width="' + colW + '" height="' + H + '" fill="transparent"/>';
    }
    return '<svg class="hourly-trend-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + s + '</svg>';
  }

  function hourlyTabNote(tab) {
    var wi = windInfo();
    if (tab === 'precip') return '降水量（' + precipUnitLabel() + '）· 柱高为雨雪合计，点击查看概率与雨雪分项';
    if (tab === 'wind') return '持续风速（' + wi.unit + '）· 虚线为阵风，颜色表示蒲福风级';
    if (tab === 'feels') return '实线为体感温度，虚线为实际气温（°' + tempUnitLetter() + '）';
    if (tab === 'uv') return '紫外线指数 0–11+ · 颜色对应强度等级';
    if (tab === 'humidity') return '相对湿度（%）· 点击查看露点与舒适度';
    if (tab === 'pressure') return '气压（' + pressureInfo().unit + '）· 点击查看气压等级';
    if (tab === 'cloud') return '云量（%）· 柱高越高天空越阴沉';
    if (tab === 'visibility') return '能见距离（' + distUnitLabel() + '）· 点击查看能见度等级';
    if (tab === 'aqi') {
      var src = 'MSN 天气';
      return '空气质量指数 · 来源：' + src + ' / Open-Meteo 补充';
    }
    return '';
  }

  function hourDetailForTab(w, tab, idx) {
    var hours = (w.hourly || []).slice(0, 24);
    if (tab === 'temp') return hourDetailHTML(hours, idx);
    var cfg = hourlyTrendData(w, tab);
    var h = hours[idx] || hours[0];
    if (!cfg || !h) return '';
    var d = cfg.detail(h, idx);
    return '<span class="hd-k">' + esc(hourLabel(h.time, idx === 0)) + '</span>' +
      '<span class="hd-main">' + esc(d.main) + '</span>' +
      (d.extra ? '<span class="hd-extra">' + esc(d.extra) + '</span>' : '');
  }

  function hourlyHTML(w) {
    var hours = (w.hourly || []).slice(0, 24);
    if (!hours.length) return '';
    var mobileW = IS_MOBILE || (window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
    var colW = mobileW ? 68 : 82;
    var sel = Math.min(Math.max(0, state.selectedHour || 0), hours.length - 1);
    var avail = [{ id: 'temp', cn: '综合', en: 'Overview' }];
    for (var ti = 1; ti < HOURLY_TABS.length; ti++) {
      if (hourlyTrendData(w, HOURLY_TABS[ti].id)) avail.push(HOURLY_TABS[ti]);
    }
    var tab = state.hourlyTab || 'temp';
    if (!avail.some(function (t) { return t.id === tab; })) { tab = 'temp'; state.hourlyTab = 'temp'; }
    var tabsHTML = '<div class="trend-tabs" role="tablist" aria-label="逐时趋势指标">' + avail.map(function (t) {
      var on = t.id === tab;
      return '<button type="button" class="trend-tab' + (on ? ' active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-htab="' + t.id + '">' + t.cn + '</button>';
    }).join('') + '</div>';
    var W = hours.length * colW;
    var inner = '';
    var det = '';
    if (tab === 'temp') {
      var items = hours.map(function (h, i) {
        var label = hourLabel(h.time, i === 0);
        var pop = '';
        if (h.pop != null && h.pop >= 5) {
          pop = '<span class="pop">' + WX.ui('drop', 10, 1.6) + fmtInt(h.pop) + '%</span>';
        } else {
          pop = '<span class="pop"></span>';
        }
        return '<button type="button" class="hour' + (i === 0 ? ' now' : '') + (i === sel ? ' selected' : '') + '" data-hidx="' + i + '">' +
          '<span class="t">' + esc(label) + '</span>' +
          '<span class="ic">' + WX.icon(h.symbol, 28, 1.4) + '</span>' +
          '<span class="tp">' + fmtInt(tempConv(h.temp)) + '°</span>' +
          pop +
          '</button>';
      }).join('');
      inner = hourlyChartSVG(hours, colW, sel) + '<div class="hourly">' + items + '</div>';
      det = hourDetailHTML(hours, sel);
    } else {
      var cfg = hourlyTrendData(w, tab);
      inner = hourlyTrendSVG(cfg, hours, sel, colW);
      det = hourDetailForTab(w, tab, sel);
    }
    return '<section class="section reveal" id="hourly-section">' +
      secHead('', 'Hourly', '逐时趋势', '未来 ' + hours.length + ' 小时 · MSN 天气') +
      tabsHTML +
      (tab === 'temp' ? '' : '<div class="trend-note">' + esc(hourlyTabNote(tab)) + '</div>') +
      '<div class="hourly-scroll" id="hourly-scroll">' +
        '<div class="hourly-inner" style="width:' + W + 'px">' + inner + '</div>' +
      '</div>' +
      '<div class="hourly-detail" id="hourly-detail">' + det + '</div>' +
      '</section>';
  }

  function refreshHourlyKeepScroll() {
    var sc = $('#hourly-scroll');
    var sl = sc ? sc.scrollLeft : 0;
    render({ keepScroll: true });
    var sc2 = $('#hourly-scroll');
    if (sc2) sc2.scrollLeft = sl;
  }

  function selectHour(i) {
    var w = state.weather;
    if (!w || !w.hourly || !w.hourly.length) return;
    i = Math.max(0, Math.min(Math.min(w.hourly.length, 24) - 1, i));
    state.selectedHour = i;
    refreshHourlyKeepScroll();
  }

  /* ------------------------------------------------ 十日预报 + 双线图 */

  function median(arr) {
    var a = (arr || []).filter(function (v) { return v != null && isFinite(v); }).sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function dailyNormals(w) {
    var list = w.daily || [];
    var month = new Date().getMonth() + 1;
    var n = state.extra.normals;
    if (n && n.month === month && (n.normalHigh != null || n.normalLow != null)) {
      return { source: 'normal', month: month, high: n.normalHigh, low: n.normalLow, label: '常年 ' + month + ' 月' };
    }
    var hi = median(list.map(function (d) { return d.high; }));
    var lo = median(list.map(function (d) { return d.low; }));
    return { source: 'median', month: month, high: hi, low: lo, label: '10 日均值参考' };
  }

  function dayShortName(d, i) {
    if (i === 0) return '今天';
    if (i === 1) return '明天';
    var dp = dateParts(d.date);
    return dp ? WEEK_SHORT[dp.wd] : '—';
  }

  function dailyChartSVG(list, colW, normals) {
    var n = list.length;
    if (!n) return '';
    var vals = [];
    list.forEach(function (d) {
      if (d.high != null) vals.push(tempConv(d.high));
      if (d.low != null) vals.push(tempConv(d.low));
    });
    vals = vals.filter(function (v) { return v != null && isFinite(v); });
    if (!vals.length) return '';
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    var normalHi = normals && normals.high != null ? tempConv(normals.high) : null;
    var normalLo = normals && normals.low != null ? tempConv(normals.low) : null;
    var showHi = normalHi != null && normalHi >= min - 8 && normalHi <= max + 8;
    var showLo = normalLo != null && normalLo >= min - 8 && normalLo <= max + 8;
    if (showHi) { min = Math.min(min, normalHi); max = Math.max(max, normalHi); }
    if (showLo) { min = Math.min(min, normalLo); max = Math.max(max, normalLo); }
    var span = Math.max(max - min, 1);
    var W = n * colW, H = 150;
    var yTop = 28, yBottom = 98, popBase = 142, popMax = 16;
    function yy(v) { return yBottom - ((v - min) / span) * (yBottom - yTop); }
    var hiPts = [], loPts = [];
    list.forEach(function (d, i) {
      var x = i * colW + colW / 2;
      var hi = tempConv(d.high), lo = tempConv(d.low);
      if (hi == null || !isFinite(hi)) hi = lo != null ? lo : max;
      if (lo == null || !isFinite(lo)) lo = hi != null ? hi : min;
      hiPts.push({ x: x, y: yy(hi), v: hi });
      loPts.push({ x: x, y: yy(lo), v: lo });
    });
    function pathOf(pts) {
      return pts.map(function (p, idx) { return (idx ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
    }
    var hiD = pathOf(hiPts), loD = pathOf(loPts);
    var areaD = hiD + ' ' + loPts.slice().reverse().map(function (p) { return 'L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ') + ' Z';
    var s = '<line class="d-grid" x1="0" y1="' + yTop + '" x2="' + W + '" y2="' + yTop + '"/>' +
      '<line class="d-grid" x1="0" y1="' + yBottom + '" x2="' + W + '" y2="' + yBottom + '"/>';
    if (showHi) s += '<line class="d-normal" x1="0" y1="' + yy(normalHi).toFixed(1) + '" x2="' + W + '" y2="' + yy(normalHi).toFixed(1) + '"/>';
    if (showLo) s += '<line class="d-normal" x1="0" y1="' + yy(normalLo).toFixed(1) + '" x2="' + W + '" y2="' + yy(normalLo).toFixed(1) + '"/>';
    s += '<path class="d-area" d="' + areaD + '"/>' +
      '<path class="d-line hi" d="' + hiD + '"/><path class="d-line lo" d="' + loD + '"/>';
    for (var j = 0; j < n; j++) {
      var pop = Math.max(0, Math.min(100, Number(list[j].pop) || 0));
      if (pop >= 5) {
        var ph = Math.max(1.5, (pop / 100) * popMax);
        s += '<rect class="d-pop' + (pop >= 50 ? ' wet' : '') + '" x="' + (hiPts[j].x - 2).toFixed(1) + '" y="' + (popBase - ph).toFixed(1) + '" width="4" height="' + ph.toFixed(1) + '" rx="1"/>';
      }
      s += '<circle class="d-dot hi" cx="' + hiPts[j].x.toFixed(1) + '" cy="' + hiPts[j].y.toFixed(1) + '" r="2.4"/>';
      s += '<circle class="d-dot lo" cx="' + loPts[j].x.toFixed(1) + '" cy="' + loPts[j].y.toFixed(1) + '" r="2.4"/>';
      s += '<text class="d-txt hi" x="' + hiPts[j].x.toFixed(1) + '" y="' + Math.max(11, hiPts[j].y - 7).toFixed(1) + '" text-anchor="middle">' + fmtInt(hiPts[j].v) + '°</text>';
      s += '<text class="d-txt lo" x="' + loPts[j].x.toFixed(1) + '" y="' + Math.min(118, loPts[j].y + 13).toFixed(1) + '" text-anchor="middle">' + fmtInt(loPts[j].v) + '°</text>';
    }
    return '<svg class="daily-chart" viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + s + '</svg>';
  }

  var DAILY_TABS = [
    { id: 'temp', cn: '综合' }, { id: 'precip', cn: '降水' }, { id: 'wind', cn: '风' },
    { id: 'feels', cn: '体感' }, { id: 'uv', cn: '紫外线' }, { id: 'aqi', cn: '空气质量' }, { id: 'sunlight', cn: '日照' },
  ];
  function dailyExtraMap(w) {
    var map = {};
    var days = (state.extra.meteo && state.extra.meteo.days) || [];
    days.forEach(function (d) { if (d && d.date) map[d.date] = d; });
    return map;
  }
  function dailyTabsAvailable(w) {
    var list = w.daily || [];
    var ex = dailyExtraMap(w);
    var out = [{ id: 'temp', cn: '综合' }];
    if (list.some(function (d) { return d.rainMm != null || d.snowMm != null || d.pop != null; })) out.push({ id: 'precip', cn: '降水' });
    if (list.some(function (d) { return d.windMax != null || d.windSpeed != null; })) out.push({ id: 'wind', cn: '风' });
    if (list.some(function (d) { return d.highFeels != null || d.lowFeels != null; })) out.push({ id: 'feels', cn: '体感' });
    if (list.some(function (d) { return d.uv != null; })) out.push({ id: 'uv', cn: '紫外线' });
    if (list.some(function (d) { return d.aqi != null; })) out.push({ id: 'aqi', cn: '空气质量' });
    if (list.some(function (d) { var e = ex[d.date]; return e && e.sunshineMin != null; })) out.push({ id: 'sunlight', cn: '日照' });
    return out;
  }

  function dailyTrendNote(tab) {
    var w = state.weather || {};
    if (tab === 'precip') return '降水量（' + precipUnitLabel() + '）· 雨雪合计，下方为降水概率';
    if (tab === 'wind') return '每日最大风速（' + windInfo().unit + '）· 箭头为风向';
    if (tab === 'feels') return '每日最高 / 最低体感温度（°' + tempUnitLetter() + '）';
    if (tab === 'uv') return '每日最高紫外线指数 · 0–11+';
    if (tab === 'aqi') return '每日空气质量指数（MSN 天气）';
    if (tab === 'sunlight') return '实际日照时长（小时）· Open-Meteo 补充数据，MSN 不提供日照时长';
    return '';
  }

  function dailyTrendWidget(w, tab) {
    var list = w.daily || [];
    if (!list.length) return '';
    var ex = dailyExtraMap(w);
    var cols = [];
    if (tab === 'precip') {
      var pd = state.settings.precipUnit === 'in' ? 2 : 1;
      var vals = list.map(function (d) { return precipConv((Number(d.rainMm) || 0) + (Number(d.snowMm) || 0)) || 0; });
      var maxV = Math.max.apply(null, vals.concat([pd === 2 ? 0.02 : 0.5]));
      cols = list.map(function (d, i) {
        var v = vals[i];
        var pct = Math.max(0, Math.min(100, (v / maxV) * 100));
        var snowOnly = (Number(d.snowMm) || 0) > 0 && !(Number(d.rainMm) || 0);
        var color = snowOnly ? '#9fc0cd' : '#7fa3af';
        return '<div class="dt-col" title="' + esc((d.dayCap || '') + ' · 降水概率 ' + (d.pop != null ? d.pop + '%' : '—')) + '">' +
          '<div class="dt-top">' + fmtNum(v, pd) + '</div>' +
          '<div class="dt-track"><div class="dt-bar" style="height:' + pct.toFixed(1) + '%;background:' + color + '"></div></div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div>' +
          '<div class="dt-sub">' + (d.pop != null ? fmtInt(d.pop) + '%' : '—') + '</div></div>';
      }).join('');
    } else if (tab === 'wind') {
      var wi = windInfo();
      var wvals = list.map(function (d) { var x = d.windMax != null ? d.windMax : d.windSpeed; return x != null ? Number(x) : null; });
      var wmax = Math.max.apply(null, wvals.filter(function (v) { return v != null; }).concat([1]));
      cols = list.map(function (d, i) {
        var kmh = wvals[i];
        var disp = kmh != null ? kmh * wi.factor : null;
        var pct = kmh != null ? Math.max(2, (kmh / wmax) * 100) : 0;
        var b = beaufort(kmh);
        var color = b.level >= 7 ? '#a85a4a' : b.level >= 5 ? '#c08a4b' : b.level >= 3 ? '#7f9fa8' : '#9db5b0';
        var deg = d.windDeg != null ? Number(d.windDeg) : null;
        return '<div class="dt-col">' +
          '<div class="dt-top">' + (disp != null ? fmtNum(disp, wi.digits) : '—') + '</div>' +
          '<div class="dt-track"><div class="dt-bar" style="height:' + pct.toFixed(1) + '%;background:' + color + '"></div></div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div>' +
          '<div class="dt-sub">' + (deg != null ? '<span class="dt-arrow" style="transform:rotate(' + ((deg + 180) % 360) + 'deg)">↑</span>' : '') + esc(b.cn) + '</div></div>';
      }).join('');
    } else if (tab === 'uv') {
      cols = list.map(function (d, i) {
        var v = d.uv != null ? Number(d.uv) : null;
        var pct = v != null ? Math.max(2, Math.min(100, (v / 11) * 100)) : 0;
        var ui = uvInfo(v);
        return '<div class="dt-col">' +
          '<div class="dt-top">' + (v != null ? fmtInt(v) : '—') + '</div>' +
          '<div class="dt-track"><div class="dt-bar" style="height:' + pct.toFixed(1) + '%;background:' + ui.color + '"></div></div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div>' +
          '<div class="dt-sub">' + esc(ui.label) + '</div></div>';
      }).join('');
    } else if (tab === 'aqi') {
      cols = list.map(function (d, i) {
        var v = d.aqi != null ? Number(d.aqi) : null;
        var pct = v != null ? Math.max(2, Math.min(100, (v / 300) * 100)) : 0;
        var ai = aqiInfo(v);
        return '<div class="dt-col">' +
          '<div class="dt-top">' + (v != null ? fmtInt(v) : '—') + '</div>' +
          '<div class="dt-track"><div class="dt-bar" style="height:' + pct.toFixed(1) + '%;background:' + ai.color + '"></div></div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div>' +
          '<div class="dt-sub">' + esc(ai.label) + '</div></div>';
      }).join('');
    } else if (tab === 'sunlight') {
      var svals = list.map(function (d) { var e = ex[d.date]; return e && e.sunshineMin != null ? Number(e.sunshineMin) / 60 : null; });
      var smax = Math.max.apply(null, svals.filter(function (v) { return v != null; }).concat([10]));
      cols = list.map(function (d, i) {
        var v = svals[i];
        var e = ex[d.date] || {};
        var pct = v != null ? Math.max(1, Math.min(100, (v / smax) * 100)) : 0;
        var dayh = e.daylightMin != null ? (Number(e.daylightMin) / 60).toFixed(1) : null;
        return '<div class="dt-col">' +
          '<div class="dt-top">' + (v != null ? fmtNum(v, 1) + 'h' : '—') + '</div>' +
          '<div class="dt-track"><div class="dt-bar" style="height:' + pct.toFixed(1) + '%;background:#d6b36a"></div></div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div>' +
          '<div class="dt-sub">' + (dayh ? '昼 ' + dayh + 'h' : '') + '</div></div>';
      }).join('');
    } else if (tab === 'feels') {
      var hvals = list.map(function (d) { return tempConv(d.highFeels != null ? d.highFeels : d.high); });
      var lvals = list.map(function (d) { return tempConv(d.lowFeels != null ? d.lowFeels : d.low); });
      var all = hvals.concat(lvals).filter(function (v) { return v != null && isFinite(v); });
      var fmin = Math.min.apply(null, all), fmax = Math.max.apply(null, all);
      var fspan = Math.max(fmax - fmin, 1);
      cols = list.map(function (d, i) {
        var hi = hvals[i], lo = lvals[i];
        var bottom = lo != null && hi != null ? ((lo - fmin) / fspan) * 100 : 0;
        var hgt = lo != null && hi != null ? Math.max(4, ((hi - lo) / fspan) * 100) : 0;
        return '<div class="dt-col">' +
          '<div class="dt-top">' + fmtInt(hi) + '°</div>' +
          '<div class="dt-track"><div class="dt-range-fill" style="bottom:' + bottom.toFixed(1) + '%;height:' + hgt.toFixed(1) + '%"></div></div>' +
          '<div class="dt-sub dt-lo">' + fmtInt(lo) + '°</div>' +
          '<div class="dt-day">' + esc(dayShortName(d, i)) + '</div></div>';
      }).join('');
    }
    return '<div class="dt-grid" role="img" aria-label="' + esc(tab) + ' 逐日趋势">' + cols + '</div>';
  }

  function dayDetailHTML(d) {
    var html = '';
    // 白天 / 夜间分段（Breezy 风格）
    var dayPart = '<div class="dn-cell"><span class="dn-k">白天 · Day</span><div class="dn-ic">' + WX.icon(d.daySymbol || d.symbol, 30, 1.4, false) + '</div><b>' + esc(d.dayCap || '—') + '</b>' + (d.daySummary ? '<p>' + esc(d.daySummary) + '</p>' : '') + '</div>';
    var nightPart = '<div class="dn-cell"><span class="dn-k">夜间 · Night</span><div class="dn-ic">' + WX.icon(d.nightSymbol || d.symbol, 30, 1.4, true) + '</div><b>' + esc(d.nightCap || d.dayCap || '—') + '</b>' + (d.nightSummary ? '<p>' + esc(d.nightSummary) + '</p>' : '') + '</div>';
    html += '<div class="dn-split">' + dayPart + nightPart + '</div>';
    var cells = [];
    if (d.highFeels != null || d.lowFeels != null) {
      cells.push(['体感高 / 低', (d.highFeels != null ? tDeg(d.highFeels) : '—') + ' / ' + (d.lowFeels != null ? tDeg(d.lowFeels) : '—')]);
    }
    if (d.pop != null) cells.push(['降水概率', fmtInt(d.pop) + '%']);
    if (d.rainMm != null || d.snowMm != null) {
      var p = [];
      if (d.rainMm != null) p.push('雨 ' + fmtPrecip(d.rainMm));
      if (d.snowMm != null) p.push('雪 ' + fmtPrecip(d.snowMm));
      cells.push(['降水量', p.join(' · ')]);
    } else if (d.rain && d.rain !== '0 毫米') cells.push(['降雨量', d.rain]);
    if (d.windMax != null || d.windSpeed != null) {
      var wd = windDirFromDeg(d.windDeg);
      cells.push(['风', fmtWind(d.windMax != null ? d.windMax : d.windSpeed) + (wd ? ' · ' + wd : '')]);
    }
    if (d.humidity != null || d.humidityLow != null || d.humidityHigh != null) {
      var hh = [];
      if (d.humidity != null) hh.push(fmtInt(d.humidity) + '%');
      if (d.humidityLow != null && d.humidityHigh != null) hh.push('区间 ' + fmtInt(d.humidityLow) + '–' + fmtInt(d.humidityHigh) + '%');
      cells.push(['湿度', hh.join(' · ')]);
    }
    if (d.dewPoint != null) cells.push(['露点', tDeg(d.dewPoint)]);
    if (d.pressure != null) cells.push(['气压', fmtPressure(d.pressure)]);
    if (d.visibility != null) cells.push(['能见度', fmtDist(d.visibility)]);
    if (d.uv != null) cells.push(['紫外线', fmtInt(d.uv) + (d.uvDesc ? ' · ' + d.uvDesc : '')]);
    if (d.aqi != null) cells.push(['AQI', fmtInt(d.aqi) + ' · ' + aqiInfo(d.aqi).label]);
    if (d.sunrise) cells.push(['日出', clockHM(d.sunrise)]);
    if (d.sunset) cells.push(['日落', clockHM(d.sunset)]);
    if (d.moonPhase) cells.push(['月相', d.moonPhase]);
    if (cells.length) {
      html += '<div class="dd-grid">' + cells.map(function (c) {
        return '<div class="dd-cell"><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>';
      }).join('') + '</div>';
    }
    return html || '<div class="dd-summary">暂无更多详情</div>';
  }

  function dailyHTML(w) {
    var list = w.daily || [];
    if (!list.length) return '';
    var lo = Infinity, hi = -Infinity;
    list.forEach(function (d) {
      if (d.low != null && d.low < lo) lo = d.low;
      if (d.high != null && d.high > hi) hi = d.high;
    });
    var span = Math.max(hi - lo, 1);
    var mobileW = IS_MOBILE || (window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
    var colW = mobileW ? 34 : 54;
    var avail = dailyTabsAvailable(w);
    var tab = state.dailyTab || 'temp';
    if (!avail.some(function (t) { return t.id === tab; })) { tab = 'temp'; state.dailyTab = 'temp'; }
    var tabsHTML = '<div class="trend-tabs" role="tablist" aria-label="十日趋势指标">' + avail.map(function (t) {
      var on = t.id === tab;
      return '<button type="button" class="trend-tab' + (on ? ' active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-dtab="' + t.id + '">' + t.cn + '</button>';
    }).join('') + '</div>';
    var normals = dailyNormals(w);
    var chartArea = '';
    if (tab === 'temp') {
      var legend = '<div class="daily-legend">' +
        '<span class="dl-item"><i class="dl-line hi"></i>最高</span>' +
        '<span class="dl-item"><i class="dl-line lo"></i>最低</span>' +
        (normals.high != null || normals.low != null ? '<span class="dl-item"><i class="dl-line normal"></i>' + esc(normals.label) + ' ' + tDeg(normals.high) + ' / ' + tDeg(normals.low) + '</span>' : '') +
        '</div>';
      chartArea = legend + '<div class="daily-chart-wrap">' + dailyChartSVG(list, colW, normals) + '</div>';
    } else {
      chartArea = '<div class="trend-note">' + esc(dailyTrendNote(tab)) + '</div><div class="daily-chart-wrap dt-wrap">' + dailyTrendWidget(w, tab) + '</div>';
    }
    var rows = list.map(function (d, i) {
      var dp = dateParts(d.date);
      var name = dayShortName(d, i);
      var dateTxt = dp ? pad2(dp.mo) + '/' + pad2(dp.d) : '';
      var cond = d.dayCap || '—';
      var condLine = cond;
      if (d.nightCap && d.nightCap !== cond) condLine += ' 转 ' + d.nightCap;
      var meta = [];
      if (d.pop != null) meta.push('降水 ' + fmtInt(d.pop) + '%');
      if (d.windMax != null) meta.push('风 ' + fmtWind(d.windMax));
      var left = d.low != null && d.high != null ? ((d.low - lo) / span) * 100 : 0;
      var width = d.low != null && d.high != null ? Math.max(((d.high - d.low) / span) * 100, 2) : 0;
      var open = state.openDay === i;
      return '<div class="day-wrap' + (i === 0 ? ' today' : '') + (open ? ' open' : '') + '">' +
        '<div class="day" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '">' +
          '<div class="nm">' + name + '<small>' + dateTxt + '</small></div>' +
          '<div class="ic">' + WX.icon(d.daySymbol || d.symbol, 26, 1.4) + '</div>' +
          '<div class="cond"><div class="cap">' + esc(condLine) + '</div><div class="meta">' + esc(meta.join(' · ')) + '</div></div>' +
          '<div class="lo">' + fmtInt(tempConv(d.low)) + '°</div>' +
          '<div class="track"><div class="fill" style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></div></div>' +
          '<div class="hi">' + fmtInt(tempConv(d.high)) + '°</div>' +
        '</div>' +
        '<div class="day-detail">' + dayDetailHTML(d) + '</div>' +
      '</div>';
    }).join('');
    return '<section class="section reveal" id="daily-section">' +
      secHead('', 'Ten Days', '十日预报', '最高 ' + tDeg(hi) + ' / 最低 ' + tDeg(lo) + ' · 点击展开') +
      tabsHTML + chartArea +
      '<div class="days" id="days">' + rows + '</div>' +
      '</section>';
  }

  var POLLUTANTS = [
    { key: 'pm25', label: 'PM2.5', unit: 'μg/m³', guide: 15, digits: 1, full: '细颗粒物' },
    { key: 'pm10', label: 'PM10', unit: 'μg/m³', guide: 45, digits: 1, full: '可吸入颗粒物' },
    { key: 'o3', label: 'O₃', unit: 'μg/m³', guide: 100, digits: 0, full: '臭氧' },
    { key: 'no2', label: 'NO₂', unit: 'μg/m³', guide: 25, digits: 1, full: '二氧化氮' },
    { key: 'so2', label: 'SO₂', unit: 'μg/m³', guide: 40, digits: 1, full: '二氧化硫' },
    { key: 'co', label: 'CO', unit: 'μg/m³', guide: 4000, digits: 0, full: '一氧化碳' },
  ];
  function pollColor(ratio) {
    if (ratio <= 1) return '#6f9b7c';
    if (ratio <= 2) return '#c2a94c';
    if (ratio <= 3) return '#c98a4b';
    return '#b2432a';
  }
  function airPollutantsHTML(air) {
    if (!air || !air.now) return '';
    var items = POLLUTANTS.filter(function (p) { return air.now[p.key] != null; }).map(function (p) {
      var val = Number(air.now[p.key]);
      var guide = p.guide;
      var ratio = val / guide;
      var pct = Math.max(3, Math.min(100, (ratio / 4) * 100));
      return '<div class="poll-item" title="' + esc(p.full + ' · WHO 24h 参考值 ' + p.guide + ' ' + p.unit) + '">' +
        '<div class="poll-head"><span class="poll-name">' + esc(p.label) + '</span><span class="poll-val">' + fmtNum(val, p.digits) + '<small> ' + p.unit + '</small></span></div>' +
        '<div class="poll-track"><div class="poll-fill" style="width:' + pct.toFixed(1) + '%;background:' + pollColor(ratio) + '"></div></div>' +
        '<div class="poll-sub">WHO 24h 参考 ' + p.guide + ' · ' + (ratio <= 1 ? '低于参考' : fmtNum(ratio, 1) + '× 参考') + '</div>' +
        '</div>';
    }).join('');
    if (!items) return '';
    return '<div class="poll-block">' +
      '<div class="poll-title">污染物明细 <span>Open-Meteo · CAMS 欧洲模式</span></div>' +
      '<div class="poll-grid">' + items + '</div>' +
      '<div class="poll-note">污染物浓度与 MSN 主 AQI 的统计口径、更新时间不同，数值可能不一致，仅作补充参考。</div>' +
      '</div>';
  }
  function pollenHTML(air) {
    if (!air || !air.pollen || !air.pollen.length) return '';
    var items = air.pollen.map(function (p) {
      var v = Number(p.value) || 0;
      var lvl = v <= 10 ? ['低', '#6f9b7c'] : v <= 30 ? ['中等', '#c2a94c'] : v <= 60 ? ['高', '#c98a4b'] : ['很高', '#b2432a'];
      return '<div class="pollen-item"><span class="pollen-name">' + esc(p.label) + '</span><span class="pollen-val">' + fmtNum(v, 1) + ' <small>粒/m³</small></span><span class="pollen-lvl" style="color:' + lvl[1] + '">' + lvl[0] + '</span></div>';
    }).join('');
    return '<div class="pollen-block">' +
      '<div class="poll-title">花粉 <span>Open-Meteo · 目前仅覆盖欧洲地区</span></div>' +
      '<div class="pollen-grid">' + items + '</div>' +
      '</div>';
  }

  function aqiHTML(w) {
    var a = w.now.aqi;
    if (a == null) return '';
    var info = aqiInfo(a);
    var total = 300;
    var bands = AQI_BANDS.map(function (b) {
      return '<span style="width:' + ((b.w / total) * 100).toFixed(2) + '%;background:' + b.c + '"></span>';
    }).join('');
    var pos = Math.max(0, Math.min(100, (a / total) * 100));
    var sev = w.now.aqiSeverity || info.label;
    var air = state.extra.air;
    return '<section class="section reveal" id="air-section">' +
      secHead('', 'Air Quality', '空气质量', 'MSN AQI' + (air ? ' + Open-Meteo 明细' : '')) +
      '<div class="aqi-wrap' + (air ? ' has-detail' : '') + '">' +
        '<div class="aqi-head">' +
          '<div class="aqi-num">' + fmtInt(a) + '</div>' +
          '<div class="aqi-side"><div class="cap">' + esc(info.label) + '</div><div class="us">' + info.en + '</div></div>' +
        '</div>' +
        '<div class="aqi-scale">' +
          '<div class="aqi-marker" style="left:' + pos.toFixed(1) + '%"></div>' +
          '<div class="aqi-bands">' + bands + '</div>' +
          '<div class="aqi-ticks"><span>0</span><span>50</span><span>100</span><span>150</span><span>200</span><span>300+</span></div>' +
        '</div>' +
        '<div class="aqi-note">' +
          '<span>首要污染物</span><span>' + esc(w.now.primaryPollutant || sev) + '</span>' +
        '</div>' +
        airPollutantsHTML(air) +
        pollenHTML(air) +
        '<div class="aqi-actions"><button type="button" class="text-link" data-detail="aqi">空气质量详情与健康建议 ' + WX.ui('arrow', 13, 1.5) + '</button></div>' +
      '</div>' +
      '</section>';
  }

  function sunHTML(w) {
    var rise = parseHM(w.sun && w.sun.sunrise);
    var set = parseHM(w.sun && w.sun.sunset);
    if (rise == null || set == null) return '';
    var up = parseIso(w.updated);
    var nowMin = up ? up.h * 60 + up.mi : Math.round((Date.now() % 86400000) / 60000);
    var len = set - rise;
    var p = len > 0 ? (nowMin - rise) / len : 0;
    var R = 112, cx0 = 150, cy0 = 124, x1 = 38, x2 = 262;
    var svgInner = '<line class="horizon" x1="8" y1="' + cy0 + '" x2="292" y2="' + cy0 + '"/>' +
      '<path class="arc" d="M ' + x1 + ' ' + cy0 + ' A ' + R + ' ' + R + ' 0 0 1 ' + x2 + ' ' + cy0 + '"/>';
    if (p > 0 && p < 1) {
      var ang = Math.PI * (1 - p);
      var sx = cx0 + R * Math.cos(ang), sy = cy0 - R * Math.sin(ang);
      svgInner += '<path class="arc-done" d="M ' + x1 + ' ' + cy0 + ' A ' + R + ' ' + R + ' 0 ' + (p > 0.5 ? 1 : 0) + ' 1 ' + sx.toFixed(2) + ' ' + sy.toFixed(2) + '"/>';
      svgInner += '<circle class="sunk-halo" cx="' + sx.toFixed(2) + '" cy="' + sy.toFixed(2) + '" r="12"/>';
      svgInner += '<circle class="sunk" cx="' + sx.toFixed(2) + '" cy="' + sy.toFixed(2) + '" r="5"/>';
    } else {
      var ex = p <= 0 ? x1 : x2;
      svgInner += '<circle class="sunk" cx="' + ex + '" cy="' + cy0 + '" r="4.5" opacity="0.4"/>';
    }
    var dur = '';
    if (len > 0) dur = Math.floor(len / 60) + ' 小时 ' + (len % 60) + ' 分';
    var footRight = w.sun.moonPhase ? (p > 0 && p < 1 ? '白昼已过 ' + Math.round(p * 100) + '%' : (p <= 0 ? '距离日出' : '已入夜')) : '';
    var moon = state.extra.meteo && state.extra.meteo.moon;
    var illum = moon && moon.phaseAngle != null ? moonIllumination(moon.phaseAngle) : null;
    var moonStrip = '';
    if (moon) {
      moonStrip = '<div class="moon-strip">' +
        '<div class="moon-mark">' + WX.ui('moon', 24, 1.3) + '</div>' +
        '<div class="moon-cell"><span>月出<i>Moonrise</i></span><b>' + (moon.moonrise ? esc(clockHM(moon.moonrise)) : '—') + '</b></div>' +
        '<div class="moon-cell"><span>月落<i>Moonset</i></span><b>' + (moon.moonset ? esc(clockHM(moon.moonset)) : '—') + '</b></div>' +
        '<div class="moon-cell"><span>月相<i>Illumination</i></span><b>' + esc((illum && illum.cn) || w.sun.moonPhase || '—') + (illum ? ' · ' + illum.illumination + '%' : '') + '</b></div>' +
        '</div>';
    }
    return '<section class="section reveal" id="sun-section">' +
      secHead('', 'Sun & Moon', '日出日落 · 月相', '当地时间') +
      '<div class="sun-wrap">' +
        '<svg class="sun-svg" viewBox="0 0 300 140" role="img" aria-label="太阳轨迹">' + svgInner + '</svg>' +
        '<div class="sun-times">' +
          '<div class="st"><span class="k">Sunrise<i>日出</i></span><span class="v">' + esc(clockHM(w.sun.sunrise)) + '</span></div>' +
          '<div class="st right"><span class="k">Sunset<i>日落</i></span><span class="v">' + esc(clockHM(w.sun.sunset)) + '</span></div>' +
        '</div>' +
        '<div class="sun-foot"><span>白昼时长 <b>' + dur + '</b></span><span>' + (w.sun.moonPhase ? '月相 <b>' + esc(w.sun.moonPhase) + '</b>' : esc(footRight)) + '</span></div>' +
        moonStrip +
        '<div class="aqi-actions"><button type="button" class="text-link" data-detail="sunmoon">日月详情与月相说明 ' + WX.ui('arrow', 13, 1.5) + '</button></div>' +
      '</div>' +
      '</section>';
  }

  function insightCard(kind, en, cn, big, unit, sub, icon) {
    return '<button type="button" class="insight-card" data-detail="' + kind + '" data-kind="' + kind + '" aria-label="查看' + esc(cn) + '详情">' +
      '<span class="insight-ic">' + WX.ui(icon, 20, 1.5) + '</span>' +
      '<span class="insight-body">' +
        '<span class="insight-k">' + en + '<i>' + cn + '</i></span>' +
        '<span class="insight-v">' + big + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</span>' +
        '<span class="insight-sub">' + esc(sub) + '</span>' +
      '</span>' +
      '<span class="insight-arrow">' + WX.ui('arrow', 14, 1.5) + '</span>' +
      '</button>';
  }

  function insightsHTML(w) {
    var now = w.now, cards = [];
    if (now.windSpeed != null || now.windDir || now.windLevel) {
      var b = beaufort(now.windSpeed);
      var wBig = now.windLevel || (b.level + ' 级');
      var wSub = ((now.windDir || '') + ' · ' + (now.windSpeed != null ? fmtWind(now.windSpeed) : b.cn)).replace(/^ · /, '');
      cards.push(insightCard('wind', 'Wind', '风', esc(wBig), '', wSub, 'wind'));
    }
    if (now.uv != null) {
      var ui = uvInfo(now.uv);
      var burn = now.uv > 0 ? Math.max(5, Math.round(200 / now.uv)) : null;
      cards.push(insightCard('uv', 'UV Index', '紫外线', fmtInt(now.uv), ui.label,
        burn ? ('敏感肌约 ' + burn + ' 分钟晒伤') : '夜间无紫外线', 'sun'));
    }
    if (now.feels != null && now.temp != null) {
      var diff = Number(now.feels) - Number(now.temp);
      var fsub = Math.abs(diff) < 0.5 ? '与实际气温接近' : ('比实际' + (diff > 0 ? '高 ' : '低 ') + fmtInt(Math.abs(diff)) + '°');
      cards.push(insightCard('feels', 'Feels Like', '体感', fmtInt(tempConv(now.feels)) + '<small>°' + tempUnitLetter() + '</small>', '', fsub + ' · 实际 ' + tDeg(now.temp), 'thermo'));
    }
    if (now.humidity != null) {
      var hi = humidityInfo(now.humidity, now.dewPoint);
      cards.push(insightCard('humidity', 'Humidity', '湿度', fmtInt(now.humidity), '%',
        (now.dewPoint != null ? '露点 ' + tDeg(now.dewPoint) + ' · ' : '') + hi.label, 'drop'));
    }
    if (now.pressure != null) {
      var pt = pressureTrend(w);
      var pi = pressureInfo();
      var psub = pressureInfoLevel(now.pressure).label + '气压';
      if (pt) {
        var dDisp = pt.delta * pi.factor;
        psub += ' · 未来 ' + pt.hours + ' 小时 ' + pt.arrow + (Math.abs(dDisp) < Math.pow(10, -pi.digits) / 2 ? ' 稳定' : ' ' + fmtNum(Math.abs(dDisp), pi.digits) + ' ' + pi.unit);
      }
      cards.push(insightCard('pressure', 'Pressure', '气压', fmtPressure(now.pressure, false), pi.unit, psub, 'gauge'));
    }
    if (now.visibility != null) {
      var vi = visibilityInfo(now.visibility);
      cards.push(insightCard('visibility', 'Visibility', '能见度', fmtDist(now.visibility, false), distUnitLabel(), vi.label + ' · 水平能见距离', 'eye'));
    }
    if (!cards.length) return '';
    return '<section class="section reveal" id="insights-section">' +
      secHead('', 'Conditions', '实况洞察', '点击卡片查看详细说明') +
      '<div class="insight-grid">' + cards.join('') + '</div>' +
      '</section>';
  }

  function extendedHTML(w) {
    var days = (state.extra.meteo && state.extra.meteo.days) || [];
    if (days.length <= 10) return '';
    var lastMsn = w.daily && w.daily.length ? w.daily[w.daily.length - 1].date : '';
    var ext = days.filter(function (d) { return d && d.date && d.date > lastMsn; }).slice(0, 6);
    if (!ext.length) return '';
    var cards = ext.map(function (d) {
      var dp = dateParts(d.date);
      var name = dp ? WEEK_SHORT[dp.wd] : '—';
      var dateTxt = dp ? pad2(dp.mo) + '/' + pad2(dp.d) : '';
      return '<div class="ext-card">' +
        '<div class="ext-day">' + name + '<small>' + dateTxt + '</small></div>' +
        '<div class="ext-ic">' + WX.icon(d.symbol || 'd300', 30, 1.4) + '</div>' +
        '<div class="ext-temp">' + fmtInt(tempConv(d.high)) + '°<small>' + fmtInt(tempConv(d.low)) + '°</small></div>' +
        '<div class="ext-meta">' + (d.pop != null ? '降水 ' + fmtInt(d.pop) + '%' : '') + (d.precip != null ? (d.pop != null ? ' · ' : '') + fmtPrecip(d.precip) : '') + '</div>' +
        '</div>';
    }).join('');
    return '<section class="section reveal" id="extended-section">' +
      secHead('', 'Extended', '11–16 日延伸', 'Open-Meteo 补充 · 非 MSN 预报') +
      '<div class="ext-grid">' + cards + '</div>' +
      '<div class="ext-note">MSN 天气仅提供 10 日预报；以上 6 天来自 Open-Meteo，数值模式与 MSN 不同，仅供趋势参考。</div>' +
      '</section>';
  }

  function nowcastHTML(w, no) {
    var nc = w.nowcast;
    if (!nc || !nc.has_data || !nc.precipitation || !nc.precipitation.length) return '';
    var arr = nc.precipitation;
    var max = 0;
    arr.forEach(function (v) { if (v > max) max = v; });
    var body;
    if (max <= 0.001) {
      body = '<div class="nc-empty"><span class="dot"></span>' + esc(nc.summary || nc.shortSummary || '未来两小时无降水') + '<span class="flat"></span></div>';
    } else {
      var bars = arr.map(function (v) {
        if (v <= 0.001) return '<div class="nc-bar zero" style="height:1px"></div>';
        var hp = Math.max(6, (v / max) * 100);
        var cls = v >= 4 ? 'heavy' : 'wet';
        return '<div class="nc-bar ' + cls + '" style="height:' + hp.toFixed(1) + '%" title="' + v + ' mm/h"></div>';
      }).join('');
      body = '<div class="nc-bars">' + bars + '</div>';
    }
    var totalMin = Math.round((arr.length - 1) * (nc.minutesBetween || 4));
    var axis = '<div class="nc-axis"><span>现在</span><span>+' + Math.round(totalMin / 4) + ' 分钟</span><span>+' + Math.round(totalMin / 2) + ' 分钟</span><span>+' + Math.round((totalMin * 3) / 4) + ' 分钟</span><span>+' + totalMin + ' 分钟</span></div>';
    return '<section class="section reveal">' +
      secHead(no || '05', 'Precipitation', '分钟级降水', '雷达外推 · 每格 ' + fmtInt(nc.minutesBetween || 4) + ' 分钟') +
      '<div class="nc-top"><div class="nc-summary">' + esc(nc.summary || nc.shortSummary || '') + '</div>' +
      '<div class="nc-meta">' + (max > 0.001 ? '峰值 ' + fmtNum(max, 1) + ' mm/h' : '未来两小时') + '</div></div>' +
      '<div class="nc-chart">' + body + axis + '</div>' +
      '</section>';
  }

  function lifeHTML(w, no) {
    var life = w.life || [];
    if (!life.length) return '';
    var items = life.map(function (it, i) {
      return '<div class="life-item">' +
        '<div class="life-label"><span class="life-idx">' + pad2(i + 1) + '</span>' + esc(it.label) + '</div>' +
        '<div class="life-task">' + esc(it.taskbar || '—') + '</div>' +
        (it.summary ? '<div class="life-sum">' + esc(it.summary) + '</div>' : '') +
        '</div>';
    }).join('');
    return '<section class="section reveal">' +
      secHead(no || '06', 'Daily Index', '生活指数', '今日建议') +
      '<div class="life-grid">' + items + '</div>' +
      '</section>';
  }

  function colophonHTML(w) {
    return '<footer class="colophon">' +
      '<span><b>Lumen</b> — Weather Journal · 主数据 <b>MSN 天气</b> · 补充 Open-Meteo / MET Norway</span>' +
      '<span class="colophon-right"><button id="colophon-about" class="colophon-link" type="button">关于与更新</button> · 仅供个人参考</span>' +
      '</footer>';
  }

  function noticeHTML(w) {
    var html = '';
    if (state.error) {
      var cachedTime = state.cacheTs ? localClock(state.cacheTs) : hhmm(w.updated);
      html += '<div class="notice">' + WX.ui('alert', 14, 1.6) +
        '<span>网络异常，正在显示 ' + esc(cachedTime) + ' 获取的缓存数据</span><span class="grow"></span>' +
        '<button id="notice-retry">重试</button></div>';
    }
    return html;
  }

  function weatherHTML(w) {
    state.sectionSeq = 0;
    var blocks = readBlocks();
    var renderers = {
      hourly: function () { return hourlyHTML(w); },
      forecast: function () {
        var left = dailyHTML(w);
        var right = aqiHTML(w) + sunHTML(w);
        if (!left && !right) return '';
        return '<div class="two-col">' +
          '<div class="col-left">' + left + '</div>' +
          '<div class="col-right">' + right + '</div>' +
          '</div>';
      },
      insights: function () { return insightsHTML(w); },
      nowcast: function () { return nowcastHTML(w); },
      extended: function () { return extendedHTML(w); },
      life: function () { return lifeHTML(w); },
    };
    var body = blocks.filter(function (b) { return b.on !== false; }).map(function (b) {
      return renderers[b.id] ? renderers[b.id]() : '';
    }).join('');
    return noticeHTML(w) + cityBarHTML() +
      heroHTML(w) + factsHTML(w) + alertsHTML(w) + body + colophonHTML(w);
  }

  function bootErrorHTML(msg) {
    return '<div class="boot">' +
      '<div class="boot-mark">Lumen</div>' +
      '<div class="boot-sub">Weather Journal</div>' +
      '<div class="boot-line"></div>' +
      '<div class="boot-msg">暂时无法获取天气数据<br><span style="color:var(--muted);font-size:12.5px">' + esc(msg || '') + '</span></div>' +
      '<button class="boot-btn" id="boot-retry">重新获取</button>' +
      '</div>';
  }

  function loaderHTML() {
    return '<div class="boot">' +
      '<div class="boot-mark">Lumen</div>' +
      '<div class="boot-sub">Weather Journal</div>' +
      '<div class="boot-line"></div>' +
      '<div class="boot-msg">正在获取气象数据…</div>' +
      '</div>';
  }

  function render(opts) {
    opts = opts || {};
    if (!state.weather) {
      if (state.error) {
        el.sheet.innerHTML = bootErrorHTML(state.error);
        var r = $('#boot-retry');
        if (r) r.addEventListener('click', function () { loadWeather(state.place); });
      } else if (state.loading) {
        el.sheet.innerHTML = loaderHTML();
      }
      return;
    }
    var top = el.page.scrollTop;
    el.sheet.innerHTML = weatherHTML(state.weather);
    bindSheetHandlers();
    if (opts.keepScroll) el.page.scrollTop = top;
    else if (opts.toTop) el.page.scrollTop = 0;
  }

  function bindSheetHandlers() {
    var noticeRetry = $('#notice-retry');
    if (noticeRetry) noticeRetry.addEventListener('click', function () { loadWeather(state.place); });

    var bar = $('#city-bar');
    if (bar) {
      bar.addEventListener('click', function (e) {
        var add = e.target.closest('#city-add');
        if (add) { openLoc(); return; }
        var chip = e.target.closest('[data-fav-id]');
        if (chip) switchFavorite(chip.getAttribute('data-fav-id'));
      });
    }

    var favBtn = $('#btn-fav');
    if (favBtn) favBtn.addEventListener('click', toggleFavoriteCurrent);

    var hourWrap = $('#hourly-scroll');
    if (hourWrap) {
      hourWrap.addEventListener('click', function (e) {
        var hit = e.target.closest('[data-hidx]');
        if (!hit) return;
        selectHour(parseInt(hit.getAttribute('data-hidx'), 10) || 0);
      });
    }

    var days = $('#days');
    if (days) {
      var toggleDay = function (dayEl) {
        var wrap = dayEl.closest('.day-wrap');
        if (!wrap) return;
        var wasOpen = wrap.classList.contains('open');
        var idx = Array.prototype.indexOf.call(days.querySelectorAll('.day-wrap'), wrap);
        Array.prototype.forEach.call(days.querySelectorAll('.day-wrap'), function (w) {
          w.classList.remove('open');
          var d = w.querySelector('.day');
          if (d) d.setAttribute('aria-expanded', 'false');
        });
        if (!wasOpen) {
          wrap.classList.add('open');
          dayEl.setAttribute('aria-expanded', 'true');
          state.openDay = idx;
        } else {
          state.openDay = -1;
        }
      };
      days.addEventListener('click', function (e) {
        var dayEl = e.target.closest('.day');
        if (dayEl) toggleDay(dayEl);
      });
      days.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var dayEl = e.target.closest('.day');
        if (!dayEl) return;
        e.preventDefault();
        toggleDay(dayEl);
      });
    }

    var aboutLink = $('#colophon-about');
    if (aboutLink) aboutLink.addEventListener('click', openAbout);
  }

  /* ================================================================ 浮层通用逻辑 */

  function openOverlay(o) {
    if (!o) return;
    closeThemeMenu();
    var current = document.querySelector('.overlay.open');
    if (current === o) return;
    var reusedHistory = false;
    if (current) {
      closeOverlay(current, true);
      reusedHistory = true;
    }
    o.classList.add('open');
    o.setAttribute('aria-hidden', 'false');
    if (reusedHistory) {
      o.__lumenPushed = true;
    } else if (!o.__lumenPushed) {
      o.__lumenPushed = true;
      try { history.pushState({ lumenOverlay: 1 }, ''); } catch (e) { /* ignore */ }
    }
  }
  function closeOverlay(o, fromPop) {
    if (!o || !o.classList.contains('open')) return;
    o.classList.remove('open');
    o.setAttribute('aria-hidden', 'true');
    if (!fromPop && o.__lumenPushed) {
      o.__lumenPushed = false;
      try { history.back(); } catch (e) { /* ignore */ }
    } else {
      o.__lumenPushed = false;
    }
  }
  function closeTopOverlay(fromPop) {
    var list = document.querySelectorAll('.overlay.open');
    if (!list.length) return false;
    for (var i = list.length - 1; i >= 0; i--) closeOverlay(list[i], fromPop);
    return true;
  }

  /* ================================================================ 位置选择浮层 + 地图 */

  var map = null, marker = null, pending = null, pickSeq = 0;
  var hits = [], activeIdx = -1, searchSeq = 0, searchTimer = null;
  var locInput = $('#loc-input'), locResults = $('#loc-results'), mapGo = $('#map-go'), mapCoord = $('#map-coord');

  function pinIcon() {
    return L.divIcon({ className: 'lumen-pin', html: '<i></i>', iconSize: [14, 14], iconAnchor: [7, 7] });
  }

  function setMarker(lat, lon) {
    if (!map) return;
    if (!marker) marker = L.marker([lat, lon], { icon: pinIcon(), keyboard: false }).addTo(map);
    else marker.setLatLng([lat, lon]);
  }

  function initMap() {
    if (map || typeof L === 'undefined') return;
    map = L.map('map', { zoomControl: true, attributionControl: true, minZoom: 3, maxZoom: 18, worldCopyJump: true })
      .setView([state.place.lat, state.place.lon], 8);
    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
      subdomains: ['1', '2', '3', '4'], minZoom: 3, maxZoom: 18, attribution: '© 高德地图 · Leaflet',
    }).addTo(map);
    map.on('click', function (e) { pickPoint(e.latlng.lat, e.latlng.lng); });
    setTimeout(function () { if (map) map.invalidateSize(); }, 80);
  }

  function resetMapToPlace() {
    if (!map) return;
    map.setView([state.place.lat, state.place.lon], 8, { animate: false });
    setMarker(state.place.lat, state.place.lon);
  }

  function updateCaption(name, sub) {
    mapCoord.innerHTML = '<b>' + esc(name) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '');
  }

  async function pickPoint(lat, lng) {
    setMarker(lat, lng);
    pending = null;
    mapGo.disabled = true;
    var seq = ++pickSeq;
    var coord = lat.toFixed(3) + '°, ' + lng.toFixed(3) + '°';
    updateCaption('正在识别位置…', coord);
    var place = null;
    try {
      if (invoke) place = await invoke('locate_point', { lat: lat, lon: lng });
    } catch (e) { place = null; }
    if (seq !== pickSeq) return;
    if (!place) place = { name: lat.toFixed(2) + '°, ' + lng.toFixed(2) + '°', admin: '地图选点', lat: lat, lon: lng };
    place.lat = lat; place.lon = lng;
    pending = place;
    mapGo.disabled = false;
    updateCaption(place.name, (place.admin ? place.admin + ' · ' : '') + coord);
  }

  function renderHits(q) {
    if (!hits.length) {
      locResults.innerHTML = '<div class="loc-empty">没有找到 “' + esc(q) + '”。试试更短的名称，或直接在地图上点击位置。</div>';
      return;
    }
    locResults.innerHTML = hits.map(function (h, i) {
      return '<button class="loc-hit' + (i === activeIdx ? ' active' : '') + '" data-idx="' + i + '">' +
        '<span><span class="hn">' + esc(h.name) + '</span><span class="ha">' + esc(h.admin || h.country || '') + '</span></span>' +
        (h.source === 'world' ? '<span class="hs">Global</span>' : '') +
        '</button>';
    }).join('');
    var active = locResults.querySelector('.loc-hit.active');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  function renderFavoritesList() {
    if (!state.favorites.length) {
      locResults.innerHTML = '<div class="loc-empty">还没有收藏城市。搜索、选点或使用当前位置后会自动加入收藏（最多 ' + MAX_FAV + ' 个）。</div>';
      return;
    }
    var rows = state.favorites.map(function (p, i) {
      var cur = state.place && placeKey(p) === placeKey(state.place);
      return '<div class="fav-row' + (cur ? ' current' : '') + '" data-fav-idx="' + i + '">' +
        '<button class="fav-main" data-act="pick" data-idx="' + i + '">' +
          '<span class="hn">' + esc(p.name) + (cur ? '<em>当前</em>' : '') + '</span>' +
          '<span class="ha">' + esc(p.admin || p.country || '') + '</span>' +
        '</button>' +
        '<span class="fav-acts">' +
          '<button class="fav-act" data-act="up" data-idx="' + i + '" title="前移" aria-label="前移"' + (i === 0 ? ' disabled' : '') + '>' + WX.ui('up', 13, 1.7) + '</button>' +
          '<button class="fav-act" data-act="down" data-idx="' + i + '" title="后移" aria-label="后移"' + (i === state.favorites.length - 1 ? ' disabled' : '') + '>' + WX.ui('down', 13, 1.7) + '</button>' +
          '<button class="fav-act del" data-act="del" data-idx="' + i + '" title="移除收藏" aria-label="移除收藏">' + WX.ui('close', 12, 1.7) + '</button>' +
        '</span>' +
      '</div>';
    }).join('');
    locResults.innerHTML =
      '<div class="fav-list-head"><span class="micro">Saved · 我的收藏</span><span class="fav-count">' + state.favorites.length + ' / ' + MAX_FAV + '</span></div>' +
      rows +
      '<div class="loc-empty small">点击城市切换天气；使用 ↑ ↓ 调整顺序，× 移除收藏。搜索或选点会自动加入收藏。</div>';
  }

  function renderIdle() {
    renderFavoritesList();
  }

  async function doSearch(q) {
    var seq = ++searchSeq;
    if (!invoke) { locResults.innerHTML = '<div class="loc-empty">当前环境不支持搜索。</div>'; return; }
    locResults.innerHTML = '<div class="loc-empty">正在检索 “' + esc(q) + '” …</div>';
    var res = [];
    try { res = await invoke('search_places', { q: q }); } catch (e) { res = []; }
    if (seq !== searchSeq) return;
    hits = res || [];
    activeIdx = hits.length ? 0 : -1;
    renderHits(q);
  }

  async function chooseHit(h) {
    if (!h) return;
    var place = { name: h.name, admin: h.admin || '', country: h.country || '', lat: h.lat, lon: h.lon };
    if (map && pending === null && locInput.value.trim()) {
      pending = place;
      mapGo.disabled = false;
      map.setView([place.lat, place.lon], 9, { animate: true });
      setMarker(place.lat, place.lon);
      updateCaption(place.name, (place.admin ? place.admin + ' · ' : '') + place.lat.toFixed(3) + '°, ' + place.lon.toFixed(3) + '°');
    }
    await selectAndClose(place);
  }

  async function selectAndClose(place) {
    mapGo.disabled = true;
    var old = mapGo.textContent;
    mapGo.textContent = '正在获取…';
    var ok = await selectPlace(place, { addFav: true });
    mapGo.textContent = old;
    if (ok) {
      closeLoc();
    } else {
      mapGo.disabled = false;
      updateCaption('获取失败，请重试', state.error || '');
    }
  }

  function openLoc() {
    openOverlay(el.overlay);
    locInput.value = '';
    hits = []; activeIdx = -1;
    renderIdle();
    var msg = $('#current-loc-msg');
    if (msg) msg.textContent = '';
    pending = null;
    mapGo.disabled = true;
    mapGo.textContent = '查看此地天气';
    updateCaption(state.place.name, (state.place.admin ? state.place.admin + ' · ' : '') + '点击地图可重新选点');
    setTimeout(function () {
      initMap();
      if (map) { map.invalidateSize(); resetMapToPlace(); }
      locInput.focus();
    }, 80);
  }

  function closeLoc(fromPop) { closeOverlay(el.overlay, fromPop); }

  async function useCurrentLocation() {
    var btn = $('#btn-current-loc'), msg = $('#current-loc-msg');
    if (!invoke) { if (msg) msg.textContent = '当前环境不支持位置识别'; return; }
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('busy');
    if (msg) msg.textContent = '正在通过网络粗略定位…';
    try {
      var hit = await invoke('detect_location');
      if (!hit || typeof hit.lat !== 'number' || typeof hit.lon !== 'number') throw new Error('未能解析位置');
      var place = { name: hit.name || '当前位置', admin: hit.admin || '', country: hit.country || '', lat: hit.lat, lon: hit.lon };
      if (msg) msg.textContent = '已定位到 ' + (place.admin ? place.admin + ' · ' : '') + place.name;
      await selectAndClose(place);
    } catch (err) {
      if (msg) msg.textContent = (typeof err === 'string' ? err : (err && err.message) ? err.message : '无法获取当前位置') + '，请手动搜索或在地图上选点';
    } finally {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }

  function bindLocationUI() {
    el.btnLocation.addEventListener('click', openLoc);
    $('#loc-close').addEventListener('click', function () { closeLoc(); });
    el.overlay.addEventListener('mousedown', function (e) { if (e.target === el.overlay) closeLoc(); });
    var curBtn = $('#btn-current-loc');
    if (curBtn) curBtn.addEventListener('click', useCurrentLocation);

    locInput.addEventListener('input', function () {
      clearTimeout(searchTimer);
      var q = locInput.value.trim();
      if (!q) { hits = []; activeIdx = -1; searchSeq++; renderIdle(); return; }
      searchTimer = setTimeout(function () { doSearch(q); }, 180);
    });

    locInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var h = hits[activeIdx >= 0 ? activeIdx : 0];
        if (h) chooseHit(h);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (hits.length) { activeIdx = Math.min(hits.length - 1, activeIdx + 1); renderHits(locInput.value.trim()); }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (hits.length) { activeIdx = Math.max(0, activeIdx - 1); renderHits(locInput.value.trim()); }
      } else if (e.key === 'Escape') {
        closeLoc();
      }
    });

    locResults.addEventListener('click', function (e) {
      var act = e.target.closest('.fav-act');
      if (act) {
        var ai = parseInt(act.getAttribute('data-idx'), 10);
        var kind = act.getAttribute('data-act');
        if (kind === 'up') moveFavorite(ai, -1);
        else if (kind === 'down') moveFavorite(ai, 1);
        else if (kind === 'del') {
          var removed = state.favorites[ai];
          if (removed) removeFavorite(placeKey(removed));
        }
        renderFavoritesList();
        if (state.weather) render({ keepScroll: true });
        return;
      }
      var favMain = e.target.closest('.fav-main');
      if (favMain) {
        var fi = parseInt(favMain.getAttribute('data-idx'), 10);
        var fp = state.favorites[fi];
        if (fp) selectAndClose(fp);
        return;
      }
      var btn = e.target.closest('.loc-hit');
      if (!btn) return;
      var i = parseInt(btn.getAttribute('data-idx'), 10);
      if (hits[i]) chooseHit(hits[i]);
    });

    locResults.addEventListener('mousemove', function (e) {
      var btn = e.target.closest('.loc-hit');
      if (!btn) return;
      var i = parseInt(btn.getAttribute('data-idx'), 10);
      if (i !== activeIdx) {
        activeIdx = i;
        Array.prototype.forEach.call(locResults.querySelectorAll('.loc-hit'), function (b, bi) {
          b.classList.toggle('active', bi === activeIdx);
        });
      }
    });

    mapGo.addEventListener('click', function () { if (pending) selectAndClose(pending); });

    var chips = $('#loc-chips');
    chips.innerHTML = QUICK.map(function (n) { return '<button class="chip" data-name="' + esc(n) + '">' + esc(n) + '</button>'; }).join('');
    chips.addEventListener('click', async function (e) {
      var c = e.target.closest('.chip');
      if (!c || !invoke) return;
      var name = c.getAttribute('data-name');
      var res = [];
      try { res = await invoke('search_places', { q: name }); } catch (err) { res = []; }
      var hit = (res || []).filter(function (h) { return h.name === name; })[0] || (res || [])[0];
      if (hit) chooseHit(hit);
    });
  }

  /* ================================================================ 设置浮层 */

  function settingsHTML() {
    var s = state.settings;
    function seg(key, opts) {
      var cur = key === 'hour12' ? String(!!s[key]) : s[key];
      return '<div class="seg' + (opts.length > 3 ? ' seg-wrap' : '') + '" data-key="' + key + '">' + opts.map(function (o) {
        return '<button type="button" class="seg-btn' + (cur === o.v ? ' active' : '') + '" data-val="' + o.v + '" aria-pressed="' + (cur === o.v ? 'true' : 'false') + '">' + o.l + '</button>';
      }).join('') + '</div>';
    }
    function sw(key, label, sub) {
      var on = !!s[key];
      return '<div class="set-row">' +
        '<div class="set-info"><div class="set-label">' + label + '</div><div class="set-sub">' + sub + '</div></div>' +
        '<button type="button" class="switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" data-switch="' + key + '"><span></span></button>' +
        '</div>';
    }
    function timeRow(key, label, sub) {
      var on = !!s[key === 'dailyTime' ? 'notifyDaily' : 'notifyTomorrow'];
      return '<div class="set-row set-time-row' + (on ? '' : ' dim') + '">' +
        '<div class="set-info"><div class="set-label">' + label + '</div><div class="set-sub">' + sub + '</div></div>' +
        '<input type="time" class="set-time" data-time="' + key + '" value="' + esc(s[key]) + '" aria-label="' + esc(label) + '">' +
        '</div>';
    }
    var blocks = readBlocks();
    var blocksHTML = blocks.map(function (b, i) {
      var def = BLOCK_DEFS.filter(function (d) { return d.id === b.id; })[0] || { cn: b.id, en: '' };
      return '<div class="block-row' + (b.on ? '' : ' off') + '">' +
        '<button type="button" class="block-toggle" data-block-toggle="' + b.id + '" aria-pressed="' + (b.on ? 'true' : 'false') + '">' +
          '<span class="block-check">' + (b.on ? WX.ui('check', 12, 2) : '') + '</span>' +
          '<span class="block-name"><b>' + esc(def.cn) + '</b><small>' + esc(def.en) + '</small></span>' +
        '</button>' +
        '<span class="block-moves">' +
          '<button type="button" class="block-move" data-block-up="' + i + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="上移">↑</button>' +
          '<button type="button" class="block-move" data-block-down="' + i + '"' + (i === blocks.length - 1 ? ' disabled' : '') + ' aria-label="下移">↓</button>' +
        '</span>' +
        '</div>';
    }).join('');
    return '<div class="set-group">' +
        '<div class="set-title">Units & Format <span>单位与格式</span></div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">温度</div><div class="set-sub">Temperature</div></div>' + seg('tempUnit', [{ v: 'c', l: '°C' }, { v: 'f', l: '°F' }]) + '</div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">风速</div><div class="set-sub">Wind speed</div></div>' + seg('windUnit', [{ v: 'kmh', l: 'km/h' }, { v: 'ms', l: 'm/s' }, { v: 'mph', l: 'mph' }]) + '</div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">降水</div><div class="set-sub">Precipitation</div></div>' + seg('precipUnit', [{ v: 'mm', l: 'mm' }, { v: 'in', l: 'in' }]) + '</div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">气压</div><div class="set-sub">Pressure</div></div>' + seg('pressureUnit', [{ v: 'hpa', l: 'hPa' }, { v: 'inhg', l: 'inHg' }, { v: 'mmhg', l: 'mmHg' }]) + '</div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">能见度</div><div class="set-sub">Visibility</div></div>' + seg('distanceUnit', [{ v: 'km', l: 'km' }, { v: 'mi', l: 'mi' }]) + '</div>' +
        '<div class="set-row"><div class="set-info"><div class="set-label">时间制</div><div class="set-sub">Clock</div></div>' + seg('hour12', [{ v: 'false', l: '24 小时' }, { v: 'true', l: '12 小时' }]) + '</div>' +
      '</div>' +
      '<div class="set-group">' +
        '<div class="set-title">Reminders <span>预警与降水提醒</span></div>' +
        sw('notifyAlerts', '气象预警', '出现寒潮、暴雨、大风等新预警时提醒') +
        sw('notifyRain', '降雨提醒', '未来 30 分钟将有降水且当前未下雨时提醒') +
        sw('notifyDaily', '每日天气简报', '每天定时发送当日天气摘要与提醒') +
        timeRow('dailyTime', '简报时间', 'Daily briefing time') +
        sw('notifyTomorrow', '明日预报提醒', '晚间提醒明日天气、降水与温度变化') +
        timeRow('tomorrowTime', '提醒时间', 'Tomorrow outlook time') +
        '<div class="set-note">Android 由系统后台任务约每 15 分钟检查一次（受省电策略影响可能延迟），首次开启需授予通知权限；Windows 在应用运行期间检查并发送系统通知。提醒仅在本机生成，不上传任何数据。</div>' +
      '</div>' +
      '<div class="set-group">' +
        '<div class="set-title">Home Modules <span>首页模块 · 开关与排序</span></div>' +
        '<div class="block-list">' + blocksHTML + '</div>' +
        '<div class="set-note">决定首页下方模块的显示与先后顺序；主视觉、实况数据、预警与页脚始终显示。</div>' +
      '</div>' +
      '<div class="set-group set-about-row">' +
        '<button type="button" class="set-about-btn" id="btn-open-about"><span><b>关于与更新</b><small>版本 ' + esc(APP_VERSION) + ' · 数据来源与更新说明</small></span>' + WX.ui('arrow', 15, 1.6) + '</button>' +
      '</div>';
  }

  function bindSettingsUI() {
    var body = $('#settings-body');
    if (!body) return;
    $('#settings-close').addEventListener('click', function () { closeOverlay(el.settingsOverlay); });
    el.settingsOverlay.addEventListener('mousedown', function (e) { if (e.target === el.settingsOverlay) closeOverlay(el.settingsOverlay); });

    function refreshUi() {
      body.innerHTML = settingsHTML();
      if (state.weather) render({ keepScroll: true });
      syncAndroidConfig();
      syncAndroidWidget(state.weather);
    }

    body.addEventListener('click', function (e) {
      var segBtn = e.target.closest('.seg-btn');
      if (segBtn) {
        var key = segBtn.parentNode.getAttribute('data-key');
        var val = segBtn.getAttribute('data-val');
        if (key === 'hour12') val = (val === 'true');
        state.settings[key] = val;
        saveSettings();
        refreshUi();
        return;
      }
      var swBtn = e.target.closest('.switch');
      if (swBtn) {
        var k = swBtn.getAttribute('data-switch');
        state.settings[k] = !state.settings[k];
        saveSettings();
        body.innerHTML = settingsHTML();
        if (IS_MOBILE && state.settings[k] && (k === 'notifyAlerts' || k === 'notifyRain' || k === 'notifyDaily' || k === 'notifyTomorrow')) requestNotificationPermission();
        syncAndroidConfig();
        syncAndroidWidget(state.weather);
        return;
      }
      var blockToggle = e.target.closest('[data-block-toggle]');
      if (blockToggle) {
        var bid = blockToggle.getAttribute('data-block-toggle');
        var list = readBlocks();
        list.forEach(function (b) { if (b.id === bid) b.on = !b.on; });
        saveBlocks(list);
        body.innerHTML = settingsHTML();
        if (state.weather) render({ keepScroll: true });
        return;
      }
      var upBtn = e.target.closest('[data-block-up]');
      if (upBtn) {
        var iu = parseInt(upBtn.getAttribute('data-block-up'), 10);
        var lu = readBlocks();
        if (iu > 0 && iu < lu.length) {
          var tmp = lu[iu - 1]; lu[iu - 1] = lu[iu]; lu[iu] = tmp;
          saveBlocks(lu);
          body.innerHTML = settingsHTML();
          if (state.weather) render({ keepScroll: true });
        }
        return;
      }
      var downBtn = e.target.closest('[data-block-down]');
      if (downBtn) {
        var idn = parseInt(downBtn.getAttribute('data-block-down'), 10);
        var ld = readBlocks();
        if (idn >= 0 && idn < ld.length - 1) {
          var tmp2 = ld[idn + 1]; ld[idn + 1] = ld[idn]; ld[idn] = tmp2;
          saveBlocks(ld);
          body.innerHTML = settingsHTML();
          if (state.weather) render({ keepScroll: true });
        }
        return;
      }
      var aboutBtn = e.target.closest('#btn-open-about');
      if (aboutBtn) {
        openAbout();
      }
    });

    body.addEventListener('change', function (e) {
      var t = e.target.closest('[data-time]');
      if (!t) return;
      var key = t.getAttribute('data-time');
      var v = t.value || '';
      if (!/^\d{2}:\d{2}$/.test(v)) return;
      state.settings[key] = v;
      saveSettings();
      syncAndroidConfig();
    });

    el.btnSettings.addEventListener('click', function () {
      body.innerHTML = settingsHTML();
      openOverlay(el.settingsOverlay);
    });
  }

  /* ================================================================ 关于与更新浮层 */

  function aboutHTML() {
    return '<div class="about-hero">' +
        '<div class="about-mark">' + WX.ui('sun', 34, 1.3) + '</div>' +
        '<div class="about-name">Lumen <i>Weather Journal</i></div>' +
        '<div class="about-ver">版本 ' + esc(APP_VERSION) + ' · Build 2026.12</div>' +
      '</div>' +
      '<div class="about-block">' +
        '<div class="about-h">NEW · v2.0 本版更新</div>' +
        '<ul class="about-list">' +
          '<li><b>逐时 / 逐日多指标趋势：</b>综合、降水、风、体感、紫外线、湿度、气压、云量、能见度、空气质量；11 项逐时标签 + 7 项十日标签</li>' +
          '<li><b>发现更多 MSN 数据：</b>露点、气压、能见度、阵风、云量、雨雪量、昼夜分段文案、体感高低温、湿度区间</li>' +
          '<li><b>实况洞察卡片：</b>风、紫外线、体感、湿度、气压、能见度，点击查看刻度、说明与健康建议</li>' +
          '<li><b>空气质量明细：</b>Open-Meteo 补充 PM2.5、PM10、O₃、NO₂、SO₂、CO 浓度与欧/美 AQI（MSN 仍为主指数），有数据时显示花粉</li>' +
          '<li><b>日月信息：</b>日出日落 + MET Norway 月出、月落与月相照亮比例</li>' +
          '<li><b>11–16 日延伸：</b>MSN 仅 10 天，之后 6 天由 Open-Meteo 补充，并标注来源</li>' +
          '<li><b>常年值参考：</b>逐日温度图叠加 1991–2020 气候常年值（无数据时回退 10 日温度中位数）</li>' +
          '<li><b>更多单位：</b>降水 mm/in、气压 hPa/inHg/mmHg、能见度 km/mi，温度与风速单位已支持</li>' +
          '<li><b>每日简报与明日预报提醒：</b>可自定义时间；Android 后台通知 / Windows 应用内系统通知</li>' +
          '<li><b>首页模块自定义：</b>设置内可开关模块并调整先后顺序</li>' +
          '<li><b>界面与美工：</b>参考 Breezy Weather 的圆角分组卡片、胶囊标签页、图标引导信息块与柔和色块，保留 Lumen 的刊物排版气质</li>' +
        '</ul>' +
      '</div>' +
      '<div class="about-block">' +
        '<div class="about-h">DATA · 数据来源与口径</div>' +
        '<p class="about-p"><b>主数据源：MSN 天气（msn.cn）</b>——当前实况、25 小时逐时、10 日预报、预警与短时降水。主 AQI、风速、温度、体感、日出日落等均优先取自 MSN。</p>' +
        '<ul class="about-list about-data-list">' +
          '<li><b>Open-Meteo Air Quality：</b>污染物浓度明细、欧洲/美国 AQI；MSN 主 AQI 与补充明细口径不同，界面已分别标注。</li>' +
          '<li><b>Open-Meteo Forecast：</b>第 11–16 日延伸预报、日照时长、昼长；仅作趋势参考。</li>' +
          '<li><b>Open-Meteo Climate（MRI_AGCM3_2_S）：</b>1991–2020 年当月常年最高/最低温均值，本地缓存 30 天。</li>' +
          '<li><b>MET Norway Sunrise 3.0：</b>月出、月落、月相角度。</li>' +
          '<li><b>Open-Meteo Geocoding / 内置城市库、高德地图底图：</b>城市检索与地图选点。</li>' +
        '</ul>' +
        '<p class="about-p">「使用当前位置」通过第三方 IP 地理接口获取城市级粗略坐标，不读取 GPS、不申请定位权限。所有收藏、设置与缓存仅保存在本机。</p>' +
      '</div>' +
      '<div class="about-block">' +
        '<div class="about-h">DESIGN · 设计参考</div>' +
        '<p class="about-p">v2.0 的功能结构、交互组织与部分视觉语言参考了开源天气应用 <b>Breezy Weather</b>（GitHub: breezy-weather/breezy-weather，LGPL-3.0）。本应用仅参考其公开的功能思路与界面风格，独立实现，不包含或复用其源代码与素材；Lumen 的配色、字体、刊物式排版与品牌标识均为自有设计。</p>' +
      '</div>' +
      '<div class="about-block update-block">' +
        '<div class="about-h">UPDATE · 检查更新</div>' +
        '<button type="button" class="ink-btn update-btn" id="btn-check-update">检查更新</button>' +
        '<div class="update-msg" id="update-msg" role="status"></div>' +
      '</div>';
  }

  function renderAbout() {
    var body = $('#about-body');
    if (!body) return;
    body.innerHTML = aboutHTML();
    var btn = $('#btn-check-update'), msg = $('#update-msg');
    if (btn) {
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        var old = btn.textContent;
        btn.textContent = '正在检查…';
        if (msg) msg.textContent = '';
        try {
          if (!invoke) throw new Error('当前环境不支持检查更新');
          var res = await invoke('check_update');
          if (msg) msg.textContent = (res && res.message) ? res.message : ('当前版本 ' + APP_VERSION + '。');
        } catch (err) {
          if (msg) msg.textContent = typeof err === 'string' ? err : (err && err.message) ? err.message : '检查更新失败，请稍后重试。';
        } finally {
          btn.disabled = false;
          btn.textContent = old;
        }
      });
    }
  }

  function openAbout() {
    renderAbout();
    openOverlay(el.aboutOverlay);
  }
  function bindAboutUI() {
    $('#about-close').addEventListener('click', function () { closeOverlay(el.aboutOverlay); });
    el.aboutOverlay.addEventListener('mousedown', function (e) { if (e.target === el.aboutOverlay) closeOverlay(el.aboutOverlay); });
    window.addEventListener('popstate', function () { closeTopOverlay(true); });
  }

  /* ================================================================ 天气详情浮层（Breezy 风格说明页） */

  function detailScaleHTML(segments, markerPct, ticks) {
    var pos = Math.max(0, Math.min(100, Number(markerPct) || 0));
    var bands = segments.map(function (s) {
      return '<span style="width:' + s.w + '%;background:' + s.c + '"></span>';
    }).join('');
    var tk = (ticks || []).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
    return '<div class="detail-scale">' +
      '<div class="detail-marker" style="left:' + pos.toFixed(1) + '%"></div>' +
      '<div class="detail-bands">' + bands + '</div>' +
      '<div class="detail-ticks">' + tk + '</div>' +
      '</div>';
  }

  function detailCellsHTML(cells) {
    if (!cells || !cells.length) return '';
    return '<div class="dd-grid detail-grid">' + cells.filter(function (c) { return c[1] != null && c[1] !== ''; }).map(function (c) {
      return '<div class="dd-cell"><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>';
    }).join('') + '</div>';
  }

  function detailSectionHTML(title, inner) {
    if (!inner) return '';
    return '<div class="detail-section"><div class="detail-h">' + esc(title) + '</div>' + inner + '</div>';
  }

  function aqiAdvice(a) {
    if (a == null) return '暂无空气质量数据，请稍后刷新。';
    if (a <= 50) return '空气清新，适合正常户外活动与开窗通风。';
    if (a <= 100) return '空气质量可接受；极少数敏感人群如有不适，可适当减少长时间剧烈户外运动。';
    if (a <= 150) return '易感人群（儿童、老人、呼吸道或心血管疾病患者）应减少长时间、高强度户外活动。';
    if (a <= 200) return '建议减少户外运动，敏感人群尽量留在室内并关闭门窗；外出佩戴防护口罩。';
    if (a <= 300) return '空气质量较差，儿童、老人与呼吸道疾病患者应留在室内，一般人群减少户外活动。';
    return '严重污染，尽量留在室内并开启空气净化设备，避免户外活动；必须外出时做好防护。';
  }

  function detailContent(kind, w) {
    var now = w.now || {};
    var d0 = (w.daily && w.daily[0]) || {};
    var extra = state.extra || {};
    if (kind === 'feels') {
      var diff = (now.feels != null && now.temp != null) ? Number(now.feels) - Number(now.temp) : 0;
      var body = '<div class="detail-hero"><div class="detail-big">' + fmtInt(tempConv(now.feels)) + '<small>°' + tempUnitLetter() + '</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + (Math.abs(diff) < 0.5 ? '体感接近实际气温' : ('体感比实际' + (diff > 0 ? '高 ' : '低 ') + fmtInt(Math.abs(diff)) + '°')) + '</div><div class="detail-en">Feels Like · UTCI</div></div></div>' +
        detailCellsHTML([
          ['实际气温', tDeg(now.temp)],
          ['露点', now.dewPoint != null ? tDeg(now.dewPoint) : null],
          ['相对湿度', now.humidity != null ? fmtInt(now.humidity) + '%' : null],
          ['风速', now.windSpeed != null ? fmtWind(now.windSpeed) : null],
        ]) +
        '<p class="detail-p">体感温度综合了实际气温、湿度、风速和太阳辐射对人体散热的影响。风大时散热更快，体感会偏低；高湿闷热时汗液不易蒸发，体感会偏高。</p>' +
        '<div class="detail-tip">' + (diff >= 3 ? '体感明显偏热：注意补水、防晒，减少正午户外活动。' : diff <= -3 ? '体感明显偏凉：注意防风保暖，外出加一件外套。' : '体感与气温接近：按常规穿着即可。') + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Condition · Feels Like', title: '体感温度', body: body };
    }
    if (kind === 'humidity') {
      var hi = humidityInfo(now.humidity, now.dewPoint);
      var rh = now.humidity != null ? Math.max(0, Math.min(100, Number(now.humidity))) : 0;
      var body2 = '<div class="detail-hero"><div class="detail-big">' + fmtInt(now.humidity) + '<small>%</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + esc(hi.label) + ' · ' + esc(hi.en) + '</div><div class="detail-en">Relative Humidity</div></div></div>' +
        detailScaleHTML([
          { w: 30, c: '#c9b07a' }, { w: 30, c: '#6f9b7c' }, { w: 20, c: '#c98a4b' }, { w: 20, c: '#8a6a8c' },
        ], rh, ['0 · 干燥', '30', '60', '80', '100 · 潮湿']) +
        detailCellsHTML([
          ['露点温度', now.dewPoint != null ? tDeg(now.dewPoint) : null],
          ['云量', now.cloudCover != null ? fmtInt(now.cloudCover) + '%' : null],
          ['体感温度', now.feels != null ? tDeg(now.feels) : null],
        ]) +
        '<p class="detail-p">相对湿度表示空气中水汽的饱和程度；露点温度更直接反映闷热感：露点低于 10° 干爽，10–16° 舒适，16–21° 微潮，21–24° 潮湿，高于 24° 会明显闷热。</p>' +
        '<div class="detail-tip">' + esc(hi.advice) + (now.dewPoint != null ? ' 当前露点 ' + tDeg(now.dewPoint) + '。' : '') + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Condition · Humidity', title: '湿度与露点', body: body2 };
    }
    if (kind === 'wind') {
      var b = beaufort(now.windSpeed);
      var gustB = beaufort(now.windGust);
      var wpos = Math.min(100, (b.level / 12) * 100);
      var segs = [];
      for (var i = 0; i <= 12; i++) {
        var col = i === 0 || i === 1 ? '#b9cbc2' : i <= 3 ? '#8fb3a8' : i <= 5 ? '#c2a94c' : i <= 7 ? '#c98a4b' : i <= 9 ? '#b2432a' : '#7c4a8a';
        segs.push({ w: 100 / 13, c: col });
      }
      var windTip = b.level >= 7 ? '强风天气：避免在广告牌、临时搭建物和大树下停留。' : b.level >= 5 ? '风力较大：骑行和户外活动注意防风，关好门窗。' : b.level >= 3 ? '微风和缓，适合户外活动，注意阵风变化。' : '风力微弱，体感平静。';
      var body3 = '<div class="detail-hero"><div class="detail-big detail-big-cn">' + esc((now.windDir || '') + ' ' + (now.windLevel || (b.level + ' 级'))) + '</div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + b.level + ' 级 · ' + esc(b.cn) + '</div><div class="detail-en">' + esc(b.en) + ' · Beaufort</div></div></div>' +
        detailScaleHTML(segs, wpos, ['0', '3', '6', '9', '12']) +
        detailCellsHTML([
          ['持续风速', now.windSpeed != null ? fmtWind(now.windSpeed) : null],
          ['阵风', now.windGust != null ? fmtWind(now.windGust) + (gustB.level ? ' · ' + gustB.level + ' 级' : '') : null],
          ['风向', (now.windDir || '—') + (now.windDeg != null ? ' · ' + fmtInt(now.windDeg) + '°' : '')],
          ['蒲福风级', b.level + ' 级 · ' + b.cn],
        ]) +
        '<p class="detail-p">蒲福风级用 0–12 级描述风力大小，从 0 级无风到 12 级飓风。阵风是短时间内的最大瞬时风速，通常高于持续风速，户外活动时更需要留意。</p>' +
        '<div class="detail-tip">' + windTip + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Condition · Wind', title: '风与蒲福风级', body: body3 };
    }
    if (kind === 'pressure') {
      var lvl = pressureInfoLevel(now.pressure);
      var pt = pressureTrend(w);
      var hpa = now.pressure != null ? Number(now.pressure) : null;
      var pct = hpa != null ? ((hpa - 960) / (1050 - 960)) * 100 : 0;
      var pbody = '<div class="detail-hero"><div class="detail-big">' + fmtPressure(now.pressure, false) + '<small>' + pressureInfo().unit + '</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + esc(lvl.label) + '气压</div><div class="detail-en">' + esc(lvl.en) + ' · Sea-level Pressure</div></div></div>' +
        detailScaleHTML([
          { w: 22, c: '#b2432a' }, { w: 23, c: '#c98a4b' }, { w: 11, c: '#c2a94c' }, { w: 17, c: '#6f9b7c' }, { w: 16, c: '#c2a94c' }, { w: 11, c: '#c98a4b' },
        ], pct, ['960', '980', '1000', '1010', '1025', '1040', '1050']) +
        detailCellsHTML([
          ['当前气压', fmtPressure(now.pressure)],
          ['未来变化', pt ? ('未来 ' + pt.hours + ' 小时 ' + pt.label + ' ' + pt.arrow + ' ' + fmtNum(Math.abs(pt.delta * pressureInfo().factor), pressureInfo().digits) + ' ' + pressureInfo().unit) : null],
          ['气压等级', lvl.label + ' · ' + lvl.en],
          ['折算说明', '页面显示为换算后的气压值'],
        ]) +
        '<p class="detail-p">高气压通常对应下沉气流、天气晴朗稳定；低气压对应上升气流，容易成云致雨。气压在短时间内明显下降，往往预示天气系统正在靠近。</p>' +
        '<div class="detail-tip">' + (pt && pt.delta < -1 ? '气压趋于下降，未来天气可能转差，出门可备伞。' : pt && pt.delta > 1 ? '气压趋于上升，天气有望转晴或保持稳定。' : '气压变化平缓，天气形势较为稳定。') + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气 · 趋势为当前值与未来逐时值比较</div>';
      return { kicker: 'Condition · Pressure', title: '气压', body: pbody };
    }
    if (kind === 'visibility') {
      var vi = visibilityInfo(now.visibility);
      var km = now.visibility != null ? Number(now.visibility) : 0;
      var vpos = Math.min(100, (km / 40) * 100);
      var vbody = '<div class="detail-hero"><div class="detail-big">' + fmtDist(now.visibility, false) + '<small>' + distUnitLabel() + '</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + esc(vi.label) + '</div><div class="detail-en">' + esc(vi.en) + ' · Visibility</div></div></div>' +
        detailScaleHTML([
          { w: 2.5, c: '#8a4a66' }, { w: 7.5, c: '#b2432a' }, { w: 15, c: '#c98a4b' }, { w: 25, c: '#c2a94c' }, { w: 50, c: '#6f9b7c' },
        ], vpos, ['0', fmtDist(1), fmtDist(4), fmtDist(10), fmtDist(20), '40+']) +
        detailCellsHTML([
          ['水平能见度', fmtDist(now.visibility)],
          ['等级', vi.label + ' · ' + vi.en],
          ['当前天气', now.cap || '—'],
          ['湿度', now.humidity != null ? fmtInt(now.humidity) + '%' : null],
        ]) +
        '<p class="detail-p">能见度指水平方向能够清楚辨认目标物的最大距离。雾、霾、强降水、沙尘和低云都会降低能见度；雾天行车请开启雾灯并降低车速。</p>' +
        '<div class="detail-tip">' + (km < 1 ? '能见度很差，尽量避免驾车出行。' : km < 4 ? '能见度较低，驾车请减速并保持车距。' : km < 10 ? '有轻雾或霾，骑行与驾车注意观察路况。' : '能见度良好，出行影响较小。') + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Condition · Visibility', title: '能见度', body: vbody };
    }
    if (kind === 'uv') {
      var ui = uvInfo(now.uv);
      var uvVal = now.uv != null ? Number(now.uv) : 0;
      var upos = Math.min(100, (uvVal / 12) * 100);
      var burn = uvVal > 0 ? Math.max(5, Math.round(200 / uvVal)) : null;
      var ubody = '<div class="detail-hero"><div class="detail-big">' + fmtInt(now.uv) + '<small>' + esc(ui.label) + '</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + esc(ui.en) + '</div><div class="detail-en">UV Index · ' + (burn ? '约 ' + burn + ' 分钟晒伤' : '夜间无紫外线') + '</div></div></div>' +
        detailScaleHTML([
          { w: (2 / 12) * 100, c: '#6f9b7c' }, { w: (3 / 12) * 100, c: '#c2a94c' }, { w: (2 / 12) * 100, c: '#c98a4b' }, { w: (3 / 12) * 100, c: '#b2432a' }, { w: (2 / 12) * 100, c: '#7c4a8a' },
        ], upos, ['0', '2', '5', '7', '10', '11+']) +
        detailCellsHTML([
          ['当前紫外线', fmtInt(now.uv) + ' · ' + ui.label],
          ['今日最高', d0.uv != null ? fmtInt(d0.uv) + (d0.uvDesc ? ' · ' + d0.uvDesc : '') : null],
          ['晒伤参考', burn ? '敏感肌肤约 ' + burn + ' 分钟' : '—'],
          ['云量', now.cloudCover != null ? fmtInt(now.cloudCover) + '%' : null],
        ]) +
        '<p class="detail-p">紫外线指数衡量到达地面的太阳紫外线强度，数值越高对皮肤和眼睛的伤害越快。即使多云天气，紫外线也可能较强；高海拔和雪面反射会进一步增强紫外线。</p>' +
        '<div class="detail-tip">' + ui.advice + (burn ? ' 以上晒伤时间为敏感肤质的粗略估算，仅供参考。' : '') + '</div>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Condition · UV Index', title: '紫外线指数', body: ubody };
    }
    if (kind === 'precip') {
      var rainToday = Number(d0.rainMm) || 0;
      var snowToday = Number(d0.snowMm) || 0;
      var nextHours = (w.hourly || []).slice(0, 24);
      var rain24 = 0, snow24 = 0, maxPop = 0;
      nextHours.forEach(function (h) {
        rain24 += Number(h.rain) || 0;
        snow24 += Number(h.snow) || 0;
        if (h.pop != null && h.pop > maxPop) maxPop = h.pop;
      });
      var mini = nextHours.slice(0, 8).map(function (h, i) {
        return '<div class="detail-mini-col"><b>' + esc(hourLabel(h.time, i === 0)) + '</b><span>' + fmtPrecip((Number(h.rain) || 0) + (Number(h.snow) || 0), 1) + '</span><i>' + (h.pop != null ? fmtInt(h.pop) + '%' : '—') + '</i></div>';
      }).join('');
      var pbody2 = '<div class="detail-hero"><div class="detail-big">' + fmtPrecip(rainToday + snowToday) + '</div>' +
        '<div class="detail-hero-side"><div class="detail-cap">今日累计降水</div><div class="detail-en">Today · Precipitation</div></div></div>' +
        detailCellsHTML([
          ['今日降雨量', fmtPrecip(rainToday)],
          ['今日降雪量', snowToday > 0 || d0.snowMm != null ? fmtPrecip(snowToday) : '—'],
          ['当前降水概率', now.precipChance != null ? fmtInt(now.precipChance) + '%' : null],
          ['未来 24h 降水概率最高', maxPop ? fmtInt(maxPop) + '%' : null],
          ['未来 24h 累计雨量', fmtPrecip(rain24)],
          ['未来 24h 累计雪量', snow24 > 0 ? fmtPrecip(snow24) : '0 ' + precipUnitLabel()],
        ]) +
        (w.nowcast && (w.nowcast.summary || w.nowcast.shortSummary)
          ? '<div class="detail-tip">' + WX.ui('drop', 14, 1.6) + ' 短时预报：' + esc(w.nowcast.summary || w.nowcast.shortSummary) + '</div>'
          : '') +
        (mini ? '<div class="detail-section"><div class="detail-h">未来 8 小时降水与概率</div><div class="detail-mini-row">' + mini + '</div></div>' : '') +
        '<p class="detail-p">降水量单位毫米（mm）表示降落在地面的水深；1 英寸约等于 25.4 毫米。降雪量以融化后的等效水量计。降雨概率和分钟级降水来自 MSN 天气。</p>' +
        '<div class="detail-source">数据来源：MSN 天气</div>';
      return { kicker: 'Precipitation', title: '降水详情', body: pbody2 };
    }
    if (kind === 'aqi') {
      var a = now.aqi;
      var info = aqiInfo(a);
      var air = extra.air;
      var pos = Math.max(0, Math.min(100, ((a || 0) / 300) * 100));
      var bands = AQI_BANDS.map(function (bb) {
        return { w: (bb.w / 300) * 100, c: bb.c };
      });
      var abody = '<div class="detail-hero"><div class="detail-big">' + fmtInt(a) + '<small>AQI</small></div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + esc(info.label) + ' · ' + esc(info.en) + '</div><div class="detail-en">MSN 主指数 · 中国 AQI 口径</div></div></div>' +
        detailScaleHTML(bands, pos, ['0', '50', '100', '150', '200', '300+']) +
        detailCellsHTML([
          ['首要污染物', now.primaryPollutant || '—'],
          ['等级', (now.aqiSeverity || info.label)],
          ['MSN AQI', fmtInt(a) + ' · ' + info.label],
        ]) +
        '<p class="detail-p">AQI 是空气质量指数，数值越大表示空气污染越重。中国标准下 0–50 为优、51–100 为良、101–150 为轻度污染、151–200 为中度污染、201–300 为重度污染、300 以上为严重污染。</p>';
      if (air) {
        abody += '<div class="detail-section"><div class="detail-h">Open-Meteo 补充指标</div>' +
          '<div class="detail-chips">' +
          (air.now.europeanAqi != null ? '<span class="detail-chip">欧洲 AQI <b>' + fmtInt(air.now.europeanAqi) + '</b></span>' : '') +
          (air.now.usAqi != null ? '<span class="detail-chip">美国 AQI <b>' + fmtInt(air.now.usAqi) + '</b></span>' : '') +
          '<span class="detail-chip">更新 <b>' + esc(String(air.now.time || '').replace('T', ' ').slice(11, 16) || '—') + '</b></span>' +
          '</div>' + airPollutantsHTML(air) + pollenHTML(air) + '</div>';
      }
      abody += '<div class="detail-tip">' + aqiAdvice(a) + '</div>' +
        '<div class="detail-source">主 AQI 来源：MSN 天气；污染物明细与欧/美 AQI 来源：Open-Meteo Air Quality（CAMS 欧洲模式）。不同机构的口径与站点不同，数值可能存在差异。</div>';
      return { kicker: 'Air Quality · Detail', title: '空气质量详情', body: abody };
    }
    if (kind === 'sunmoon') {
      var rise = w.sun && w.sun.sunrise;
      var set = w.sun && w.sun.sunset;
      var rmin = parseHM(rise), smin = parseHM(set);
      var dayLen = (rmin != null && smin != null && smin > rmin) ? (smin - rmin) : null;
      var moon = extra.meteo && extra.meteo.moon;
      var illum = moon && moon.phaseAngle != null ? moonIllumination(moon.phaseAngle) : null;
      var mbody = '<div class="detail-hero"><div class="detail-big detail-big-cn">' + esc(w.sun && w.sun.moonPhase || '月相') + '</div>' +
        '<div class="detail-hero-side"><div class="detail-cap">' + (illum ? '照亮 ' + illum.illumination + '% · ' + illum.cn : 'Sun & Moon') + '</div><div class="detail-en">Ephemeris & Moon</div></div></div>' +
        detailCellsHTML([
          ['日出', rise ? clockHM(rise) : null],
          ['日落', set ? clockHM(set) : null],
          ['白昼时长', dayLen != null ? Math.floor(dayLen / 60) + ' 小时 ' + (dayLen % 60) + ' 分' : null],
          ['月出', moon && moon.moonrise ? clockHM(moon.moonrise) : null],
          ['月落', moon && moon.moonset ? clockHM(moon.moonset) : null],
          ['月相照亮', illum ? illum.illumination + '% · ' + illum.cn : null],
        ]) +
        '<p class="detail-p">日出日落时间由当地经纬度与日期计算，清晨和黄昏前后天空仍然明亮。月相按照月球绕地公转的周期变化：新月几乎不可见，上弦月约照亮一半，满月整夜可见。月出月落时间每天大约推迟 50 分钟。</p>' +
        '<div class="detail-tip">' + (illum ? '当前为' + illum.cn + '（' + illum.en + '），月面约照亮 ' + illum.illumination + '%。' : '月出月落数据需联网补充，当前仅显示 MSN 月相。') + '</div>' +
        '<div class="detail-source">日出日落与月相：MSN 天气；月出月落与月相角度：MET Norway Sunrise 3.0</div>';
      return { kicker: 'Astronomy · Sun & Moon', title: '日出日落与月相', body: mbody };
    }
    return null;
  }

  function openDetail(kind) {
    if (!state.weather) return;
    var info = detailContent(kind, state.weather);
    if (!info) return;
    state.detailKind = kind;
    var k = $('#detail-kicker'), t = $('#detail-title'), b = $('#detail-body');
    if (k) k.textContent = info.kicker;
    if (t) t.textContent = info.title;
    if (b) b.innerHTML = info.body;
    openOverlay(el.detailOverlay);
  }

  function bindDetailUI() {
    if (!el.detailOverlay) return;
    var close = $('#detail-close');
    if (close) close.addEventListener('click', function () { closeOverlay(el.detailOverlay); });
    el.detailOverlay.addEventListener('mousedown', function (e) { if (e.target === el.detailOverlay) closeOverlay(el.detailOverlay); });
  }

  /* ================================================================ 主题 */

  function themeInfo(id) {
    for (var i = 0; i < THEME_MODES.length; i++) {
      if (THEME_MODES[i].id === id) return THEME_MODES[i];
    }
    return THEME_MODES[0];
  }

  function readThemeMode() {
    var mode = null;
    try { mode = localStorage.getItem(LS_THEME); } catch (e) { mode = null; }
    if (mode !== 'light' && mode !== 'dark' && mode !== 'system') {
      mode = document.documentElement.getAttribute('data-theme-mode') || 'system';
    }
    return (mode === 'light' || mode === 'dark') ? mode : 'system';
  }

  function resolveTheme(mode) {
    if (mode === 'light') return 'light';
    if (mode === 'dark') return 'dark';
    if (IS_MOBILE && typeof nativeSystemDark === 'boolean') {
      return nativeSystemDark ? 'dark' : 'light';
    }
    return (mqDark && mqDark.matches) ? 'dark' : 'light';
  }

  function refreshNativeSystemDark() {
    if (!IS_MOBILE || !invoke) return;
    try {
      var p = invoke('get_system_dark');
      if (p && p.then) {
        p.then(function (dark) {
          var v = !!dark;
          if (nativeSystemDark === v) return;
          nativeSystemDark = v;
          if (themeMode === 'system') applyTheme('system');
        }).catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
  }

  function updateThemeUI() {
    if (!el.btnTheme || !el.themeMenu) return;
    var info = themeInfo(themeMode);
    if (el.themeIc) el.themeIc.innerHTML = WX.ui(info.icon, 15, 1.6);
    if (el.themeLabel) el.themeLabel.textContent = info.cn;
    el.btnTheme.setAttribute('title', '当前主题：' + info.cn + '（点击切换）');
    el.btnTheme.setAttribute('aria-label', '当前主题：' + info.cn + '，点击切换主题');
    Array.prototype.forEach.call(el.themeMenu.querySelectorAll('.theme-opt'), function (b) {
      b.setAttribute('aria-checked', b.getAttribute('data-mode') === themeMode ? 'true' : 'false');
    });
  }

  function syncSystemBars(resolved) {
    if (IS_MOBILE && invoke) {
      try {
        var p = invoke('set_system_bars', { dark: resolved === 'dark' });
        if (p && p.catch) p.catch(function () {});
      } catch (e) { /* ignore */ }
    }
  }

  function applyTheme(mode, opts) {
    opts = opts || {};
    if (mode !== 'light' && mode !== 'dark' && mode !== 'system') mode = 'system';
    themeMode = mode;
    var resolved = resolveTheme(mode);
    var root = document.documentElement;
    root.setAttribute('data-theme-mode', mode);
    root.setAttribute('data-theme', resolved);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#181610' : '#f2ede3');
    if (opts.persist) {
      try { localStorage.setItem(LS_THEME, mode); } catch (e) { /* ignore */ }
    }
    if (!IS_MOBILE && T && T.app && typeof T.app.setTheme === 'function') {
      try {
        var tp = T.app.setTheme(mode === 'system' ? null : resolved);
        if (tp && tp.catch) tp.catch(function () {});
      } catch (e) { /* ignore */ }
    }
    syncSystemBars(resolved);
    updateThemeUI();
    if (mode === 'system') refreshNativeSystemDark();
  }

  function openThemeMenu() {
    if (!el.themeMenu) return;
    el.themeMenu.classList.add('open');
    el.themeMenu.setAttribute('aria-hidden', 'false');
    el.btnTheme.setAttribute('aria-expanded', 'true');
  }

  function closeThemeMenu() {
    if (!el.themeMenu || !el.themeMenu.classList.contains('open')) return;
    el.themeMenu.classList.remove('open');
    el.themeMenu.setAttribute('aria-hidden', 'true');
    el.btnTheme.setAttribute('aria-expanded', 'false');
  }

  function bindThemeUI() {
    if (!el.btnTheme || !el.themeMenu) return;
    el.themeMenu.innerHTML = '<div class="theme-menu-head">Theme · 主题</div>' + THEME_MODES.map(function (m) {
      return '<button class="theme-opt" role="menuitemradio" data-mode="' + m.id + '" aria-checked="false">' +
        '<span class="to-ic">' + WX.ui(m.icon, 16, 1.5) + '</span>' +
        '<span class="to-txt"><span class="to-cn">' + m.cn + '</span><span class="to-en">' + m.en + '</span></span>' +
        '<span class="to-check">' + WX.ui('check', 14, 1.8) + '</span></button>';
    }).join('');
    el.btnTheme.addEventListener('click', function (e) {
      e.stopPropagation();
      if (el.themeMenu.classList.contains('open')) closeThemeMenu();
      else openThemeMenu();
    });
    el.themeMenu.addEventListener('click', function (e) {
      var b = e.target.closest('.theme-opt');
      if (!b) return;
      applyTheme(b.getAttribute('data-mode'), { persist: true });
      closeThemeMenu();
    });
    document.addEventListener('pointerdown', function (e) {
      if (!el.themeMenu.classList.contains('open')) return;
      if (!e.target.closest('#theme-wrap')) closeThemeMenu();
    });
    if (mqDark) {
      var onSystemTheme = function () {
        if (themeMode === 'system') { refreshNativeSystemDark(); applyTheme('system'); }
      };
      if (mqDark.addEventListener) mqDark.addEventListener('change', onSystemTheme);
      else if (mqDark.addListener) mqDark.addListener(onSystemTheme);
    }
    if (IS_MOBILE && invoke) {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') refreshNativeSystemDark();
      });
      window.addEventListener('focus', refreshNativeSystemDark);
      setInterval(function () {
        if (themeMode === 'system' && document.visibilityState === 'visible') refreshNativeSystemDark();
      }, 1000);
    }
    themeMode = readThemeMode();
    applyTheme(themeMode);
  }

  /* ================================================================ 下拉刷新 */

  function bindPullRefresh() {
    if (!IS_MOBILE || !el.page || !el.ptr) return;
    var startX = 0, startY = 0, pulling = false, dist = 0, busy = false;
    function setPtr(d, ready, text) {
      var base = 0;
      el.ptr.style.transform = 'translateY(' + (d - 46) + 'px)';
      el.ptr.style.opacity = String(Math.min(1, d / 56));
      el.ptr.classList.toggle('ready', !!ready);
      if (text && el.ptrText) el.ptrText.textContent = text;
    }
    function resetPtr() {
      el.ptr.classList.remove('ready', 'refreshing');
      el.ptr.style.transform = 'translateY(-46px)';
      el.ptr.style.opacity = '0';
      if (el.ptrText) el.ptrText.textContent = '下拉刷新';
    }
    el.page.addEventListener('touchstart', function (e) {
      if (busy || e.touches.length !== 1 || el.page.scrollTop > 0 || state.loading) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      pulling = true; dist = 0;
      if (el.ptrIc) el.ptrIc.innerHTML = WX.ui('refresh', 15, 1.7);
    }, { passive: true });
    el.page.addEventListener('touchmove', function (e) {
      if (!pulling) return;
      var dx = e.touches[0].clientX - startX;
      var dy = e.touches[0].clientY - startY;
      if (el.page.scrollTop > 0 || dy <= 0 || Math.abs(dx) > dy) {
        if (dy < 0 || el.page.scrollTop > 0) { pulling = false; resetPtr(); }
        return;
      }
      if (e.cancelable) e.preventDefault();
      dist = Math.min(dy * 0.45, 86);
      var ready = dist >= 56;
      setPtr(dist, ready, ready ? '松开刷新' : '下拉刷新');
    }, { passive: false });
    function endPull() {
      if (!pulling) return;
      pulling = false;
      if (dist >= 56) {
        busy = true;
        el.ptr.classList.add('refreshing');
        el.ptr.style.transform = 'translateY(0)';
        el.ptr.style.opacity = '1';
        if (el.ptrText) el.ptrText.textContent = '正在刷新…';
        var pr = loadWeather(state.place);
        Promise.resolve(pr).then(function () {
          setTimeout(function () { busy = false; resetPtr(); }, 450);
        }, function () {
          setTimeout(function () { busy = false; resetPtr(); }, 450);
        });
      } else {
        resetPtr();
      }
      dist = 0;
    }
    el.page.addEventListener('touchend', endPull, { passive: true });
    el.page.addEventListener('touchcancel', endPull, { passive: true });
    resetPtr();
  }

  /* ================================================================ 启动 */

  function bindChrome() {
    el.btnRefresh.innerHTML = WX.ui('refresh', 15, 1.6);
    el.btnLocation.innerHTML = WX.ui('pin', 15, 1.6) + '<span>选择位置</span>';
    if (el.btnSettings) el.btnSettings.innerHTML = WX.ui('settings', 15, 1.6);
    $('#win-min').innerHTML = WX.ui('min', 14, 1.4);
    $('#win-max').innerHTML = WX.ui('max', 14, 1.4);
    $('#win-close').innerHTML = WX.ui('close', 14, 1.4);
    $('#loc-close').innerHTML = WX.ui('close', 16, 1.5);
    $('#settings-close').innerHTML = WX.ui('close', 16, 1.5);
    $('#about-close').innerHTML = WX.ui('close', 16, 1.5);
    var detailClose = $('#detail-close');
    if (detailClose) detailClose.innerHTML = WX.ui('close', 16, 1.5);
    $('#search-icon').innerHTML = WX.ui('search', 16, 1.6);
    $('#current-loc-ic').innerHTML = WX.ui('locate', 17, 1.6);
    if (el.ptrIc) el.ptrIc.innerHTML = WX.ui('refresh', 15, 1.7);

    var tb = $('#titlebar');
    if (tb && !tb.hasAttribute('data-tauri-drag-region')) tb.setAttribute('data-tauri-drag-region', '');

    try { appWindow = T && T.window ? T.window.getCurrentWindow() : null; } catch (e) { appWindow = null; }
    if (!IS_MOBILE) {
      $('#win-min').addEventListener('click', function () { if (appWindow) appWindow.minimize(); });
      $('#win-max').addEventListener('click', function () { if (appWindow) appWindow.toggleMaximize(); });
      $('#win-close').addEventListener('click', function () { if (appWindow) appWindow.close(); });
      tb.addEventListener('dblclick', function (e) {
        if (e.target.closest('button')) return;
        if (appWindow) appWindow.toggleMaximize();
      });
    }

    el.btnRefresh.addEventListener('click', function () { loadWeather(state.place); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (el.themeMenu && el.themeMenu.classList.contains('open')) closeThemeMenu();
        else closeTopOverlay(false);
      }
      if ((e.key === 'r' || e.key === 'R') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); loadWeather(state.place); }
      if ((e.key === 'l' || e.key === 'L') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openLoc(); }
    });

    // 趋势标签页与详情入口（一次委托，内容区重渲染后仍有效）
    if (el.sheet) {
      el.sheet.addEventListener('click', function (e) {
        var ht = e.target.closest('[data-htab]');
        if (ht) {
          state.hourlyTab = ht.getAttribute('data-htab') || 'temp';
          refreshHourlyKeepScroll();
          return;
        }
        var dt = e.target.closest('[data-dtab]');
        if (dt) {
          state.dailyTab = dt.getAttribute('data-dtab') || 'temp';
          render({ keepScroll: true });
          return;
        }
        var de = e.target.closest('[data-detail]');
        if (de) {
          openDetail(de.getAttribute('data-detail'));
        }
      });
    }
  }

  function bindMobileBack() {
    if (!IS_MOBILE || !T || !T.app || typeof T.app.onBackButtonPress !== 'function') return;
    try {
      var p = T.app.onBackButtonPress(function () {
        if (closeTopOverlay(false)) return;
        if (el.themeMenu && el.themeMenu.classList.contains('open')) { closeThemeMenu(); return; }
        try { T.app.exit(0); } catch (e) { /* ignore */ }
      });
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* ignore */ }
  }

  function askNotificationPermissionOnce() {
    if (!IS_MOBILE || !invoke) return;
    if (!(state.settings.notifyAlerts || state.settings.notifyRain)) return;
    try {
      if (localStorage.getItem(LS_NOTIF_ASK)) return;
      localStorage.setItem(LS_NOTIF_ASK, '1');
    } catch (e) { /* ignore */ }
    requestNotificationPermission();
  }

  function init() {
    state.settings = readSettings();
    state.favorites = readFavorites();

    bindChrome();
    bindThemeUI();
    bindLocationUI();
    bindSettingsUI();
    bindAboutUI();
    bindDetailUI();
    bindPullRefresh();
    bindMobileBack();

    var saved = readSavedPlace();
    if (!state.favorites.length) {
      var seed = saved || DEFAULT_PLACE;
      state.favorites.push(normalizePlace(seed));
      saveFavorites();
    }
    var initial = saved;
    if (!initial) {
      initial = state.favorites[0];
    }
    if (!state.favorites.some(function (x) { return samePlace(x, initial); }) && state.favorites.length < MAX_FAV) {
      state.favorites.push(normalizePlace(initial));
      saveFavorites();
    }
    state.place = normalizePlace(initial);
    state.activeKey = placeKey(state.place);

    var cache = getCached(state.place);
    if (cache && cache.w) {
      state.place = normalizePlace(cache.place || state.place);
      state.weather = cache.w;
      state.cacheTs = cache.ts;
      state.lastFetch = cache.ts;
      state.fromCache = true;
    }
    clearOldCache();
    render();

    if (!invoke) {
      state.error = '未检测到 Tauri 运行环境，请通过应用启动';
      render();
      return;
    }

    syncAndroidConfig();
    askNotificationPermissionOnce();
    loadWeather(state.place);

    setInterval(function () { if (!document.hidden) loadWeather(state.place); }, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Date.now() - state.lastFetch > 5 * 60 * 1000) loadWeather(state.place);
    });
    // 新鲜度文案定时刷新
    setInterval(function () {
      var f = document.getElementById('fresh-label');
      if (f && state.cacheTs) {
        f.textContent = (state.fromCache ? '缓存 · ' : '') + freshLabel(state.cacheTs);
      }
    }, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();