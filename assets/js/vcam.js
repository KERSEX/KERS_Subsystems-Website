/* ═══════════════════════════════════════════════════════════════════════════
   KERS Subsystems — VirtualCam im Browser

   Nachbau des Bild-im-Bild aus dem Overlay (ab 0.3.3, src/hud/vcam*.cpp im
   Hauptprojekt): dieselben Netze - das Auto nach den 2026er Regeln, die Strecke
   auf Gelaende mit Randsteinen -, dieselben Kameras, Schilder und Unterschriften
   und die Auto-Regie mit ihrer harten Regel: nie ein Auto zeigen, das gerade im
   Spielbild ist. Die Strecken sind echte Konturen aus dem Overlay
   (vcam-strecken.js); das Rennen darauf ist erfunden, die Hoehen nachgestellt.

   Gestartet wird jedes Element mit [data-vcam]. Bedienelemente stehen im
   umgebenden [data-vcam-buehne] - siehe verdrahte() ganz unten.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  if (window.KersVcam) return;

  var PI = Math.PI;
  var STRECKEN = window.KERS_STRECKEN || [];

  // Wie in vcam.cpp
  var TV_WEIT_M = 250, GEGNER_MAX_M = 70, ENG_S = 0.5;
  var HALT_MIN = 8, HALT_MAX = 25, UEBERHOL_S = 6, KAMPF_S = 1.0, WECHSEL_PUNKTE = 8;
  var SCHNITT_MIN = 4, SCHNITT_MAX = 10;

  /* ── Vektoren und Matrizen ───────────────────────────────────────────────── */
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mal(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function punkt(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function kreuz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function laenge(a) { return Math.sqrt(punkt(a, a)); }
  function einheit(a) { var l = laenge(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; }
  function abst(a, b) { return laenge(sub(a, b)); }
  function abst2(a, b) { var dx = a[0] - b[0], dz = a[2] - b[2]; return Math.sqrt(dx * dx + dz * dz); }
  function klemme(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rest(a, m) { return ((a % m) + m) % m; }
  function winkelDiff(a, b) { var d = a - b; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }
  function vorwaerts(kurs) { return [Math.sin(kurs), 0, Math.cos(kurs)]; }
  function voraus(von, nach) { var d = nach - von; return d - Math.floor(d); }   // Rundenanteil in Fahrtrichtung

  function m4() { var m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function m4mal(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++)
      for (var r = 0; r < 4; r++)
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function m4schieben(m, v) { var t = m4(); t[12] = v[0]; t[13] = v[1]; t[14] = v[2]; return m4mal(m, t); }
  function m4drehY(m, w) { var c = Math.cos(w), s = Math.sin(w), r = m4(); r[0] = c; r[2] = -s; r[8] = s; r[10] = c; return m4mal(m, r); }
  function m4drehX(m, w) { var c = Math.cos(w), s = Math.sin(w), r = m4(); r[5] = c; r[6] = s; r[9] = -s; r[10] = c; return m4mal(m, r); }
  function m4punkt(m, p) {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  }
  function m4richtung(m, v) {
    return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]];
  }
  function m4clip(m, p) {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]];
  }
  function perspektive(fovGrad, seiten, nah, fern) {
    var f = 1 / Math.tan(fovGrad * PI / 360), m = new Float32Array(16);
    m[0] = f / seiten; m[5] = f; m[10] = (fern + nah) / (nah - fern); m[11] = -1; m[14] = 2 * fern * nah / (nah - fern);
    return m;
  }
  function blick(auge, ziel, oben) {
    var z = einheit(sub(auge, ziel)), x = einheit(kreuz(oben, z)), y = kreuz(z, x), m = new Float32Array(16);
    m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
    m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
    m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
    m[12] = -punkt(x, auge); m[13] = -punkt(y, auge); m[14] = -punkt(z, auge); m[15] = 1;
    return m;
  }

  // Zufall mit Startwert - gleiche Saat, gleiches Rennen (fuer Aufnahmen).
  function zufall(saat) {
    var a = saat >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ── Netze (vcam_mesh.cpp) ───────────────────────────────────────────────── */
  // Je Ecke: Position (3), Normale (3), Farbe (3), Teamfarbe ja/nein (1).
  function rgb(r, g, b) { return [r / 255, g / 255, b / 255]; }
  var WEISS = [1, 1, 1];
  function ecke(m, p, n, c, team) { m.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], team); }

  var SEITEN = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]
  ];
  function quader(m, mitte, groesse, farbe, teamfarbe) {
    var h = mal(groesse, 0.5), t = teamfarbe ? 1 : 0, c = teamfarbe ? WEISS : farbe;
    SEITEN.forEach(function (s) {
      var n = s[0];
      var z = add(mitte, [n[0] * h[0], n[1] * h[1], n[2] * h[2]]);
      var u = [s[1][0] * h[0], s[1][1] * h[1], s[1][2] * h[2]];
      var v = [s[2][0] * h[0], s[2][1] * h[1], s[2][2] * h[2]];
      var a = sub(sub(z, u), v), b = sub(add(z, u), v), cc = add(add(z, u), v), d = add(sub(z, u), v);
      [a, b, cc, a, cc, d].forEach(function (p) { ecke(m, p, n, c, t); });
    });
  }

  // Sechsflaechner aus 8 Ecken, flach schattiert: Keile, Fluegelblaetter, Platten.
  var FLAECHEN = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2], [0, 4, 5, 1], [3, 2, 6, 7]];
  function koerper(m, p, farbe, teamfarbe) {
    var mitte = [0, 0, 0];
    p.forEach(function (q) { mitte = add(mitte, mal(q, 1 / 8)); });
    FLAECHEN.forEach(function (f) {
      var q = [p[f[0]], p[f[1]], p[f[2]], p[f[3]]];
      var n = einheit(kreuz(sub(q[2], q[0]), sub(q[3], q[1])));
      if (punkt(n, sub(mal(add(add(q[0], q[1]), add(q[2], q[3])), 0.25), mitte)) < 0) n = mal(n, -1);
      [0, 1, 2, 0, 2, 3].forEach(function (i) { ecke(m, q[i], n, farbe, teamfarbe ? 1 : 0); });
    });
  }
  // Querschnitt: [z, x, y, halbe Breite, halbe Hoehe]
  function keil(m, a, e, farbe, teamfarbe) {
    koerper(m, [[a[1] - a[3], a[2] - a[4], a[0]], [a[1] + a[3], a[2] - a[4], a[0]], [a[1] + a[3], a[2] + a[4], a[0]],
                [a[1] - a[3], a[2] + a[4], a[0]], [e[1] - e[3], e[2] - e[4], e[0]], [e[1] + e[3], e[2] - e[4], e[0]],
                [e[1] + e[3], e[2] + e[4], e[0]], [e[1] - e[3], e[2] + e[4], e[0]]], farbe, teamfarbe);
  }
  function hoch(c, e) { return (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), e); }

  // Glatter Koerper durch Querschnitte (Superellipsen entlang z), Enden geschlossen.
  // st: farbe, team, unten (Unterseite), deckel (Enden), rund, um. lage dreht/verschiebt.
  function rumpf(m, s, st, lage) {
    var n = s.length, u = st.um || 16, i, j;
    if (n < 2 || u < 3) return;
    var e = 2 / (st.rund || 2), p = new Array(n * u), nv = new Array(n * u);
    for (i = 0; i < n; i++)
      for (j = 0; j < u; j++) {
        var w = 2 * PI * j / u;
        p[i * u + j] = [s[i][1] + s[i][3] * hoch(Math.cos(w), e), s[i][2] + s[i][4] * hoch(Math.sin(w), e), s[i][0]];
      }
    function P(a, b) { return p[klemme(a, 0, n - 1) * u + rest(b, u)]; }
    var vz = s[n - 1][0] >= s[0][0] ? 1 : -1;
    for (i = 0; i < n; i++)
      for (j = 0; j < u; j++)
        nv[i * u + j] = mal(einheit(kreuz(sub(P(i, j + 1), P(i, j - 1)), sub(P(i + 1, j), P(i - 1, j)))), vz);
    function setze(q, nn, c, team) {
      if (lage) { q = m4punkt(lage, q); nn = einheit(m4richtung(lage, nn)); }
      ecke(m, q, nn, c, team ? 1 : 0);
    }
    for (i = 0; i + 1 < n; i++)
      for (j = 0; j < u; j++) {
        var a = i * u + j, b = i * u + (j + 1) % u, c = (i + 1) * u + (j + 1) % u, d = (i + 1) * u + j;
        var drunter = !!st.unten && nv[a][1] + nv[b][1] + nv[c][1] + nv[d][1] < -1.2;
        var farbe = drunter ? st.unten : st.farbe, team = st.team && !drunter;
        [a, b, c, a, c, d].forEach(function (k) { setze(p[k], nv[k], farbe, team); });
      }
    var dk = st.deckel || st.farbe, dTeam = st.team && !st.deckel;
    [0, n - 1].forEach(function (i2) {
      var mitte = [s[i2][1], s[i2][2], s[i2][0]], nn = [0, 0, (i2 === 0 ? -1 : 1) * vz];
      for (var j2 = 0; j2 < u; j2++) {
        setze(mitte, nn, dk, dTeam); setze(P(i2, j2), nn, dk, dTeam); setze(P(i2, j2 + 1), nn, dk, dTeam);
      }
    });
  }
  function rohr(m, a, b, r, farbe, um) {
    var z = einheit(sub(b, a));
    var x = einheit(kreuz(Math.abs(z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], z)), y = kreuz(z, x);
    var lage = new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, a[0], a[1], a[2], 1]);
    rumpf(m, [[0, 0, 0, r, r], [abst(b, a), 0, 0, r, r]], { farbe: farbe, rund: 2, um: um || 6 }, lage);
  }
  // Profil: [x, Vorderkante z, y, Hinterkante z, y, Dicke] - links und rechts gleich
  function blatt(m, pr, farbe, teamfarbe) {
    [1, -1].forEach(function (s) {
      for (var i = 0; i + 1 < pr.length; i++) {
        var p = [];
        for (var k = 0; k < 2; k++) {
          var q = pr[i + k];
          p[k * 4] = [q[0] * s, q[2] - q[5] / 2, q[1]];
          p[k * 4 + 1] = [q[0] * s, q[4] - q[5] / 2, q[3]];
          p[k * 4 + 2] = [q[0] * s, q[4] + q[5] / 2, q[3]];
          p[k * 4 + 3] = [q[0] * s, q[2] + q[5] / 2, q[1]];
        }
        koerper(m, p, farbe, teamfarbe);
      }
    });
  }
  // Senkrechte Platte bei x, Dicke d; Ecken [z, y]: vorn unten, vorn oben, hinten oben, hinten unten
  function platte(m, x, d, vu, vo, ho, hu, farbe, teamfarbe) {
    var p = [];
    for (var k = 0; k < 2; k++) {
      var px = x + (k ? d : -d) / 2;
      p[k * 4] = [px, vu[1], vu[0]]; p[k * 4 + 1] = [px, hu[1], hu[0]];
      p[k * 4 + 2] = [px, ho[1], ho[0]]; p[k * 4 + 3] = [px, vo[1], vo[0]];
    }
    koerper(m, p, farbe, teamfarbe);
  }

  // Ein F1-Auto nach den 2026er Regeln: 3,4 m Radstand, 1,9 m breit, ~5,3 m lang.
  // Ursprung zwischen den Achsen am Boden, Nase nach +z.
  var AUTO = null;
  function autoNetz() {
    if (AUTO) return AUTO;
    var a = [], team = WEISS, teamDunkel = rgb(150, 150, 150);
    var kohle = rgb(24, 26, 32), reifen = rgb(18, 18, 20), felge = rgb(58, 60, 66), halo = rgb(44, 46, 54), rot = rgb(255, 40, 40);
    var vA = 1.70, hA = -1.70, i;

    rumpf(a, [[-2.36, 0, 0.32, 0.05, 0.06], [-2.15, 0, 0.34, 0.08, 0.10], [-1.75, 0, 0.38, 0.12, 0.17],
              [-1.20, 0, 0.42, 0.18, 0.25], [-0.65, 0, 0.46, 0.24, 0.32], [-0.20, 0, 0.44, 0.29, 0.30],
              [0.30, 0, 0.40, 0.30, 0.27], [0.85, 0, 0.40, 0.27, 0.27], [1.30, 0, 0.42, 0.20, 0.22],
              [1.70, 0, 0.40, 0.14, 0.16], [2.15, 0, 0.31, 0.10, 0.11], [2.55, 0, 0.22, 0.075, 0.08],
              [2.86, 0, 0.15, 0.05, 0.05]], { farbe: team, team: true, unten: kohle, rund: 2.8, um: 20 });
    [1, -1].forEach(function (s) {
      rumpf(a, [[-1.60, 0.19 * s, 0.21, 0.04, 0.11], [-1.10, 0.27 * s, 0.24, 0.09, 0.15], [-0.45, 0.38 * s, 0.31, 0.15, 0.18],
                [0.20, 0.46 * s, 0.39, 0.20, 0.18], [0.70, 0.48 * s, 0.44, 0.21, 0.15], [0.95, 0.46 * s, 0.47, 0.19, 0.12]],
            { farbe: team, team: true, unten: kohle, deckel: kohle, rund: 3.5, um: 20 });
    });
    rumpf(a, [[-1.02, 0, 0.62, 0.10, 0.08], [-0.52, 0, 0.80, 0.16, 0.12], [-0.17, 0, 0.86, 0.15, 0.13], [0.0, 0, 0.87, 0.13, 0.12]],
          { farbe: team, team: true, deckel: kohle, rund: 2.4, um: 16 });

    var boden = [[-1.55, 0, 0.045, 0.55, 0.015], [-1.30, 0, 0.045, 0.60, 0.015], [-0.70, 0, 0.045, 0.70, 0.015],
                 [0.80, 0, 0.045, 0.70, 0.015], [1.12, 0, 0.045, 0.50, 0.015]];
    for (i = 0; i + 1 < boden.length; i++) keil(a, boden[i], boden[i + 1], kohle, false);
    keil(a, [-2.25, 0, 0.30, 0.52, 0.012], [-1.55, 0, 0.06, 0.52, 0.012], kohle, false);
    [1, -1].forEach(function (s) {
      platte(a, 0.52 * s, 0.02, [-1.55, 0.03], [-1.55, 0.10], [-2.25, 0.34], [-2.25, 0.03], kohle, false);
      platte(a, 0.70 * s, 0.02, [1.12, 0.03], [1.12, 0.28], [0.62, 0.34], [0.62, 0.03], kohle, false);
    });

    quader(a, [0, 0.655, 0.40], [0.42, 0.04, 0.86], kohle, false);
    var helm = [];
    for (i = 0; i <= 8; i++) {
      var t = -1 + 2 * i / 8, r = Math.max(0.01, 0.125 * Math.sqrt(Math.max(0, 1 - t * t)));
      helm.push([0.15 + 0.125 * t, 0, 0.80, r, r]);
    }
    rumpf(a, helm, { farbe: rgb(228, 230, 236), rund: 2, um: 14 });
    quader(a, [0, 0.815, 0.27], [0.17, 0.045, 0.03], kohle, false);
    quader(a, [0, 0.70, 0.52], [0.26, 0.11, 0.03], kohle, false);
    [1, -1].forEach(function (s) {
      var bogen = [[0.25 * s, 0.66, -0.02], [0.27 * s, 0.86, 0.08], [0.27 * s, 0.92, 0.28], [0.22 * s, 0.93, 0.50],
                   [0.12 * s, 0.935, 0.66], [0, 0.935, 0.72]];
      for (var k = 0; k + 1 < bogen.length; k++) rohr(a, bogen[k], bogen[k + 1], 0.028, halo, 8);
      rohr(a, [0.28 * s, 0.62, 0.74], [0.38 * s, 0.69, 0.74], 0.012, kohle);
      quader(a, [0.44 * s, 0.70, 0.74], [0.14, 0.06, 0.05], kohle, false);
    });
    rohr(a, [0, 0.935, 0.72], [0, 0.64, 0.98], 0.03, halo, 8);

    // Frontfluegel: Hauptblatt + zwei bewegliche Klappen
    blatt(a, [[0, 2.87, 0.075, 2.57, 0.09, 0.025], [0.45, 2.85, 0.07, 2.53, 0.09, 0.025], [0.87, 2.78, 0.09, 2.46, 0.13, 0.025]], kohle, false);
    blatt(a, [[0, 2.58, 0.11, 2.42, 0.17, 0.02], [0.45, 2.55, 0.11, 2.38, 0.19, 0.02], [0.87, 2.48, 0.16, 2.31, 0.26, 0.02]], team, true);
    blatt(a, [[0, 2.43, 0.19, 2.31, 0.26, 0.02], [0.45, 2.40, 0.21, 2.27, 0.29, 0.02], [0.87, 2.33, 0.28, 2.21, 0.36, 0.02]], teamDunkel, true);
    [1, -1].forEach(function (s) { platte(a, 0.885 * s, 0.02, [2.84, 0.03], [2.84, 0.16], [2.18, 0.40], [2.18, 0.03], kohle, false); });

    // Heckfluegel ohne Beam-Wing, rote Lichter an den Endplatten
    blatt(a, [[0, -1.97, 0.80, -2.24, 0.84, 0.035], [0.545, -1.97, 0.80, -2.24, 0.84, 0.035]], kohle, false);
    blatt(a, [[0, -2.20, 0.88, -2.43, 0.95, 0.03], [0.545, -2.20, 0.88, -2.43, 0.95, 0.03]], team, true);
    [1, -1].forEach(function (s) {
      platte(a, 0.555 * s, 0.02, [-1.92, 0.50], [-1.92, 0.96], [-2.47, 0.99], [-2.47, 0.62], teamDunkel, true);
      quader(a, [0.555 * s, 0.80, -2.475], [0.03, 0.12, 0.015], rot, false);
    });
    platte(a, 0, 0.06, [-2.00, 0.36], [-2.00, 0.80], [-2.18, 0.82], [-2.18, 0.34], kohle, false);
    quader(a, [0, 0.32, -2.37], [0.10, 0.05, 0.02], rot, false);

    // Raeder ohne Abdeckungen (vorn schmaler)
    [[vA, 0.785, 0.30], [hA, 0.75, 0.38]].forEach(function (rad) {
      var w = rad[2] / 2;
      var schnitte = [[-w, 0, 0, 0.235, 0.235], [-w, 0, 0, 0.325, 0.325], [-w + 0.025, 0, 0, 0.352, 0.352], [0, 0, 0, 0.355, 0.355],
                      [w - 0.025, 0, 0, 0.352, 0.352], [w, 0, 0, 0.325, 0.325], [w, 0, 0, 0.235, 0.235]];
      [1, -1].forEach(function (s) {
        var lage = m4drehY(m4schieben(m4(), [rad[1] * s, 0.355, rad[0]]), 90 * s * PI / 180);
        rumpf(a, schnitte, { farbe: reifen, deckel: felge, rund: 2, um: 24 }, lage);
        rumpf(a, [[w, 0, 0, 0.07, 0.07], [w + 0.02, 0, 0, 0.06, 0.06]], { farbe: rgb(150, 152, 160), rund: 2, um: 10 }, lage);
      });
    });

    // Aufhaengung: Querlenker, Schub-/Zug- und Spurstangen
    [1, -1].forEach(function (s) {
      function stab(p, q) { rohr(a, [p[0] * s, p[1], p[2]], [q[0] * s, q[1], q[2]], 0.016, kohle); }
      stab([0.62, 0.47, vA], [0.17, 0.55, vA + 0.28]);
      stab([0.62, 0.47, vA], [0.17, 0.53, vA - 0.28]);
      stab([0.64, 0.20, vA], [0.13, 0.24, vA + 0.32]);
      stab([0.64, 0.20, vA], [0.13, 0.22, vA - 0.32]);
      stab([0.60, 0.22, vA - 0.04], [0.15, 0.58, vA - 0.12]);
      stab([0.62, 0.33, vA + 0.12], [0.15, 0.36, vA + 0.14]);
      stab([0.55, 0.50, hA], [0.12, 0.48, hA + 0.30]);
      stab([0.55, 0.50, hA], [0.10, 0.46, hA - 0.30]);
      stab([0.57, 0.19, hA], [0.12, 0.20, hA + 0.35]);
      stab([0.57, 0.19, hA], [0.10, 0.20, hA - 0.32]);
      stab([0.55, 0.48, hA + 0.04], [0.12, 0.22, hA + 0.15]);
      stab([0.57, 0.32, hA - 0.18], [0.12, 0.32, hA - 0.20]);
    });
    AUTO = new Float32Array(a);
    return AUTO;
  }

  function viereck(m, a, b, c, d, farbe) { [a, b, c, a, c, d].forEach(function (p) { ecke(m, p, [0, 1, 0], farbe, 0); }); }
  function links(t) { return einheit([t[2], 0, -t[0]]); }   // linke Seite zur Fahrtrichtung (y oben)

  // Strecke aus der Kontur: Asphaltband, helle Randlinien, Rand + Wand bis zum Boden
  // ("Gelaende"), rot-weisse Randsteine in den Kurven, Start/Ziel-Strich, Boden.
  function streckenNetz(S) {
    var p = S.p, n = p.length, m = [], i, h = 6;
    var asphalt = rgb(48, 52, 60), linie = rgb(205, 210, 220), boden = rgb(20, 24, 29);
    var minX = p[0][0], maxX = minX, minZ = p[0][2], maxZ = minZ, minY = p[0][1];
    p.forEach(function (q) {
      minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]);
      minZ = Math.min(minZ, q[2]); maxZ = Math.max(maxZ, q[2]); minY = Math.min(minY, q[1]);
    });
    var r = 6000, y0 = minY - 0.6;
    viereck(m, [minX - r, y0, minZ - r], [maxX + r, y0, minZ - r], [maxX + r, y0, maxZ + r], [minX - r, y0, maxZ + r], boden);
    function tangente(k) { return einheit(sub(p[(k + 1) % n], p[(k - 1 + n) % n])); }
    var oben = [0, 0.05, 0], tiefer = [0, -0.15, 0];
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n, li = links(tangente(i)), lj = links(tangente(j));
      viereck(m, add(p[i], mal(li, h)), sub(p[i], mal(li, h)), sub(p[j], mal(lj, h)), add(p[j], mal(lj, h)), asphalt);
      for (var s = 1; s >= -1; s -= 2) {
        viereck(m, add(add(p[i], mal(li, s * h)), oben), add(add(p[i], mal(li, s * (h - 0.5))), oben),
                add(add(p[j], mal(lj, s * (h - 0.5))), oben), add(add(p[j], mal(lj, s * h)), oben), linie);
        var ai = add(add(p[i], mal(li, s * h)), tiefer), aj = add(add(p[j], mal(lj, s * h)), tiefer);
        var bi = add(add(p[i], mal(li, s * (h + 1.4))), tiefer), bj = add(add(p[j], mal(lj, s * (h + 1.4))), tiefer);
        viereck(m, ai, bi, bj, aj, boden);
        // Unter einer Bruecke keine Wand - sie stuende quer auf der Strecke darunter.
        if (!S.keineWand[i]) viereck(m, bi, [bi[0], y0, bi[2]], [bj[0], y0, bj[2]], bj, boden);
      }
    }
    var rot = rgb(205, 38, 38), weiss = rgb(226, 228, 232), kerb = [0, 0.04, 0];
    function randstein(k, seite) {
      var j2 = (k + 1) % n, li2 = mal(links(tangente(k)), seite), lj2 = mal(links(tangente(j2)), seite);
      var a0 = add(add(p[k], mal(li2, h)), kerb), a1 = add(add(p[k], mal(li2, h + 1.4)), kerb);
      var b0 = add(add(p[j2], mal(lj2, h)), kerb), b1 = add(add(p[j2], mal(lj2, h + 1.4)), kerb);
      var m0 = mal(add(a0, b0), 0.5), m1 = mal(add(a1, b1), 0.5);
      viereck(m, a0, a1, m1, m0, rot);
      viereck(m, m0, m1, b1, b0, weiss);
    }
    function entlang(von, bis, f) { for (var k = von, z = 0; z < n; k = (k + 1) % n, z++) { f(k); if (k === bis) break; } }
    S.kurven.forEach(function (kv) {
      var innen = kv.links ? 1 : -1;
      entlang(kv.von, kv.bis, function (k) { randstein(k, innen); });
      entlang(kv.scheitel, (kv.bis + 2) % n, function (k) { randstein(k, -innen); });
    });
    var t = tangente(0), l = links(t), st = [0, 0.08, 0];
    viereck(m, add(add(p[0], mal(l, h)), st), add(add(p[0], mal(l, -h)), st), add(add(add(p[0], mal(l, -h)), mal(t, 2)), st),
            add(add(add(p[0], mal(l, h)), mal(t, 2)), st), rgb(240, 240, 240));
    return new Float32Array(m);
  }

  /* ── Strecke ─────────────────────────────────────────────────────────────── */
  var VMAX = 92, ALAT = 34, BREMS = 38, ANTRIEB = 14;

  function Strecke(def) {
    var roh = def.pts, pts = [], x = 0, z = 0, i;
    for (i = 0; i + 1 < roh.length; i += 2) { x += roh[i]; z += roh[i + 1]; pts.push([x / 10, 0, z / 10]); }
    var p = [pts[0]];
    for (i = 1; i < pts.length; i++) if (abst2(pts[i], p[p.length - 1]) > 0.5) p.push(pts[i]);
    if (abst2(p[0], p[p.length - 1]) < 0.5) p.pop();
    var n = p.length, W = new Float64Array(n + 1);
    for (i = 0; i < n; i++) W[i + 1] = W[i] + abst2(p[i], p[(i + 1) % n]);
    this.id = def.id; this.name = def.name; this.n = n; this.L = W[n]; this.W = W; this.p = p;
    this.frac = [];
    for (i = 0; i < n; i++) { this.frac.push(W[i] / this.L); p[i][1] = stuetzHoehe(def.hoehe || [[0, 0]], W[i] / this.L); }
    this.keineWand = new Uint8Array(n);
    this.bruecken();
    var k = kurven(p);
    this.kurven = k.liste;
    this.tv = tvKameras(p, this.frac, this.kurven, 2 * TV_WEIT_M);
    this.tempoProfil(k.kappa);
  }
  // Nachgestellte Hoehe aus Stuetzstellen [Rundenanteil, m], weich verbunden, im Kreis.
  function stuetzHoehe(st, f) {
    var n = st.length;
    if (n < 2) return st.length ? st[0][1] : 0;
    for (var i = 0; i < n; i++) {
      var a = st[i], b = st[(i + 1) % n], fb = b[0] <= a[0] ? b[0] + 1 : b[0], ff = f < a[0] ? f + 1 : f;
      if (ff >= a[0] && ff <= fb) {
        var t = (ff - a[0]) / Math.max(1e-6, fb - a[0]);
        return a[1] + (b[1] - a[1]) * (1 - Math.cos(PI * t)) / 2;
      }
    }
    return 0;
  }
  // Kreuzt sich die Kontur (Suzuka), fuehrt das spaetere Stueck ueber eine Bruecke.
  Strecke.prototype.bruecken = function () {
    var p = this.p, n = this.n, W = this.W, L = this.L, self = this, i, j;
    function schneidet(a, b, c, d) {
      function o(p1, p2, p3) { return (p2[0] - p1[0]) * (p3[2] - p1[2]) - (p2[2] - p1[2]) * (p3[0] - p1[0]); }
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    }
    var kreuzungen = [];
    for (i = 0; i < n; i++)
      for (j = i + 12; j < n; j++) {
        if (i === 0 && j > n - 12) continue;
        if (schneidet(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) kreuzungen.push([i, j]);
      }
    kreuzungen.forEach(function (k) {
      var wj = W[k[1]];
      for (var q = 0; q < n; q++) {
        var d = Math.abs(W[q] - wj); d = Math.min(d, L - d);
        p[q][1] += 8.5 * Math.exp(-(d / 110) * (d / 110));
        if (d < 70) self.keineWand[q] = 1;
      }
    });
  };
  // Kruemmung je Punkt ueber +-20 m; Kurven = Radius unter ~180 m (vcKurven).
  function kurven(p) {
    var raus = [], n = p.length, i;
    var kappa = new Float64Array(n), li = new Uint8Array(n);
    if (n < 20) return { liste: raus, kappa: kappa };
    var gesamt = 0;
    for (i = 0; i < n; i++) gesamt += abst(p[(i + 1) % n], p[i]);
    var k = Math.max(1, Math.round(20 / Math.max(0.5, gesamt / n)));
    for (i = 0; i < n; i++) {
      var a = sub(p[i], p[(i - k + n) % n]), b = sub(p[(i + k) % n], p[i]);
      a[1] = 0; b[1] = 0;
      var la = laenge(a), lb = laenge(b);
      if (la < 1e-3 || lb < 1e-3) continue;
      kappa[i] = Math.acos(klemme(punkt(a, b) / (la * lb), -1, 1)) / ((la + lb) / 2);
      li[i] = a[2] * b[0] - a[0] * b[2] > 0 ? 1 : 0;
    }
    var schwelle = 1 / 180, start = -1;
    for (i = 0; i < n && start < 0; i++) if (kappa[i] < schwelle) start = i;
    if (start < 0) return { liste: raus, kappa: kappa };
    var s = 1;
    while (s <= n) {
      i = (start + s) % n;
      if (kappa[i] < schwelle) { s++; continue; }
      var kv = { von: i, bis: i, scheitel: i, links: false }, lang = 0;
      while (s <= n) {
        var j = (start + s) % n;
        if (kappa[j] < schwelle || li[j] !== li[i]) break;
        if (kappa[j] > kappa[kv.scheitel]) kv.scheitel = j;
        kv.bis = j; lang++; s++;
      }
      kv.links = !!li[kv.scheitel];
      if (lang >= 2) raus.push(kv);
    }
    return { liste: raus, kappa: kappa };
  }
  // Feste TV-Kameras: eine je Kurve aussen am Scheitel (Schikanen teilen sich eine),
  // auf langen Geraden alle maxAbstand eine; 20 m ueber dem hoechsten Punkt im Umkreis.
  function tvKameras(p, fracs, kl, maxAbstand) {
    var cams = [], n = p.length, i;
    if (n < 10) return cams;
    var weg = new Float64Array(n + 1);
    for (i = 0; i < n; i++) weg[i + 1] = weg[i] + abst(p[(i + 1) % n], p[i]);
    var L = weg[n], k = Math.max(1, Math.round(30 / Math.max(1, L / n)));
    function linksVon(q) { var t = sub(p[(q + k) % n], p[(q - k + n) % n]); t[1] = 0; t = einheit(t); return [t[2], 0, -t[0]]; }
    function wegVon(a, b) { var d = weg[b] - weg[a]; return d < 0 ? d + L : d; }
    function indexBei(w) {
      w = rest(w, L);
      var lo = 0, hi = n;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (weg[mid] <= w) lo = mid + 1; else hi = mid; }
      return klemme(lo - 1, 0, n - 1);
    }
    var plaetze = [];
    for (var a = 0; a < kl.length;) {
      var b = a, laengste = a;
      while (b + 1 < kl.length && wegVon(kl[b].bis, kl[b + 1].von) < 100) {
        b++;
        if (wegVon(kl[b].von, kl[b].bis) > wegVon(kl[laengste].von, kl[laengste].bis)) laengste = b;
      }
      var kv = kl[laengste], l = linksVon(kv.scheitel);
      plaetze.push({ i: kv.scheitel, aussen: kv.links ? mal(l, -1) : l, abstand: 28 });
      a = b + 1;
    }
    plaetze.sort(function (x, y) { return x.i - y.i; });
    var alle = [], seite = false;
    function auffuellen(vonWeg, strecke) {
      var m = Math.ceil(strecke / maxAbstand) - 1;
      for (var q = 1; q <= m; q++) {
        var ii = indexBei(vonWeg + strecke * q / (m + 1)), l2 = linksVon(ii);
        seite = !seite;
        alle.push({ i: ii, aussen: seite ? l2 : mal(l2, -1), abstand: 25 });
      }
    }
    if (!plaetze.length) auffuellen(L - maxAbstand / 2, L + maxAbstand);
    else
      for (a = 0; a < plaetze.length; a++) {
        alle.push(plaetze[a]);
        var strecke = plaetze.length === 1 ? L : wegVon(plaetze[a].i, plaetze[(a + 1) % plaetze.length].i);
        if (strecke > maxAbstand) auffuellen(weg[plaetze[a].i], strecke);
      }
    alle.forEach(function (q) {
      var oben = p[q.i][1];
      for (var j = indexBei(weg[q.i] - TV_WEIT_M + L), s = 0; s < n; j = (j + 1) % n, s++) {
        oben = Math.max(oben, p[j][1]);
        if (wegVon(q.i, j) > TV_WEIT_M && wegVon(q.i, j) < L - TV_WEIT_M - 1) break;
      }
      var pos = add(p[q.i], mal(einheit(q.aussen), q.abstand));
      pos[1] = oben + 20;
      cams.push({ p: pos, frac: fracs[q.i] });
    });
    cams.sort(function (x, y) { return x.frac - y.frac; });
    return cams;
  }
  // Tempo je Punkt: Kurvengrenze, davor bremsen, danach beschleunigen - zweimal rum.
  Strecke.prototype.tempoProfil = function (kappa) {
    var n = this.n, W = this.W, v = new Float64Array(n), i, j, r;
    for (i = 0; i < n; i++) v[i] = Math.min(VMAX, Math.sqrt(ALAT / Math.max(kappa[i], 1e-5)));
    for (r = 0; r < 2; r++) {
      for (i = n - 1; i >= 0; i--) { j = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * BREMS * (W[i + 1] - W[i]))); }
      for (i = 0; i < n; i++) {
        j = (i + 1) % n;
        var schub = Math.max(2, ANTRIEB * (1 - v[i] / (VMAX * 1.12)));
        v[j] = Math.min(v[j], Math.sqrt(v[i] * v[i] + 2 * schub * (W[i + 1] - W[i])));
      }
    }
    this.v = v;
    // Wie weit es von jedem Punkt aus noch ohne Bremsen geht (Platz zum Ueberholen).
    var frei = new Float64Array(n);
    for (i = 0; i < n; i++) {
      var weit = 0;
      for (j = 1; j < n && weit < 600; j++) {
        var q = (i + j) % n;
        weit += W[q === 0 ? n : q] - W[q === 0 ? n - 1 : q - 1];
        if (v[q] < v[i] - 10 || v[q] < 58) break;
      }
      frei[i] = weit;
    }
    this.frei = frei;
  };
  Strecke.prototype.index = function (s) {
    s = rest(s, this.L);
    var W = this.W, lo = 0, hi = this.n;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (W[mid] <= s) lo = mid + 1; else hi = mid; }
    return klemme(lo - 1, 0, this.n - 1);
  };
  Strecke.prototype.mitte = function (s) {
    s = rest(s, this.L);
    var i = this.index(s), a = this.p[i], b = this.p[(i + 1) % this.n];
    var t = (s - this.W[i]) / Math.max(1e-6, this.W[i + 1] - this.W[i]);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
  Strecke.prototype.tempo = function (s) {
    var i = this.index(s), t = (rest(s, this.L) - this.W[i]) / Math.max(1e-6, this.W[i + 1] - this.W[i]);
    return this.v[i] + (this.v[(i + 1) % this.n] - this.v[i]) * t;
  };
  // Ort, Fahrtrichtung und Neigung bei s (m) mit Versatz d (m, + = links)
  Strecke.prototype.ort = function (s, d) {
    var p = this.mitte(s), v = this.mitte(s + 4), h = this.mitte(s - 4);
    var t = einheit([v[0] - h[0], 0, v[2] - h[2]]);
    return {
      p: [p[0] + t[2] * d, p[1] + 0.02, p[2] - t[0] * d],
      kurs: Math.atan2(t[0], t[2]),
      neigung: Math.atan2(this.mitte(s + 10)[1] - this.mitte(s - 10)[1], 20),
      frac: rest(s, this.L) / this.L
    };
  };

  /* ── Feld ────────────────────────────────────────────────────────────────── */
  // Namen und Teams wie im Demo-Rennen des Overlays (demo_feed.cpp), Farben aus theme.cpp.
  var TEAMFARBE = {
    "Red Bull": "#3671C6", "McLaren": "#FF8000", "Ferrari": "#E80020", "Mercedes": "#27F4D2",
    "Aston Martin": "#229971", "Alpine": "#0093CC", "Williams": "#64C4FF", "RB": "#6692FF",
    "Audi": "#C8102E", "Haas": "#B6BABD", "Cadillac": "#C9A227"
  };
  var FELD = [
    ["VERSTAPPEN", "Red Bull"], ["NORRIS", "McLaren"], ["LECLERC", "Ferrari"], ["PIASTRI", "McLaren"],
    ["RUSSELL", "Mercedes"], ["HAMILTON", "Ferrari"], ["ANTONELLI", "Mercedes"], ["ALONSO", "Aston Martin"],
    ["SAINZ", "Williams"], ["GASLY", "Alpine"], ["ALBON", "Williams"], ["TSUNODA", "Red Bull"],
    ["HADJAR", "RB"], ["HULKENBERG", "Audi"], ["OCON", "Haas"], ["LAWSON", "RB"],
    ["BEARMAN", "Haas"], ["STROLL", "Aston Martin"], ["COLAPINTO", "Alpine"], ["BORTOLETO", "Audi"],
    ["PEREZ", "Cadillac"], ["BOTTAS", "Cadillac"]
  ];
  var SPIELBILD = 5;   // auf diesem Auto steht im erfundenen Rennen die Kamera im Spiel
  function hexRgb(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }

  /* ── Das erfundene Rennen ────────────────────────────────────────────────── */
  function Rennen(S, rnd) {
    this.S = S; this.rnd = rnd; this.t = 0; this.verlauf = []; this.probeT = -1;
    var s0 = S.L * 0.42 + S.L * 3, s = s0;
    this.autos = FELD.map(function (f, i) {
      if (i) s -= 42 + rnd() * 52;
      return {
        idx: i, name: f[0], team: f[1], farbe: hexRgb(TEAMFARBE[f[1]]), s: s, d: 0, dSoll: 0, v: 55,
        basis: 1 - i * 0.0009 + (rnd() - 0.5) * 0.006, form: (rnd() - 0.5) * 0.006, pace: 1,
        angriff: -1, angriffT: -9, pos: i + 1, gap: 0
      };
    });
    this.reihe = this.autos.slice();
    this.ordnen();
  }
  Rennen.prototype.ordnen = function () {
    this.reihe.sort(function (a, b) { return b.s - a.s; });
    for (var k = 0; k < this.reihe.length; k++) {
      var a = this.reihe[k];
      a.pos = k + 1;
      a.gap = k ? (this.reihe[k - 1].s - a.s) / Math.max(a.v, 15) : 0;
    }
  };
  Rennen.prototype.schritt = function (dt) {
    var S = this.S, L = S.L, A = this.autos, R = this.reihe, rnd = this.rnd, t = (this.t += dt), k;
    // Form wandert, das Gummiband haelt das Feld beisammen (sonst gaebe es nach ein
    // paar Runden keine Kaempfe mehr).
    for (k = 0; k < R.length; k++) {
      var a = R[k], vor = R[k - 1], hinter = R[k + 1];
      a.form = a.form * (1 - 0.04 * dt) + (rnd() - 0.5) * 0.009 * Math.sqrt(dt);
      var gummi = 0;
      if (vor && a.gap > 1.3) gummi += Math.min(0.025, (a.gap - 1.3) * 0.012);
      if (!vor && hinter && hinter.gap > 1.1) gummi -= Math.min(0.02, (hinter.gap - 1.1) * 0.012);
      if (vor && hinter && hinter.gap > 2.2) gummi -= 0.008;
      a.pace = klemme(a.basis + a.form + gummi, 0.94, 1.04);
    }
    A.forEach(function (a) {
      var vt = S.tempo(a.s) * a.pace;
      if (a.angriff >= 0) {
        var g = A[a.angriff];
        if (a.s - g.s > 8.5) {                         // vorbei: zurueck auf die Linie
          a.angriff = -1; a.dSoll = 0; g.dSoll = 0;
        } else {
          vt *= 1.055;
          g.bedraengt = t;
        }
      }
      if (a.angriff < 0) {
        // Naechstes Auto vorn in derselben Spur
        var vorn = null, dist = 1e9;
        A.forEach(function (b) {
          if (b === a || Math.abs(b.d - a.d) > 1.9) return;
          var dd = rest(b.s - a.s, L);
          if (dd > 0 && dd < 45 && dd < dist) { dist = dd; vorn = b; }
        });
        if (vorn) {
          if (dist < 15) vt = Math.min(vt, vorn.v + (dist - 10.5) * 0.7);
          if (dist < 24 && a.pace > vorn.pace + 0.0025 && S.frei[S.index(a.s)] > 260 && t - a.angriffT > 5
              && vorn.angriff < 0 && rnd() < dt * 0.9) {
            var seite = vorn.d <= 0 ? 2.7 : -2.7;
            a.angriff = vorn.idx; a.angriffT = t; a.dSoll = seite;
            vorn.dSoll = -seite * 0.33;
          }
        }
        // Zurueck auf die Linie, sobald dort Platz ist
        if (a.dSoll === 0 && Math.abs(a.d) > 0.05) {
          var frei = A.every(function (b) { return b === a || Math.abs(b.d) > 1.9 || Math.abs(rest(b.s - a.s + L / 2, L) - L / 2) > 8; });
          if (!frei) a.dHalt = true; else a.dHalt = false;
        } else a.dHalt = false;
      }
      if (a.bedraengt && t - a.bedraengt < 0.2) vt *= 0.985;
      var dv = vt - a.v;
      a.v += dv > 0 ? Math.min(dv, 12 * dt) : Math.max(dv, -42 * dt);
      a.s += a.v * dt;
      if (!a.dHalt) {
        var dd2 = a.dSoll - a.d, md = 2.2 * dt;
        a.d += dd2 > md ? md : dd2 < -md ? -md : dd2;
      }
    });
    this.ordnen();
    // Verlauf fuer Wiederholungen: alle 0,1 s jedes Auto, 26 s lang
    if (t - this.probeT >= 0.1) {
      this.probeT = t;
      var probe = { t: t, s: new Float64Array(A.length), d: new Float32Array(A.length) };
      A.forEach(function (b, i) { probe.s[i] = b.s; probe.d[i] = b.d; });
      this.verlauf.push(probe);
      while (this.verlauf.length > 2 && t - this.verlauf[0].t > 26) this.verlauf.shift();
    }
  };
  // s und d eines Autos zur Zeit t aus dem Verlauf (Wiederholung)
  Rennen.prototype.damals = function (idx, t) {
    var V = this.verlauf, lo = 0, hi = V.length - 1;
    if (!V.length) return null;
    if (t <= V[0].t) return { s: V[0].s[idx], d: V[0].d[idx] };
    if (t >= V[hi].t) return { s: V[hi].s[idx], d: V[hi].d[idx] };
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (V[mid].t <= t) lo = mid; else hi = mid; }
    var a = V[lo], b = V[hi], f = (t - a.t) / Math.max(1e-6, b.t - a.t);
    return { s: a.s[idx] + (b.s[idx] - a.s[idx]) * f, d: a.d[idx] + (b.d[idx] - a.d[idx]) * f };
  };

  /* ── Auto-Regie (VcDirector) ─────────────────────────────────────────────── */
  var KEINS = { art: "keins", autos: [], platz: 0 };
  function platzWert(p) { return p > 0 ? Math.max(0, 25 * (1 - (p - 1) / 20)) : 0; }
  function gleich(a, b) {
    if (a.art !== b.art || a.autos.length !== b.autos.length) return false;
    return a.autos.every(function (x) { return b.autos.indexOf(x) >= 0; });
  }
  function Regie() {
    this.motiv = KEINS; this.seit = 0; this.platz = {}; this.manoever = []; this.frisch = []; this.gesperrt = {}; this.gaps = {};
    this.setzeSpielkamera("tv");
  }
  // Zone um das Auto der Spielkamera - geschaetzt, das Spiel meldet seine Kamera nicht.
  Regie.prototype.setzeSpielkamera = function (art) {
    this.spielkamera = art;
    this.sperren = art !== "ignorieren";
    if (art === "onboard") { this.vorM = 100; this.hintenM = 15; this.luftM = 25; }
    else if (art === "verfolger") { this.vorM = 120; this.hintenM = 30; this.luftM = 40; }
    else { this.vorM = 120; this.hintenM = 120; this.luftM = 60; }
  };
  Regie.prototype.sichtbar = function (c, fokus, L, war) {
    if (!this.sperren || !fokus) return false;
    if (c.idx === fokus.idx) return true;
    var f = war ? 4 / 3 : 1;
    if (abst(c.p, fokus.p) < this.luftM * f) return true;
    var d = (c.lapDist - fokus.lapDist) % L;
    if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
    return d >= 0 ? d < this.vorM * f : -d < this.hintenM * f;
  };
  Regie.prototype.merkeUeberholen = function (autos, now, L) {
    var self = this;
    this.frisch = [];
    autos.forEach(function (a) {
      var vorher = self.platz[a.idx] || 0;
      if (vorher <= 0 || a.pos >= vorher) return;
      autos.forEach(function (b) {
        if (b.idx === a.idx || (self.platz[b.idx] || 0) !== a.pos || b.pos !== vorher) return;
        var d = Math.abs(a.lapDist - b.lapDist) % L;
        if (Math.min(d, L - d) < 60) {
          var m = { vorn: a.idx, hinten: b.idx, platz: a.pos, t: now };
          self.manoever.push(m); self.frisch.push(m);
        }
      });
    });
    this.platz = {};
    autos.forEach(function (c) { self.platz[c.idx] = c.pos; });
    this.manoever = this.manoever.filter(function (m) { return now - m.t <= UEBERHOL_S; });
  };
  Regie.prototype.merkeAbstaende = function (autos, now) {
    var self = this;
    autos.forEach(function (c) {
      var g = self.gaps[c.idx] || (self.gaps[c.idx] = []);
      if (g.length && now - g[g.length - 1].t < 0.5) return;
      g.push({ t: now, gap: c.gapAhead, pos: c.pos });
      while (g.length && now - g[0].t > 12) g.shift();
    });
  };
  // Vor 6-10 s auf demselben Platz mindestens 0,15 s weiter weg: der Angriff kommt.
  Regie.prototype.rueckt = function (idx, gapJetzt, pos, now) {
    return (this.gaps[idx] || []).some(function (g) { return now - g.t >= 6 && now - g.t <= 10 && g.pos === pos && g.gap - gapJetzt >= 0.15; });
  };
  Regie.prototype.kandidaten = function (autos, gesperrt, now) {
    var k = [], self = this, i;
    function frei(idx) { return !gesperrt[idx]; }
    var np = autos.slice().sort(function (a, b) { return a.pos - b.pos; });
    this.manoever.forEach(function (m) {
      if (frei(m.vorn) && frei(m.hinten)) k.push([55 + platzWert(m.platz), { art: "ueberholen", autos: [m.vorn, m.hinten], platz: m.platz }]);
    });
    for (i = 0; i < np.length;) {
      var j = i, engster = -1, eng = 99;
      while (j + 1 < np.length && np[j + 1].pos === np[j].pos + 1 && np[j + 1].gapAhead > 0 && np[j + 1].gapAhead < KAMPF_S) {
        if (np[j + 1].gapAhead < eng) { eng = np[j + 1].gapAhead; engster = j + 1; }
        j++;
      }
      if (j > i) {
        var m = { art: "kampf", autos: [], platz: np[i].pos }, ok = true;
        for (var x = i; x <= j; x++) { m.autos.push(np[x].idx); ok = ok && frei(np[x].idx); }
        if (ok) {
          var h = np[engster], p = 25 + 30 * klemme(1 - eng / KAMPF_S, 0, 1) + platzWert(np[i].pos);
          if (self.rueckt(h.idx, h.gapAhead, h.pos, now)) p += 12;
          if (m.autos.length >= 3) p += 5;
          k.push([p, m]);
        }
      }
      i = j + 1;
    }
    for (i = 0; i < np.length; i++)
      if (frei(np[i].idx)) {
        k.push([10 + platzWert(np[i].pos), { art: np[i].pos === 1 ? "fuehrender" : "fahrer", autos: [np[i].idx], platz: np[i].pos }]);
        break;
      }
    k.sort(function (a, b) { return b[0] - a[0]; });
    return k;
  };
  Regie.prototype.gueltig = function (m, byId, gesperrt, now) {
    if (m.art === "keins") return false;
    var cs = [];
    for (var i = 0; i < m.autos.length; i++) {
      var c = byId[m.autos[i]];
      if (!c || gesperrt[m.autos[i]]) return false;      // jetzt im Spielbild -> sofort weg
      cs.push(c);
    }
    if (m.art === "kampf") {
      cs.sort(function (a, b) { return a.pos - b.pos; });
      for (i = 1; i < cs.length; i++) if (cs[i].pos !== cs[i - 1].pos + 1 || cs[i].gapAhead > KAMPF_S + 0.5) return false;
      return true;
    }
    if (m.art === "ueberholen") return now - this.seit < HALT_MIN;
    if (m.art === "fuehrender") return cs[0].pos === 1;
    return true;
  };
  Regie.prototype.waehle = function (autos, focus, L, now) {
    var self = this, byId = {};
    this.merkeUeberholen(autos, now, L);
    this.merkeAbstaende(autos, now);
    autos.forEach(function (c) { byId[c.idx] = c; });
    var fokus = byId[focus], gesperrt = {};
    autos.forEach(function (c) { if (self.sichtbar(c, fokus, L, !!self.gesperrt[c.idx])) gesperrt[c.idx] = true; });
    this.gesperrt = gesperrt;
    // Ueberholen im gezeigten Kampf: nur die Unterschrift wechselt.
    if (this.motiv.art === "kampf")
      for (var i = 0; i < this.frisch.length; i++) {
        var f = this.frisch[i];
        if (this.motiv.autos.indexOf(f.vorn) >= 0 && this.motiv.autos.indexOf(f.hinten) >= 0 && !gesperrt[f.vorn] && !gesperrt[f.hinten]) {
          this.motiv = { art: "ueberholen", autos: [f.vorn, f.hinten], platz: f.platz };
          this.seit = now;
          return this.motiv;
        }
      }
    var k = this.kandidaten(autos, gesperrt, now), gehalten = now - this.seit, jetzt = -1e9;
    k.forEach(function (e) { if (gleich(e[1], self.motiv)) jetzt = e[0]; });
    var neu = this.motiv;
    if (!this.gueltig(this.motiv, byId, gesperrt, now)) neu = k.length ? k[0][1] : KEINS;
    else if (gehalten >= HALT_MIN && k.length) {
      if (k[0][0] > jetzt + WECHSEL_PUNKTE) neu = k[0][1];
      else if (gehalten >= HALT_MAX)
        for (i = 0; i < k.length; i++) if (!gleich(k[i][1], this.motiv)) { neu = k[i][1]; break; }
    }
    if (!gleich(neu, this.motiv)) { this.motiv = neu; this.seit = now; }
    return this.motiv;
  };

  // Welches Motiv-Auto die Kamera traegt: im Kampf der Zweite (der Angreifer).
  function vcFokus(art, anzahl) { return art === "kampf" && anzahl >= 2 ? 1 : 0; }
  function vcKameraTraeger(heck, fokus, anzahl) {
    if (heck) return fokus + 1 < anzahl ? fokus : Math.max(0, fokus - 1);
    return fokus > 0 ? fokus : Math.max(0, Math.min(anzahl - 1, fokus + 1));
  }
  // Kamera bei "Auto" nach Lage (vcAutoKamera)
  function vcAutoKamera(art, schnitt, kurveNah, tvNah, eng) {
    if (kurveNah && tvNah) return "tv";
    var folge = art === "kampf" || art === "ueberholen" ? (eng ? ["heli", "onboard", "tv", "heck"] : ["heli", "verfolger", "tv"])
              : ["heli", "verfolger", "tv", "onboard"];
    var i = Math.max(0, schnitt) % folge.length;
    if (folge[i] === "tv" && !tvNah) return folge[(i + 1) % folge.length];
    return folge[i];
  }
  // Namensschilder nach oben schieben, bis keins ein frueheres verdeckt.
  function entzerren(r) {
    function schneidet(a, b) { return a.x < b.x + b.b && b.x < a.x + a.b && a.y < b.y + b.h && b.y < a.y + a.h; }
    for (var i = 1; i < r.length; i++)
      for (var runde = 0; runde < 6; runde++) {
        var frei = true;
        for (var j = 0; j < i; j++) if (schneidet(r[i], r[j])) { r[i].y = r[j].y - 0.005 - r[i].h; frei = false; }
        if (frei) break;
      }
  }

  /* ── Zeichner (WebGL, wie vcam_item.cpp) ─────────────────────────────────── */
  var VS = "attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol;" +
    "uniform mat4 uVP; uniform mat4 uM; uniform vec3 uTint;" +
    "varying vec3 vCol; varying vec3 vNrm;" +
    "void main(){ vCol = aCol.a > 0.5 ? aCol.rgb * uTint : aCol.rgb; vNrm = (uM * vec4(aNrm, 0.0)).xyz;" +
    " gl_Position = uVP * uM * vec4(aPos, 1.0); }";
  var FS = "precision mediump float; varying vec3 vCol; varying vec3 vNrm; uniform vec3 uLicht; uniform vec2 uStaerke;" +
    "void main(){ float l = max(dot(normalize(vNrm), normalize(-uLicht)), 0.0);" +
    " gl_FragColor = vec4(vCol * (uStaerke.x + uStaerke.y * l), 1.0); }";

  function Zeichner(canvas) {
    var gl = canvas.getContext("webgl", { antialias: true, alpha: false, depth: true, powerPreference: "low-power" })
          || canvas.getContext("experimental-webgl");
    if (!gl) throw new Error("kein WebGL");
    function shader(art, text) {
      var s = gl.createShader(art);
      gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var pr = gl.createProgram();
    gl.attachShader(pr, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    this.gl = gl; this.pr = pr; this.netze = {};
    this.a = { pos: gl.getAttribLocation(pr, "aPos"), nrm: gl.getAttribLocation(pr, "aNrm"), col: gl.getAttribLocation(pr, "aCol") };
    this.u = {};
    var self = this;
    ["uVP", "uM", "uTint", "uLicht", "uStaerke"].forEach(function (n) { self.u[n] = gl.getUniformLocation(pr, n); });
    this.eins = m4();
  }
  Zeichner.prototype.netz = function (name, daten) {
    var gl = this.gl, alt = this.netze[name];
    if (alt) gl.deleteBuffer(alt.buf);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, daten, gl.STATIC_DRAW);
    this.netze[name] = { buf: buf, n: daten.length / 10 };
  };
  Zeichner.prototype.binde = function (name) {
    var gl = this.gl, nz = this.netze[name];
    gl.bindBuffer(gl.ARRAY_BUFFER, nz.buf);
    gl.enableVertexAttribArray(this.a.pos); gl.vertexAttribPointer(this.a.pos, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(this.a.nrm); gl.vertexAttribPointer(this.a.nrm, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(this.a.col); gl.vertexAttribPointer(this.a.col, 4, gl.FLOAT, false, 40, 24);
    return nz.n;
  };
  Zeichner.prototype.bild = function (b, breite, hoehe) {
    var gl = this.gl, u = this.u;
    gl.viewport(0, 0, breite, hoehe);
    gl.clearColor(12 / 255, 14 / 255, 19 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.pr);
    gl.uniformMatrix4fv(u.uVP, false, b.vp);
    gl.uniform3f(u.uLicht, -0.35, -1, -0.25);       // schraeg von oben
    gl.uniform2f(u.uStaerke, 0.55, 0.55);           // Umgebung, Diffus
    if (this.netze[b.strecke]) {
      var n = this.binde(b.strecke);
      gl.uniformMatrix4fv(u.uM, false, this.eins);
      gl.uniform3f(u.uTint, 1, 1, 1);
      gl.drawArrays(gl.TRIANGLES, 0, n);
    }
    if (this.netze.auto) {
      var na = this.binde("auto");
      for (var i = 0; i < b.autos.length; i++) {
        gl.uniformMatrix4fv(u.uM, false, b.autos[i].m);
        var f = b.autos[i].farbe;
        gl.uniform3f(u.uTint, f[0], f[1], f[2]);
        gl.drawArrays(gl.TRIANGLES, 0, na);
      }
    }
  };

  /* ── Die VirtualCam ──────────────────────────────────────────────────────── */
  var TEXTE = {
    de: { auto: "Auto", vogel: "Vogel", heli: "Heli", verfolger: "Verfolger", onboard: "Onboard", heck: "Heck", tv: "TV",
          regie: "Auto-Regie", ohne: "Für die 3D-Ansicht braucht dein Browser WebGL.", spielbild: "Spielbild", vcam: "VirtualCam",
          start: "Abspielen", pause: "Anhalten" },
    en: { auto: "Auto", vogel: "Bird", heli: "Heli", verfolger: "Chase", onboard: "Onboard", heck: "Rear", tv: "TV",
          regie: "Auto director", ohne: "The 3D view needs WebGL in your browser.", spielbild: "Game camera", vcam: "VirtualCam",
          start: "Play", pause: "Pause" }
  };
  var STRECKEN_CACHE = {};
  function strecke(id) {
    var def = STRECKEN.filter(function (s) { return s.id === id; })[0] || STRECKEN[0];
    if (!def) return null;
    return STRECKEN_CACHE[def.id] || (STRECKEN_CACHE[def.id] = new Strecke(def));
  }

  function VirtualCam(wurzel, opt) {
    this.wurzel = wurzel;
    this.sprache = opt.sprache === "en" ? "en" : "de";
    this.T = TEXTE[this.sprache];
    this.rnd = zufall(opt.saat || ((Date.now() ^ (Math.random() * 1e9)) >>> 0));
    this.kameraWunsch = opt.kamera || "auto";
    this.ziel = -1;
    this.spielbild = SPIELBILD;
    this.regie = new Regie();
    this.regie.setzeSpielkamera(opt.spielkamera || "tv");
    this.hoerer = [];
    this.laeuft = true; this.sichtbar = false;
    this.baueDom(opt.design || "kers");
    try {
      this.zeichner = new Zeichner(this.canvas);
      this.zeichner.netz("auto", autoNetz());
    } catch (e) {
      this.zeichner = null;
      this.wurzel.classList.add("vc-ohne-gl");
    }
    var self = this;
    this.canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); self.zeichner = null; });
    this.canvas.addEventListener("webglcontextrestored", function () {
      try { self.zeichner = new Zeichner(self.canvas); self.zeichner.netz("auto", autoNetz()); self.streckeHochladen(); } catch (e) { self.zeichner = null; }
    });
    this.setzeStrecke(opt.strecke || (STRECKEN[0] && STRECKEN[0].id));
  }
  var VC = VirtualCam.prototype;

  VC.baueDom = function (design) {
    var w = this.wurzel;
    w.classList.remove("vc-platzhalter");
    w.classList.add("vc");
    w.innerHTML = '<div class="vc-kopf"><span class="vc-punkt"><b>REPLAY</b></span><span class="vc-titel"></span>'
      + '<span class="vc-name">VIRTUAL CAM</span></div>'
      + '<div class="vc-bild"><canvas></canvas><div class="vc-schilder"></div>'
      + '<div class="vc-wisch" aria-hidden="true"><i></i><i></i><b>REPLAY</b></div>'
      + '<p class="vc-ohne">' + this.T.ohne + '</p>'
      + '<button type="button" class="vc-play" aria-label="' + this.T.start + '"><span></span></button></div>';
    this.canvas = w.querySelector("canvas");
    this.titelEl = w.querySelector(".vc-titel");
    this.schilderEl = w.querySelector(".vc-schilder");
    this.wischEl = w.querySelector(".vc-wisch");
    this.schildEls = [];
    for (var i = 0; i < 6; i++) {
      var s = document.createElement("div");
      s.className = "vc-schild";
      s.hidden = true;
      this.schilderEl.appendChild(s);
      this.schildEls.push({ el: s, text: "" });
    }
    var self = this;
    w.querySelector(".vc-play").addEventListener("click", function () { self.setzeLauf(true); });
    this.setzeDesign(design);
  };
  VC.setzeDesign = function (d) {
    this.design = d === "f1tv" ? "f1tv" : "kers";
    this.wurzel.classList.toggle("vc-f1tv", this.design === "f1tv");
    this.wurzel.classList.toggle("vc-kers", this.design === "kers");
    this.schildEls.forEach(function (s) { s.text = ""; });
    this.titelText = null;
    this.melde();
  };
  VC.setzeLauf = function (an) {
    this.laeuft = !!an;
    this.wurzel.classList.toggle("vc-steht", !this.laeuft);
    this.letzt = 0;
    this.melde();
  };
  VC.setzeStrecke = function (id) {
    this.S = strecke(Number(id));
    if (!this.S) return;
    this.rennen = new Rennen(this.S, this.rnd);
    this.regie = (function (alt) { var r = new Regie(); r.setzeSpielkamera(alt.spielkamera); return r; })(this.regie);
    this.motiv = KEINS; this.wdh = null; this.warteschlange = []; this.wdhEnde = -99; this.ueberholWdh = -99;
    this.regieT = -1; this.motivAutos = ""; this.schnittNr = 0; this.schnittSeit = 0; this.autoKamera = "";
    this.lageKurve = false; this.tvZuWeit = false; this.tvAktiv = -1; this.kameraAutos = ""; this.kameraFuer = "";
    this.zwang = true; this.spielT = 0; this.kamKurs = 0; this.fov = 40;
    this.auge = [0, 50, 0]; this.ziel3 = [0, 0, 0];
    this.ziel = -1;
    // Gleich mitten ins Rennen: 40 s vorrechnen, damit das Feld faehrt und die Regie Abstaende kennt.
    for (var i = 0; i < 800; i++) {
      this.rennen.schritt(0.05);
      if (i % 5 === 0) this.regieSchritt(true);
    }
    this.streckeHochladen();
    this.zwang = true;
    this.tick(0);
    this.melde();
  };
  VC.streckeHochladen = function () {
    if (!this.zeichner || !this.S) return;
    var name = "strecke" + this.S.id;
    if (!this.zeichner.netze[name]) this.zeichner.netz(name, streckenNetz(this.S));
  };
  VC.setzeKamera = function (k) { this.kameraWunsch = k || "auto"; this.zwang = true; this.regieSchritt(); this.melde(); };
  VC.setzeZiel = function (idx) { this.ziel = idx >= 0 ? idx : -1; this.regieSchritt(); this.melde(); };
  VC.setzeSpielkamera = function (art) { this.regie.setzeSpielkamera(art); this.melde(); };
  VC.auf = function (fn) { this.hoerer.push(fn); };
  VC.melde = function () { var self = this; this.hoerer.forEach(function (fn) { fn(self); }); };

  VC.name = function (idx) { var a = this.rennen.autos[idx]; return a ? a.name : ""; };
  VC.autosFuerRegie = function () {
    var L = this.S.L, S = this.S;
    return this.rennen.autos.map(function (a) {
      return { idx: a.idx, pos: a.pos, name: a.name, p: S.mitte(a.s), lapDist: rest(a.s, L), gapAhead: a.gap };
    });
  };
  VC.kurveNah = function (frac) {
    var L = this.S.L, S = this.S;
    return S.kurven.some(function (k) {
      var a = S.frac[k.von], b = S.frac[k.bis];
      return voraus(frac, a) * L < 200 || voraus(a, frac) <= voraus(a, b);
    });
  };
  VC.tvVoraus = function (frac) {
    var best = 1e9, L = this.S.L;
    this.S.tv.forEach(function (c) { var d = voraus(frac, c.frac) * L; if (d >= 40) best = Math.min(best, d); });
    return best;
  };
  VC.tvAmOrt = function (frac) {
    var L = this.S.L;
    return this.S.tv.some(function (c) { var d = voraus(frac, c.frac); return Math.min(d, 1 - d) * L < TV_WEIT_M; });
  };
  VC.motivReihe = function (m) {
    var A = this.rennen.autos, r = m.autos.slice();
    if (m.art === "kampf") r.sort(function (a, b) { return A[a].pos - A[b].pos; });
    return r;
  };

  // Regie, Wiederholungen, Auto-Kamera - viermal je Sekunde (in vcam.cpp je Datenpaket).
  VC.regieSchritt = function (vorlauf) {
    var R = this.rennen, now = R.t, L = this.S.L, self = this, echt = performance.now() / 1000;
    var autos = this.autosFuerRegie();
    var manuell = this.ziel >= 0 && !!R.autos[this.ziel];
    var gewaehlt = this.regie.waehle(autos, this.spielbild, L, now);
    this.motiv = manuell ? { art: "fahrer", autos: [this.ziel], platz: R.autos[this.ziel].pos } : gewaehlt;
    if (vorlauf) return;

    // Ueberholmanoever, die das Spielbild nicht gezeigt hat, kommen noch einmal.
    this.regie.frisch.forEach(function (m) {
      if (self.regie.gesperrt[m.vorn] || self.regie.gesperrt[m.hinten]) return;
      if (echt - self.ueberholWdh < 30) return;
      var w = { motiv: { art: "ueberholen", autos: [m.vorn, m.hinten], platz: m.platz },
                titel: "OVERTAKE FOR P" + m.platz + " · " + self.name(m.vorn), von: m.t - 5, bis: m.t + 2.5, frei: m.t + 2.7 };
      var da = self.warteschlange.filter(function (q) { return true; })[0];
      if (da) { if (w.motiv.platz < da.motiv.platz) self.warteschlange[0] = w; }
      else self.warteschlange.push(w);
    });
    this.warteschlange = this.warteschlange.filter(function (w) { return w.von >= now - 25 + 1; });
    if (manuell && this.wdh) { this.wdh = null; this.zwang = true; }
    if (!manuell && !this.wdh && this.warteschlange.length) {
      var w = this.warteschlange[0];
      var ueberholtLive = this.motiv.art === "ueberholen" && now - this.regie.seit < 5;
      if (now >= w.frei && echt - this.wdhEnde >= 6 && !ueberholtLive) {
        this.wdh = this.warteschlange.shift();
        this.wdhStart = true;
        this.ueberholWdh = echt;
        var damals = R.damals(this.wdh.motiv.autos[0], this.wdh.bis - 2.5);
        this.wdh.kamera = damals && this.tvAmOrt(rest(damals.s, L) / L) ? "tv" : "heli";
      }
    }

    // Auto-Kamera: neue Einstellung bei neuen Autos, sonst nach 4-10 s, wenn die Lage
    // kippt oder die TV-Kamera zu weit weg ist. Ein frisches Ueberholen wird nicht zerschnitten.
    var schluessel = this.motiv.autos.slice().sort().join(","), neu = false;
    if (schluessel !== this.motivAutos) { this.motivAutos = schluessel; this.schnittNr = 0; this.schnittSeit = now; neu = true; }
    var reihe = this.motivReihe(this.motiv);
    var fokusAuto = reihe.length ? R.autos[reihe[vcFokus(this.motiv.art, reihe.length)]] : null;
    var frac = fokusAuto ? rest(fokusAuto.s, L) / L : -1;
    var kurve = frac >= 0 && this.kurveNah(frac), tvNah = frac >= 0 && this.tvVoraus(frac) < TV_WEIT_M, eng = false;
    if (this.motiv.art === "kampf" || this.motiv.art === "ueberholen")
      this.motiv.autos.forEach(function (idx) { var c = R.autos[idx]; if (c && idx !== reihe[0] && c.gap > 0 && c.gap < ENG_S) eng = true; });
    var lauf = now - this.schnittSeit;
    var ueberholtGerade = this.motiv.art === "ueberholen" && now - this.regie.seit < 5;
    if (!neu && !ueberholtGerade && lauf >= SCHNITT_MIN && (kurve !== this.lageKurve || this.tvZuWeit || lauf >= SCHNITT_MAX)) {
      this.schnittNr++; this.schnittSeit = now; neu = true;
    }
    this.tvZuWeit = false;
    if (neu || !this.autoKamera) { this.autoKamera = vcAutoKamera(this.motiv.art, this.schnittNr, kurve, tvNah, eng); this.lageKurve = kurve; }
    this.kameraArt = this.kameraWunsch !== "auto" ? this.kameraWunsch : this.wdh ? this.wdh.kamera : this.autoKamera;
  };

  VC.titel = function () {
    var m = this.motiv, t = "";
    if (this.wdh) t = this.wdh.titel;
    else if (m.art === "kampf") t = "FIGHT FOR P" + m.platz;
    else if (m.art === "ueberholen") t = "OVERTAKE FOR P" + m.platz + " · " + this.name(m.autos[0]);
    else if (m.art === "fuehrender") t = "LEADER · " + this.name(m.autos[0]);
    else if (m.art === "fahrer") t = "P" + m.platz + " · " + this.name(m.autos[0]);
    // F1 TV sagt "Battle" wie die Battle-Boxen, die Regie schreibt "FIGHT".
    return this.design === "f1tv" ? t.replace("FIGHT FOR", "BATTLE FOR") : t;
  };

  // Zustand aller Autos fuer das Bild - live oder aus dem Verlauf (Wiederholung).
  VC.zustand = function () {
    var R = this.rennen, S = this.S, t = this.wdh ? this.spielT : -1, z = [];
    R.autos.forEach(function (a) {
      var q = t >= 0 ? R.damals(a.idx, t) : a;
      var o = S.ort(q.s, q.d);
      o.idx = a.idx; o.farbe = a.farbe;
      z[a.idx] = o;
    });
    return z;
  };
  function modell(o) { return m4drehX(m4drehY(m4schieben(m4(), o.p), o.kurs), -o.neigung); }

  VC.kameraRechnen = function (dt, schnitt, Z) {
    var m = this.wdh ? this.wdh.motiv : this.motiv, reihe = this.motivReihe(m).filter(function (i) { return !!Z[i]; });
    this.traeger = -1;
    if (!reihe.length) return;
    var art = this.kameraArt || "heli", f = vcFokus(m.art, reihe.length), fokus = Z[reihe[f]], ziel = fokus.p, spanne = 0;
    [f - 1, f + 1].forEach(function (n) { if (n >= 0 && n < reihe.length) spanne = Math.max(spanne, Math.min(abst(Z[reihe[n]].p, ziel), GEGNER_MAX_M) * 2); });
    var oben = [0, 1, 0], amAuto = art === "onboard" || art === "heck", augeSoll, zielSoll, fovSoll;
    if (amAuto) {
      var heck = art === "heck";
      this.traeger = reihe[vcKameraTraeger(heck, f, reihe.length)];
      var mm = modell(Z[this.traeger]);
      augeSoll = m4punkt(mm, heck ? [0, 1.45, -0.35] : [0, 1.25, -0.42]);
      zielSoll = m4punkt(mm, heck ? [0, -0.67, -12.35] : [0, -0.69, 9.58]);
      fovSoll = heck ? 58 : 52;
      this.kamKurs = Z[this.traeger].kurs;
      schnitt = true;
    } else {
      var kK = art === "heli" ? 0.4 : art === "vogel" ? 1.0 : 1.5;
      if (schnitt) this.kamKurs = fokus.kurs;
      else this.kamKurs += winkelDiff(fokus.kurs, this.kamKurs) * (1 - Math.exp(-dt * kK));
    }
    var vor = vorwaerts(this.kamKurs), rechts = [-vor[2], 0, vor[0]];
    if (amAuto) { /* oben erledigt */ }
    else if (art === "vogel") {
      var h = Math.max(45, (spanne + 20) * 1.5);
      augeSoll = add(sub(ziel, mal(vor, h * 0.18)), mal(oben, h));
      zielSoll = add(ziel, mal(vor, 2));
      fovSoll = 40;
    } else if (art === "verfolger") {
      augeSoll = add(sub(ziel, mal(vor, 40)), mal(oben, 30));
      zielSoll = add(ziel, mal(vor, 8));
      fovSoll = 40;
    } else if (art === "heli") {
      augeSoll = add(add(sub(ziel, mal(vor, 70)), mal(rechts, 80)), mal(oben, 110));
      zielSoll = ziel;
      fovSoll = klemme(2 * Math.atan((spanne + 28) * 0.6 / abst(augeSoll, zielSoll)) * 180 / PI, 6, 40);
    } else {                                            // tv
      var L = this.S.L, tv = this.S.tv, self = this, ff = Math.max(0, fokus.frac);
      var vorM = function (i) { return voraus(ff, tv[i].frac) * L; }, hinterM = function (i) { return L - vorM(i); };
      var rang = function (i) { var v = vorM(i), hh = hinterM(i); return v >= 60 && v <= TV_WEIT_M ? v : hh <= TV_WEIT_M ? 1e5 + hh : 2e5 + v; };
      if (tv.length) {
        var beste = 0;
        for (var i = 1; i < tv.length; i++) if (rang(i) < rang(beste)) beste = i;
        var gueltig = this.tvAktiv >= 0 && this.tvAktiv < tv.length;
        var bleibt = gueltig && !schnitt && (vorM(this.tvAktiv) <= TV_WEIT_M || (hinterM(this.tvAktiv) <= TV_WEIT_M && rang(beste) >= 1e5));
        if (!bleibt && beste !== this.tvAktiv) { schnitt = true; this.tvAktiv = beste; }
        if (Math.min(vorM(this.tvAktiv), hinterM(this.tvAktiv)) > TV_WEIT_M) self.tvZuWeit = true;
        augeSoll = tv[this.tvAktiv].p;
        zielSoll = add(ziel, oben);
        fovSoll = klemme(2 * Math.atan(Math.max(16, spanne + 14) * 0.6 / Math.max(1, abst(augeSoll, zielSoll))) * 180 / PI, 5, 45);
      } else {
        augeSoll = add(sub(ziel, mal(vor, 60)), mal(oben, 48)); zielSoll = ziel; fovSoll = 40;
      }
    }
    if (schnitt) { this.auge = augeSoll; this.ziel3 = zielSoll; this.fov = fovSoll; return; }
    var kA = art === "heli" ? 2.5 : 1000, kZ = art === "tv" ? 10 : 1000;
    this.auge = add(this.auge, mal(sub(augeSoll, this.auge), 1 - Math.exp(-dt * kA)));
    this.ziel3 = add(this.ziel3, mal(sub(zielSoll, this.ziel3), 1 - Math.exp(-dt * kZ)));
    this.fov += (fovSoll - this.fov) * (1 - Math.exp(-dt * 4));
  };

  // Ein Bild: Rennen weiter, Regie, Kamera, zeichnen, Schilder.
  VC.tick = function (dtEcht) {
    if (!this.S) return;
    var dt = Math.min(Math.max(dtEcht, 0), 0.1), R = this.rennen;
    if (dt > 0) {
      var n = Math.ceil(dt / 0.034);
      for (var i = 0; i < n; i++) R.schritt(dt / n);
    }
    if (R.t - this.regieT >= 0.25) { this.regieT = R.t; this.regieSchritt(); }
    if (this.wdh) {
      if (this.wdhStart) { this.spielT = this.wdh.von; this.wdhStart = false; this.zwang = true; }
      else this.spielT += dt;
      if (this.spielT >= this.wdh.bis) {
        this.wdh = null; this.wdhEnde = performance.now() / 1000; this.zwang = true;
        this.kameraArt = this.kameraWunsch !== "auto" ? this.kameraWunsch : this.autoKamera;
      }
    }
    var Z = this.zustand();
    var m = this.wdh ? this.wdh.motiv : this.motiv;
    var autosKey = m.autos.slice().sort().join(","), art = this.kameraArt || "heli";
    var schnitt = autosKey !== this.kameraAutos || art !== this.kameraFuer || this.zwang;
    this.kameraAutos = autosKey; this.kameraFuer = art; this.zwang = false;
    this.kameraRechnen(dt, schnitt, Z);
    this.zeichne(Z);
  };

  VC.zeichne = function (Z) {
    var c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.max(1, Math.round(c.clientWidth * dpr)), bh = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    var art = this.kameraArt || "heli", amAuto = art === "onboard" || art === "heck";
    var abstand = abst(this.auge, this.ziel3);
    var nah = amAuto ? 0.05 : klemme(abstand * 0.05, 0.25, 200), fern = Math.max(6000, abstand * 4);
    var view = blick(this.auge, this.ziel3, [0, 1, 0]);
    var vp = m4mal(perspektive(this.fov, bw / bh, nah, fern), view);
    if (this.zeichner) {
      var liste = [];
      Z.forEach(function (o) { liste.push({ m: modell(o), farbe: o.farbe }); });
      this.zeichner.bild({ vp: vp, strecke: "strecke" + this.S.id, autos: liste }, bw, bh);
    }
    this.vp = vp;
    this.schilder(Z, art, c.clientWidth, c.clientHeight);
    var t = this.titel();
    if (t !== this.titelText) { this.titelText = t; this.titelEl.textContent = t || "—"; }
    var replay = !!this.wdh;
    if (replay !== this.warReplay) {
      if (this.warReplay !== undefined) this.wischen(replay);
      this.warReplay = replay;
    }
    this.wurzel.classList.toggle("vc-replay", replay);
  };

  // Wischer bei Beginn und Ende einer Wiederholung, wie ReplayWipe.qml (ab 0.3.4):
  // zwei schraege Baender im dunklen F1-TV-Grau mit feinen weissen Kanten ziehen von
  // links ueber das Bild (das hellere laeuft voraus), halten kurz - zu Beginn mit
  // "REPLAY" - und ziehen nach rechts ab. Kein Rot.
  VC.wischen = function (mitSchrift) {
    var w = this.wischEl;
    if (!w || !w.animate || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    var W = w.clientWidth, H = w.clientHeight;
    if (!W || !H) return;
    var s = H * 0.35, start = -(W + 2 * s), mitte = -s, ende = W + s;
    var halt = mitSchrift ? 500 : 100, ab = 340 + 150 + halt, T = ab + 340;
    var raus = "cubic-bezier(.33,1,.68,1)", rein = "cubic-bezier(.32,0,.67,0)";
    var lage = function (x) { return "translateX(" + x.toFixed(1) + "px) skewX(-19.29deg)"; };
    var baender = w.querySelectorAll("i"), hinten = baender[0], vorn = baender[1], schrift = w.querySelector("b");
    schrift.textContent = mitSchrift ? "REPLAY" : "";
    (this.wischLauf || []).forEach(function (a) { a.cancel(); });
    w.classList.add("an");
    this.wischLauf = [
      hinten.animate([
        { transform: lage(start), offset: 0, easing: raus },
        { transform: lage(mitte), offset: 260 / T },
        { transform: lage(mitte), offset: ab / T, easing: rein },
        { transform: lage(ende), offset: (ab + 260) / T },
        { transform: lage(ende), offset: 1 }], { duration: T, fill: "both" }),
      vorn.animate([
        { transform: lage(start), offset: 0 },
        { transform: lage(start), offset: 80 / T, easing: raus },
        { transform: lage(mitte), offset: 340 / T },
        { transform: lage(mitte), offset: (ab + 80) / T, easing: rein },
        { transform: lage(ende), offset: 1 }], { duration: T, fill: "both" }),
      schrift.animate([
        { opacity: 0, offset: 0 }, { opacity: 0, offset: 340 / T }, { opacity: 1, offset: 490 / T },
        { opacity: 1, offset: ab / T }, { opacity: 0, offset: (ab + 120) / T }, { opacity: 0, offset: 1 }],
        { duration: T, fill: "both" })
    ];
    var self = this;
    this.wischLauf[1].onfinish = function () { w.classList.remove("an"); self.wischLauf = null; };
  };

  // Namensschilder: Motiv-Autos + bis zu drei nahe, wer sich ueberdeckt, rueckt hoch.
  VC.schilder = function (Z, art, W, H) {
    var m = this.wdh ? this.wdh.motiv : this.motiv, R = this.rennen, self = this;
    var eigenes = art === "onboard" || art === "heck" ? this.traeger : -1;
    var nah = [];
    Z.forEach(function (o) { if (m.autos.indexOf(o.idx) < 0 && o.idx !== eigenes) nah.push([abst(o.p, self.ziel3), o.idx]); });
    nah.sort(function (a, b) { return a[0] - b[0]; });
    var liste = m.autos.filter(function (i) { return i !== eigenes; });
    for (var i = 0; i < nah.length && i < 3 && nah[i][0] < 150; i++) liste.push(nah[i][1]);
    var fs = Math.max(9, W * 0.0229), sh = Math.max(14, W * 0.0375), raus = [], platz = [];
    liste.forEach(function (idx) {
      if (raus.length >= 6) return;
      var o = Z[idx]; if (!o) return;
      var anker = art === "vogel" ? add(o.p, mal(vorwaerts(o.kurs), 4)) : add(o.p, [0, 2.2, 0]);
      var c = m4clip(self.vp, anker);
      if (c[3] <= 0.1) return;
      var x = (c[0] / c[3] + 1) / 2, y = (1 - c[1] / c[3]) / 2;
      if (x < 0 || x > 1 || y < -0.05 || y > 1.05) return;
      var a = R.autos[idx], text = self.design === "f1tv" ? a.name : "P" + a.pos + " " + a.name;
      var b = (text.length * fs * 0.62 + (self.design === "f1tv" ? fs * 3.2 : fs * 1.3)) / W, h = sh / H;
      // Ganz im Bild halten - am Rand halb abgeschnitten las sich "ELL" statt "RUSSELL".
      x = klemme(x, b / 2 + 0.008, 1 - b / 2 - 0.008);
      raus.push({ idx: idx, x: x, haupt: m.autos.indexOf(idx) >= 0, pos: a.pos, name: a.name, farbe: a.farbe, text: text });
      platz.push({ x: x - b / 2, y: y - 4 / H - h, b: b, h: h });
    });
    entzerren(platz);
    var n = 0;
    for (i = 0; i < raus.length; i++) {
      if (platz[i].y < 0) continue;
      var s = this.schildEls[n++], r = raus[i];
      var key = this.design + "|" + r.text + "|" + r.haupt + "|" + r.farbe.join();
      if (s.text !== key) {
        s.text = key;
        var farbe = "rgb(" + r.farbe.map(function (v) { return Math.round(v * 255); }).join(",") + ")";
        s.el.className = "vc-schild" + (r.haupt ? " haupt" : "");
        s.el.innerHTML = this.design === "f1tv"
          ? '<b class="' + (r.pos === 1 ? "p1" : "") + '">' + r.pos + '</b><i style="background:' + farbe + '"></i><span>' + r.name + "</span>"
          : '<i style="background:' + farbe + '"></i><span>' + r.text + "</span>";
      }
      s.el.hidden = false;
      s.el.style.left = (r.x * 100).toFixed(2) + "%";
      s.el.style.top = ((platz[i].y + platz[i].h + 4 / H) * 100).toFixed(2) + "%";
    }
    for (; n < 6; n++) { this.schildEls[n].el.hidden = true; }
  };

  /* ── Karte: Sperrzone um das Spielbild, Motiv der VirtualCam ─────────────── */
  VC.zeichneKarte = function (cv) {
    if (!cv || !this.S) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var g = cv.getContext("2d"), S = this.S, R = this.rennen, p = S.p, i;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!this.kartenRahmen || this.kartenRahmen.id !== S.id) {
      var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      p.forEach(function (q) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minZ = Math.min(minZ, q[2]); maxZ = Math.max(maxZ, q[2]); });
      this.kartenRahmen = { id: S.id, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
    }
    var k = this.kartenRahmen, rand = 18, sk = Math.min((W - 2 * rand) / (k.maxX - k.minX), (H - 2 * rand) / (k.maxZ - k.minZ));
    var ox = (W - (k.maxX - k.minX) * sk) / 2, oz = (H - (k.maxZ - k.minZ) * sk) / 2;
    function X(q) { return ox + (q[0] - k.minX) * sk; }
    function Y(q) { return oz + (q[2] - k.minZ) * sk; }
    function linie(von, bis, farbe, breite) {
      g.beginPath();
      var steps = Math.max(2, Math.round((bis - von) / 8));
      for (var j = 0; j <= steps; j++) { var q = S.mitte(von + (bis - von) * j / steps); if (j) g.lineTo(X(q), Y(q)); else g.moveTo(X(q), Y(q)); }
      g.strokeStyle = farbe; g.lineWidth = breite; g.lineCap = "round"; g.lineJoin = "round"; g.stroke();
    }
    g.beginPath();
    for (i = 0; i <= p.length; i++) { var q = p[i % p.length]; if (i) g.lineTo(X(q), Y(q)); else g.moveTo(X(q), Y(q)); }
    g.strokeStyle = "rgba(255,255,255,.16)"; g.lineWidth = 7; g.lineJoin = "round"; g.stroke();
    g.strokeStyle = "rgba(255,255,255,.4)"; g.lineWidth = 1.2; g.stroke();

    var fokus = R.autos[this.spielbild], rg = this.regie;
    if (rg.sperren && fokus) {
      linie(fokus.s - rg.hintenM, fokus.s + rg.vorM, "rgba(225,6,0,.55)", 9);
      var fp = S.mitte(fokus.s);
      g.beginPath(); g.arc(X(fp), Y(fp), rg.luftM * sk, 0, 2 * PI);
      g.fillStyle = "rgba(225,6,0,.12)"; g.fill();
      g.strokeStyle = "rgba(225,6,0,.6)"; g.lineWidth = 1; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]);
    }
    // TV-Kameras
    g.fillStyle = "rgba(255,255,255,.35)";
    S.tv.forEach(function (c) { g.fillRect(X(c.p) - 1.5, Y(c.p) - 1.5, 3, 3); });
    // Autos
    var m = this.wdh ? this.wdh.motiv : this.motiv;
    R.autos.forEach(function (a) {
      var q = S.mitte(a.s);
      g.beginPath(); g.arc(X(q), Y(q), 3.2, 0, 2 * PI);
      g.fillStyle = "rgb(" + a.farbe.map(function (v) { return Math.round(v * 255); }).join(",") + ")"; g.fill();
    });
    function ring(a, farbe, text) {
      var q = S.mitte(a.s);
      g.beginPath(); g.arc(X(q), Y(q), 7, 0, 2 * PI); g.strokeStyle = farbe; g.lineWidth = 2; g.stroke();
      g.font = "600 10px Inter, system-ui, sans-serif"; g.fillStyle = farbe;
      g.fillText(text, X(q) + 10, Y(q) - 8);
    }
    if (fokus) ring(fokus, "#ff3b30", this.T.spielbild.toUpperCase() + " · " + fokus.name);
    if (m.autos.length && !this.wdh) {
      var vorn = R.autos[this.motivReihe(m)[0]];
      if (vorn) ring(vorn, "#ffffff", this.T.vcam.toUpperCase());
    }
    // Wo die Kamera steht
    var a2 = this.auge, z2 = this.ziel3;
    if (a2 && z2) {
      g.beginPath(); g.moveTo(X(a2), Y(a2)); g.lineTo(X(z2), Y(z2));
      g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 1; g.setLineDash([2, 3]); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#fff"; g.fillRect(X(a2) - 2.5, Y(a2) - 2.5, 5, 5);
    }
  };

  /* ── Lauf: ein gemeinsamer Takt fuer alle sichtbaren VirtualCams ─────────── */
  var alle = [], zuletzt = 0, takt = 0;
  function rahmen(jetzt) {
    takt = 0;
    var dt = zuletzt ? (jetzt - zuletzt) / 1000 : 0;
    zuletzt = jetzt;
    var weiter = false;
    alle.forEach(function (vc) {
      if (!vc.sichtbar || document.hidden) return;
      if (vc.laeuft) { vc.tick(dt); weiter = true; }
      if (vc.karte) vc.zeichneKarte(vc.karte);
      if (vc.bericht) vc.bericht(vc);
    });
    if (weiter) takt = requestAnimationFrame(rahmen); else zuletzt = 0;
  }
  function anstossen() { if (!takt) { zuletzt = 0; takt = requestAnimationFrame(rahmen); } }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) anstossen(); });

  var ruhig = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function starte(el) {
    if (el.__vcam) return el.__vcam;
    var ds = el.dataset;
    // Gleiche Saat, gleiches Rennen - fuer Aufnahmen per ?vcsaat=N in der Adresse.
    var saat = ds.saat || (location.search.match(/[?&]vcsaat=(\d+)/) || [])[1];
    if (saat && !ds.saat) saat = Number(saat) + alle.length;
    var vc = new VirtualCam(el, {
      design: ds.design, strecke: ds.strecke ? Number(ds.strecke) : undefined, kamera: ds.kamera,
      saat: saat ? Number(saat) : undefined, sprache: document.documentElement.lang
    });
    el.__vcam = vc;
    alle.push(vc);
    // Bei "weniger Bewegung" steht das Bild, bis jemand auf Abspielen drueckt.
    if (ruhig || ds.steht !== undefined) vc.setzeLauf(false);
    vc.auf(function () { anstossen(); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (e) {
        vc.sichtbar = e[0].isIntersecting;
        if (vc.sichtbar) { vc.tick(0); anstossen(); }
      }, { rootMargin: "120px" }).observe(el);
    } else { vc.sichtbar = true; anstossen(); }
    // Bedienung: im umgebenden [data-vcam-buehne] und ueberall, wo
    // [data-vcam-steuert="<id>"] auf diese VirtualCam zeigt.
    var orte = [];
    var b = el.closest("[data-vcam-buehne]");
    if (b) orte.push(b);
    if (el.id) Array.prototype.push.apply(orte, document.querySelectorAll('[data-vcam-steuert="' + el.id + '"]'));
    verdrahte(vc, orte);
    return vc;
  }

  // Bedienung im umgebenden [data-vcam-buehne]:
  //   [data-vc-kamera="auto|vogel|heli|verfolger|onboard|heck|tv"]  Kamera-Knoepfe
  //   [data-vc-design="kers|f1tv"]                                 Design-Knoepfe
  //   select[data-vc-strecke], select[data-vc-ziel], select[data-vc-spielkamera]
  //   canvas[data-vc-karte]                                         Karte mit Sperrzone
  //   [data-vc-info="kamera|motiv"]                                 laufende Anzeige
  //   [data-vc-lauf]                                                Abspielen/Anhalten
  // Steht die Bedienung woanders auf der Seite, zeigt [data-vcam-steuert="<id>"] auf sie.
  function verdrahte(vc, orte) {
    if (!orte.length) return;
    var T = vc.T;
    function alleK(sel) {
      var raus = [];
      orte.forEach(function (o) { Array.prototype.push.apply(raus, o.querySelectorAll(sel)); });
      return raus;
    }
    // Steht ein Knopf weiter weg (Kamera-Karten unten auf der Seite), holt
    // [data-vc-zeigen] die VirtualCam ins Bild, damit man sieht, was er tut.
    function zeigen(k) {
      if (k.hasAttribute("data-vc-zeigen")) vc.wurzel.scrollIntoView({ behavior: ruhig ? "auto" : "smooth", block: "center" });
    }
    alleK("[data-vc-kamera]").forEach(function (k) {
      k.addEventListener("click", function () { vc.setzeKamera(k.dataset.vcKamera); zeigen(k); });
    });
    alleK("[data-vc-design]").forEach(function (k) {
      k.addEventListener("click", function () { vc.setzeDesign(k.dataset.vcDesign); zeigen(k); });
    });
    alleK("select[data-vc-strecke]").forEach(function (s) {
      if (!s.options.length) STRECKEN.forEach(function (d) { s.add(new Option(d.name, d.id)); });
      s.value = String(vc.S ? vc.S.id : "");
      s.addEventListener("change", function () { vc.setzeStrecke(Number(s.value)); });
    });
    alleK("select[data-vc-spielkamera]").forEach(function (s) {
      s.addEventListener("change", function () { vc.setzeSpielkamera(s.value); });
    });
    alleK("select[data-vc-ziel]").forEach(function (s) {
      s.addEventListener("change", function () { vc.setzeZiel(parseInt(s.value, 10)); });
    });
    alleK("[data-vc-lauf]").forEach(function (k) {
      k.addEventListener("click", function () { vc.setzeLauf(!vc.laeuft); });
    });
    vc.karte = alleK("canvas[data-vc-karte]")[0] || null;
    var zielListe = "", zuletztInfo = "";
    function melden() {
      alleK("button[data-vc-kamera]").forEach(function (k) { k.setAttribute("aria-pressed", String(k.dataset.vcKamera === vc.kameraWunsch)); });
      alleK("button[data-vc-design]").forEach(function (k) { k.setAttribute("aria-pressed", String(k.dataset.vcDesign === vc.design)); });
      alleK("[data-vc-lauf]").forEach(function (k) {
        k.setAttribute("aria-pressed", String(!vc.laeuft));
        k.setAttribute("aria-label", vc.laeuft ? T.pause : T.start);
        k.classList.toggle("steht", !vc.laeuft);
      });
    }
    vc.auf(melden);
    melden();
    // Laufende Anzeige und Fahrerliste - ein paar Mal je Sekunde reicht.
    var naechste = 0;
    vc.bericht = function () {
      var jetzt = performance.now();
      if (jetzt < naechste) return;
      naechste = jetzt + 400;
      var info = (vc.kameraWunsch === "auto" ? T.auto + " · " : "") + (T[vc.kameraArt] || "") + (vc.wdh ? " · REPLAY" : "");
      if (info !== zuletztInfo) {
        zuletztInfo = info;
        alleK('[data-vc-info="kamera"]').forEach(function (e) { e.textContent = info; });
      }
      alleK('[data-vc-info="motiv"]').forEach(function (e) { e.textContent = vc.titel() || "–"; });
      alleK("select[data-vc-ziel]").forEach(function (s) {
        if (document.activeElement === s) return;
        var html = '<option value="-1">' + T.regie + "</option>" + vc.rennen.reihe.map(function (a) {
          return '<option value="' + a.idx + '">P' + a.pos + " " + a.name + "</option>";
        }).join("");
        if (html !== zielListe) { zielListe = html; s.innerHTML = html; }
        s.value = String(vc.ziel);
      });
    };
  }

  function starteAlle() { Array.prototype.forEach.call(document.querySelectorAll("[data-vcam]"), starte); }
  window.KersVcam = { starte: starte, starteAlle: starteAlle, Strecke: Strecke, strecke: strecke };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", starteAlle);
  else starteAlle();
})();
