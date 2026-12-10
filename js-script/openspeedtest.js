// 节点测速 for Loon（generic 手动脚本）
// 方法参考成熟实现（Throne / Surge Throughput / LibreSpeed / fanbuz 的
// Loon 节点速度测试）：小块预热不计入成绩、错峰并发、固定时长多线程、
// 总数据预算上限、测速源失败自动切换。服务器可选 Apple CDN / Cloudflare。
// 用法：从节点/策略组入口运行 = 测该节点（自动锁定）；插件参数里填了
//       节点名则以参数为准；在「脚本」页直接运行 = 测当前分流。
// 注意：Loon $httpClient 的 timeout 单位是毫秒。

const arg = (typeof $argument !== "undefined" && $argument && typeof $argument === "object") ? $argument : {};
const OST_SERVER = String(arg.server || "https://openspeedtest.com").trim().replace(/\/+$/, "");
const SOURCES = {
  "Apple CDN": {
    dl: "https://mensura.cdn-apple.com/api/v1/gm/large",
    ul: "https://mensura.cdn-apple.com/api/v1/gm/slurp",
    range: true
  },
  "Cloudflare": {
    dl: "https://speed.cloudflare.com/__down?bytes=",
    ul: "https://speed.cloudflare.com/__up",
    range: false
  },
  // OpenSpeedTest 协议：/downloading Range 下载 + /upload 上传。
  // 官方 openspeedtest.com 的这两个端点已失效（实测断连接），自建服务器可用。
  "OpenSpeedTest": {
    dl: OST_SERVER + "/downloading",
    ul: OST_SERVER + "/upload",
    range: true,
    referer: OST_SERVER + "/"
  }
};
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---- 参数（来自插件 [Argument]，缺省值兜底）----
const MODE = arg.mode || "下载+上传";
const DURATION = Math.max(3, Number(arg.duration) || 5);
const THREADS = Math.min(8, Math.max(1, Number(arg.threads) || 4));
const MAX_MB = Math.max(8, Number(arg.maxMB) || 64);
const SHOW_GEO = arg.showGeo !== false;
const CUSTOM_URL = (typeof arg.testUrl === "string" && /^https?:\/\//.test(arg.testUrl.trim())) ? arg.testUrl.trim() : "";
let sourceName = SOURCES[arg.source] ? arg.source : "Apple CDN";
let SRC = SOURCES[sourceName];
let schemeDowngraded = false;

// ---- 目标节点：参数填写优先，其次入口节点 ----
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
const WARMUP_MS = 2000;
let budgetLeft = MAX_MB * 1000 * 1000; // 十进制 MB；按方向均分，见主流程

function baseParams() {
  const params = {
    headers: { "User-Agent": UA, "Cache-Control": "no-cache" },
    "binary-mode": true,
    "auto-cookie": false
  };
  if (NODE) params.node = NODE;
  return params;
}

function fmt(n) { return n >= 100 ? n.toFixed(0) : n.toFixed(1); }
function mbps(bytes, ms) { return ms > 0 ? (bytes * 8) / (ms / 1000) / 1e6 : 0; }

function finish(lines, subtitle) {
  const content = lines.filter(Boolean).join("\n");
  console.log("[节点测速]\n" + content);
  $notification.post("节点测速", subtitle, content, { clipboard: content });
  $done({ title: "节点测速", content: content });
}

// 单次下载 size 字节，回调 (err, bytes, ms)
function downloadChunk(offset, size, timeoutMs, cb) {
  const params = baseParams();
  if (CUSTOM_URL) {
    params.url = CUSTOM_URL + (CUSTOM_URL.includes("?") ? "&" : "?") + "r=" + Math.random().toString(36).slice(2);
    params.headers.Range = "bytes=" + offset + "-" + (offset + size - 1);
  } else if (SRC.range) {
    params.url = SRC.dl + (SRC.referer ? "?t=" + Date.now() + "_" + offset : "");
    params.headers.Range = "bytes=" + offset + "-" + (offset + size - 1);
    if (SRC.referer) params.headers.Referer = SRC.referer;
  } else {
    params.url = SRC.dl + size;
  }
  params.timeout = timeoutMs;
  const t0 = Date.now();
  $httpClient.get(params, function (err, resp, data) {
    const ms = Date.now() - t0;
    if (err || !resp || resp.status < 200 || resp.status >= 300) {
      return cb(err || ("HTTP " + (resp && resp.status)), 0, ms);
    }
    const got = data ? data.length : 0;
    if (got === 0) return cb("HTTP " + resp.status + " 空响应", 0, ms);
    cb(null, got, ms);
  });
}

function uploadChunk(body, timeoutMs, cb) {
  const params = baseParams();
  params.url = SRC.ul + (SRC.referer ? "?t=" + Date.now() : "");
  if (SRC.referer) params.headers.Referer = SRC.referer;
  params.headers["Content-Type"] = "application/octet-stream";
  params.body = body;
  params.timeout = timeoutMs;
  const t0 = Date.now();
  $httpClient.post(params, function (err, resp, data) {
    const ms = Date.now() - t0;
    if (err || !resp || resp.status < 200 || resp.status >= 300) {
      return cb(err || ("HTTP " + (resp && resp.status)), 0, ms);
    }
    // Apple 上传回执校验服务端实际收到的字节
    let got = body.length;
    if (sourceName === "Apple CDN" && data) {
      try {
        const text = typeof data === "string" ? data : String.fromCharCode.apply(null, Array.from(data.slice(0, 200)));
        const receipt = JSON.parse(text);
        if (receipt && typeof receipt.Bytes === "number") got = receipt.Bytes;
      } catch (e) {}
    }
    cb(null, got, ms);
  });
}

// 延迟：100KB 探测两次取较快；失败按 Apple→Cloudflare→Cloudflare http 链切换
const FALLBACK_CHAIN = sourceName === "OpenSpeedTest" ? ["OpenSpeedTest"] : ["Apple CDN", "Cloudflare", "Cloudflare-http"];
function latency(chainIdx, cb) {
  if (!CUSTOM_URL) {
    const step = FALLBACK_CHAIN[chainIdx];
    if (!step) return cb(null, "全部测速源无响应");
    if (step === "Cloudflare-http") {
      SRC = { dl: "http://speed.cloudflare.com/__down?bytes=", ul: "http://speed.cloudflare.com/__up", range: false };
      sourceName = "Cloudflare";
      schemeDowngraded = true;
    } else {
      sourceName = step;
      SRC = SOURCES[step];
    }
  }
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
      console.log("[节点测速] " + sourceName + (schemeDowngraded ? "(http)" : "") + " 不通（" + String(lastErr).slice(0, 60) + "…），切换测速源");
      if (CUSTOM_URL) return cb(null, lastErr);
      return latency(chainIdx + 1, cb);
    }
    downloadChunk(0, 100000, 8000, function (err, bytes, ms) {
      if (!err) samples.push(ms); else lastErr = err;
      once(n - 1);
    });
  })(3);
}

