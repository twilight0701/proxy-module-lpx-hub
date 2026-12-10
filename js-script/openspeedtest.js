// OpenSpeedTest 测速 for Loon（generic 手动脚本）
// 测速方式参考 Throne：固定时长内多线程持续传输，统计字节数算速度；
// 延迟测两次取较快的一次。服务器用 OpenSpeedTest 网页版实际端点
// （openspeedtest.com 本站不提供测速文件，下载在 open.cachefly.net，
//   上传在 upload.openspeedtest.com，均需带 Referer）。
// 用法：装好插件后在「脚本」页手动运行（走插件规则的 PROXY 策略），
//       或从节点/策略组入口运行（强制走那个节点/策略组）。
// 注意：Loon $httpClient 的 timeout 单位是毫秒。

const DL_HOSTS = [
  "https://open.cachefly.net/downloading",
  "https://cachefly.cachefly.net/100mb.test"
];
const UL_HOSTS = [
  "https://upload.openspeedtest.com/upload",
  "https://uploadnj.openspeedtest.com/upload"
];
const REFERER = "https://openspeedtest.com/";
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
  if (p) NODE = p.node || p.policyGroup || null;
} catch (e) {}

const START = Date.now();
let DL_URL = CUSTOM_URL || DL_HOSTS[0];
let UL_URL = UL_HOSTS[0];

function baseParams() {
  const params = {
    headers: { "User-Agent": UA, "Cache-Control": "no-cache", Referer: REFERER },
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
  console.log("[OpenSpeedTest]\n" + content);
  $notification.post("OpenSpeedTest 测速", subtitle, content);
  $done();
}

// 单次分片下载，回调 (err, bytes, ms)
function downloadSlice(offset, size, timeoutMs, cb) {
  const params = baseParams();
  params.url = DL_URL + (DL_URL.includes("?") ? "&" : "?") + "r=" + Math.random().toString(36).slice(2);
  params.headers.Range = "bytes=" + offset + "-" + (offset + size - 1);
  params.timeout = timeoutMs;
  const t0 = Date.now();
  $httpClient.get(params, function (err, resp, data) {
    const ms = Date.now() - t0;
    if (err || !resp || (resp.status !== 200 && resp.status !== 206)) {
      return cb(err || ("HTTP " + (resp && resp.status)), 0, ms);
    }
    cb(null, data ? data.length : 0, ms);
  });
}

// 延迟：小请求两次取较快（Throne URL test 同款）；主服务器不通换备用
function latency(hostIdx, cb) {
  if (hostIdx >= DL_HOSTS.length && !CUSTOM_URL) return cb(null, "全部测速服务器无响应");
  if (!CUSTOM_URL) DL_URL = DL_HOSTS[hostIdx];
  const samples = [];
  let lastErr = null;
  (function once(n) {
    if (n <= 0) {
      if (samples.length) return cb(Math.min.apply(null, samples), null);
      console.log("[OpenSpeedTest] " + DL_URL + " 不通（" + lastErr + "），换备用服务器…");
      return latency(hostIdx + 1, cb);
    }
    downloadSlice(0, 1, 8000, function (err, bytes, ms) {
      if (!err) samples.push(ms); else lastErr = err;
      once(n - 1);
    });
  })(2);
}

// 固定时长多线程下载：每条连接循环拉分片，分片大小按速度自适应
function downloadTest(cb) {
  const deadline = Date.now() + DURATION * 1000;
  let total = 0, finished = 0, offset = 0, firstErr = null;
  const t0 = Date.now();
  function worker() {
    let chunk = 1024 * 1024;
    (function loop() {
      if (Date.now() >= deadline) {
        if (++finished === THREADS) {
          cb(total > 0 ? null : firstErr, total, Date.now() - t0);
        }
        return;
      }
      const myOffset = offset;
      offset += chunk;
      downloadSlice(myOffset, chunk, Math.max(3000, deadline - Date.now() + 5000), function (err, bytes, ms) {
        if (err) {
          if (!firstErr) firstErr = err;
          // 单条连接出错先重试一次小分片，持续出错就退出这条连接
          if (chunk > 256 * 1024) { chunk = 256 * 1024; return loop(); }
          if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
          return;
        }
        total += bytes;
        // 分片拉得太快就加大、太慢就减小，目标每片约 0.5 秒
        if (ms < 250 && chunk < 8 * 1024 * 1024) chunk *= 2;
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
  let total = 0, finished = 0, firstErr = null;
  const t0 = Date.now();
  function worker() {
    (function loop() {
      if (Date.now() >= deadline) {
        if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
        return;
      }
      const params = baseParams();
      params.url = UL_URL + "?r=" + Math.random().toString(36).slice(2);
      params.headers["Content-Type"] = "application/octet-stream";
      params.body = chunkBody;
      params.timeout = Math.max(3000, deadline - Date.now() + 5000);
      $httpClient.post(params, function (err, resp) {
        if (err || !resp || resp.status < 200 || resp.status >= 300) {
          if (!firstErr) firstErr = err || ("HTTP " + (resp && resp.status));
          if (++finished === THREADS) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
          return;
        }
        total += chunkBody.length;
        loop();
      });
    })();
  }
  for (let i = 0; i < THREADS; i++) worker();
}

// ---- 主流程 ----
console.log("[OpenSpeedTest] 模式 " + MODE + " · 每项 " + DURATION + " 秒 · " + THREADS + " 连接" + (NODE ? " · 节点 " + NODE : "") + (CUSTOM_URL ? " · 自定义地址" : ""));
latency(0, function (lat, latErr) {
  if (lat === null) {
    return finish(["测速失败：" + latErr,
      "去 Loon 请求记录看 cachefly.net 走了哪个策略/节点",
      "或从某个节点入口运行，强制走那个节点测"], "连接失败");
  }
  console.log("[OpenSpeedTest] 延迟 " + lat + " ms");
  const wantDown = MODE !== "仅上传" || CUSTOM_URL;
  const wantUp = MODE !== "仅下载" && !CUSTOM_URL;

  function doUpload(down) {
    if (!wantUp) return report(lat, down, null);
    uploadTest(function (err, bytes, ms) {
      if (err && UL_URL === UL_HOSTS[0]) {
        UL_URL = UL_HOSTS[1];
        console.log("[OpenSpeedTest] 上传主服务器失败（" + err + "），换备用…");
        return uploadTest(function (err2, bytes2, ms2) {
          report(lat, down, err2 ? null : mbps(bytes2, ms2));
        });
      }
      report(lat, down, err ? null : mbps(bytes, ms));
    });
  }

  if (!wantDown) return doUpload(null);
  downloadTest(function (err, bytes, ms) {
    if (err) {
      return finish(["延迟 " + lat + " ms", "下载测速失败：" + err], "下载失败");
    }
    doUpload(mbps(bytes, ms));
  });
});

function report(lat, down, up) {
  const lines = [];
  if (down !== null) lines.push("下载 " + fmt(down) + " Mbps");
  if (MODE !== "仅下载" && !CUSTOM_URL) lines.push("上传 " + (up === null ? "测速失败" : fmt(up) + " Mbps"));
  lines.push("延迟 " + lat + " ms" + (NODE ? " · " + NODE : ""));
  lines.push("服务器 " + (CUSTOM_URL ? "自定义地址" : "OpenSpeedTest") + " · " + THREADS + " 连接 · 总用时 " + ((Date.now() - START) / 1000).toFixed(1) + " 秒");
  finish(lines, (down !== null ? "↓ " + fmt(down) + " Mbps" : "") + (up !== null && up !== undefined ? " · ↑ " + fmt(up) + " Mbps" : ""));
}
