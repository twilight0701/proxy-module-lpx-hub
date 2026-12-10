// 节点测速 for Loon（generic 手动脚本）
// 测速方式参考 Throne：固定时长内多线程持续传输，统计字节数算速度；
// 延迟测两次取较快的一次。服务器用 Cloudflare 测速端点
// （speed.cloudflare.com/__down、/__up）。
// 用法：从节点/策略组入口运行 = 测那个节点/策略组（自动锁定，无需插件内设置）；
//       在「脚本」页直接运行 = 走当前分流规则命中的策略。
// 注意：Loon $httpClient 的 timeout 单位是毫秒。

let SCHEME = "https"; // TLS 握手失败时自动降级 http（部分 xhttp 节点在脚本流量下有此问题）
function dlBase() { return SCHEME + "://speed.cloudflare.com/__down?bytes="; }
function ulUrl() { return SCHEME + "://speed.cloudflare.com/__up"; }
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---- 参数（来自插件 [Argument]，缺省值兜底）----
const arg = (typeof $argument !== "undefined" && $argument && typeof $argument === "object") ? $argument : {};
const MODE = arg.mode || "下载+上传";
const DURATION = Math.max(3, Number(arg.duration) || 5); // 秒/项
const THREADS = Math.min(8, Math.max(1, Number(arg.threads) || 4));
const CUSTOM_URL = (typeof arg.testUrl === "string" && /^https?:\/\//.test(arg.testUrl.trim())) ? arg.testUrl.trim() : "";

// ---- 入口节点（从节点/策略组入口运行时强制走它）----
let NODE = null;
try {
  const p = (typeof $environment !== "undefined" && $environment && $environment.params) || null;
  if (typeof p === "string") NODE = p;
  else if (p) NODE = p.node || (p.nodeInfo && p.nodeInfo.name) || p.policyGroup || null;
} catch (e) {}

const START = Date.now();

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
  const content = lines.join("\n");
  console.log("[节点测速]\n" + content);
  // 点通知复制完整结果（官方 attach.clipboard）
  $notification.post("节点测速", subtitle, content, { clipboard: content });
  // Generic 脚本返回 {title, content} 供入口界面弹窗展示，空 $done() 会弹 empty content
  $done({ title: "节点测速", content: content });
}

