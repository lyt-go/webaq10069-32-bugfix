// src/domain/size-format.ts
var SIZE_PATTERN = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[ \t]*(kb|k|mb|m))?$/i;
var MB_TO_KB = 1024;
function formatNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1e3) / 1e3;
  return String(rounded);
}
function formatKB(kb) {
  return `${formatNumber(kb)}KB`;
}
function parseSize(input) {
  const raw = String(input ?? "").trim();
  if (!raw) {
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: "", reason: "\u4F53\u79EF\u8BFB\u6570\u4E3A\u7A7A" };
  }
  const match = raw.match(SIZE_PATTERN);
  if (!match) {
    const dotCount = (raw.match(/\./g) ?? []).length;
    let reason;
    if (dotCount > 1) {
      reason = `\u300C${raw}\u300D\u4E0D\u662F\u5408\u6CD5\u5C0F\u6570\uFF1A\u6570\u5B57\u4E2D\u51FA\u73B0\u4E86\u591A\u4E2A\u5C0F\u6570\u70B9\uFF08\u5982 1.2.3KB\uFF09\u3002\u8BF7\u586B\u5199\u5355\u4E2A\u5C0F\u6570\u52A0\u5355\u4F4D\uFF0C\u4F8B\u5982 1.2KB\u30010.5KB`;
    } else if (/\d/.test(raw) && /[a-z]/i.test(raw)) {
      reason = `\u300C${raw}\u300D\u7684\u5355\u4F4D\u65E0\u6CD5\u8BC6\u522B\uFF0C\u53EA\u652F\u6301 KB\uFF08\u6216 K\uFF09\u4E0E MB\uFF08\u6216 M\uFF09\uFF0C\u4F8B\u5982 1.2KB\u30012.5MB`;
    } else if (/^[+-]/.test(raw)) {
      reason = `\u300C${raw}\u300D\u4E3A\u8D1F\u6570\uFF0C\u4F53\u79EF\u8BFB\u6570\u4E0D\u80FD\u4E3A\u8D1F`;
    } else {
      reason = `\u300C${raw}\u300D\u683C\u5F0F\u9519\u8BEF\uFF0C\u5E94\u4E3A\u6570\u5B57\u52A0\u53EF\u9009\u5355\u4F4D\uFF0C\u4F8B\u5982 1.2KB\u30010.5KB\u3001512KB`;
    }
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: raw, reason };
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) {
    return { raw, ok: false, kb: null, value: null, unit: null, canonical: raw, reason: `\u300C${raw}\u300D\u4E0D\u662F\u6709\u6548\u7684\u975E\u8D1F\u4F53\u79EF` };
  }
  const unitToken = (match[2] ?? "").toLowerCase();
  const unit = unitToken ? unitToken.startsWith("m") ? "MB" : "KB" : null;
  const kb = value * (unit === "MB" ? MB_TO_KB : 1);
  return {
    raw,
    ok: true,
    kb,
    value,
    unit,
    canonical: `${formatNumber(kb)}KB`
  };
}
function parseSizeKB(input) {
  const result = parseSize(input);
  return result.ok ? result.kb : null;
}
function parseStrictDelta(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^([+-]?)([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[ \t]*(kb|k|mb|m))?$/i);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const value = Number(match[2]);
  if (!Number.isFinite(value)) return null;
  const unit = (match[3] ?? "").toLowerCase();
  return sign * value * (unit.startsWith("m") ? MB_TO_KB : 1);
}
function evaluateSizeRow(row) {
  const before = parseSize(row["\u538B\u7F29\u524D"]);
  const after = parseSize(row["\u538B\u7F29\u540E"]);
  const problems = [];
  if (!before.ok) problems.push(`\u538B\u7F29\u524D\uFF1A${before.reason}`);
  if (!after.ok) problems.push(`\u538B\u7F29\u540E\uFF1A${after.reason}`);
  if (before.ok && after.ok && after.kb > before.kb) {
    problems.push(`\u538B\u7F29\u540E ${after.canonical} \u5927\u4E8E\u538B\u7F29\u524D ${before.canonical}`);
  }
  const legal = problems.length === 0;
  const savedKB = legal ? Math.max(0, before.kb - after.kb) : null;
  return { before, after, legal, problems, savedKB };
}
export {
  evaluateSizeRow,
  formatKB,
  formatNumber,
  parseSize,
  parseSizeKB,
  parseStrictDelta
};
