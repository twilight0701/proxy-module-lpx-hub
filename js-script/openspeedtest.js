// 节点测速 for Loon（generic 手动脚本，轻量版）
// 方式参考 NetSpeed 面板模块：固定大小单请求下载计时 + generate_204 延迟。
// 优化：可锁定入口节点、延迟 3 次采样算抖动、可选上传、出口落地识别、
//       测速源可选 Apple CDN / Cloudflare / OpenSpeedTest（自建）。
// 用法：从节点/策略组入口运行 = 测该节点；插件参数填了节点名以参数为准；
//       在「脚本」页直接运行 = 测当前分流。
// 注意：Loon $httpClient 的 timeout 单位是毫秒。单请求测速在极快/极慢
//       节点上精度有限，mb 调大更准但更费流量、更占内存。

const arg = (typeof $argument !== "undefined" && $argument && typeof $argument === "object") ? $argument : {};
const MB = Math.min(32, Math.max(1, Number(arg.mb) || 5));
const BYTES = Math.floor(MB * 1000 * 1000);
const DO_UPLOAD = arg.upload !== false;
const SHOW_GEO = arg.showGeo !== false;
const OST_SERVER = String(arg.server || "https://openspeedtest.com").trim().replace(/\/+$/, "");
const SOURCES = {
  "Cloudflare": { dl: "https://speed.cloudflare.com/__down?bytes=" + BYTES, ul: "https://speed.cloudflare.com/__up", range: false },
  "Apple CDN": { dl: "https://mensura.cdn-apple.com/api/v1/gm/large", ul: "https://mensura.cdn-apple.com/api/v1/gm/slurp", range: true },
  // 官方 openspeedtest.com 的 /downloading、/upload 端点已失效，自建服务器可用
  "OpenSpeedTest": { dl: OST_SERVER + "/downloading", ul: OST_SERVER + "/upload", range: true, referer: OST_SERVER + "/" }
};
const SOURCE = SOURCES[arg.source] ? arg.source : "Cloudflare";
const SRC = SOURCES[SOURCE];
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// 目标节点：参数填写优先，其次入口节点
let NODE = (typeof arg.node === "string" && arg.node.trim()) ? arg.node.trim() : null;
let PROTOCOL = null;
try {
  const p = (typeof $environment !== "undefined" && $environment && $environment.params) || null;
  if (!NODE) {
    if (typeof p === "string") NODE = p;
    else if (p) NODE = p.node || (p.nodeInfo && p.nodeInfo.name) || p.policyGroup || null;
  }
  if (p && p.nodeInfo && p.nodeInfo.protocol) PROTOCOL = p.nodeInfo.protocol;
} catch (e) {}

const START = Date.now();
function baseParams() {
  const params = { headers: { "User-Agent": UA, "Cache-Control": "no-cache" }, "binary-mode": true, "auto-cookie": false };
  if (NODE) params.node = NODE;
  return params;
}
function fmt(n) { return n >= 100 ? n.toFixed(0) : n.toFixed(1); }
function finish(lines, subtitle) {
  const content = lines.filter(Boolean).join("\n");
  console.log("[节点测速]\n" + content);
  $notification.post("节点测速", subtitle, content, { clipboard: content });
  $done({ title: "节点测速", content: content });
}
function request(method, params, cb) {
  const t0 = Date.now();
  $httpClient[method](params, function (err, resp, data) {
    const ms = Date.now() - t0;
    if (err || !resp || resp.status < 200 || resp.status >= 300) return cb(err || ("HTTP " + (resp && resp.status)), 0, ms, data);
    cb(null, data ? data.length : 0, ms, data);
  });
}

// 延迟：generate_204 三次采样（https 失败降 http），算平均与抖动
function ping(scheme, cb) {
  const samples = [];
  let lastErr = null;
  (function once(n) {
    if (n <= 0) {
      if (samples.length) {
        const avg = Math.round(samples.reduce(function (a, b) { return a + b; }, 0) / samples.length);
        let jitter = 0;
        for (let i = 1; i < samples.length; i++) jitter += Math.abs(samples[i] - samples[i - 1]);
        jitter = samples.length > 1 ? Math.round(jitter / (samples.length - 1)) : 0;
        return cb({ avg: avg, min: Math.min.apply(null, samples), max: Math.max.apply(null, samples), jitter: jitter }, null);
      }
      if (scheme === "https") return ping("http", cb);
      return cb(null, lastErr);
    }
    const params = baseParams();
    params.url = scheme + "://cp.cloudflare.com/generate_204";
    params["binary-mode"] = false;
    params.timeout = 8000;
    request("get", params, function (err, bytes, ms) {
      if (!err) samples.push(ms); else lastErr = err;
      once(n - 1);
    });
  })(3);
}

// 出口落地（Cloudflare trace，与延迟并行）
let geoInfo = null, geoReady = false;
const geoWaiters = [];
function geoDone() { geoReady = true; while (geoWaiters.length) geoWaiters.shift()(); }
function fetchGeo(scheme) {
  if (!SHOW_GEO) return geoDone();
  const params = baseParams();
  params.url = scheme + "://www.cloudflare.com/cdn-cgi/trace";
  params["binary-mode"] = false;
  params.timeout = 4000;
  $httpClient.get(params, function (err, resp, data) {
    if (err || !resp || resp.status !== 200 || !data) {
      if (scheme === "https") return fetchGeo("http");
      return geoDone();
    }
    const ip = (String(data).match(/^ip=(.+)$/m) || [])[1];
    const loc = (String(data).match(/^loc=(.+)$/m) || [])[1];
    if (ip || loc) geoInfo = { ip: (ip || "").trim(), loc: (loc || "").trim() };
    geoDone();
  });
}
function flagOf(code) {
  if (!code || code.length !== 2) return "🌐";
  return code.toUpperCase().replace(/./g, function (ch) { return String.fromCodePoint(127397 + ch.charCodeAt(0)); });
}