// 单次下载 chunk 字节，回调 (err, bytes, ms)
function downloadChunk(offset, size, timeoutMs, cb) {
  const params = baseParams();
  if (CUSTOM_URL) {
    params.url = CUSTOM_URL + (CUSTOM_URL.includes("?") ? "&" : "?") + "r=" + Math.random().toString(36).slice(2);
    params.headers.Range = "bytes=" + offset + "-" + (offset + size - 1);
  } else {
    params.url = dlBase() + size;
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

// 延迟：小请求两次取较快（Throne URL test 同款）；https 全失败则降级 http 重试
function latency(cb) {
  const samples = [];
  let lastErr = null;
  (function once(n) {
    if (n <= 0) {
      if (samples.length) return cb(Math.min.apply(null, samples), null);
      if (SCHEME === "https" && !CUSTOM_URL) {
        SCHEME = "http";
        console.log("[节点测速] https 不通（" + String(lastErr).slice(0, 60) + "…），降级 http 重试");
        return latency(cb);
      }
      return cb(null, lastErr);
    }
    downloadChunk(0, 100000, 8000, function (err, bytes, ms) {
      if (!err) samples.push(ms); else lastErr = err;
      once(n - 1);
    });
  })(2);
}

// 固定时长多线程下载：每条连接循环拉分片，分片大小按速度自适应
function downloadTest(cb) {
  const deadline = Date.now() + DURATION * 1000;
  let total = 0, finished = 0, offset = 0, firstErr = null, lastLog = 0;
  const t0 = Date.now();
  function done() {
    if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
  }
  function worker() {
    let chunk = 1024 * 1024;
    (function loop() {
      if (Date.now() >= deadline) return done();
      const myOffset = offset;
      offset += chunk;
      downloadChunk(myOffset, chunk, Math.max(3000, deadline - Date.now() + 5000), function (err, bytes, ms) {
        if (err) {
          if (!firstErr) firstErr = err;
          if (chunk > 256 * 1024) { chunk = 256 * 1024; return loop(); }
          return done();
        }
        total += bytes;
        if (Date.now() - lastLog > 1000) {
          lastLog = Date.now();
          console.log("[节点测速] 下载中… " + (total / 1048576).toFixed(1) + " MB · 约 " + fmt(mbps(total, Date.now() - t0)) + " Mbps");
        }
        if (ms < 250 && chunk < 4 * 1024 * 1024) chunk *= 2;
        else if (ms > 1500 && chunk > 256 * 1024) chunk = Math.floor(chunk / 2);
        loop();
      });
    })();
  }
  for (let i = 0; i < THREADS; i++) worker();
}

// 固定时长多线程上传
function uploadTest(cb) {
  const deadline = Date.now() + DURATION * 1000;
  const chunkBody = new Uint8Array(512 * 1024).fill(120); // 512KB
  let total = 0, finished = 0, firstErr = null, lastLog = 0;
  const t0 = Date.now();
  function done() {
    if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
  }
  function worker() {
    (function loop() {
      if (Date.now() >= deadline) return done();
      const params = baseParams();
      params.url = ulUrl();
      params.headers["Content-Type"] = "application/octet-stream";
      params.body = chunkBody;
      params.timeout = Math.max(3000, deadline - Date.now() + 5000);
      $httpClient.post(params, function (err, resp) {
        if (err || !resp || resp.status < 200 || resp.status >= 300) {
          if (!firstErr) firstErr = err || ("HTTP " + (resp && resp.status));
          return done();
        }
        total += chunkBody.length;
        if (Date.now() - lastLog > 1000) {
          lastLog = Date.now();
          console.log("[节点测速] 上传中… " + (total / 1048576).toFixed(1) + " MB · 约 " + fmt(mbps(total, Date.now() - t0)) + " Mbps");
        }
        loop();
      });
    })();
  }
  for (let i = 0; i < THREADS; i++) worker();
}

// ---- 主流程 ----
console.log("[节点测速] 模式 " + MODE + " · 每项 " + DURATION + " 秒 · " + THREADS + " 连接" + (NODE ? " · 节点 " + NODE : " · 当前分流") + (CUSTOM_URL ? " · 自定义地址" : ""));
latency(function (lat, latErr) {
  if (lat === null) {
    return finish(["测速失败：连不上测速服务器", "错误：" + String(latErr).slice(0, 100),
      NODE ? "节点 " + NODE + " 可能不通，换个节点试试" : "当前分流命中的策略可能不通，或从节点入口运行指定节点"], "连接失败");
  }
  console.log("[节点测速] 延迟 " + lat + " ms");
  const wantDown = MODE !== "仅上传" || CUSTOM_URL;
  const wantUp = MODE !== "仅下载" && !CUSTOM_URL;

  function doUpload(down, downBytes) {
    if (!wantUp) return report(lat, down, null, downBytes, 0);
    uploadTest(function (err, bytes, ms) {
      report(lat, down, err ? null : mbps(bytes, ms), downBytes, bytes);
    });
  }

  if (!wantDown) return doUpload(null, 0);
  downloadTest(function (err, bytes, ms) {
    if (err) return finish(["延迟 " + lat + " ms", "下载测速失败：" + err], "下载失败");
    doUpload(mbps(bytes, ms), bytes);
  });
});

function report(lat, down, up, downBytes, upBytes) {
  const lines = [];
  if (down !== null) lines.push("下载 " + fmt(down) + " Mbps");
  if (MODE !== "仅下载" && !CUSTOM_URL) lines.push("上传 " + (up === null ? "测速失败" : fmt(up) + " Mbps"));
  let where = NODE || "";
  if (!where) {
    // 脚本页直接运行时，显示当前 FINAL 策略，知道测的是谁（官方 $config.getConfig）
    try {
      const cfg = JSON.parse($config.getConfig() || "{}");
      where = cfg.final ? "当前分流 · FINAL " + cfg.final : "当前分流";
    } catch (e) { where = "当前分流"; }
  }
  lines.push("延迟 " + lat + " ms · " + where);
  lines.push("用量 ↓" + (downBytes / 1048576).toFixed(1) + " MB ↑" + (upBytes / 1048576).toFixed(1) + " MB · " + THREADS + " 连接 · 总用时 " + ((Date.now() - START) / 1000).toFixed(1) + " 秒");
  // 与上次同节点结果对比（官方 $persistentStore）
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
