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

// src/data/workflow-store.ts
function uid(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.toUpperCase();
}

// src/domain/correction.ts
var CORRECTION_PREFIX = "CORR";
function buildOriginalSnapshot(compareRow, sizeRows, linkedSizeRowId) {
  const rowId = Number(compareRow.id);
  const linked = (linkedSizeRowId != null ? sizeRows.find((r) => Number(r.id) === Number(linkedSizeRowId)) : void 0) ?? sizeRows.find((r) => String(r["\u767B\u8BB0\u7F16\u53F7"] ?? "") === String(compareRow["\u767B\u8BB0\u7F16\u53F7"] ?? "")) ?? sizeRows.find((r) => String(r["\u751F\u6548\u7248\u672C"] ?? "") === String(compareRow["\u5BF9\u6BD4\u7248\u672C"] ?? ""));
  const adoptedSizeInputs = [];
  if (linked) {
    const verdict = evaluateSizeRow(linked);
    adoptedSizeInputs.push({
      sizeRowId: Number(linked.id),
      \u5206\u7247\u7F16\u53F7: String(linked["\u5206\u7247\u7F16\u53F7"] ?? ""),
      \u538B\u7F29\u524D: String(linked["\u538B\u7F29\u524D"] ?? ""),
      \u538B\u7F29\u540E: String(linked["\u538B\u7F29\u540E"] ?? ""),
      parseNote: verdict.legal ? `\u4E25\u683C\u89E3\u6790\u5408\u6CD5\uFF1A\u538B\u7F29\u524D ${verdict.before.canonical} / \u538B\u7F29\u540E ${verdict.after.canonical}` : `\u539F\u503C\u4FDD\u7559\u4F46\u6309\u7EDF\u4E00\u89C4\u5219\u5224\u4E3A\u975E\u6CD5\uFF0C\u4E0D\u8BA1\u5165\u7EDF\u8BA1\uFF1A${verdict.problems.join("\uFF1B")}`
    });
  }
  return {
    moduleKey: "compare2",
    rowId,
    \u767B\u8BB0\u7F16\u53F7: String(compareRow["\u767B\u8BB0\u7F16\u53F7"] ?? `COMP-${rowId.toString().padStart(4, "0")}`),
    \u57FA\u51C6\u7248\u672C: String(compareRow["\u57FA\u51C6\u7248\u672C"] ?? ""),
    \u5BF9\u6BD4\u7248\u672C: String(compareRow["\u5BF9\u6BD4\u7248\u672C"] ?? ""),
    \u4F53\u79EF\u5DEE\u5F02: String(compareRow["\u4F53\u79EF\u5DEE\u5F02"] ?? ""),
    \u8D1F\u8D23\u4EBA: String(compareRow["\u8D1F\u8D23\u4EBA"] ?? ""),
    status: String(compareRow.status ?? ""),
    \u9644\u6CE8: String(compareRow["\u9644\u6CE8"] ?? ""),
    adoptedSizeInputs,
    snapshotAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function evaluateSubmissionAcceptance(measurement) {
  if (measurement?.real) {
    return {
      status: "\u5DF2\u53D7\u7406",
      method: "submit-ready",
      note: "\u63D0\u4EA4\u65F6\u65E7\u7248\u771F\u5B9E\u811A\u672C\u7684 gzip \u4E0E\u4E0D\u538B\u7F29\u4E24\u6B21\u8BBF\u95EE\u8BFB\u6570\u5DF2\u771F\u5B9E\u5230\u9F50\u4E14\u6307\u7EB9\u4E00\u81F4\uFF0C\u8BA2\u6B63\u968F\u63D0\u4EA4\u4E00\u5E76\u786E\u5B9A\u4E3A\u5BF9\u5916\u53EF\u7528\u3002"
    };
  }
  return {
    status: "\u5F85\u8865",
    method: null,
    note: "\u5C1A\u672A\u53D6\u5F97\u53EF\u6838\u9A8C\u7684\u65E7\u7248\u771F\u5B9E\u811A\u672C\u4E24\u6B21\u8BBF\u95EE\u8BC1\u636E\uFF0C\u66F4\u6B63\u5148\u767B\u8BB0\u4E3A\u5F85\u8865\uFF1B\u53EF\u4ECE\u5BFC\u51FA\u7684\u5F85\u8865\u6536\u76CA\u6587\u4EF6\u5BF9\u539F\u62A5\u544A\u53D1\u8D77\u5B9E\u9645\u590D\u67E5\u3002"
  };
}
function createCorrectionRecord(input) {
  const original = buildOriginalSnapshot(input.compareRow, input.sizeRows, input.sizeRowId);
  const acceptance = evaluateSubmissionAcceptance(input.measurement);
  const linkedSize = input.sizeRowId != null ? input.sizeRows.find((r) => Number(r.id) === Number(input.sizeRowId)) ?? null : original.adoptedSizeInputs[0] ? input.sizeRows.find((r) => Number(r.id) === original.adoptedSizeInputs[0].sizeRowId) ?? null : null;
  return {
    id: uid(CORRECTION_PREFIX),
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    handler: input.handler.trim() || "\u7ECF\u529E\u4EBA",
    version: original.\u5BF9\u6BD4\u7248\u672C || original.\u57FA\u51C6\u7248\u672C,
    compareRowId: Number(input.compareRow.id),
    original,
    reportId: input.reportRow ? Number(input.reportRow.id) : null,
    reportTitle: input.reportRow ? String(input.reportRow["\u62A5\u544A\u6807\u9898"] ?? "") : "",
    sizeRowId: linkedSize ? Number(linkedSize.id) : input.sizeRowId,
    keptOriginalApplication: {
      \u57FA\u51C6\u7248\u672C: original.\u57FA\u51C6\u7248\u672C,
      \u5BF9\u6BD4\u7248\u672C: original.\u5BF9\u6BD4\u7248\u672C,
      \u4F53\u79EF\u5DEE\u5F02: original.\u4F53\u79EF\u5DEE\u5F02,
      sizeBefore: linkedSize ? String(linkedSize["\u538B\u7F29\u524D"] ?? "") : original.adoptedSizeInputs[0]?.\u538B\u7F29\u524D ?? "",
      sizeAfter: linkedSize ? String(linkedSize["\u538B\u7F29\u540E"] ?? "") : original.adoptedSizeInputs[0]?.\u538B\u7F29\u540E ?? ""
    },
    correctionNote: input.note.trim(),
    scriptTarget: input.scriptTarget ?? (input.measurement ? { url: input.measurement.scriptUrl, version: input.measurement.version, immutableUrl: input.measurement.immutableUrl } : null),
    measurementId: input.measurement?.id ?? null,
    measurement: input.measurement ?? null,
    status: acceptance.status,
    acceptedAt: acceptance.status === "\u5DF2\u53D7\u7406" ? (/* @__PURE__ */ new Date()).toISOString() : null,
    acceptanceMethod: acceptance.method,
    acceptanceNote: acceptance.note,
    delivery: { state: "\u672A\u53D1\u9001", recipient: "\u503C\u73ED\u4EBA", deliveredAt: null },
    rechecks: [],
    receiptIds: []
  };
}
function toRegistrationLine(row) {
  const verdict = evaluateSizeRow(row);
  return {
    id: Number(row.id),
    \u5206\u7247\u7F16\u53F7: String(row["\u5206\u7247\u7F16\u53F7"] ?? ""),
    \u767B\u8BB0\u7F16\u53F7: String(row["\u767B\u8BB0\u7F16\u53F7"] ?? ""),
    \u8D1F\u8D23\u4EBA: String(row["\u8D1F\u8D23\u4EBA"] ?? ""),
    \u751F\u6548\u7248\u672C: String(row["\u751F\u6548\u7248\u672C"] ?? ""),
    \u538B\u7F29\u524D\u539F\u503C: String(row["\u538B\u7F29\u524D"] ?? ""),
    \u538B\u7F29\u540E\u539F\u503C: String(row["\u538B\u7F29\u540E"] ?? ""),
    \u538B\u7F29\u524DKB: verdict.before.kb,
    \u538B\u7F29\u540EKB: verdict.after.kb,
    \u5408\u6CD5\u6027: verdict.legal ? "\u5408\u6CD5" : "\u975E\u6CD5",
    \u4E0D\u8BA1\u5165\u539F\u56E0: verdict.problems,
    \u6765\u6E90: "\u4EBA\u5DE5\u767B\u8BB0"
  };
}
function toBrowserReading(correction) {
  const m = correction.measurement;
  if (!m) return null;
  return {
    correctionId: correction.id,
    correctionStatus: correction.status,
    version: m.version || correction.version,
    scriptPath: m.scriptPath,
    scriptUrl: m.scriptUrl,
    immutableUrl: m.immutableUrl,
    channel: m.channel,
    capturedAt: m.capturedAt,
    gzipWireBytes: m.gzip?.ok ? m.gzip.wireBytes : null,
    gzipKB: m.gzip?.ok ? Math.round(m.gzip.wireBytes / 1024 * 1e3) / 1e3 : null,
    plainBytes: m.plain?.ok ? m.plain.decodedBytes : null,
    plainKB: m.plain?.ok ? Math.round(m.plain.decodedBytes / 1024 * 1e3) / 1e3 : null,
    gzipSha256: m.gzip?.sha256 ?? "",
    plainSha256: m.plain?.sha256 ?? "",
    fingerprintMatch: m.fingerprintMatch,
    real: m.real,
    \u6765\u6E90: "\u6D4F\u89C8\u5668\u5B9E\u9645\u6536\u5230\u7684\u540C\u53D1\u5E03\u54CD\u5E94"
  };
}
function buildVersionGainsReport(params) {
  const { version, sizeRows, corrections } = params;
  const exportedAt = params.exportedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const versionRows = sizeRows.filter((row) => String(row["\u751F\u6548\u7248\u672C"] ?? "") === version);
  const registrations = versionRows.map(toRegistrationLine);
  const excludedInvalid = registrations.filter((line) => line.\u5408\u6CD5\u6027 === "\u975E\u6CD5");
  const legalLines = registrations.filter((line) => line.\u5408\u6CD5\u6027 === "\u5408\u6CD5");
  const beforeKB = Math.round(legalLines.reduce((sum, line) => sum + (line.\u538B\u7F29\u524DKB ?? 0), 0) * 1e3) / 1e3;
  const afterKB = Math.round(legalLines.reduce((sum, line) => sum + (line.\u538B\u7F29\u540EKB ?? 0), 0) * 1e3) / 1e3;
  const savedKB = Math.round((beforeKB - afterKB) * 1e3) / 1e3;
  const rate = beforeKB > 0 ? ((beforeKB - afterKB) / beforeKB * 100).toFixed(1) : "0";
  const versionCorrections = corrections.filter((c) => c.version === version).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const requestedCorrectionId = params.selectedCorrectionId ?? null;
  const selected = (requestedCorrectionId ? versionCorrections.find((c) => c.id === requestedCorrectionId) ?? null : null) ?? versionCorrections[0] ?? null;
  const browserReadings = versionCorrections.map(toBrowserReading).filter((item) => item !== null);
  const pendingReasons = [];
  let reportStatus = "\u6B63\u5F0F";
  if (selected) {
    if (selected.status === "\u5F85\u8865") {
      reportStatus = "\u5F85\u8865";
      pendingReasons.push(`\u66F4\u6B63 ${selected.id}\uFF08\u539F\u786E\u8BA4 ${selected.original.\u767B\u8BB0\u7F16\u53F7}\uFF09\u5C1A\u5F85\u72EC\u7ACB\u590D\u67E5\u786E\u8BA4`);
    }
    if (!selected.measurement?.real) {
      reportStatus = "\u5F85\u8865";
      pendingReasons.push("\u65E7\u7248\u771F\u5B9E\u811A\u672C\u7684 gzip \u4E0E\u4E0D\u538B\u7F29\u8BFB\u6570\u5C1A\u672A\u771F\u5B9E\u5230\u9F50\u6216\u6307\u7EB9\u4E0D\u4E00\u81F4");
    }
  } else {
    pendingReasons.push(`\u7248\u672C ${version} \u6682\u65E0\u5173\u8054\u66F4\u6B63\u8BB0\u5F55\uFF0C\u672C\u6587\u4EF6\u4EC5\u542B\u4EBA\u5DE5\u767B\u8BB0\u53E3\u5F84\u7684\u4F53\u79EF\u6C47\u603B`);
  }
  if (excludedInvalid.length > 0) {
    pendingReasons.push(
      `\u6709 ${excludedInvalid.length} \u7B14\u767B\u8BB0\u672A\u901A\u8FC7\u7EDF\u4E00\u5C3A\u5BF8\u89C4\u5219\uFF08\u539F\u503C\u4FDD\u7559\u5728\u201C\u65E0\u6548\u767B\u8BB0\u201D\u533A\u6BB5\uFF09\uFF0C\u672A\u8BA1\u5165\u4EFB\u4F55\u6536\u76CA\u6570\u5B57`
    );
  }
  const correctionAccepted = selected?.status === "\u5DF2\u53D7\u7406";
  const oldReadingsComplete = Boolean(selected?.measurement?.real);
  const handoverFileDelivered = selected?.delivery.state === "\u5DF2\u53D1\u9001";
  const notes = [
    "\u5C3A\u5BF8\u89E3\u6790\u7EDF\u4E00\u89C4\u5219\uFF1A\u6570\u5B57\u81F3\u591A\u4E00\u4E2A\u5C0F\u6570\u70B9\uFF0C\u5355\u4F4D\u4EC5 KB/K\u3001MB/M\uFF1B1.2.3KB \u5224\u4E3A\u975E\u6CD5\uFF0C\u539F\u503C\u4FDD\u7559\u3001\u4E0D\u53C2\u4E0E\u7EDF\u8BA1\u3002",
    "\u201C\u4EBA\u5DE5\u767B\u8BB0\u201D\u4E3A\u767B\u8BB0\u4EBA\u586B\u62A5\u7684\u539F\u59CB\u8BFB\u6570\uFF1B\u201C\u6D4F\u89C8\u5668\u5B9E\u9645\u6536\u5230\u7684\u540C\u53D1\u5E03\u54CD\u5E94\u201D\u4E3A\u6D4F\u89C8\u5668\u5BF9\u8BE5\u53D1\u5E03\u771F\u5B9E\u811A\u672C\u4E24\u6B21\u8BBF\u95EE\u7684\u5B9E\u6D4B\uFF0C\u4E8C\u8005\u5206\u522B\u6807\u6CE8\u6765\u6E90\u3002",
    "\u5F85\u8865\u6587\u4EF6\u4E2D\u7684\u6536\u76CA\u5B57\u6BB5\u4E0D\u5F97\u4F5C\u4E3A\u6B63\u5E38\u6536\u76CA\u91C7\u7528\uFF1B\u987B\u4ECE\u56DE\u6267\u5BF9\u8BA2\u6B63\u6240\u6307\u539F\u62A5\u544A\u53D1\u8D77\u5B9E\u9645\u590D\u67E5\uFF0C\u901A\u8FC7\u540E\u91CD\u65B0\u5BFC\u51FA\u3002",
    "\u540C\u4E00\u8DEF\u5F84\u82E5\u540E\u6765\u88AB\u53E6\u4E00\u7248\u672C\u540C\u540D\u811A\u672C\u66FF\u6362\uFF0C\u4EE5\u65E7\u7248\u6307\u7EB9/\u7248\u672C\u7ED1\u5B9A\u7684\u5B9E\u6D4B\u4E3A\u51C6\uFF0C\u6307\u7EB9\u4E0D\u4E00\u81F4\u7684\u54CD\u5E94\u4E0D\u5F97\u9876\u66FF\u3002"
  ];
  return {
    schema: "chunk-station/version-gains@1",
    kind: "version-gains",
    exportedAt,
    version,
    selectedCorrectionId: selected?.id ?? null,
    reportStatus,
    conditions: {
      correctionAccepted: Boolean(correctionAccepted),
      oldReadingsComplete,
      handoverFileDelivered: Boolean(handoverFileDelivered),
      acceptedAtExport: Boolean(correctionAccepted && oldReadingsComplete && !handoverFileDelivered)
    },
    registrations,
    excludedInvalid,
    legalTotals: { beforeKB, afterKB, savedKB, rate: `${rate}%`, legalCount: legalLines.length },
    formalGain: reportStatus === "\u6B63\u5F0F" ? { savedKB, rate: `${rate}%` } : null,
    browserReadings,
    corrections: versionCorrections.map((c) => ({
      id: c.id,
      status: c.status,
      handler: c.handler,
      createdAt: c.createdAt,
      acceptedAt: c.acceptedAt,
      acceptanceMethod: c.acceptanceMethod,
      note: c.correctionNote,
      originalConfirmation: {
        \u767B\u8BB0\u7F16\u53F7: c.original.\u767B\u8BB0\u7F16\u53F7,
        rowId: c.original.rowId,
        \u57FA\u51C6\u7248\u672C: c.original.\u57FA\u51C6\u7248\u672C,
        \u5BF9\u6BD4\u7248\u672C: c.original.\u5BF9\u6BD4\u7248\u672C,
        \u4F53\u79EF\u5DEE\u5F02\u539F\u503C: c.original.\u4F53\u79EF\u5DEE\u5F02,
        \u8D1F\u8D23\u4EBA: c.original.\u8D1F\u8D23\u4EBA,
        status: c.original.status,
        \u9644\u6CE8: c.original.\u9644\u6CE8,
        adoptedSizeInputs: c.original.adoptedSizeInputs
      },
      originalReport: { id: c.reportId, title: c.reportTitle },
      delivery: c.delivery,
      recheckCount: c.rechecks.length,
      latestRecheckPassed: c.rechecks.length ? c.rechecks[c.rechecks.length - 1].passed : null
    })),
    pendingReasons,
    notes
  };
}
function renderGainsCSV(report) {
  const cell = (value) => {
    let text = value === null || value === void 0 ? "" : String(value);
    if (/^[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [];
  rows.push(["\u533A\u6BB5", "\u9879\u76EE", "\u503C"]);
  rows.push(["\u62A5\u544A", "schema", report.schema]);
  rows.push(["\u62A5\u544A", "\u5BFC\u51FA\u65F6\u95F4", report.exportedAt]);
  rows.push(["\u62A5\u544A", "\u7248\u672C", report.version]);
  rows.push(["\u62A5\u544A", "\u6536\u76CA\u72B6\u6001", report.reportStatus]);
  rows.push(["\u9A8C\u6536\u6761\u4EF6", "\u539F\u786E\u8BA4\u7684\u66F4\u6B63\u5DF2\u53D7\u7406", String(report.conditions.correctionAccepted)]);
  rows.push(["\u9A8C\u6536\u6761\u4EF6", "\u65E7\u7248\u6D4F\u89C8\u5668\u8BFB\u6570\u771F\u5B9E\u5230\u9F50", String(report.conditions.oldReadingsComplete)]);
  rows.push(["\u9A8C\u6536\u6761\u4EF6", "\u4EA4\u73ED\u4EBA\u5C1A\u672A\u6536\u5230\u6587\u4EF6", String(!report.conditions.handoverFileDelivered)]);
  rows.push(["\u6536\u76CA\u6C47\u603B", "\u5408\u6CD5\u767B\u8BB0\u6570", String(report.legalTotals.legalCount)]);
  rows.push(["\u6536\u76CA\u6C47\u603B", "\u538B\u7F29\u524D\u5408\u8BA1KB", String(report.legalTotals.beforeKB)]);
  rows.push(["\u6536\u76CA\u6C47\u603B", "\u538B\u7F29\u540E\u5408\u8BA1KB", String(report.legalTotals.afterKB)]);
  rows.push(["\u6536\u76CA\u6C47\u603B", "\u6B63\u5F0F\u8282\u7701KB", report.formalGain ? String(report.formalGain.savedKB) : "\u5F85\u8865\uFF08\u590D\u67E5\u901A\u8FC7\u524D\u4E0D\u5F97\u8BA1\u5165\u6B63\u5E38\u6536\u76CA\uFF09"]);
  rows.push(["\u6536\u76CA\u6C47\u603B", "\u8282\u7701\u7387", report.formalGain ? report.formalGain.rate : "\u5F85\u8865"]);
  for (const line of report.registrations) {
    rows.push([
      line.\u5408\u6CD5\u6027 === "\u975E\u6CD5" ? "\u65E0\u6548\u767B\u8BB0(\u4E0D\u8BA1\u5165\u6536\u76CA)" : "\u4EBA\u5DE5\u767B\u8BB0",
      `#${line.id} ${line.\u5206\u7247\u7F16\u53F7}`,
      [
        `\u6765\u6E90=${line.\u6765\u6E90}`,
        `\u538B\u7F29\u524D\u539F\u503C=${line.\u538B\u7F29\u524D\u539F\u503C}(${line.\u538B\u7F29\u524DKB === null ? "\u975E\u6CD5" : formatKB(line.\u538B\u7F29\u524DKB)})`,
        `\u538B\u7F29\u540E\u539F\u503C=${line.\u538B\u7F29\u540E\u539F\u503C}(${line.\u538B\u7F29\u540EKB === null ? "\u975E\u6CD5" : formatKB(line.\u538B\u7F29\u540EKB)})`,
        `\u767B\u8BB0\u7F16\u53F7=${line.\u767B\u8BB0\u7F16\u53F7}`,
        `\u8D1F\u8D23\u4EBA=${line.\u8D1F\u8D23\u4EBA}`,
        line.\u4E0D\u8BA1\u5165\u539F\u56E0.length ? `\u539F\u56E0=${line.\u4E0D\u8BA1\u5165\u539F\u56E0.join("\uFF1B")}` : "\u5408\u6CD5\u8BA1\u5165"
      ].join("\uFF5C")
    ]);
  }
  for (const reading of report.browserReadings) {
    rows.push([
      "\u6D4F\u89C8\u5668\u5B9E\u6D4B\u54CD\u5E94",
      `${reading.correctionId} ${reading.version} ${reading.scriptPath}`,
      [
        `\u6765\u6E90=${reading.\u6765\u6E90}`,
        `\u5730\u5740=${reading.scriptUrl}`,
        reading.immutableUrl ? `\u65E7\u7248\u56FA\u5B9A\u5730\u5740=${reading.immutableUrl}` : "",
        `\u6355\u83B7\u65F6\u95F4=${reading.capturedAt}`,
        `gzip\u5B9E\u6536=${reading.gzipWireBytes ?? "\u2014"}\u5B57\u8282(${reading.gzipKB ?? "\u2014"}KB)`,
        `\u4E0D\u538B\u7F29=${reading.plainBytes ?? "\u2014"}\u5B57\u8282(${reading.plainKB ?? "\u2014"}KB)`,
        `\u6307\u7EB9\u4E00\u81F4=${reading.fingerprintMatch}`,
        `\u771F\u5B9E\u5230\u9F50=${reading.real}`,
        `gzipSha=${reading.gzipSha256}`,
        `plainSha=${reading.plainSha256}`
      ].filter(Boolean).join("\uFF5C")
    ]);
  }
  for (const c of report.corrections) {
    rows.push([
      "\u66F4\u6B63\u8BB0\u5F55",
      c.id,
      [
        `\u72B6\u6001=${c.status}`,
        `\u7ECF\u529E\u4EBA=${c.handler}`,
        `\u63D0\u4EA4\u65F6\u95F4=${c.createdAt}`,
        `\u53D7\u7406\u65B9\u5F0F=${c.acceptanceMethod ?? "\u672A\u53D7\u7406"}`,
        `\u539F\u786E\u8BA4=${c.originalConfirmation.\u767B\u8BB0\u7F16\u53F7}(${c.originalConfirmation.\u57FA\u51C6\u7248\u672C}->${c.originalConfirmation.\u5BF9\u6BD4\u7248\u672C})`,
        `\u539F\u786E\u8BA4\u91C7\u7528\u4F53\u79EF\u5DEE\u5F02\u539F\u503C=${c.originalConfirmation.\u4F53\u79EF\u5DEE\u5F02\u539F\u503C}`,
        `\u539F\u62A5\u544A=${c.originalReport.id ?? "\u65E0"}\u300A${String(c.originalReport.title).replace(/^[《【\[]+|[》】\]]+$/g, "")}\u300B`,
        `\u4EA4\u4ED8\u72B6\u6001=${c.delivery.state}`,
        `\u590D\u67E5\u6B21\u6570=${c.recheckCount}`,
        `\u6700\u8FD1\u590D\u67E5\u901A\u8FC7=${c.latestRecheckPassed === null ? "\u65E0" : String(c.latestRecheckPassed)}`,
        `\u66F4\u6B63\u8BF4\u660E=${c.note}`
      ].join("\uFF5C")
    ]);
    for (const adopted of c.originalConfirmation.adoptedSizeInputs) {
      rows.push([
        "\u539F\u786E\u8BA4\u66FE\u91C7\u7528\u7684\u4EBA\u5DE5\u8F93\u5165",
        `${c.id} / ${adopted.\u5206\u7247\u7F16\u53F7}`,
        `\u538B\u7F29\u524D=${adopted.\u538B\u7F29\u524D}\uFF1B\u538B\u7F29\u540E=${adopted.\u538B\u7F29\u540E}\uFF1B${adopted.parseNote}`
      ]);
    }
  }
  for (const reason of report.pendingReasons) {
    rows.push(["\u5F85\u8865\u539F\u56E0", "", reason]);
  }
  for (const note of report.notes) {
    rows.push(["\u89C4\u5219\u8BF4\u660E", "", note]);
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\n")}`;
}
function receiptSummary(receipt) {
  const report = receipt.report;
  return `${receipt.filename}\uFF5C${receipt.version}\uFF5C${receipt.reportStatus}\uFF5C${report?.conditions?.acceptedAtExport ? "\u4E09\u6761\u4EF6\u6210\u7ACB" : "\u6761\u4EF6\u672A\u9F50"}`;
}
export {
  CORRECTION_PREFIX,
  buildOriginalSnapshot,
  buildVersionGainsReport,
  createCorrectionRecord,
  evaluateSubmissionAcceptance,
  parseSize,
  receiptSummary,
  renderGainsCSV
};
