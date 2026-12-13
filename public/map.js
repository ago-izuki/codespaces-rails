// Issue #8 地図UI スターター（原型 carfree-map の画面構成をRails版に移植する土台）
// 前提: reach.json / pois.json を public/data/ に置く（#6の取り込み担当と要相談）
//   reach.json: hubs は拠点名キーのオブジェクト、セルは [lon, lat, value]
//   pois.json : [categoryId, name, lat, lon]  ← reachと緯度経度の順が逆
// フォーム要素には data-map-* 属性を付ける（index.html.erb 参照）。

const HOURS = [7, 9, 12, 15, 18, 19, 20, 21, 22];
const CATEGORIES = {
  medical: "医療", grocery: "スーパー", commercial: "商業施設",
  convenience: "コンビニ", entertainment: "娯楽", food: "飲食",
};
// 等時線 0〜30分・5分刻み6帯（原型と同じティール系グラデーション）
const BAND_COLORS = ["#0b5563", "#0e7c86", "#14a3a8", "#3fc1c9", "#7fd8dc", "#bdeef0"];

const state = { hub: "松江駅", mode: "bus", hour: 12, view: "bands", categories: new Set() };
let data = null, pois = [], map = null, layer = null, pinLayer = null, hubMarker = null;
const canvasRenderer = L.canvas();

function readQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get("hub")) state.hub = q.get("hub");
  if (q.get("mode")) state.mode = q.get("mode");
  if (HOURS.includes(Number(q.get("hour")))) state.hour = Number(q.get("hour"));
  if (q.get("view")) state.view = q.get("view");
  (q.get("cat") || "").split(",").filter((c) => CATEGORIES[c]).forEach((c) => state.categories.add(c));
}

