// OpenSpeedTest 测速 for Loon（generic 手动脚本）
// 对 openspeedtest.com 测延迟 / 下载 / 上传，结果走通知 + 脚本日志。
// 用法：装好插件后，在 Loon「脚本」页手动运行；也可以从节点/策略组入口运行，
//       那样会带上入口节点（$environment.params.node），测的就是那个节点。
// 说明：下载用 Range 分片并行拉取 /downloading，上传 POST /upload，
//       和 openspeedtest.com 网页版用的是同一套端点。流量走当前分流规则，
//       想测某个节点就从那个节点的入口运行，或先把全局策略切到它。

// openspeedtest.com 本站不提供测速文件，网页版实际用的是下面两个端点
// （从其 /connect 接口返回的服务器列表确认），且必须带 Referer，否则 403。
const DL_HOSTS = [
  "https://open.cachefly.net/downloading",
  "https://cachefly.cachefly.net/100mb.test"
];
const UL_HOSTS = [
  "https://upload.openspeedtest.com/upload",
  "https://uploadnj.openspeedtest.com/upload"
];
let DL_URL = DL_HOSTS[0];
const REFERER = "https://openspeedtest.com/";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const START = Date.now();
let NODE = null;
try {
  const p = (typeof $environment !== "undefined" && $environment && $environment.params) || null;
  if (p && typeof p.node === "string" && p.node) NODE = p.node;
} catch (e) {}

function reqParams(extra) {
  const params = { headers: { "User-Agent": UA, "Cache-Control": "no-cache", Referer: REFERER }, timeout: 30 };
  if (NODE) params.node = NODE;
  return Object.assign(params, extra || {});
}

// 单次 GET 下载指定字节范围，回调 (err, bytes, ms)
function downloadSlice(offset, size, timeoutSec, cb) {
  const url = DL_URL + "?r=" + Math.random().toString(36).slice(2);
  const headers = { "User-Agent": UA, "Cache-Control": "no-cache", Referer: REFERER, Range: "bytes=" + offset + "-" + (offset + size - 1) };
  const params = { url: url, headers: headers, timeout: timeoutSec };
  if (NODE) params.node = NODE;
  const t0 = Date.now();
  $httpClient.get(params, function (err, resp, data) {
    const ms = Date.now() - t0;
    if (err || !resp || (resp.status !== 200 && resp.status !== 206)) {
      return cb(err || ("HTTP " + (resp && resp.status)), 0, ms);
    }
    // 优先用响应头里的真实字节数，避免二进制 body 转字符串后长度失真
    let bytes = 0;
    const h = resp.headers || {};
    const cr = h["Content-Range"] || h["content-range"];
    const cl = h["Content-Length"] || h["content-length"];
    if (cr) {
      const m = /bytes\s+(\d+)-(\d+)\//.exec(cr);
      if (m) bytes = parseInt(m[2], 10) - parseInt(m[1], 10) + 1;
    }
    if (!bytes && cl) bytes = parseInt(cl, 10) || 0;
    if (!bytes && data) bytes = data.length;
    cb(null, bytes, ms);
  });
}

// 一轮并行下载：streams 条连接各拉 perStream 字节，回调 (err, totalBytes, ms)
function downloadRound(streams, perStream, offsetBase, cb) {
  let done = 0, total = 0, firstErr = null;
  const t0 = Date.now();
  for (let i = 0; i < streams; i++) {
    downloadSlice(offsetBase + i * perStream, perStream, 30, function (err, bytes) {
      if (err && !firstErr) firstErr = err;
      total += bytes;
      if (++done === streams) cb(total > 0 ? null : firstErr, total, Date.now() - t0);
    });
  }
}

function fmtMbps(bytes, ms) {
  if (!bytes || !ms) return 0;
  return (bytes * 8) / (ms / 1000) / 1e6;
}
function fmt(n) { return n >= 100 ? n.toFixed(0) : n.toFixed(1); }

function finish(lines, subtitle) {
  const content = lines.join("\n");
  console.log("[OpenSpeedTest]\n" + content);
  $notification.post("OpenSpeedTest 测速", subtitle, content);
  $done();
}

// 1) 延迟：3 次小请求取最小
function ping(times, acc, cb) {
  if (times <= 0) return cb(acc.length ? Math.min.apply(null, acc) : null);
  downloadSlice(0, 1, 10, function (err, bytes, ms) {
    if (!err) acc.push(ms); else lastPingErr = err;
    ping(times - 1, acc, cb);
  });
}

