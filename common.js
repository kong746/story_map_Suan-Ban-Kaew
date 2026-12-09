/* ใช้ร่วมกันทุกหน้า: ภาษา, ตัวช่วยจัดรูปแบบ, เรขาคณิตเส้นทาง, ไอคอน */
"use strict";
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));

const store = {
  get(k, d){ try { const v = localStorage.getItem("bankaew-" + k); return v == null ? d : JSON.parse(v); } catch(_){ return d; } },
  set(k, v){ try { localStorage.setItem("bankaew-" + k, JSON.stringify(v)); } catch(_){} }
};

/* ---------- language ---------- */
let lang = new URLSearchParams(location.search).get("lang") || store.get("lang", "th");
if (!I18N[lang]) lang = "th";
const LANGS = [["th","ไทย"],["en","EN"],["zh","中文"]];
const t = (key, vars) => {
  let s = I18N[lang][key] ?? I18N.th[key] ?? key;
  if (vars && typeof s === "string") for (const [k,v] of Object.entries(vars)) s = s.replaceAll("{" + k + "}", v);
  return s;
};
const pick = v => (v && typeof v === "object" && !Array.isArray(v)) ? (v[lang] ?? v.th) : v;
const langListeners = [];
function onLang(fn){ langListeners.push(fn); }

function applyI18n(){
  document.documentElement.lang = lang === "zh" ? "zh-Hans" : lang;
  $$("[data-i18n]").forEach(el => el.textContent = t(el.dataset.i18n));
  $$("[data-i18n-html]").forEach(el => el.innerHTML = t(el.dataset.i18nHtml));   // only our own I18N strings
  $$(".lang-switch button").forEach(b => b.classList.toggle("on", b.dataset.lang === lang));
  // carry language to links between our pages
  $$("a[data-keep-lang]").forEach(a => { const u = new URL(a.getAttribute("href"), location.href); u.searchParams.set("lang", lang); a.href = u.href; });
  langListeners.forEach(fn => fn());
}
function setLang(l){
  lang = l; store.set("lang", l);
  try { const u = new URL(location.href); u.searchParams.set("lang", l); history.replaceState(null, "", u); } catch(_){}
  applyI18n();
}
function mountLangSwitch(){
  $$(".lang-switch").forEach(box => {
    box.innerHTML = LANGS.map(([c,l]) => `<button type="button" data-lang="${c}">${l}</button>`).join("");
    box.addEventListener("click", e => { const b = e.target.closest("button[data-lang]"); if (b) setLang(b.dataset.lang); });
  });
}

/* ---------- geometry (local metres) ----------
   ROUTE = approach (one gate → parking = START) followed by the tour (parking → stop 1 → … → last stop).
   Segments [0, APPROACH_SEGS) are the approach; the rest is the tour. useApproach(i) switches the gate. */