// 预热：单路小块跑满 WARMUP_MS，不计入成绩，但计入预算
function warmup(isDownload, cb) {
  const deadline = Date.now() + WARMUP_MS;
  let offset = 0, warmed = 0;
  const warmCap = Math.min(1024 * 1024, Math.floor(budgetLeft / 8));
  const body = new Uint8Array(256 * 1024).fill(120);
  (function loop() {
    if (Date.now() >= deadline || budgetLeft <= 0 || warmed >= warmCap) return cb();
    const done = function (err, bytes) {
      if (!err) { budgetLeft -= bytes; warmed += bytes; }
      loop();
    };
    if (isDownload) { downloadChunk(offset, 256 * 1024, 8000, done); offset += 256 * 1024; }
    else uploadChunk(body, 8000, done);
  })();
}

// 固定时长多线程正式测量，错峰启动，分片自适应，预算封顶
function measure(isDownload, cb) {
  const deadline = Date.now() + DURATION * 1000;
  let total = 0, finished = 0, offset = 0, firstErr = null, lastLog = 0;
  const t0 = Date.now();
  let lastSuccess = t0;
  const body = new Uint8Array(512 * 1024).fill(120);
  function done() {
    // 尾包计时：按最后一块成功完成时刻算时长，不被收尾等待稀释
    if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Math.max(1, lastSuccess - t0));
  }
  function worker() {
    let chunk = 512 * 1024;
    (function loop() {
      if (Date.now() >= deadline || budgetLeft <= 0) return done();
      const size = Math.min(chunk, Math.max(64 * 1024, budgetLeft));
      const myOffset = offset;
      offset += size;
      const onResult = function (err, bytes, ms) {
        if (err) {
          if (!firstErr) firstErr = err;
          if (chunk > 256 * 1024) { chunk = 256 * 1024; return loop(); }
          return done();
        }
        total += bytes;
        budgetLeft -= bytes;
        lastSuccess = Math.max(lastSuccess, Date.now());
        if (Date.now() - lastLog > 1000) {
          lastLog = Date.now();
          console.log("[节点测速] " + (isDownload ? "下载" : "上传") + "中… " + (total / 1e6).toFixed(1) + " MB · 约 " + fmt(mbps(total, Date.now() - t0)) + " Mbps");
        }
        if (ms < 250 && chunk < 4 * 1024 * 1024) chunk *= 2;
        else if (ms > 1500 && chunk > 256 * 1024) chunk = Math.floor(chunk / 2);
        loop();
      };
      if (isDownload) downloadChunk(myOffset, size, Math.max(3000, deadline - Date.now() + 5000), onResult);
      else uploadChunk(size === body.length ? body : new Uint8Array(size).fill(120), Math.max(3000, deadline - Date.now() + 5000), onResult);
    })();
  }
  for (let i = 0; i < THREADS; i++) setTimeout(worker, i * 150); // 错峰启动
}

function flagOf(code) {
  if (!code || code.length !== 2) return "🌐";
  return code.toUpperCase().replace(/./g, function (ch) {
    return String.fromCodePoint(127397 + ch.charCodeAt(0));
  });
}
let geoInfo = null, geoReady = false;
const geoWaiters = [];
function geoDone() {
  geoReady = true;
  while (geoWaiters.length) geoWaiters.shift()();
}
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

