// Turns Bruno's JSON report into results for GitHub:
//
//   node scripts/report.js results.json            writes the job summary and the error annotations
//   node scripts/report.js results.json --comment  prints the comment for the pull request
//
// HEAD_SHA, RUN_URL, REPORT_URL: optional, the tested commit and links to the workflow run and the uploaded report
// GITHUB_STEP_SUMMARY: file for the summary, set by GitHub (without it, the summary is printed)

const fs = require("fs");
const path = require("path");

// GitHub allows 10 error annotations per step, 1 MiB per summary and 65536 characters per comment.
const MAX_ANNOTATIONS = 10;
const MAX_SUMMARY_TABLE = 900000;
const MAX_COMMENT_TABLE = 50000;
const MAX_REASON = 300;

// The first line of the comment. The workflow finds the comment of an earlier run by it.
const COMMENT_MARKER = "<!-- bruno-test-results -->";

const NO_REPORT = "There is no readable report of the tests. See the log of the step \"run bruno tests\".";

const CHECKS = ["assertionResults", "testResults", "preRequestTestResults", "postResponseTestResults"];

function getReasons(result) {
  const reasons = result.error ? [String(result.error)] : [];
  for (const check of CHECKS.flatMap(key => result[key] || [])) {
    if (check.status === "fail") {
      reasons.push(`${check.description || `${check.lhsExpr} ${check.rhsExpr}`}: ${check.error}`);
    }
  }
  if (reasons.length === 0 && ["error", "fail"].includes(result.status)) {
    reasons.push("Request failed");
  }
  return reasons.map(reason => reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON)}…` : reason);
}

function readRequests(file) {
  const report = JSON.parse(fs.readFileSync(file, "utf8"));
  return [].concat(report).flatMap(iteration => iteration.results).map(result => {
    const reasons = getReasons(result);
    const name = result.test.filename.replace(/^tests\//, "");
    return {
      file: result.test.filename,
      name,
      folder: path.posix.dirname(name),
      seconds: result.runDuration || 0,
      state: reasons.length > 0 ? "failed" : result.status === "skipped" ? "skipped" : "passed",
      reasons
    };
  });
}

function filter(requests, state) {
  return requests.filter(request => request.state === state);
}

// Text from a report must not become Markdown, HTML, a link or a mention. So everything except letters, digits and
// harmless characters is written as an HTML entity.
function formatCode(text) {
  const escaped = text
    .replace(/\s+/g, " ")
    .replace(/[^\p{L}\p{N} ,/()='-]/gu, char => `&#${char.codePointAt(0)};`);
  return `<code>${escaped}</code>`;
}

function createFailedTable(failed, maxLength) {
  const lines = ["| Request | Reason |", "| --- | --- |"];
  let length = 0;
  for (const [index, request] of failed.entries()) {
    const line = `| ${formatCode(request.name)} | ${request.reasons.map(formatCode).join("<br>")} |`;
    length += line.length;
    if (length > maxLength) {
      return [...lines, "", `${failed.length - index} more requests failed. The full report lists all of them.`];
    }
    lines.push(line);
  }
  return lines;
}

function createFolderTable(requests) {
  const folders = [...new Set(requests.map(request => request.folder))];
  return ["| Folder | Passed | Failed | Skipped |", "| --- | ---: | ---: | ---: |", ...folders.map(folder => {
    const inFolder = requests.filter(request => request.folder === folder);
    const counts = ["passed", "failed", "skipped"].map(state => filter(inFolder, state).length);
    return `| ${formatCode(folder)} | ${counts.join(" | ")} |`;
  })];
}

function createDetails(title, lines, open) {
  return ["", `<details${open ? " open" : ""}><summary>${title}</summary>`, "", ...lines, "", "</details>"];
}

// The text of the job summary and of the comment. Without a report, requests is null.
function createText(requests, maxTableLength, showFailed) {
  const lines = ["## API tests", ""];
  const failed = requests ? filter(requests, "failed") : [];
  if (requests) {
    const seconds = Math.round(requests.reduce((sum, request) => sum + request.seconds, 0));
    lines.push(`**${filter(requests, "passed").length} of ${requests.length} requests passed**, ` +
      `${failed.length} failed, ${filter(requests, "skipped").length} skipped (${seconds} s)`,
      "", "These tests call the REST API of an Opencast built with this change and check the responses.");
  } else {
    lines.push(NO_REPORT);
  }
  if (failed.length > 0) {
    lines.push("Not every failure is caused by this change: tests for known bugs in Opencast fail until the bugs are " +
      "fixed.");
  }
  const { HEAD_SHA, RUN_URL, REPORT_URL } = process.env;
  const links = [
    HEAD_SHA && `Commit ${HEAD_SHA}`,
    RUN_URL && `[Workflow run](${RUN_URL})`,
    REPORT_URL && `[Download the full report](${REPORT_URL})`
  ].filter(Boolean);
  if (links.length > 0) {
    lines.push("", links.join(" · "));
  }
  if (failed.length > 0) {
    const table = createFailedTable(failed, maxTableLength);
    lines.push(...createDetails(`Failed requests (${failed.length})`, table, showFailed));
  }
  if (requests) {
    lines.push(...createDetails("Results by folder", createFolderTable(requests), false));
  }
  return `${lines.join("\n")}\n`;
}

function annotate(message, properties) {
  const escapeData = text => text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const escapeProperty = text => escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const list = Object.entries(properties).map(([key, value]) => `${key}=${escapeProperty(value)}`).join(",");
  console.log(`::error ${list}::${escapeData(message)}`);
}

function writeAnnotations(requests) {
  const failed = filter(requests, "failed");
  const shown = failed.length > MAX_ANNOTATIONS ? failed.slice(0, MAX_ANNOTATIONS - 1) : failed;
  for (const request of shown) {
    // GitHub leaves out the title in the log, so the name of the request is part of the message.
    annotate([request.name, ...request.reasons].join("\n"), {
      file: path.relative(process.env.GITHUB_WORKSPACE || process.cwd(), path.resolve(request.file)),
      title: "API tests: failed request"
    });
  }
  if (failed.length > shown.length) {
    annotate(`${failed.length - shown.length} more requests failed. The job summary lists all of them.`,
      { title: "API tests: more failed requests" });
  }
}

function writeSummary(summary) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  } else {
    console.log(summary);
  }
}

const [file, mode] = process.argv.slice(2);
let requests = null;
try {
  requests = readRequests(file);
} catch (error) {
  console.error(`Can't read ${file}: ${error.message}`);
}

if (mode === "--comment") {
  console.log(`${COMMENT_MARKER}\n${createText(requests, MAX_COMMENT_TABLE, false)}`);
} else {
  writeSummary(createText(requests, MAX_SUMMARY_TABLE, true));
  if (requests) {
    writeAnnotations(requests);
  } else {
    annotate(NO_REPORT, { title: "API tests: no report" });
    process.exitCode = 1;
  }
}
