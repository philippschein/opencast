// Checks the complete structure of a response: every field or element, and the types of all JSON values.
// A difference fails the test and is reported with its position, e.g. "results[0].name: missing".

// A list that may be empty, e.g. listOf({ id: "string" }). A list written as [{ id: "string" }] must not be empty.
const listOf = (item) => ({ __listOf: item });

// An object whose keys are data instead of field names, e.g. mapOf("string") for { "deu": "German" }.
const mapOf = (value) => ({ __mapOf: value });

// A value that has one of several structures, e.g. oneOf({ id: "string" }, "null").
const oneOf = (...options) => ({ __oneOf: options });

// JSON that Opencast converts from XML: a single object, or a list if there are several, e.g. oneOrList({ id: "string" }).
const oneOrList = (item) => ({ __oneOrList: item });

const typeOf = (value) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
};

const matchesType = (value, types) =>
  types.split("|").some((type) => type === "any" || type === typeOf(value) || (type === "empty" && value === "")
    || (type === "number" && typeOf(value) === "integer"));

function jsonProblems(value, expected, path) {
  const at = path || "response";
  if (typeof expected === "string") {
    return matchesType(value, expected) ? [] : [`${at}: expected ${expected}, got ${typeOf(value)}`];
  }
  if (expected.__oneOf) {
    const results = expected.__oneOf.map((option) => jsonProblems(value, option, path));
    return results.find((problems) => problems.length === 0) || results.sort((a, b) => a.length - b.length)[0];
  }
  if ("__oneOrList" in expected) {
    if (!Array.isArray(value)) return jsonProblems(value, expected.__oneOrList, path);
    if (value.length < 2) return [`${at}: expected an object or several, got a list of ${value.length}`];
    return value.flatMap((entry, i) => jsonProblems(entry, expected.__oneOrList, `${path}[${i}]`));
  }
  if (Array.isArray(expected) || "__listOf" in expected) {
    if (!Array.isArray(value)) return [`${at}: expected list, got ${typeOf(value)}`];
    if (Array.isArray(expected) && value.length === 0) return [`${at}: list is empty`];
    const item = Array.isArray(expected) ? expected[0] : expected.__listOf;
    return value.flatMap((entry, i) => jsonProblems(entry, item, `${path}[${i}]`));
  }
  if (typeOf(value) !== "object") return [`${at}: expected object, got ${typeOf(value)}`];
  const child = (key) => (path ? `${path}.${key}` : key);
  if ("__mapOf" in expected) {
    return Object.keys(value).flatMap((key) => jsonProblems(value[key], expected.__mapOf, child(key)));
  }
  const known = {};
  const problems = [];
  for (const name of Object.keys(expected)) {
    const optional = name.endsWith("?");
    const key = optional ? name.slice(0, -1) : name;
    known[key] = true;
    if (key in value) problems.push(...jsonProblems(value[key], expected[name], child(key)));
    else if (!optional) problems.push(`${child(key)}: missing`);
  }
  for (const key of Object.keys(value)) {
    if (!known[key]) problems.push(`${child(key)}: unexpected`);
  }
  return problems;
}

function fail(problems) {
  if (problems.length > 0) {
    const more = problems.length > 10 ? `; and ${problems.length - 10} more` : "";
    throw new Error(problems.slice(0, 10).join("; ") + more);
  }
}

// Compares a JSON body with its expected structure:
//   checkJson(res.getBody(), { total: "integer", "note?": "string", results: [{ id: "string|null" }] });
// Types: string, empty (""), integer, number, boolean, null, any. "|" separates alternatives, "?" marks an optional field.
const checkJson = (body, expected) => fail(jsonProblems(body, expected, ""));

// Every element and attribute of an XML document by its path, without namespaces and their prefixes.
function xmlPaths(body) {
  const local = (name) => name.replace(/^.*:/, "");
  const found = {};
  const stack = [];
  const tags = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let tag;
  while ((tag = tags.exec(body)) !== null) {
    if (!tag[2]) continue;
    if (tag[1]) {
      stack.pop();
      continue;
    }
    stack.push(local(tag[2]));
    const path = stack.join("/");
    const attributes = (tag[3].match(/[\w:.-]+(?=\s*=\s*["'])/g) || []).filter((name) => !/^(xmlns|xsi:)/.test(name));
    found[path] = found[path] || [];
    found[path].push(attributes.map(local));
    if (tag[4]) stack.pop();
  }
  return found;
}

// Compares an XML body with its expected structure, one element per line, indented below its parent and followed
// by its attributes. "?" marks an optional element or attribute:
//   checkXml(res.getBody(), `
//     organizations
//       organization id
//         name
//         anonymousRole?`);
function checkXml(body, expected) {
  if (typeof body !== "string") throw new Error(`response: expected XML, got ${typeOf(body)}`);
  const found = xmlPaths(body);
  const known = {};
  const problems = [];
  const stack = [];
  for (const line of expected.split("\n").filter((l) => l.trim())) {
    const indent = line.search(/\S/);
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const [name, ...attributes] = line.trim().split(/\s+/);
    const parent = stack.length > 0 ? `${stack[stack.length - 1].path}/` : "";
    const path = parent + name.replace("?", "");
    stack.push({ indent, path });
    known[path] = attributes.map((a) => a.replace("?", ""));
    const parentFound = !parent || found[parent.slice(0, -1)];
    if (!found[path]) {
      if (!name.endsWith("?") && parentFound) problems.push(`${path}: missing`);
      continue;
    }
    for (const attribute of attributes.filter((a) => !a.endsWith("?"))) {
      if (!found[path].every((names) => names.includes(attribute))) problems.push(`${path}@${attribute}: missing`);
    }
  }
  for (const path of Object.keys(found)) {
    if (!known[path]) problems.push(`${path}: unexpected`);
    else {
      const extra = found[path].flat().filter((a) => !known[path].includes(a));
      for (const attribute of extra.filter((a, i) => extra.indexOf(a) === i)) {
        problems.push(`${path}@${attribute}: unexpected`);
      }
    }
  }
  fail(problems);
}

module.exports = { checkJson, checkXml, listOf, mapOf, oneOf, oneOrList };