// ---- 主流程 ----
console.log("[节点测速] 模式 " + MODE + " · 源 " + (CUSTOM_URL ? "自定义" : sourceName) + " · 每项 " + DURATION + " 秒 · " + THREADS + " 连接 · 预算 " + MAX_MB + " MB" + (NODE ? " · 节点 " + NODE : " · 当前分流"));
const startChain = CUSTOM_URL ? 0 : Math.max(0, FALLBACK_CHAIN.indexOf(sourceName));
fetchGeo("https");
latency(startChain, function (lat, latErr) {
  if (lat === null) {
    return finish(["测速失败：连不上测速服务器", "错误：" + String(latErr).slice(0, 100),
      sourceName === "OpenSpeedTest" ? "OpenSpeedTest 官方端点已失效（实测断连接）；把插件里的服务器地址换成自建 OpenSpeedTest，或测速源切回 Apple CDN" : null,
      NODE ? "节点 " + NODE + " 可能不通，换个节点试试" : "当前分流命中的策略可能不通，或从节点入口运行指定节点"], "连接失败");
  }
  console.log("[节点测速] 延迟 " + lat.avg + " ms · 源 " + sourceName + (schemeDowngraded ? "(http)" : ""));
  const wantDown = MODE !== "仅上传" || CUSTOM_URL;
  const wantUp = MODE !== "仅下载" && !CUSTOM_URL;

  const perDirection = Math.floor(MAX_MB * 1000 * 1000 / ((wantDown ? 1 : 0) + (wantUp ? 1 : 0)));
  function doUpload(down, downBytes) {
    if (!wantUp) return report(lat, down, null, downBytes, 0);
    budgetLeft = perDirection;
    warmup(false, function () {
      measure(false, function (err, bytes, ms) {
        report(lat, down, (err || bytes === 0) ? null : mbps(bytes, ms), downBytes, bytes);
      });
    });
  }

  if (!wantDown) return doUpload(null, 0);
  budgetLeft = perDirection;
  warmup(true, function () {
    measure(true, function (err, bytes, ms) {
      if (err) return finish(["延迟 " + lat.avg + " ms", "下载测速失败：" + String(err).slice(0, 100)], "下载失败");
      doUpload(mbps(bytes, ms), bytes);
    });
  });
});

function report(lat, down, up, downBytes, upBytes) {
  if (SHOW_GEO && !geoReady) {
    // 落地查询还没回来就等它，最多等 1.5 秒
    let waited = false;
    const go = function () { if (!waited) { waited = true; report(lat, down, up, downBytes, upBytes); } };
    geoWaiters.push(go);
    setTimeout(go, 1500);
    return;
  }
  const lines = [];
  if (down !== null) lines.push("下载 " + fmt(down) + " Mbps（" + (down / 8).toFixed(1) + " MB/s）");
  if (MODE !== "仅下载" && !CUSTOM_URL) lines.push("上传 " + (up === null ? "测速失败" : fmt(up) + " Mbps（" + (up / 8).toFixed(1) + " MB/s）"));
  let where = NODE ? NODE + (PROTOCOL ? "（" + PROTOCOL + "）" : "") : "";
  if (!where) {
    try {
      const cfg = JSON.parse($config.getConfig() || "{}");
      where = cfg.final ? "当前分流 · FINAL " + cfg.final : "当前分流";
    } catch (e) { where = "当前分流"; }
  }
  lines.push("延迟 " + lat.avg + " ms（抖动 ±" + lat.jitter + " · " + lat.min + "~" + lat.max + "）· " + where);
  if (geoInfo) lines.push("出口 " + flagOf(geoInfo.loc) + " " + geoInfo.loc + (geoInfo.ip ? " · " + geoInfo.ip : ""));
  lines.push("源 " + (CUSTOM_URL ? "自定义地址" : sourceName + (schemeDowngraded ? "（http 降级）" : "")) + " · 用量 ↓" + (downBytes / 1e6).toFixed(1) + " MB ↑" + (upBytes / 1e6).toFixed(1) + " MB · 总用时 " + ((Date.now() - START) / 1000).toFixed(1) + " 秒");
  try {
    const key = "speedtest:" + (NODE || "current");
    const prev = JSON.parse($persistentStore.read(key) || "null");
    if (prev && prev.down) {
      lines.push("上次 ↓" + fmt(prev.down) + " Mbps" + (prev.up ? " ↑" + fmt(prev.up) + " Mbps" : "") + " · " + prev.time);
    }
    const now = new Date();
    const pad = function (n) { return (n < 10 ? "0" : "") + n; };
    $persistentStore.write(JSON.stringify({
      down: down, up: up,
      time: pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes())
    }), key);
  } catch (e) {}
  finish(lines, (down !== null ? "↓ " + fmt(down) + " Mbps" : "") + (up !== null && up !== undefined ? " · ↑ " + fmt(up) + " Mbps" : ""));
}
