/* Lumen Weather — 细线天气图标与界面小图标（手绘 SVG，继承 currentColor） */
(function (global) {
  const CLOUD =
    '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="var(--icon-fill, #F2EDE3)"/>';
  const CLOUD_OPEN =
    '<path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/>';

  function wrap(inner, size, sw, cls) {
    return (
      '<svg class="wx-svg ' + (cls || '') + '" width="' + size + '" height="' + size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + sw +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>'
    );
  }

  function rays(cx, cy, r1, r2, n, offsetDeg) {
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = ((offsetDeg || 0) + (i * 360) / n) * Math.PI / 180;
      const x1 = cx + r1 * Math.cos(a), y1 = cy + r1 * Math.sin(a);
      const x2 = cx + r2 * Math.cos(a), y2 = cy + r2 * Math.sin(a);
      out += '<line x1="' + x1.toFixed(2) + '" y1="' + y1.toFixed(2) + '" x2="' + x2.toFixed(2) + '" y2="' + y2.toFixed(2) + '"/>';
    }
    return out;
  }

  function star(x, y, r) {
    const k = r * 0.68;
    const f = (n) => n.toFixed(2);
    return (
      '<path d="M' + f(x) + ' ' + f(y - r) + 'v' + f(2 * r) +
      'M' + f(x - r) + ' ' + f(y) + 'h' + f(2 * r) +
      'M' + f(x - k) + ' ' + f(y - k) + 'l' + f(2 * k) + ' ' + f(2 * k) +
      'M' + f(x + k) + ' ' + f(y - k) + 'l' + f(-2 * k) + ' ' + f(2 * k) + '"/>'
    );
  }

  function drops(list) {
    return list.map((d) => '<line x1="' + d[0] + '" y1="' + d[1] + '" x2="' + d[2] + '" y2="' + d[3] + '"/>').join('');
  }

  function build(kind) {
    const moon = '<path d="M20.4 14.3A8.3 8.3 0 1 1 10 3.9a6.5 6.5 0 0 0 10.4 10.4z"/>';
    switch (kind) {
      case 'clear-day':
        return '<circle cx="12" cy="12" r="4.4"/>' + rays(12, 12, 7.4, 10.4, 8, 0);
      case 'clear-night':
        return moon + '<path d="M18 4.4v2.4M16.8 5.6h2.4"/>';
      case 'partly-day':
        return (
          '<circle cx="8" cy="8" r="3"/>' + rays(8, 8, 4.8, 6.5, 8, -90) +
          '<g transform="translate(4 6.2) scale(0.78)">' + CLOUD + '</g>'
        );
      case 'partly-night':
        return (
          '<g transform="translate(-0.4 0.2) scale(0.78)">' + moon + '</g>' +
          '<g transform="translate(4.4 6.4) scale(0.78)">' + CLOUD + '</g>'
        );
      case 'cloudy':
        return '<g transform="translate(0 0) scale(1)">' + CLOUD + '</g>';
      case 'overcast':
        return (
          '<g transform="translate(-1.2 -3) scale(0.72)" opacity="0.45">' + CLOUD_OPEN + '</g>' +
          '<g transform="translate(1.4 3.4) scale(0.78)">' + CLOUD + '</g>'
        );
      case 'rain':
        return (
          '<g transform="translate(0 -2) scale(0.92)">' + CLOUD + '</g>' +
          drops([[8.6, 18.2, 7.6, 21.8], [12.2, 18.6, 11.2, 22.6], [15.8, 18.2, 14.8, 21.8]])
        );
      case 'shower-day':
        return (
          '<circle cx="7" cy="6.2" r="2.5"/>' + rays(7, 6.2, 4, 5.4, 8, -90) +
          '<g transform="translate(5 3) scale(0.68)">' + CLOUD + '</g>' +
          drops([[10, 18.6, 9.3, 21.6], [14.2, 18.6, 13.5, 21.6]])
        );
      case 'shower-night':
        return (
          '<g transform="translate(-0.6 -0.6) scale(0.62)">' + moon + '</g>' +
          '<g transform="translate(5.2 3.2) scale(0.68)">' + CLOUD + '</g>' +
          drops([[10, 18.6, 9.3, 21.6], [14.2, 18.6, 13.5, 21.6]])
        );
      case 'sleet':
        return (
          '<g transform="translate(0 -2.2) scale(0.92)">' + CLOUD + '</g>' +
          drops([[10.4, 18, 9.5, 21.6]]) + star(15.4, 20.2, 1.7)
        );
      case 'snow':
        return (
          '<g transform="translate(0 -2.6) scale(0.92)">' + CLOUD + '</g>' +
          star(8.4, 19.8, 1.5) + star(13.4, 21, 1.6) + star(17.8, 18.6, 1.3)
        );
      case 'thunder':
        return (
          '<g transform="translate(0 -2.8) scale(0.92)">' + CLOUD + '</g>' +
          '<polyline points="12.8 15.2 9.4 19.6 12.2 19.6 10.4 23.4"/>'
        );
      case 'fog':
        return (
          '<g transform="translate(0 -3.4) scale(0.88)">' + CLOUD + '</g>' +
          '<line x1="7" y1="17.6" x2="19" y2="17.6"/><line x1="4" y1="20.2" x2="17" y2="20.2"/><line x1="8" y1="22.6" x2="16" y2="22.6"/>'
        );
      default:
        return '<g transform="translate(0 0) scale(1)">' + CLOUD + '</g>';
    }
  }

  /** 由 MSN 的 symbol（如 d300 / n200 / d410）判断图标类型 */
  function kindFromSymbol(symbol, nightHint) {
    if (!symbol || symbol.length < 4) return nightHint ? 'clear-night' : 'cloudy';
    const night = symbol[0] === 'n';
    const n = parseInt(symbol.slice(1), 10);
    if (!isFinite(n)) return night ? 'cloudy' : 'cloudy';
    if (n <= 100) return night ? 'clear-night' : 'clear-day';
    if (n === 200 || n === 300) return night ? 'partly-night' : 'partly-day';
    if (n === 210 || n === 310) return night ? 'shower-night' : 'shower-day';
    if (n === 400) return 'overcast';
    if (n >= 410) {
      if (n >= 440) return 'thunder';
      const last = n % 10;
      if (last === 2) return 'snow';
      if (last === 1) return 'sleet';
      if (last === 3) return 'sleet';
      if (last === 4) return 'thunder';
      return 'rain';
    }
    return night ? 'partly-night' : 'partly-day';
  }

  function wxIcon(kindOrSymbol, size, thickness, nightHint) {
    size = size || 24;
    thickness = thickness || 1.5;
    const kind =
      ['clear-day', 'clear-night', 'partly-day', 'partly-night', 'cloudy', 'overcast', 'rain', 'shower-day', 'shower-night', 'sleet', 'snow', 'thunder', 'fog'].indexOf(kindOrSymbol) >= 0
        ? kindOrSymbol
        : kindFromSymbol(kindOrSymbol, nightHint);
    return wrap(build(kind), size, thickness);
  }

  const UI = {
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-10.6a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.4" r="2.2"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><line x1="15.6" y1="15.6" x2="20.4" y2="20.4"/>',
    close: '<line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/>',
    min: '<line x1="5" y1="12" x2="19" y2="12"/>',
    max: '<rect x="5.5" y="5.5" width="13" height="13" rx="0.5"/>',
    drop: '<path d="M12 3.6c3.1 4.3 5.3 7.2 5.3 10.2a5.3 5.3 0 0 1-10.6 0c0-3 2.2-5.9 5.3-10.2z"/>',
    alert: '<path d="M12 3.5 2.8 19.5h18.4L12 3.5z"/><line x1="12" y1="10" x2="12" y2="14.6"/><line x1="12" y1="17.2" x2="12" y2="17.3"/>',
    arrow: '<line x1="4" y1="12" x2="19" y2="12"/><polyline points="13.5 6.5 19.5 12 13.5 17.5"/>',
    cross: '<line x1="12" y1="4" x2="12" y2="20"/><line x1="4" y1="12" x2="20" y2="12"/>',
    wind: '<path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M10.6 19.4A2 2 0 1 0 14 16H2"/><path d="M17.7 7.7A2.5 2.5 0 1 1 19.5 12H2"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
    gauge: '<circle cx="12" cy="12" r="8.5"/><line x1="12" y1="12" x2="16" y2="8.2"/><circle cx="12" cy="12" r="0.8"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/>' + rays(12, 12, 7.2, 10.2, 8, 0),
    thermo: '<path d="M10 13.6V5a2 2 0 1 1 4 0v8.6a4 4 0 1 1-4 0z"/><line x1="12" y1="9" x2="12" y2="17"/>',
    check: '<polyline points="4.5 12.5 9.8 17.5 19.5 6.8"/>',
    moon: '<path d="M20.4 14.4A8.6 8.6 0 0 1 9.6 3.6a8.6 8.6 0 1 0 10.8 10.8z"/>',
    auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/>',
    settings: '<line x1="3.5" y1="6.5" x2="20.5" y2="6.5"/><line x1="3.5" y1="12" x2="20.5" y2="12"/><line x1="3.5" y1="17.5" x2="20.5" y2="17.5"/><circle cx="8.5" cy="6.5" r="2" fill="var(--paper, #F2EDE3)"/><circle cx="15.5" cy="12" r="2" fill="var(--paper, #F2EDE3)"/><circle cx="10.5" cy="17.5" r="2" fill="var(--paper, #F2EDE3)"/>',
    star: '<path d="M12 3.8l2.55 5.2 5.75.84-4.16 4.05.98 5.72L12 16.9l-5.12 2.71.98-5.72L3.7 9.84l5.75-.84L12 3.8z"/>',
    starFill: '<path d="M12 3.8l2.55 5.2 5.75.84-4.16 4.05.98 5.72L12 16.9l-5.12 2.71.98-5.72L3.7 9.84l5.75-.84L12 3.8z" fill="currentColor"/>',
    locate: '<circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><line x1="12" y1="2.4" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="21.6"/><line x1="2.4" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="21.6" y2="12"/>',
    bell: '<path d="M18 16.2V10a6 6 0 0 0-12 0v6.2L4 18.5h16l-2-2.3z"/><path d="M9.8 18.5a2.4 2.4 0 0 0 4.4 0"/>',
    info: '<circle cx="12" cy="12" r="8.6"/><line x1="12" y1="11" x2="12" y2="16.4"/><line x1="12" y1="7.6" x2="12" y2="7.7"/>',
    up: '<polyline points="6 14.5 12 8.5 18 14.5"/>',
    down: '<polyline points="6 9.5 12 15.5 18 9.5"/>',
  };

  function uiIcon(name, size, thickness) {
    size = size || 16;
    thickness = thickness || 1.5;
    return wrap(UI[name] || '', size, thickness, 'ui-svg');
  }

  global.WX = { icon: wxIcon, ui: uiIcon, kindFromSymbol: kindFromSymbol };
})(window);