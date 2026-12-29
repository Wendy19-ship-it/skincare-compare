"use strict";
/* 《护肤品对比》PWA — data lives only in this phone's localStorage.
   No product records are baked into the code; the app ships empty. */

var STORAGE_KEY = "skincare-compare-pwa:v1";
var BACKUP_APP = "skincare-compare-pwa";
var BACKUP_VERSION = 1;

var STATUSES = {
  inuse: "使用中",
  unopened: "未开封",
  wishlist: "想买",
  finished: "已用完",
  idle: "闲置"
};
var REPURCHASE = {
  yes: "确定回购",
  maybe: "可能回购",
  no: "不回购",
  undecided: "未定"
};
var SCORE_FIELDS = [
  { key: "scoreFresh", label: "清爽度", hint: "越高越清爽" },
  { key: "scoreMoisture", label: "保湿", hint: "越高越保湿" },
  { key: "scoreIrritation", label: "刺激", hint: "越低越温和" },
  { key: "scorePilling", label: "搓泥", hint: "越低越不搓泥" },
  { key: "scoreEffect", label: "效果", hint: "越高越有效" }
];

/* ---------------- pure logic (also exercised by node tests) ---------------- */

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

function parseDateStr(s) {
  if (!s || typeof s !== "string") return null;
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

function addMonths(date, months) {
  var d = new Date(date.getFullYear(), date.getMonth() + months, 1);
  var lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(date.getDate(), lastDay));
  return d;
}

function formatDateStr(d) {
  if (!d) return "";
  var mm = String(d.getMonth() + 1).padStart(2, "0");
  var dd = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + mm + "-" + dd;
}

/* Effective expiry = earlier of labelled expiry and openedDate + PAO months. */
function effectiveExpiry(p) {
  var candidates = [];
  var labelled = parseDateStr(p.expiryDate);
  if (labelled) candidates.push(labelled);
  var opened = parseDateStr(p.openedDate);
  var pao = numOrNull(p.paoMonths);
  if (opened && pao !== null && pao > 0) candidates.push(addMonths(opened, pao));
  if (!candidates.length) return null;
  return new Date(Math.min.apply(null, candidates.map(function (d) { return d.getTime(); })));
}

function daysUntil(date, today) {
  var t = today ? new Date(today.getFullYear(), today.getMonth(), today.getDate())
                : (function () { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); })();
  return Math.round((date.getTime() - t.getTime()) / 86400000);
}

/* 30-day reminder: includes already-expired, excludes wishlist & finished. */
function isExpiringSoon(p, today) {
  if (p.status === "wishlist" || p.status === "finished") return false;
  var eff = effectiveExpiry(p);
  if (!eff) return false;
  return daysUntil(eff, today) <= 30;
}

function unitPrices(p) {
  var price = numOrNull(p.price);
  var cap = numOrNull(p.capacity);
  var gift = numOrNull(p.giftCapacity) || 0;
  if (price === null || !cap || cap <= 0) return { base: null, withGift: null };
  return {
    base: price / cap,
    withGift: price / (cap + gift)
  };
}

/* Composite: mean of 清爽/保湿/效果/(6-刺激)/(6-搓泥) over scored (>0) fields. */
function compositeScore(p) {
  var parts = [];
  if (p.scoreFresh > 0) parts.push(p.scoreFresh);
  if (p.scoreMoisture > 0) parts.push(p.scoreMoisture);
  if (p.scoreEffect > 0) parts.push(p.scoreEffect);
  if (p.scoreIrritation > 0) parts.push(6 - p.scoreIrritation);
  if (p.scorePilling > 0) parts.push(6 - p.scorePilling);
  if (!parts.length) return null;
  return parts.reduce(function (a, b) { return a + b; }, 0) / parts.length;
}

/* Total spend excludes wishlist items. */
function totalSpend(products) {
  return products.reduce(function (sum, p) {
    if (p.status === "wishlist") return sum;
    var price = numOrNull(p.price);
    return sum + (price === null ? 0 : price);
  }, 0);
}

function splitIngredients(s) {
  if (!s) return [];
  return String(s).split(/[、，,;；\n]/).map(function (x) { return x.trim(); })
    .filter(function (x) { return x.length > 0; });
}

function normalizeProduct(raw) {
  raw = raw || {};
  function str(v) { return v === null || v === undefined ? "" : String(v); }
  function score(v) {
    var n = Math.round(Number(v) || 0);
    return Math.max(0, Math.min(5, n));
  }
  return {
    id: str(raw.id) || ("p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)),
    brand: str(raw.brand).trim(),
    name: str(raw.name).trim(),
    category: str(raw.category).trim(),
    price: numOrNull(raw.price),
    capacity: numOrNull(raw.capacity),
    capacityUnit: raw.capacityUnit === "g" ? "g" : "ml",
    giftCapacity: numOrNull(raw.giftCapacity),
    purchaseDate: str(raw.purchaseDate),
    openedDate: str(raw.openedDate),
    expiryDate: str(raw.expiryDate),
    paoMonths: numOrNull(raw.paoMonths),
    status: STATUSES[raw.status] ? raw.status : "inuse",
    keyIngredients: str(raw.keyIngredients),
    fullIngredients: str(raw.fullIngredients),
    scoreFresh: score(raw.scoreFresh),
    scoreMoisture: score(raw.scoreMoisture),
    scoreIrritation: score(raw.scoreIrritation),
    scorePilling: score(raw.scorePilling),
    scoreEffect: score(raw.scoreEffect),
    repurchase: REPURCHASE[raw.repurchase] ? raw.repurchase : "undecided",
    feelNote: str(raw.feelNote),
    imageUrl: str(raw.imageUrl)
  };
}

function makeBackup(products, now) {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: (now || new Date()).toISOString(),
    products: products.map(normalizeProduct)
  };
}