// 下载：固定大小单请求计时（NetSpeed 方式）
function download(cb) {
  const params = baseParams();
  params.url = SRC.dl + (SRC.referer ? "?t=" + Date.now() : "");
  if (SRC.range) params.headers.Range = "bytes=0-" + (BYTES - 1);
  if (SRC.referer) params.headers.Referer = SRC.referer;
  params.timeout = 60000;
  request("get", params, function (err, bytes, ms) {
    if (err) return cb(err, null, 0);
    if (bytes === 0) return cb("空响应", null, 0);
    cb(null, (bytes * 8) / (ms / 1000) / 1e6, bytes);
  });
}

// 上传：固定大小单请求计时（NetSpeed 没有，保留为可选）
function upload(cb) {
  const params = baseParams();
  params.url = SRC.ul + (SRC.referer ? "?t=" + Date.now() : "");
  if (SRC.referer) params.headers.Referer = SRC.referer;
  params.headers["Content-Type"] = "application/octet-stream";
  params.body = new Uint8Array(BYTES).fill(120);
  params.timeout = 60000;
  request("post", params, function (err, bytes, ms, data) {
    if (err) return cb(err, null);
    let sent = BYTES;
    if (SOURCE === "Apple CDN" && data) {
      try {
        const text = typeof data === "string" ? data : String.fromCharCode.apply(null, Array.from(data.slice(0, 200)));
        const receipt = JSON.parse(text);
        if (receipt && typeof receipt.Bytes === "number") sent = receipt.Bytes;
      } catch (e) {}
    }
    cb(null, (sent * 8) / (ms / 1000) / 1e6);
  });
}

console.log("[节点测速] 源 " + SOURCE + " · " + MB + " MB/项" + (NODE ? " · 节点 " + NODE : " · 当前分流"));
fetchGeo("https");
ping("https", function (lat, latErr) {
  if (lat === null) {
    return finish(["测速失败：连不上测速服务器", "错误：" + String(latErr).slice(0, 100),
      SOURCE === "OpenSpeedTest" ? "OpenSpeedTest 官方端点已失效（实测断连接）；换自建地址或把测速源切回 Cloudflare" : null,
      NODE ? "节点 " + NODE + " 可能不通，换个节点试试" : "当前分流命中的策略可能不通，或从节点入口运行指定节点"], "连接失败");
  }
  download(function (dlErr, down, downBytes) {
    if (dlErr) return finish(["延迟 " + lat.avg + " ms", "下载测速失败：" + String(dlErr).slice(0, 100)], "下载失败");
    const doReport = function (up) {
      if (SHOW_GEO && !geoReady) {
        let waited = false;
        const go = function () { if (!waited) { waited = true; doReport(up); } };
        geoWaiters.push(go);
        setTimeout(go, 1500);
        return;
      }
      let where = NODE ? NODE + (PROTOCOL ? "（" + PROTOCOL + "）" : "") : "";
      if (!where) {
        try {
          const cfg = JSON.parse($config.getConfig() || "{}");
          where = cfg.final ? "当前分流 · FINAL " + cfg.final : "当前分流";
        } catch (e) { where = "当前分流"; }
      }
      const lines = [
        "下载 " + fmt(down) + " Mbps（" + (down / 8).toFixed(1) + " MB/s）",
        DO_UPLOAD ? "上传 " + (up === null ? "测速失败" : fmt(up) + " Mbps（" + (up / 8).toFixed(1) + " MB/s）") : null,
        "延迟 " + lat.avg + " ms（抖动 ±" + lat.jitter + " · " + lat.min + "~" + lat.max + "）· " + where,
        geoInfo ? "出口 " + flagOf(geoInfo.loc) + " " + geoInfo.loc + (geoInfo.ip ? " · " + geoInfo.ip : "") : null,
        "源 " + SOURCE + " · 每项 " + MB + " MB · 总用时 " + ((Date.now() - START) / 1000).toFixed(1) + " 秒"
      ];
      try {
        const key = "speedtest:" + (NODE || "current");
        const prev = JSON.parse($persistentStore.read(key) || "null");
        if (prev && prev.down) lines.push("上次 ↓" + fmt(prev.down) + " Mbps" + (prev.up ? " ↑" + fmt(prev.up) + " Mbps" : "") + " · " + prev.time);
        const now = new Date();
        const pad = function (n) { return (n < 10 ? "0" : "") + n; };
        $persistentStore.write(JSON.stringify({ down: down, up: up, time: pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) }), key);
      } catch (e) {}
      finish(lines, "↓ " + fmt(down) + " Mbps" + (up ? " · ↑ " + fmt(up) + " Mbps" : ""));
    };
    if (!DO_UPLOAD) return doReport(null);
    upload(function (ulErr, up) { doReport(ulErr ? null : up); });
  });
});
