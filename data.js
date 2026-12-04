/* =====================================================================
   ตัวโหลดข้อมูล — ข้อมูลจริงอยู่ในโฟลเดอร์ data/ (ไฟล์ JSON) ดูคำอธิบายช่องต่างๆ ที่ data/README.md
   ไม่ต้องแก้ไฟล์นี้ เว้นแต่จะเพิ่ม/เปลี่ยนชื่อไฟล์ JSON

   วิธีใช้ในหน้าเว็บ:
     <script src="data.js" data-load="i18n.js common.js"></script>
     <script> BK_READY.then(function(){ ...โค้ดของหน้า... }); </script>
   data.js จะโหลด JSON ทั้งหมด → สร้างตัวแปร SITE, CONFIG, GATES, ENTRY, START, STOPS, APPROACHES, APPROACH, TOUR_ROUTE,
   ACTIVITIES, FACILITIES, VISIT → โหลดสคริปต์ใน data-load ตามลำดับ → แล้วค่อยรันโค้ดของหน้า

   ⚠ fetch ไฟล์ JSON ไม่ได้ถ้าเปิดแบบ double-click (file://) ต้องเปิดผ่านเซิร์ฟเวอร์
     เช่น GitHub Pages หรือ `npx serve` / `python -m http.server` ในโฟลเดอร์นี้
   ===================================================================== */
window.BK_READY = (function(){
  const me = document.currentScript;
  const base = me.src.replace(/[^/]*$/, "");            // โฟลเดอร์เดียวกับ data.js
  const after = (me.dataset.load || "").split(/\s+/).filter(Boolean);
  const v = "?v=" + Date.now();                          // กันเบราว์เซอร์จำ JSON เก่าหลังแก้ไฟล์

  const getJSON = f => fetch(base + "data/" + f + v).then(r => {
    if (!r.ok) throw new Error(f + " (" + r.status + ")");
    return r.json().catch(e => { throw new Error(f + " — JSON ผิดรูปแบบ: " + e.message); });
  });
  const loadScript = src => new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = base + src + v;                            // v = กันเบราว์เซอร์จำ common.js / i18n.js เก่า
    s.onload = ok;
    s.onerror = () => fail(new Error("โหลด " + src + " ไม่ได้"));
    document.head.appendChild(s);
  });
  const showError = err => {
    console.error("[BK data]", err);
    const put = () => {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;inset:auto 12px 12px 12px;z-index:99999;padding:14px 16px;border-radius:14px;background:#C24F7C;color:#fff;font:15px/1.5 sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)";
      box.textContent = location.protocol === "file:"
        ? "โหลดข้อมูลไม่ได้: เปิดไฟล์แบบ double-click (file://) อ่าน JSON ไม่ได้ — ให้เปิดผ่านเซิร์ฟเวอร์ เช่น GitHub Pages หรือ python -m http.server"
        : "โหลดข้อมูลไม่ได้: " + err.message;
      document.body.appendChild(box);
    };
    document.body ? put() : addEventListener("DOMContentLoaded", put);
  };

  const ready = Promise.all(["site.json", "stops.json", "routes.json", "activities.json", "facilities.json", "visit.json"].map(getJSON))
    .then(([site, stops, routes, activities, facilities, visit]) => {
      // ทางเข้าได้หลายประตู: GATES (site.json → gates) · APPROACHES (routes.json → approaches) เส้นละ 1 ทางจากประตูไปที่จอดรถ
      const gates = site.gates || [Object.assign({ id: "gate1" }, site.entry)];
      const approaches = (routes.approaches || [{ id: "gate1", gate: gates[0].id, path: routes.approach }])
        .map(a => Object.assign({}, a, { gateInfo: gates.find(g => g.id === a.gate) || gates[0] }));
      Object.assign(window, {
        SITE: site.site, CONFIG: site.config, GATES: gates, ENTRY: gates[0], START: site.start,
        STOPS: stops, APPROACHES: approaches, APPROACH: approaches[0].path, TOUR_ROUTE: routes.tour,
        ACTIVITIES: activities, FACILITIES: facilities, VISIT: visit
      });
      return after.reduce((p, src) => p.then(() => loadScript(src)), Promise.resolve());
    });
  ready.catch(showError);
  return ready;
})();