/* Returns {ok:true, products:[...]} or {ok:false, error:"..."}. */
function validateBackup(data) {
  if (!data || typeof data !== "object") return { ok: false, error: "这个文件不是有效的备份文件。" };
  if (data.app !== BACKUP_APP) return { ok: false, error: "这个文件不是《护肤品对比》的备份，导入已取消。" };
  if (data.version !== BACKUP_VERSION) return { ok: false, error: "备份版本不匹配（文件是 v" + data.version + "，应用需要 v" + BACKUP_VERSION + "）。" };
  if (!Array.isArray(data.products)) return { ok: false, error: "备份里没有产品列表，导入已取消。" };
  var products = data.products.map(normalizeProduct).filter(function (p) { return p.name; });
  return { ok: true, products: products };
}

function mergeProducts(existing, incoming) {
  var byId = {};
  var order = [];
  existing.forEach(function (p) { byId[p.id] = p; order.push(p.id); });
  incoming.forEach(function (p) {
    if (!byId[p.id]) order.push(p.id);
    byId[p.id] = p;
  });
  return order.map(function (id) { return byId[id]; });
}

/* Built-in default product photos, matched by brand + name keywords.
   Records imported from elsewhere may have an empty imageUrl; these public
   product photos fill in automatically so no re-import is needed.
   A user-set imageUrl always wins, and the brand-initial avatar remains
   the fallback if a photo fails to load. Most specific entries first. */
var DEFAULT_PRODUCT_IMAGES = [
  { brand: "玉泽", keywords: ["油敏霜", "清透保湿霜"],
    url: "https://down-my.img.susercontent.com/file/sg-11134201-7qvfu-lhit2eol2vnx19" },
  { brand: "玉泽", keywords: ["神经酰胺调理乳", "调理乳"],
    url: "https://img06.weeecdn.com/item/image/358/253/5C894BA5FE6E7CD3.png.jpeg" },
  { brand: "优斐斯", keywords: ["3%", "3％"],
    url: "https://cdn.yamibuy.net/item/6109b8340c0a8dab8bc7f566b931babd_757x757.webp" },
  { brand: "理肤泉", keywords: ["安心乳"],
    url: "https://down-sg.img.susercontent.com/file/sg-11134201-7renp-m8ohfthns7nk6e@resize_w1920_nl.webp" },
  { brand: "雅漾", keywords: ["特护乳", "舒缓保湿乳"],
    url: "https://pic.taiwanren.cc/pchomepic/DDAFVF/DDAFS9-A900GLHUJ/000002_1692672799.jpg" },
  { brand: "冰溪", keywords: ["皮肤屏障修护乳", "修护乳"],
    url: "https://img.alicdn.com/bao/uploaded/O1CN01zVJRww1Dal1tzVVmK_!!6000000000233-0-yinhe.jpg" },
  { brand: "优色林", keywords: ["舒安霜"],
    url: "https://m.media-amazon.com/images/I/51OFc538sEL._SL1180_.jpg" }
];

function defaultProductImage(p) {
  var brand = (p && p.brand ? String(p.brand) : "").trim();
  var name = (p && p.name ? String(p.name) : "").trim();
  if (!brand || !name) return "";
  for (var i = 0; i < DEFAULT_PRODUCT_IMAGES.length; i++) {
    var entry = DEFAULT_PRODUCT_IMAGES[i];
    if (brand !== entry.brand &&
        brand.indexOf(entry.brand) === -1 &&
        entry.brand.indexOf(brand) === -1) continue;
    for (var j = 0; j < entry.keywords.length; j++) {
      if (name.indexOf(entry.keywords[j]) !== -1) return entry.url;
    }
  }
  return "";
}

/* The photo to render: the user's own imageUrl first, then the default. */
function resolvedImageUrl(p) {
  if (p && p.imageUrl) return p.imageUrl;
  return defaultProductImage(p);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    STATUSES: STATUSES, REPURCHASE: REPURCHASE, SCORE_FIELDS: SCORE_FIELDS,
    parseDateStr: parseDateStr, addMonths: addMonths, formatDateStr: formatDateStr,
    effectiveExpiry: effectiveExpiry, daysUntil: daysUntil, isExpiringSoon: isExpiringSoon,
    unitPrices: unitPrices, compositeScore: compositeScore, totalSpend: totalSpend,
    splitIngredients: splitIngredients, normalizeProduct: normalizeProduct,
    makeBackup: makeBackup, validateBackup: validateBackup, mergeProducts: mergeProducts,
    DEFAULT_PRODUCT_IMAGES: DEFAULT_PRODUCT_IMAGES,
    defaultProductImage: defaultProductImage, resolvedImageUrl: resolvedImageUrl
  };
}