const lat0 = APPROACH[0][0], lng0 = APPROACH[0][1];
const KX = 111320 * Math.cos(lat0 * Math.PI/180), KY = 110540;
const toXY = ll => [(ll[1]-lng0)*KX, (ll[0]-lat0)*KY];
const toLL = xy => [xy[1]/KY + lat0, xy[0]/KX + lng0];
const dist = (a,b) => { const p = toXY(a), q = toXY(b); return Math.hypot(p[0]-q[0], p[1]-q[1]); };
const pathLen = p => { let s = 0; for (let i=1;i<p.length;i++) s += dist(p[i-1], p[i]); return s; };
// how far a point is from a path (metres) — used to tell which gate's way someone is on
function offPath(ll, p){
  const q = toXY(ll); let best = Infinity;
  for (let i=0;i<p.length-1;i++){
    const a = toXY(p[i]), b = toXY(p[i+1]), dx = b[0]-a[0], dy = b[1]-a[1], L2 = dx*dx+dy*dy;
    const u = L2 ? Math.max(0, Math.min(1, ((q[0]-a[0])*dx + (q[1]-a[1])*dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(q[0]-a[0]-u*dx, q[1]-a[1]-u*dy));
  }
  return best;
}
APPROACHES.forEach(a => a.len = pathLen(a.path));

// the route in use = one gate's approach + the tour; useApproach() switches it (gate 1, gate 3, …)
let APPROACH_I = 0, ROUTE, APPROACH_SEGS, RXY, CUM, TOTAL, APPROACH_LEN, TOUR_LEN;
function useApproach(i){
  APPROACH_I = i; APPROACH = APPROACHES[i].path; ENTRY = APPROACHES[i].gateInfo;
  ROUTE = APPROACH.concat(TOUR_ROUTE.slice(1));
  APPROACH_SEGS = APPROACH.length - 1;
  RXY = ROUTE.map(toXY);
  CUM = [0];
  for (let k=1;k<RXY.length;k++) CUM.push(CUM[k-1] + Math.hypot(RXY[k][0]-RXY[k-1][0], RXY[k][1]-RXY[k-1][1]));
  TOTAL = CUM[CUM.length-1];
  APPROACH_LEN = CUM[APPROACH_SEGS];      // gate → parking (navigation only)
  TOUR_LEN = TOTAL - APPROACH_LEN;         // the tour itself
  placeStops();
}

function snapToRoute(ll, minSeg = 0, maxSeg = RXY.length-2){
  const p = toXY(ll); let best = { off: Infinity };
  for (let i=minSeg;i<=maxSeg;i++){
    const a = RXY[i], b = RXY[i+1], dx = b[0]-a[0], dy = b[1]-a[1], L2 = dx*dx+dy*dy;
    let u = L2 ? ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / L2 : 0; u = Math.max(0, Math.min(1, u));
    const x = a[0]+u*dx, y = a[1]+u*dy, off = Math.hypot(p[0]-x, p[1]-y);
    if (off < best.off) best = { off, along: CUM[i] + u*Math.sqrt(L2), xy:[x,y], seg:i };
  }
  best.ll = toLL(best.xy);
  return best;
}
function pointAt(along){
  along = Math.max(0, Math.min(TOTAL, along));
  let i = 0; while (i < CUM.length-2 && CUM[i+1] < along) i++;
  const segLen = CUM[i+1]-CUM[i] || 1, u = (along-CUM[i]) / segLen;
  return toLL([RXY[i][0] + u*(RXY[i+1][0]-RXY[i][0]), RXY[i][1] + u*(RXY[i+1][1]-RXY[i][1])]);
}
function routeUpTo(along){
  const out = []; for (let i=0;i<ROUTE.length && CUM[i] <= along;i++) out.push(ROUTE[i]);
  out.push(pointAt(along)); return out;
}
// stops are in walking order on the tour part, so each one is snapped only to the route after the previous stop
function placeStops(){ let prevSeg = APPROACH_SEGS;
  STOPS.forEach((s,i) => {
    const sn = snapToRoute([s.lat,s.lng], prevSeg);
    s.along = i === STOPS.length-1 ? TOTAL : sn.along; prevSeg = sn.seg;
    s.tourAlong = START ? dist([START.lat, START.lng], [s.lat, s.lng]) : s.along - APPROACH_LEN;   // straight distance from the parking (stops can be visited in any order)
    s.radius = s.radius || CONFIG.arriveRadius;
  });
}
useApproach(0);

const UNIT = { th:{m:"ม.",km:"กม.",min:"นาที"}, en:{m:"m",km:"km",min:"min"}, zh:{m:"米",km:"公里",min:"分钟"} };
const fmtDist = m => m < 1000 ? `${Math.round(m)} ${UNIT[lang].m}` : `${(m/1000).toFixed(2)} ${UNIT[lang].km}`;
const fmtEta  = m => `${Math.max(1, Math.round(m / (CONFIG.walkSpeedKmh*1000/60)))} ${UNIT[lang].min}`;
const fmtTime = ms => { const s = Math.floor(ms/1000), h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60;
  return (h ? h + ":" + String(m).padStart(2,"0") : m) + ":" + String(x).padStart(2,"0"); };

/* ---------- icons (inline SVG, stroke = currentColor) ---------- */
const ICON = {
  back:   '<path d="M15 5l-7 7 7 7" stroke-width="2"/>',
  chev:   '<path d="M9 5l7 7-7 7" stroke-width="2"/>',
  pin:    '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  pulse:  '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  book:   '<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/>',
  globe:  '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
  flame:  '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5.4 3.6-8 .9 1.6 1.8 2.6 3 3.2C12.6 7 13.4 5 15 3c.6 3.6 3.5 6 3.5 11 0 4.1-2.6 7-6.5 7z"/>',
  clock:  '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  ticket: '<path d="M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2z"/><path d="M12 7v10" stroke-dasharray="2 2"/>',
  shirt:  '<path d="M8 4l-4 3 2 4 2-1v10h8V10l2 1 2-4-4-3c-.5 1.5-2 2.5-4 2.5S8.5 5.5 8 4z"/>',
  phone:  '<path d="M6 4h3l1.5 4-2 1.5a10 10 0 0 0 6 6L16 13.5l4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2z"/>',
  users:  '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.8-5 5.5-5s5 2 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M16 14c2.5 0 4 1.6 4.5 4"/>',
  golf:   '<path d="M8 21V3l9 4-9 4"/><path d="M4 21c2.5-1.3 5.5-2 8-2s5.5.7 8 2"/>',
  wc:     '<circle cx="8" cy="5.5" r="1.6"/><path d="M8 9v11M5.5 9h5l-.5 6H6z"/><circle cx="16" cy="5.5" r="1.6"/><path d="M16 9l-3 7h6zM15 16v4M17 16v4"/>',
  park:   '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M10 16V8h3a2.5 2.5 0 0 1 0 5h-3"/>',
  water:  '<path d="M12 4s6 6.5 6 10.5a6 6 0 0 1-12 0C6 10.5 12 4 12 4z"/>',
  info:   '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 7.5v.5"/>',
  bench:  '<path d="M4 11h16M5 15h14M7 11V8h10v3M7 15v4M17 15v4"/>',
  access: '<circle cx="12" cy="5" r="1.6"/><path d="M12 8v6h4l2 5M12 11h4"/><path d="M9.5 11.5A5 5 0 1 0 15 19"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/>',
  quiet:  '<path d="M5 9h3l4-4v14l-4-4H5z"/><path d="M16 9l5 6M21 9l-5 6"/>',
  ban:    '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  check:  '<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="2.2"/>',
  play:   '<path d="M8 6l11 6-11 6z" fill="currentColor" stroke="none"/>',
  stop:   '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  pause:  '<path d="M9 6v12M15 6v12" stroke-width="2.4"/>',
  flag:   '<path d="M6 21V4"/><path d="M6 5h11l-2.5 4L17 13H6"/>',
  list:   '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>',
  locate: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="M12 6l2.5 6h-5z" fill="currentColor"/><path d="M12 18l-2.5-6h5z"/>',
  layers: '<path d="M12 4l9 5-9 5-9-5z"/><path d="M3 14l9 5 9-5"/>',
  route:  '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" stroke-dasharray="2 3"/>',
  sim:    '<path d="M7 5l12 7-12 7z" fill="currentColor" stroke="none"/>',
  share:  '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  photo:  '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17l5-4 4 3 3-2 4 3"/>'
};
const icon = (name, size = 22, cls = "") =>
  `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ""}</svg>`;

/* photo with fallback placeholder when images/ has no file yet */
function photoHTML(stop, cls = ""){
  return `<div class="photo ${cls}" style="--tone:${stop.tone || "#EDE4D3"}">
    <img src="${esc(stop.img)}" alt="${esc(pick(stop.title))}" loading="lazy" onerror="this.remove()">
    ${icon("photo", 26, "photo-ph")}
  </div>`;
}

/* ---------- v3 scrapbook art ---------- */
// hand-drawn wobble filters, shared by every page (added once)
(function addFilters(){
  const svg = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
    '<filter id="bk-rough"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>' +
    '<filter id="bk-wash"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="9"/><feDisplacementMap in="SourceGraphic" scale="14"/></filter></svg>';
  const put = () => document.body.insertAdjacentHTML("afterbegin", svg);
  document.body ? put() : document.addEventListener("DOMContentLoaded", put);
})();

// line drawing of the Grey Residence (cover / ready screen)
const coverArt = () => `
  <svg viewBox="0 0 280 170" class="tw-block tw-w-full tw-h-auto" role="img" aria-label="${esc(pick(STOPS[0].title))}">
    <ellipse cx="150" cy="104" rx="118" ry="50" fill="#F9DDE7" opacity=".85" filter="url(#bk-wash)"/>
    <ellipse cx="52" cy="92" rx="38" ry="40" fill="#DCE6D2" filter="url(#bk-wash)"/>
    <ellipse cx="246" cy="100" rx="30" ry="34" fill="#DCE6D2" filter="url(#bk-wash)"/>
    <g fill="none" stroke="#1E3F2F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" filter="url(#bk-rough)">
      <path d="M8 142 Q140 137 272 143"/><path d="M72 141 V98 H208 V141"/><path d="M58 99 H222 L198 84 H82 Z"/>
      <path d="M92 84 V68 H188 V84"/><path d="M80 69 L140 36 L200 69 Z"/><path d="M140 36 V28"/><path d="M122 54 Q140 46 158 54"/>
      ${[86,110,162,186].map(x => `<rect x="${x}" y="108" width="13" height="22" rx="1"/><path d="M${x+6.5} 108 V130"/>`).join("")}
      <path d="M128 141 V114 Q140 104 152 114 V141"/>
      ${[104,133,162].map(x => `<rect x="${x}" y="72" width="12" height="9"/>`).join("")}
      <path d="M120 141 H160 M116 145 H164"/>
      <path d="M50 142 V108"/><path d="M50 116 L40 106 M50 122 L60 112"/>
      <circle cx="50" cy="92" r="18"/><circle cx="36" cy="102" r="12"/><circle cx="64" cy="102" r="12"/>
      <path d="M246 142 V114"/><circle cx="246" cy="100" r="15"/><circle cx="235" cy="110" r="9"/><circle cx="257" cy="110" r="9"/>
    </g>
    <g stroke="#C24F7C" stroke-width="1.4" fill="none" stroke-linecap="round" filter="url(#bk-rough)">
      <path d="M18 150 q4-6 8 0 q4-6 8 0"/><path d="M222 152 q4-6 8 0 q4-6 8 0"/>
    </g>
  </svg>`;

// small line icon for each stop's stamp (by stop id; anything else gets a pin)
const STAMP_ART = {
  palace:      '<path d="M4 34h32M8 34V22h24v12M5 22l15-11 15 11M16 34v-7h8v7M20 11V7"/>',
  colorhouses: '<path d="M3 34h34M5 34v-9l5-5 5 5v9M15 34V22l5-5 5 5v12M25 34v-9l5-5 5 5v9"/>',
  monument:    '<path d="M11 35h18M13 35v-6h14v6M16 29v-5h8v5M20 24v-6"/><circle cx="20" cy="12" r="4"/><path d="M15 21q5-4 10 0"/>',
  penghouse:   '<path d="M4 34h32M8 34V20l12-10 12 10v14M16 34v-8h8v8M14 22h4v3h-4zM22 22h4v3h-4z"/>'
};
const stampArt = (s, size = 40) => `<svg width="${size}" height="${size}" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STAMP_ART[s.id] || '<path d="M20 34s-10-8.5-10-16a10 10 0 0 1 20 0c0 7.5-10 16-10 16z"/><circle cx="20" cy="18" r="3.5"/>'}</svg>`;

/* swipe a sheet down from anywhere on it to close it (once its content is scrolled to the top) */
function swipeToClose(el, oc){
  const body = el.querySelector(".offcanvas-body");
  let y0 = null, t0 = 0, dy = 0, dragging = false;
  el.addEventListener("touchstart", e => {
    if (e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0; dragging = false;
  }, { passive: true });
  el.addEventListener("touchmove", e => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (!dragging){
      // only take over when pulling down and the text is already at the top; otherwise it's normal scrolling
      if (dy < 8) { if (dy < -8) y0 = null; return; }
      if (body.scrollTop > 0) { y0 = null; return; }
      dragging = true; el.style.transition = "none";
    }
    e.preventDefault();
    el.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    if (!dragging) return;
    dragging = false;
    const fast = dy / Math.max(1, Date.now() - t0) > .5;          // a quick flick also closes
    el.style.transition = "transform .25s ease-out";
    if (dy > 110 || (fast && dy > 40)) { el.style.transform = "translateY(100%)"; oc.hide(); }
    else el.style.transform = "";
  };
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", end);
  el.addEventListener("hidden.bs.offcanvas", () => { el.style.transform = ""; el.style.transition = ""; });
}

/* audio guide — plays the recorded narration (stops.json "audio") for this language;
   without a recording, reads the stop text aloud with the phone's built-in voice */
let speaking = false, clip = null, playSeq = 0;   // playSeq: every start/stop bumps it, so late callbacks of an old play do nothing
let audioNote = msg => console.warn(msg);   // a page with a toast sets this to show the message
// leaving the page / switching to another app or tab: stop the voice (user: don't keep playing)
document.addEventListener("visibilitychange", () => { if (document.hidden) stopSpeech(); });
addEventListener("pagehide", stopSpeech);
addEventListener("blur", () => { if (document.hidden) stopSpeech(); });
function speak(s){
  stopSpeech();
  const src = s.audio && s.audio[lang];
  if (!src) return speakTTS(s);
  const my = ++playSeq, a = clip = new Audio(src);
  setPlaying(true);   // show "stop" at once, while the file is still loading — a second tap stops it
  // file missing → the phone voice; but only if this play was not stopped in the meantime
  // (pausing a play that is still loading rejects play() — that must NOT start the phone voice)
  const fail = () => { if (my !== playSeq) return; clip = null; speakTTS(s); };
  a.onended = () => { if (my === playSeq) setPlaying(false); };
  a.onerror = fail;
  a.play().catch(e => { if (e && e.name === "AbortError") return; fail(); });
}
const VOICE_LANG = { th:"th-TH", en:"en-US", zh:"zh-CN" };
// best phone voice for the language. Chinese voices are reported in many ways: zh-CN, zh_CN, cmn-CN, cmn-Hans-CN …
// Mandarin (mainland) first, then Taiwan; Cantonese (zh-HK / yue) only as a last resort — the text is Mandarin
function pickVoice(voices){
  const L = v => (v.lang || "").replace(/_/g, "-").toLowerCase();
  if (lang !== "zh") return voices.find(v => L(v).startsWith(VOICE_LANG[lang].slice(0, 2)));
  const zh = voices.filter(v => /^(zh|cmn|yue)\b/.test(L(v)));
  const rank = v => { const l = L(v);
    return /hk|yue|cantonese/.test(l + " " + v.name.toLowerCase()) ? 3 : /tw|hant/.test(l) ? 2 : /cn|hans|^cmn$|^zh$/.test(l) ? 0 : 1; };
  return zh.sort((a, b) => rank(a) - rank(b) || (b.localService === true) - (a.localService === true))[0];
}
function speakTTS(s){
  if (!("speechSynthesis" in window)) { setPlaying(false); audioNote(t("noVoice")); return; }
  const voice = pickVoice(speechSynthesis.getVoices());
  speechSynthesis.cancel();
  const my = playSeq;
  // speak sentence by sentence: some phones (Chrome) cut a long utterance off or never start it
  // (no look-behind regex: older iPhones cannot parse it and the whole file would fail)
  const parts = ((pick(s.title) + (lang === "zh" ? "。" : ". ") + pick(s.text)).match(/[^。！？.!?；;]+[。！？.!?；;]*/g) || []).filter(x => x.trim());
  let i = 0, started = false;
  const next = () => {
    if (my !== playSeq) return;
    if (i >= parts.length) { setPlaying(false); return; }
    const u = new SpeechSynthesisUtterance(parts[i++]);
    // no matching voice in the list (or the list is not loaded yet): still try — the phone picks one by u.lang
    u.lang = voice ? voice.lang.replace(/_/g, "-") : VOICE_LANG[lang]; if (voice) u.voice = voice; u.rate = 0.95;
    u.onstart = () => { started = true; };
    u.onend = next;
    u.onerror = e => {
      if (my !== playSeq || (e && (e.error === "interrupted" || e.error === "canceled"))) return;
      setPlaying(false);
      if (!started) audioNote(t("noVoice"));   // the phone has no voice for this language at all
    };
    speechSynthesis.speak(u);
    if (speechSynthesis.paused) speechSynthesis.resume();   // Chrome sometimes leaves the queue paused after cancel()
  };
  next(); setPlaying(true);
}
function stopSpeech(){ playSeq++; if (clip){ clip.onended = clip.onerror = null; clip.pause(); clip.removeAttribute("src"); clip.load(); clip = null; } if ("speechSynthesis" in window) speechSynthesis.cancel(); setPlaying(false); }
function setPlaying(on){
  speaking = on;
  const a = $("#audio"); if (!a) return;
  a.classList.toggle("playing", on);
  $("#bPlay").innerHTML = icon(on ? "stop" : "play", 20);
  $("#playLbl").textContent = on ? t("stopListen") : t("listen");
}

/* ---------- stop sheet content: shared by index.html (story only) and walk.html (with map buttons) ----------
   head = HTML for the top row, extra = HTML under the text, stampHTML = the "arrived" stamp (walk only) */
function stopSheetHTML(s, { head = "", extra = "", stampHTML = "" } = {}){
  return `
      <div class="grab"></div>
      <div class="tw-flex tw-justify-between tw-items-center">${head}</div>
      <div class="tw-relative tw-mx-2 tw-mt-6 tw-mb-2 tilt-r">
        <span class="tape" style="top:-12px;left:16px;transform:rotate(-8deg)"></span>
        <span class="tape g" style="top:-10px;right:12px;width:70px;transform:rotate(7deg)"></span>
        <div class="polaroid">${photoHTML(s, "stop-photo")}<div class="cap">${esc(pick(s.title).split(" · ")[0])}</div></div>
        ${stampHTML}
      </div>
      <div class="kicker tw-mt-6">${esc(pick(s.kicker))}</div>
      <h2 class="t-h1 tw-mb-3" id="stopTitle" style="color:var(--forest-dark)">${esc(pick(s.title))}</h2>
      <div class="audio tw-mb-3" id="audio">
        <button type="button" class="play" id="bPlay" aria-label="${esc(t("listen"))}">${icon("play", 20)}</button>
        <div class="tw-flex-1"><div class="t-h3" id="playLbl">${esc(t("listen"))}</div><div class="wave">${"<i></i>".repeat(28)}</div></div>
        <span class="t-small" style="color:var(--pink)">${LANGS.find(l => l[0] === lang)[1]}</span>
      </div>
      <p class="t-body tw-mb-3">${esc(pick(s.text))}</p>
      <div class="tw-flex tw-flex-wrap tw-gap-2 tw-mb-4">${(pick(s.facts)||[]).map(f => `<span class="chip">${esc(f)}</span>`).join("")}</div>
      ${s.photoTip ? `<div class="note tw-mx-1 tw-mb-5" style="transform:rotate(-1deg)">📷 ${esc(pick(s.photoTip))}</div>` : ""}
      ${extra}`;
}