let lastPingErr = null;
function tryHosts(idx) {
  if (idx >= DL_HOSTS.length) {
    return finish(["测速失败：测速服务器全部超时", "错误：" + lastPingErr,
      "去 Loon 请求记录里看 open.cachefly.net 走了哪个策略/节点",
      "若走了 DIRECT 或死节点，换个节点入口运行再试"], "连接失败");
  }
  DL_URL = DL_HOSTS[idx];
  ping(2, [], function (latency) {
    if (latency === null) {
      console.log("[OpenSpeedTest] " + DL_URL + " 不通，换备用服务器…");
      return tryHosts(idx + 1);
    }
    onLatency(latency);
  });
}
tryHosts(0);
function onLatency(latency) {
  console.log("[OpenSpeedTest] 延迟 " + latency + " ms，开始下载测速…");

  // 2) 探针：先拉 1MB 估速，再决定正式测速的数据量（目标约 6 秒）
  downloadSlice(0, 1024 * 1024, 20, function (err, bytes, ms) {
    if (err || !bytes) {
      return finish(["延迟 " + latency + " ms", "下载测速失败：" + err], "下载失败");
    }
    const est = fmtMbps(bytes, ms); // Mbps
    const rangeIgnored = bytes > 2 * 1024 * 1024; // 服务器没理 Range，返回了整个文件
    let roundBytes = Math.min(18, Math.max(1.5, (est / 8) * 2.5)) * 1024 * 1024;
    const streams = rangeIgnored ? 1 : 3;
    if (rangeIgnored) roundBytes = bytes; // 单连接拉整文件，按实际大小计

    let totalBytes = 0, totalMs = 0, rounds = 0;
    (function round() {
      const perStream = Math.floor(roundBytes / streams);
      downloadRound(streams, perStream, rounds * roundBytes, function (rErr, rBytes, rMs) {
        if (rErr && totalBytes === 0) {
          return finish(["延迟 " + latency + " ms", "下载测速失败：" + rErr], "下载失败");
        }
        totalBytes += rBytes;
        totalMs += rMs;
        rounds++;
        // 测满约 6 秒或最多 3 轮就停；总时长超 40 秒也停，给上传留时间
        if (totalMs < 6000 && rounds < 3 && Date.now() - START < 40000) return round();
        const down = fmtMbps(totalBytes, totalMs);
        console.log("[OpenSpeedTest] 下载 " + fmt(down) + " Mbps，开始上传测速…");
        upload(latency, down);
      });
    })();
  });
}

// 3) 上传：POST 一段数据到 /upload 计时
function upload(latency, down) {
  const sizeMB = Math.min(10, Math.max(1, (down / 8) * 3));
  const size = Math.floor(sizeMB * 1024 * 1024);
  const chunk = new Array(65537).join("x"); // 64KB
  let body = "";
  while (body.length < size) body += chunk;
  body = body.slice(0, size);

  const params = reqParams({
    url: UL_HOSTS[0] + "?r=" + Math.random().toString(36).slice(2),
    headers: { "User-Agent": UA, "Content-Type": "application/octet-stream", Referer: REFERER },
    body: body,
    timeout: 40
  });
  const t0 = Date.now();
  $httpClient.post(params, function (err, resp) {
    if ((err || !resp || resp.status < 200 || resp.status >= 300) && !upload.retried) {
      upload.retried = true;
      console.log("[OpenSpeedTest] 上传主服务器失败，换备用…");
      params.url = UL_HOSTS[1] + "?r=" + Math.random().toString(36).slice(2);
      const t1 = Date.now();
      return $httpClient.post(params, function (err2, resp2) {
        report(latency, down, err2, resp2, Date.now() - t1, size);
      });
    }
    report(latency, down, err, resp, Date.now() - t0, size);
  });
}
function report(latency, down, err, resp, ms, size) {
    const ok = !err && resp && resp.status >= 200 && resp.status < 300;
    const up = ok ? fmtMbps(size, ms) : null;
    const lines = [
      "下载 " + fmt(down) + " Mbps",
      "上传 " + (up === null ? "测速失败" : fmt(up) + " Mbps"),
      "延迟 " + latency + " ms" + (NODE ? " · 节点 " + NODE : ""),
      "服务器 openspeedtest.com · 总用时 " + ((Date.now() - START) / 1000).toFixed(1) + " 秒"
    ];
    finish(lines, "↓ " + fmt(down) + " Mbps · ↑ " + (up === null ? "—" : fmt(up) + " Mbps"));
}