/* ---------------- browser app ---------------- */
if (typeof document !== "undefined") {
(function () {
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    products: load(),
    search: "",
    filter: "all", /* all | status key | expiring | repurchase */
    sort: "default",
    selected: new Set()
  };

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeProduct);
    } catch (e) { return []; }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.products));
      return true;
    } catch (e) {
      toast("保存失败：手机存储空间可能不够，试着移除大照片或先导出备份。");
      return false;
    }
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function money(n) {
    if (n === null || n === undefined) return "—";
    return "¥" + Number(n).toFixed(2).replace(/\.00$/, "");
  }
  function unitText(v, unit) {
    return v === null ? "—" : "¥" + v.toFixed(2) + "/" + unit;
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3400);
  }

  /* ---------- filtering / sorting ---------- */
  function matchesFilter(p) {
    if (state.filter === "all") return true;
    if (state.filter === "expiring") return isExpiringSoon(p);
    if (state.filter === "repurchase") return p.repurchase === "yes";
    return p.status === state.filter;
  }
  function matchesSearch(p) {
    if (!state.search) return true;
    var hay = [p.brand, p.name, p.category, p.keyIngredients, p.fullIngredients]
      .join(" ").toLowerCase();
    return hay.indexOf(state.search.toLowerCase()) !== -1;
  }
  function visibleProducts() {
    var list = state.products.filter(function (p) { return matchesFilter(p) && matchesSearch(p); });
    var by = {
      unitAsc: function (a, b) {
        var ua = unitPrices(a).withGift, ub = unitPrices(b).withGift;
        if (ua === null && ub === null) return 0;
        if (ua === null) return 1;
        if (ub === null) return -1;
        return ua - ub;
      },
      expiryAsc: function (a, b) {
        var ea = effectiveExpiry(a), eb = effectiveExpiry(b);
        if (!ea && !eb) return 0;
        if (!ea) return 1;
        if (!eb) return -1;
        return ea - eb;
      },
      scoreDesc: function (a, b) {
        var sa = compositeScore(a), sb = compositeScore(b);
        if (sa === null && sb === null) return 0;
        if (sa === null) return 1;
        if (sb === null) return -1;
        return sb - sa;
      },
      purchaseDesc: function (a, b) {
        var da = parseDateStr(a.purchaseDate), db = parseDateStr(b.purchaseDate);
        if (!da && !db) return 0;
        if (!da) return 1;
        if (!db) return -1;
        return db - da;
      }
    };
    if (by[state.sort]) list = list.slice().sort(by[state.sort]);
    return list;
  }

  /* ---------- overview ---------- */
  function renderOverview() {
    var ps = state.products;
    var count = function (fn) { return ps.filter(fn).length; };
    var cards = [
      { key: "all", cls: "total", value: money(totalSpend(ps)), label: "总花费（不含「想买」）· 点这里看全部" },
      { key: "inuse", value: count(function (p) { return p.status === "inuse"; }), label: "使用中" },
      { key: "unopened", value: count(function (p) { return p.status === "unopened"; }), label: "未开封" },
      { key: "wishlist", value: count(function (p) { return p.status === "wishlist"; }), label: "想买" },
      { key: "expiring", cls: "warn", value: count(function (p) { return isExpiringSoon(p); }), label: "30 天内到期" },
      { key: "repurchase", cls: "wide", value: count(function (p) { return p.repurchase === "yes"; }), label: "确定回购" }
    ];
    $("overviewGrid").innerHTML = cards.map(function (c) {
      var pressed = state.filter === c.key;
      return '<button type="button" class="overview-card ' + (c.cls || "") + '" data-filter="' + c.key +
        '" aria-pressed="' + pressed + '">' +
        '<span class="ov-value">' + esc(c.value) + "</span>" +
        '<span class="ov-label">' + esc(c.label) + "</span></button>";
    }).join("");

    var rep = ps.filter(function (p) { return p.repurchase === "yes"; });
    $("repurchaseBox").innerHTML = rep.length
      ? '<div class="repurchase-box"><h3>确定回购清单</h3><ul>' +
        rep.map(function (p) {
          return "<li>" + esc((p.brand ? p.brand + " " : "") + p.name) + "</li>";
        }).join("") + "</ul></div>"
      : "";
  }

  function renderChips() {
    var chips = [{ key: "all", label: "全部" }].concat(
      Object.keys(STATUSES).map(function (k) { return { key: k, label: STATUSES[k] }; })
    );
    $("statusChips").innerHTML = chips.map(function (c) {
      var n = c.key === "all" ? state.products.length
        : state.products.filter(function (p) { return p.status === c.key; }).length;
      return '<button type="button" class="chip" data-chip="' + c.key +
        '" aria-pressed="' + (state.filter === c.key) + '">' + c.label +
        ' <span class="chip-count">' + n + "</span></button>";
    }).join("");
  }

  /* ---------- cards ---------- */
  function avatarHtml(p) {
    var initial = esc((p.brand || p.name || "护").trim().charAt(0) || "护");
    var src = resolvedImageUrl(p);
    var img = src
      ? '<img src="' + esc(src) + '" alt="" loading="lazy" onerror="this.remove()">'
      : "";
    return '<div class="avatar" aria-hidden="true">' + initial + img + "</div>";
  }

  function expiryBadge(p) {
    var eff = effectiveExpiry(p);
    if (!eff) return "";
    var days = daysUntil(eff);
    if (p.status === "wishlist" || p.status === "finished") {
      return '<span class="expiry-badge expiry-ok">有效期至 ' + formatDateStr(eff) + "</span>";
    }
    if (days < 0) return '<span class="expiry-badge expiry-soon">已过期 ' + (-days) + " 天</span>";
    if (days === 0) return '<span class="expiry-badge expiry-soon">今天到期</span>';
    if (days <= 30) return '<span class="expiry-badge expiry-soon">还剩 ' + days + " 天到期</span>";
    return '<span class="expiry-badge expiry-ok">还剩 ' + days + " 天</span>";
  }

  function cardHtml(p) {
    var units = unitPrices(p);
    var gift = numOrNull(p.giftCapacity);
    var capText = p.capacity ? (p.capacity + p.capacityUnit) : "容量未填";
    if (gift) capText += " + 赠品 " + gift + p.capacityUnit;
    var unitLine = "";
    if (units.base !== null) {
      unitLine = gift
        ? "正装单价 " + unitText(units.base, p.capacityUnit) +
          " · 含赠品实际单价 " + unitText(units.withGift, p.capacityUnit)
        : "单价 " + unitText(units.base, p.capacityUnit);
    }
    var ingredients = splitIngredients(p.keyIngredients);
    var comp = compositeScore(p);
    var anyScore = SCORE_FIELDS.some(function (f) { return p[f.key] > 0; });
    var dates = [];
    if (p.purchaseDate) dates.push("购入 " + p.purchaseDate);
    if (p.openedDate) dates.push("开封 " + p.openedDate);
    if (p.paoMonths) dates.push("开封后 " + p.paoMonths + " 个月");
    var selected = state.selected.has(p.id);

    return '<article class="card' + (selected ? " selected" : "") + '" data-id="' + esc(p.id) + '">' +
      '<div class="card-top">' + avatarHtml(p) +
        '<div class="card-head-text">' +
          (p.brand ? '<div class="card-brand">' + esc(p.brand) + "</div>" : "") +
          '<div class="card-name">' + esc(p.name) + "</div>" +
          (p.category ? '<div class="card-meta">' + esc(p.category) + "</div>" : "") +
        "</div>" +
        '<span class="tag tag-' + p.status + '">' + STATUSES[p.status] + "</span>" +
      "</div>" +
      (ingredients.length
        ? '<div class="ingredient-chips">' + ingredients.map(function (i) {
            return "<span>" + esc(i) + "</span>";
          }).join("") + "</div>"
        : "") +
      '<div class="price-line"><span class="price-main">' + money(p.price) + "</span>" +
        '<span class="price-sub">' + esc(capText) + "</span></div>" +
      (unitLine ? '<div class="unit-line">' + esc(unitLine) + "</div>" : "") +
      (dates.length || effectiveExpiry(p)
        ? '<div class="card-dates">' + dates.map(function (d) { return "<span>" + esc(d) + "</span>"; }).join("") +
          expiryBadge(p) + "</div>"
        : "") +
      (anyScore
        ? '<div class="score-summary"><span class="composite">综合 ' +
          (comp === null ? "未评分" : comp.toFixed(1)) + " 分</span>" +
          '<div class="score-grid">' + SCORE_FIELDS.map(function (f) {
            return '<div><div class="sg-label">' + f.label + '</div><div class="sg-value">' +
              (p[f.key] > 0 ? p[f.key] : "—") + "</div></div>";
          }).join("") + "</div></div>"
        : '<div class="score-summary"><span class="composite">未评分</span></div>') +
      (p.feelNote ? '<p class="feel-note">' + esc(p.feelNote) + "</p>" : "") +
      '<div class="card-tags"><span class="tag ' +
        (p.repurchase === "yes" ? "tag-repurchase" : "tag-plain") + '">' +
        REPURCHASE[p.repurchase] + "</span></div>" +
      (p.fullIngredients
        ? '<details class="full-ingredients"><summary>完整成分表</summary><p>' +
          esc(p.fullIngredients) + "</p></details>"
        : "") +
      '<div class="card-actions">' +
        '<button type="button" class="btn btn-ghost btn-compare" data-action="compare" aria-pressed="' + selected + '">' +
          (selected ? "✓ 已加入对比" : "加入对比") + "</button>" +
        '<button type="button" class="btn btn-ghost" data-action="edit">编辑</button>' +
        '<button type="button" class="btn btn-ghost btn-danger-ghost" data-action="delete">删除</button>' +
      "</div></article>";
  }

  var FILTER_NAMES = {
    inuse: "使用中", unopened: "未开封", wishlist: "想买",
    finished: "已用完", idle: "闲置",
    expiring: "30 天内到期", repurchase: "确定回购"
  };

  function renderCards() {
    var list = visibleProducts();
    $("resultCount").textContent = state.products.length
      ? "显示 " + list.length + " / " + state.products.length + " 件" : "";
    if (!state.products.length) {
      $("cardList").innerHTML =
        '<div class="empty-state">' +
        '<span class="empty-leaf"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 4 13c0-4 3-8 8-9 3-.6 6-.5 8-.5-.1 2-.4 5-1.4 8C17.2 15.6 14.5 20 11 20Z"/><path d="M4 21c1-4 4-8 8-11"/></svg></span>' +
        "<h3>这里还空空的</h3>" +
        "<p>把第一件护肤品记下来吧，或者导入之前导出的备份文件，记录就会回到这里。所有数据只存在这台手机里。</p>" +
        '<button type="button" class="btn btn-primary" id="emptyAdd">添加第一件</button>' +
        '<button type="button" class="btn btn-ghost" id="emptyImport">导入备份</button>' +
        "</div>";
      $("emptyAdd").addEventListener("click", function () { openForm(null); });
      $("emptyImport").addEventListener("click", function () { $("importFile").click(); });
      return;
    }
    if (!list.length) {
      var reason = state.search
        ? "没有找到和「" + state.search + "」相关的记录。"
        : "「" + (FILTER_NAMES[state.filter] || "当前筛选") + "」下面暂时没有记录。";
      $("cardList").innerHTML =
        '<div class="empty-state"><h3>没有符合的记录</h3><p>' + esc(reason) +
        "你的记录都还在，只是被筛选挡住了。</p>" +
        '<button type="button" class="btn btn-primary" id="showAllBtn">一键看全部</button></div>';
      $("showAllBtn").addEventListener("click", showAll);
      return;
    }
    $("cardList").innerHTML = list.map(cardHtml).join("");
  }

  function showAll() {
    state.filter = "all";
    state.search = "";
    $("searchInput").value = "";
    render();
  }

  function renderTray() {
    var n = state.selected.size;
    $("compareTray").hidden = n === 0;
    $("trayText").textContent = "已选 " + n + " 件" + (n === 1 ? "（再选一件更好比）" : "");
  }

  function render() {
    renderOverview();
    renderChips();
    renderCards();
    renderTray();
  }

  /* ---------- comparison ---------- */
  function selectedProducts() {
    return state.products.filter(function (p) { return state.selected.has(p.id); });
  }

  function renderCompare() {
    var all = state.products;
    $("comparePicker").innerHTML = all.map(function (p) {
      var on = state.selected.has(p.id);
      return '<button type="button" class="chip" data-pick="' + esc(p.id) + '" aria-pressed="' + on + '">' +
        (on ? "✓ " : "") + esc((p.brand ? p.brand + " " : "") + p.name) + "</button>";
    }).join("") || '<p class="section-note">还没有记录，先回去添加几件再来对比。</p>';

    var items = selectedProducts();
    $("compareCount").textContent = items.length ? "· " + items.length + " 件" : "";
    if (!items.length) {
      $("compareContent").innerHTML =
        '<div class="empty-state"><h3>还没选要对比的</h3>' +
        "<p>点上面的名字加入对比，选几件都可以，没有上限。</p></div>";
      return;
    }

    /* badges */
    var bestUnit = null, soonest = null, bestScore = null;
    items.forEach(function (p) {
      var u = unitPrices(p).withGift;
      if (u !== null && (bestUnit === null || u < bestUnit)) bestUnit = u;
      if (p.status !== "wishlist" && p.status !== "finished") {
        var eff = effectiveExpiry(p);
        if (eff && (soonest === null || eff < soonest)) soonest = eff;
      }
      var c = compositeScore(p);
      if (c !== null && (bestScore === null || c > bestScore)) bestScore = c;
    });
    function badges(p) {
      var out = [];
      var u = unitPrices(p).withGift;
      if (items.length > 1 && u !== null && bestUnit !== null && Math.abs(u - bestUnit) < 1e-9)
        out.push('<span class="badge">最划算</span>');
      var eff = effectiveExpiry(p);
      if (items.length > 1 && eff && soonest && eff.getTime() === soonest.getTime() &&
          p.status !== "wishlist" && p.status !== "finished")
        out.push('<span class="badge">先用它</span>');
      var c = compositeScore(p);
      if (items.length > 1 && c !== null && bestScore !== null && Math.abs(c - bestScore) < 1e-9)
        out.push('<span class="badge">评分最高</span>');
      return out.join("");
    }

    function row(label, fn) {
      return '<tr><th class="metric" scope="row">' + label + "</th>" +
        items.map(function (p) { return "<td>" + fn(p) + "</td>"; }).join("") + "</tr>";
    }
    function dateOrDash(s) { return s ? esc(s) : "—"; }

    var rows = [
      row("状态", function (p) { return STATUSES[p.status]; }),
      row("品类", function (p) { return esc(p.category || "—"); }),
      row("到手价", function (p) { return money(p.price); }),
      row("正装容量", function (p) { return p.capacity ? p.capacity + p.capacityUnit : "—"; }),
      row("赠品容量", function (p) { return p.giftCapacity ? p.giftCapacity + p.capacityUnit : "—"; }),
      row("总容量", function (p) {
        return p.capacity ? (p.capacity + (p.giftCapacity || 0)) + p.capacityUnit : "—";
      }),
      row("正装单价", function (p) { return unitText(unitPrices(p).base, p.capacityUnit); }),
      row("含赠品单价", function (p) { return unitText(unitPrices(p).withGift, p.capacityUnit); }),
      row("购入日期", function (p) { return dateOrDash(p.purchaseDate); }),
      row("开封日期", function (p) { return dateOrDash(p.openedDate); }),
      row("标注有效期", function (p) { return dateOrDash(p.expiryDate); }),
      row("开封后可用", function (p) { return p.paoMonths ? p.paoMonths + " 个月" : "—"; }),
      row("实际到期", function (p) {
        var eff = effectiveExpiry(p);
        if (!eff) return "—";
        var days = daysUntil(eff);
        var suffix = p.status === "wishlist" || p.status === "finished" ? ""
          : days < 0 ? "（已过期 " + (-days) + " 天）"
          : days === 0 ? "（今天到期）" : "（还剩 " + days + " 天）";
        return formatDateStr(eff) + suffix;
      })
    ];
    SCORE_FIELDS.forEach(function (f) {
      rows.push(row(f.label, function (p) { return p[f.key] > 0 ? p[f.key] + " / 5" : "未评"; }));
    });
    rows.push(row("综合分", function (p) {
      var c = compositeScore(p);
      return c === null ? "未评分" : c.toFixed(1) + " / 5";
    }));
    rows.push(row("回购意愿", function (p) { return REPURCHASE[p.repurchase]; }));
    rows.push(row("关键成分", function (p) {
      var list = splitIngredients(p.keyIngredients);
      return list.length ? esc(list.join("、")) : "—";
    }));
    rows.push(row("使用感备注", function (p) { return esc(p.feelNote || "—"); }));

    var head = '<tr><th class="metric" scope="col">项目</th>' + items.map(function (p) {
      return '<th scope="col"><div class="compare-head-cell">' + avatarHtml(p) +
        '<div class="ch-brand">' + esc(p.brand || "") + "</div>" +
        '<div class="ch-name">' + esc(p.name) + "</div>" + badges(p) +
        '<br><button type="button" class="remove-btn" data-remove="' + esc(p.id) + '">移出对比</button>' +
        "</div></th>";
    }).join("") + "</tr>";

    /* shared vs unique key ingredients */
    var counts = {};
    items.forEach(function (p) {
      var seen = {};
      splitIngredients(p.keyIngredients).forEach(function (i) {
        if (!seen[i]) { counts[i] = (counts[i] || 0) + 1; seen[i] = true; }
      });
    });
    var shared = Object.keys(counts).filter(function (i) { return counts[i] >= 2; });
    var analysis = '<div class="ingredient-analysis"><h3>成分小结</h3>' +
      "<h4>共同成分</h4>" +
      (shared.length
        ? '<div class="ingredient-chips">' + shared.map(function (i) {
            return "<span>" + esc(i) + "</span>";
          }).join("") + "</div>"
        : '<p class="none-note">这几件没有重叠的关键成分（或还没填关键成分）。</p>') +
      items.map(function (p) {
        var unique = splitIngredients(p.keyIngredients).filter(function (i) { return counts[i] === 1; });
        return "<h4>" + esc((p.brand ? p.brand + " " : "") + p.name) + " 独有</h4>" +
          (unique.length
            ? '<div class="ingredient-chips">' + unique.map(function (i) {
                return "<span>" + esc(i) + "</span>";
              }).join("") + "</div>"
            : '<p class="none-note">没有独有的关键成分。</p>');
      }).join("") + "</div>";

    $("compareContent").innerHTML =
      '<div class="table-scroll"><table class="compare"><thead>' + head +
      "</thead><tbody>" + rows.join("") + "</tbody></table></div>" + analysis;
  }

  /* ---------- form ---------- */
  var formState = { editingId: null, page: 0, dirty: false, imageUrl: "", scores: {}, repurchase: "undecided" };

  function buildScoreRows() {
    $("scoreRows").innerHTML = SCORE_FIELDS.map(function (f) {
      return '<div class="score-row"><div class="score-label"><span>' + f.label +
        '</span><span class="score-hint">' + f.hint + "</span></div>" +
        '<div class="score-pills" data-score="' + f.key + '">' +
        [0, 1, 2, 3, 4, 5].map(function (v) {
          return '<button type="button" class="score-pill" data-value="' + v +
            '" aria-pressed="false" aria-label="' + f.label + " " + (v === 0 ? "未评分" : v + " 分") + '">' +
            (v === 0 ? "未评" : v) + "</button>";
        }).join("") + "</div></div>";
    }).join("");
  }
  function buildRepurchaseChips() {
    $("repurchaseChips").innerHTML = Object.keys(REPURCHASE).map(function (k) {
      return '<button type="button" class="chip" data-repurchase="' + k +
        '" aria-pressed="false">' + REPURCHASE[k] + "</button>";
    }).join("");
  }
  function paintScores() {
    document.querySelectorAll(".score-pills").forEach(function (group) {
      var key = group.getAttribute("data-score");
      group.querySelectorAll(".score-pill").forEach(function (btn) {
        btn.setAttribute("aria-pressed", String(Number(btn.getAttribute("data-value")) === (formState.scores[key] || 0)));
      });
    });
  }
  function paintRepurchase() {
    document.querySelectorAll("[data-repurchase]").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-repurchase") === formState.repurchase));
    });
  }
  function paintPhoto() {
    var box = $("photoPreview");
    box.innerHTML = formState.imageUrl
      ? '<img src="' + esc(formState.imageUrl) + '" alt="" onerror="this.remove()">'
      : '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m5 19 5-5 3 3 3-3 3 3"/></svg>';
    $("photoRemove").hidden = !formState.imageUrl;
  }

  function gotoPage(page) {
    formState.page = Math.max(0, Math.min(2, page));
    document.querySelectorAll(".form-page").forEach(function (el) {
      el.hidden = Number(el.getAttribute("data-page")) !== formState.page;
    });
    document.querySelectorAll(".form-tab").forEach(function (tab) {
      tab.setAttribute("aria-selected", String(Number(tab.getAttribute("data-page")) === formState.page));
    });
    $("formPrev").disabled = formState.page === 0;
    $("formNext").disabled = formState.page === 2;
    $("formBody").scrollTop = 0;
  }

  function setField(id, value) { $(id).value = value === null || value === undefined ? "" : value; }

  function openForm(product) {
    formState.editingId = product ? product.id : null;
    formState.dirty = false;
    formState.scores = {};
    SCORE_FIELDS.forEach(function (f) { formState.scores[f.key] = product ? product[f.key] : 0; });
    formState.repurchase = product ? product.repurchase : "undecided";
    formState.imageUrl = product ? product.imageUrl : "";
    $("formTitle").textContent = product ? "编辑护肤品" : "添加护肤品";
    $("formHint").hidden = true;
    var p = product || {};
    setField("f-brand", p.brand); setField("f-name", p.name);
    setField("f-category", p.category); setField("f-status", p.status || "inuse");
    setField("f-price", p.price); setField("f-capacity", p.capacity);
    setField("f-capacityUnit", p.capacityUnit || "ml");
    setField("f-giftCapacity", p.giftCapacity);
    setField("f-purchaseDate", p.purchaseDate); setField("f-openedDate", p.openedDate);
    setField("f-expiryDate", p.expiryDate); setField("f-paoMonths", p.paoMonths);
    setField("f-keyIngredients", p.keyIngredients);
    setField("f-fullIngredients", p.fullIngredients);
    setField("f-feelNote", p.feelNote);
    setField("f-imageUrl", (p.imageUrl && p.imageUrl.indexOf("data:") !== 0) ? p.imageUrl : "");
    paintScores(); paintRepurchase(); paintPhoto();
    gotoPage(0);
    $("formView").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeForm() {
    $("formView").hidden = true;
    document.body.style.overflow = "";
  }

  function collectForm() {
    var urlField = $("f-imageUrl").value.trim();
    var product = normalizeProduct({
      id: formState.editingId || undefined,
      brand: $("f-brand").value,
      name: $("f-name").value,
      category: $("f-category").value,
      status: $("f-status").value,
      price: $("f-price").value,
      capacity: $("f-capacity").value,
      capacityUnit: $("f-capacityUnit").value,
      giftCapacity: $("f-giftCapacity").value,
      purchaseDate: $("f-purchaseDate").value,
      openedDate: $("f-openedDate").value,
      expiryDate: $("f-expiryDate").value,
      paoMonths: $("f-paoMonths").value,
      keyIngredients: $("f-keyIngredients").value,
      fullIngredients: $("f-fullIngredients").value,
      feelNote: $("f-feelNote").value,
      repurchase: formState.repurchase,
      imageUrl: urlField || formState.imageUrl,
      scoreFresh: formState.scores.scoreFresh,
      scoreMoisture: formState.scores.scoreMoisture,
      scoreIrritation: formState.scores.scoreIrritation,
      scorePilling: formState.scores.scorePilling,
      scoreEffect: formState.scores.scoreEffect
    });
    return product;
  }

  /* photo upload: downscale to max 800px, store as data URL (offline-safe) */
  function handlePhoto(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 800;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        formState.imageUrl = canvas.toDataURL("image/jpeg", 0.82);
        setField("f-imageUrl", "");
        formState.dirty = true;
        paintPhoto();
        toast("照片已存到这件产品上，离线也能看。");
      };
      img.onerror = function () { toast("这张照片读不出来，换一张试试。"); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /* ---------- import / export ---------- */
  function exportBackup() {
    var backup = makeBackup(state.products);
    var blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "skincare-backup-" + formatDateStr(new Date()) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast("已导出 " + state.products.length + " 件记录的备份，记得存到安全的地方。");
  }

  var pendingImport = null;
  function handleImportFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); }
      catch (e) { toast("这个文件不是有效的备份文件（读不出 JSON）。"); return; }
      var result = validateBackup(data);
      if (!result.ok) { toast(result.error); return; }
      pendingImport = result.products;
      $("importDialogText").textContent =
        "备份里有 " + pendingImport.length + " 件记录，手机里现在有 " + state.products.length +
        " 件。替换会清掉现有记录，合并则保留现有记录、只更新或新增备份里的。";
      $("importDialog").hidden = false;
    };
    reader.readAsText(file);
  }
  function finishImport(mode) {
    if (!pendingImport) return;
    if (mode === "replace") {
      if (!confirm("确定要用备份替换全部现有记录吗？现有 " + state.products.length + " 件会被清掉。")) return;
      state.products = pendingImport;
    } else {
      state.products = mergeProducts(state.products, pendingImport);
    }
    var n = pendingImport.length;
    pendingImport = null;
    $("importDialog").hidden = true;
    state.selected.clear();
    if (save()) {
      render();
      toast("导入完成：备份里 " + n + " 件，现在共有 " + state.products.length + " 件。");
    }
  }

  /* ---------- events ---------- */
  function init() {
    buildScoreRows();
    buildRepurchaseChips();
    render();

    $("overviewGrid").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-filter]");
      if (!btn) return;
      var key = btn.getAttribute("data-filter");
      state.filter = (state.filter === key && key !== "all") ? "all" : key;
      render();
    });
    $("statusChips").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-chip]");
      if (!btn) return;
      state.filter = btn.getAttribute("data-chip");
      render();
    });
    $("searchInput").addEventListener("input", function (e) {
      state.search = e.target.value.trim();
      renderCards();
    });
    $("sortSelect").addEventListener("change", function (e) {
      state.sort = e.target.value;
      renderCards();
    });

    $("cardList").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-action]");
      if (!btn) return;
      var card = e.target.closest("[data-id]");
      var id = card.getAttribute("data-id");
      var product = state.products.find(function (p) { return p.id === id; });
      if (!product) return;
      var action = btn.getAttribute("data-action");
      if (action === "compare") {
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
        renderCards(); renderTray();
      } else if (action === "edit") {
        openForm(product);
      } else if (action === "delete") {
        if (confirm("确定删除「" + product.name + "」吗？删掉就找不回来了（除非你有备份）。")) {
          state.products = state.products.filter(function (p) { return p.id !== id; });
          state.selected.delete(id);
          if (save()) { render(); toast("已删除「" + product.name + "」。"); }
        }
      }
    });

    $("addBtn").addEventListener("click", function () { openForm(null); });
    $("trayClear").addEventListener("click", function () {
      state.selected.clear(); renderCards(); renderTray();
    });
    $("trayOpen").addEventListener("click", function () {
      renderCompare();
      $("compareView").hidden = false;
      document.body.style.overflow = "hidden";
    });
    $("compareBack").addEventListener("click", function () {
      $("compareView").hidden = true;
      document.body.style.overflow = "";
      renderCards(); renderTray();
    });
    $("compareView").addEventListener("click", function (e) {
      var pick = e.target.closest("[data-pick]");
      var remove = e.target.closest("[data-remove]");
      if (pick) {
        var pid = pick.getAttribute("data-pick");
        if (state.selected.has(pid)) state.selected.delete(pid);
        else state.selected.add(pid);
        renderCompare();
      } else if (remove) {
        state.selected.delete(remove.getAttribute("data-remove"));
        renderCompare();
      }
    });

    /* form */
    document.querySelectorAll(".form-tab").forEach(function (tab) {
      tab.addEventListener("click", function () { gotoPage(Number(tab.getAttribute("data-page"))); });
    });
    $("formPrev").addEventListener("click", function () { gotoPage(formState.page - 1); });
    $("formNext").addEventListener("click", function () { gotoPage(formState.page + 1); });
    $("formClose").addEventListener("click", function () {
      if (formState.dirty && !confirm("还没保存，确定要关掉吗？刚填的内容会丢掉。")) return;
      closeForm();
    });
    $("productForm").addEventListener("input", function () { formState.dirty = true; });
    $("productForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var product = collectForm();
      if (!product.name) {
        gotoPage(0);
        var hint = $("formHint");
        hint.textContent = "名称还没填，填上名称才能保存哦。";
        hint.hidden = false;
        $("f-name").focus();
        return;
      }
      if (formState.editingId) {
        state.products = state.products.map(function (p) {
          return p.id === formState.editingId ? product : p;
        });
      } else {
        state.products.push(product);
      }
      if (save()) {
        formState.dirty = false;
        closeForm();
        render();
        toast("已保存「" + product.name + "」。");
      }
    });
    $("scoreRows").addEventListener("click", function (e) {
      var btn = e.target.closest(".score-pill");
      if (!btn) return;
      var key = btn.closest(".score-pills").getAttribute("data-score");
      formState.scores[key] = Number(btn.getAttribute("data-value"));
      formState.dirty = true;
      paintScores();
    });
    $("repurchaseChips").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-repurchase]");
      if (!btn) return;
      formState.repurchase = btn.getAttribute("data-repurchase");
      formState.dirty = true;
      paintRepurchase();
    });
    $("photoFile").addEventListener("change", function (e) {
      handlePhoto(e.target.files[0]);
      e.target.value = "";
    });
    $("photoRemove").addEventListener("click", function () {
      formState.imageUrl = "";
      setField("f-imageUrl", "");
      formState.dirty = true;
      paintPhoto();
    });

    /* horizontal swipe changes form page; vertical scrolling untouched.
       Only clearly-horizontal, quick swipes starting outside inputs count. */
    var touch = null;
    $("formBody").addEventListener("touchstart", function (e) {
      var t = e.changedTouches[0];
      touch = { x: t.clientX, y: t.clientY, time: Date.now(),
                interactive: !!e.target.closest("input, textarea, select, button, label, summary") };
    }, { passive: true });
    $("formBody").addEventListener("touchend", function (e) {
      if (!touch || touch.interactive) { touch = null; return; }
      var t = e.changedTouches[0];
      var dx = t.clientX - touch.x, dy = t.clientY - touch.y;
      var dt = Date.now() - touch.time;
      touch = null;
      if (dt < 600 && Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.8) {
        gotoPage(formState.page + (dx < 0 ? 1 : -1));
      }
    }, { passive: true });

    /* backup */
    $("exportBtn").addEventListener("click", exportBackup);
    $("importBtn").addEventListener("click", function () { $("importFile").click(); });
    $("importFile").addEventListener("change", function (e) {
      handleImportFile(e.target.files[0]);
      e.target.value = "";
    });
    $("importReplace").addEventListener("click", function () { finishImport("replace"); });
    $("importMerge").addEventListener("click", function () { finishImport("merge"); });
    $("importCancel").addEventListener("click", function () {
      pendingImport = null;
      $("importDialog").hidden = true;
    });

    /* install prompt */
    var deferredPrompt = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      $("installBtn").hidden = false;
      $("installHint").textContent = "点「安装到桌面」，就能像普通 APP 一样从桌面打开，没网也能用。";
    });
    $("installBtn").addEventListener("click", function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () {
        deferredPrompt = null;
        $("installBtn").hidden = true;
      });
    });
    window.addEventListener("appinstalled", function () {
      $("installBtn").hidden = true;
      $("installHint").textContent = "已经装到桌面啦，以后从桌面图标打开就行，没网也能用。";
      toast("安装好啦，去桌面看看新图标吧。");
    });
    if (window.matchMedia("(display-mode: standalone)").matches) {
      $("installHint").hidden = true;
    }

    /* service worker (relative path: works under a GitHub Pages subpath) */
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        reg.addEventListener("updatefound", function () {
          var worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", function () {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              toast("有新版本啦，关掉应用重新打开就会更新，记录不会丢。");
            }
          });
        });
      }).catch(function () { /* offline support is progressive enhancement */ });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
}