// 原型の弱点修正1: 条件をURLクエリと同期して共有リンクを作れるようにする
function writeQuery() {
  const q = new URLSearchParams({ hub: state.hub, mode: state.mode, hour: state.hour, view: state.view });
  if (state.categories.size) q.set("cat", [...state.categories].join(","));
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

function cellsFor() {
  const hub = data.hubs[state.hub];
  if (state.mode === "bus") return hub.bus[String(state.hour)] || []; // 時刻キーは文字列
  return hub[state.mode] || []; // walk / bike / latest
}

function bandColor(value) {
  if (state.mode === "latest") {
    if (value === -1) return "#2e7d32"; // 徒歩で戻れる（最終便制約なし）
    const h = value / 60;
    return h >= 22 ? "#1565c0" : h >= 20 ? "#6a1b9a" : h >= 18 ? "#c62828" : "#ef6c00";
  }
  return BAND_COLORS[Math.min(5, Math.floor(value / 5))];
}

function drawCells() {
  layer.clearLayers();
  const cells = cellsFor();
  cells.forEach(([lon, lat, value]) => {
    if (state.mode !== "latest" && value > 30) return;
    L.circleMarker([lat, lon], {
      renderer: canvasRenderer, radius: state.view === "grid" ? 2 : 5,
      color: bandColor(value), weight: 0, fillOpacity: state.view === "grid" ? 0.9 : 0.55,
    }).addTo(layer);
  });
}

function drawPins() {
  pinLayer.clearLayers();
  if (!state.categories.size) return;
  const hub = data.hubs[state.hub];
  pois
    .filter(([cat, , lat, lon]) => state.categories.has(cat) && Math.abs(lat - hub.lat) < 0.15 && Math.abs(lon - hub.lon) < 0.2)
    .forEach(([cat, name, lat, lon]) => {
      L.marker([lat, lon]).bindPopup(`${name}（${CATEGORIES[cat]}）`).addTo(pinLayer);
    });
}

// 原型の弱点修正2: 件数の定義を画面に明記する（ピンは片道30分圏、カードは往復+滞在60分可）
function drawCounts() {
  const el = document.querySelector("[data-map-counts]");
  if (!el) return;
  if (state.mode === "latest") { el.innerHTML = "<p>凡例: 緑=歩いて戻れる / 青=22時以降も戻れる / 紫=20時台が最終 / 赤=18時台が最終</p>"; return; }
  const byCat = data.hubs[state.hub].counts[state.mode][String(state.hour)] || {};
  const rows = Object.entries(CATEGORIES).map(([id, label]) => {
    const pair = byCat[id] || [0, 0];
    return `<li>${label}: ${pair[1]}件</li>`; // [1]=往復可能な件数（[0]の意味は未確認なので使わない）
  }).join("");
  const total = Object.values(byCat).reduce((s, p) => s + (p[1] || 0), 0);
  el.innerHTML = `<p><strong>合計 ${total}件</strong>（往復＋60分滞在できる施設数）</p><ul>${rows}</ul>`;
}

function render() {
  const hub = data.hubs[state.hub];
  map.closePopup(); // 原型の弱点修正3: 起点変更時に古いポップアップを残さない
  if (hubMarker) hubMarker.remove();
  hubMarker = L.circleMarker([hub.lat, hub.lon], { radius: 10, color: "#e65100", weight: 3, fillOpacity: 0.2 })
    .bindTooltip(state.hub).addTo(map);
  document.querySelector("[data-map-hour-wrap]").style.display = state.mode === "bus" ? "" : "none";
  drawCells(); drawPins(); drawCounts(); writeQuery();
}

function bindForm() {
  document.querySelectorAll("[data-map-hub]").forEach((b) =>
    b.addEventListener("click", () => { state.hub = b.dataset.mapHub; render(); }));
  document.querySelectorAll("[data-map-mode]").forEach((b) =>
    b.addEventListener("click", () => { state.mode = b.dataset.mapMode; render(); }));
  const slider = document.querySelector("[data-map-hour]");
  slider.addEventListener("input", () => {
    state.hour = HOURS[Number(slider.value)];
    document.querySelector("[data-map-hour-label]").textContent = `${state.hour}時出発`;
    render();
  });
  document.querySelectorAll("[data-map-view]").forEach((b) =>
    b.addEventListener("click", () => { state.view = b.dataset.mapView; render(); }));
  document.querySelectorAll("[data-map-cat]").forEach((b) =>
    b.addEventListener("click", () => {
      const c = b.dataset.mapCat;
      state.categories.has(c) ? state.categories.delete(c) : state.categories.add(c);
      b.classList.toggle("active", state.categories.has(c));
      render();
    }));
}

let startedFor = null;

async function init() {
  const el = document.getElementById("map");
  if (!el || startedFor === el) return; // Turbo遷移で二重初期化しない
  startedFor = el;
  try {
    if (typeof L === "undefined") throw new Error("Leafletが読み込めていない（レイアウトのCDN2行を確認）");
    readQuery();
    const load = async (path) => {
      const r = await fetch(path);
      if (!r.ok) throw new Error(`${path} が ${r.status}（public/data/ の配置を確認）`);
      return r.json();
    };
    [data, pois] = await Promise.all([load("/data/reach.json"), load("/data/pois.json")]);
    if (!data.hubs[state.hub]) state.hub = "松江駅";
    const hub = data.hubs[state.hub];
    map = L.map(el).setView([hub.lat, hub.lon], 13);
    L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png", {
      attribution: "地理院タイル（国土地理院） / 施設データ © OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    pinLayer = L.layerGroup().addTo(map);
    bindForm();
    render();
    setTimeout(() => map.invalidateSize(), 100); // flexレイアウト確定後にサイズ再計算
  } catch (e) {
    // F12を開かなくても原因が画面で分かるようにする
    el.innerHTML = `<p style="color:#c62828; padding:1rem;">地図の初期化エラー: ${e.message}</p>`;
    console.error(e);
  }
}

// Rails標準のTurbo遷移ではDOMContentLoadedが再発火しないため両方で起動する
document.addEventListener("DOMContentLoaded", init);
document.addEventListener("turbo:load", init);
if (document.readyState !== "loading") init();