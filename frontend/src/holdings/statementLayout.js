// Reconstruct two-line column labels only when both their wording and positions agree.
const epsilon = 0.0001;
const maxWords = 5;
const maxWordGap = 0.025;

function positionedWords(line) {
  if (!Array.isArray(line?.words) || !line.words.length || line.words.length > 32) return null;
  const words = line.words.map(word => ({
    text: String(word.text ?? "").normalize("NFKC").trim(),
    x: word.x,
    endX: word.endX,
  })).sort((a, b) => a.x - b.x);
  return words.every((word, i) => word.text && Number.isFinite(word.x) &&
    Number.isFinite(word.endX) && word.x >= 0 && word.endX <= 1 && word.x < word.endX &&
    (!i || word.x >= words[i - 1].endX - epsilon)) ? words : null;
}

function prefixes(words, start) {
  const groups = [];
  let text = "";
  for (let end = start; end < Math.min(words.length, start + maxWords); end++) {
    if (end > start && words[end].x - words[end - 1].endX > maxWordGap) break;
    text += (text ? " " : "") + words[end].text;
    groups.push({ text, x: words[start].x, endX: words[end].endX, next: end + 1 });
  }
  return groups;
}

function classifyLabel(text, classify) {
  const exact = classify(text);
  if (exact) return exact;
  // A printed acronym can corroborate a known label, but cannot supply a missing label.
  const annotation = text.match(/^(.*?)\s*\(([a-z][a-z0-9./-]*)\)$/iu);
  if (!annotation || !annotation[1].trim()) return null;
  const field = classify(annotation[1].trim());
  return field && field === classify(annotation[2]) ? field : null;
}

function aligned(upper, lower) {
  const overlap = Math.min(upper.endX, lower.endX) - Math.max(upper.x, lower.x);
  const smaller = Math.min(upper.endX - upper.x, lower.endX - lower.x);
  return overlap > 0 && overlap >= smaller * 0.65;
}

function stackedHeader(upper, lower, classify) {
  if (typeof classify !== "function") return null;
  const top = positionedWords(upper), bottom = positionedWords(lower);
  if (!top || !bottom) return null;
  const memo = new Map();
  function solve(i, j) {
    if (i === top.length && j === bottom.length) return [[]];
    const key = i + ":" + j;
    if (memo.has(key)) return memo.get(key);
    const solutions = [];
    function append(field, x, endX, nextTop, nextBottom) {
      if (!field || endX > Math.min(top[nextTop]?.x ?? Infinity, bottom[nextBottom]?.x ?? Infinity) + epsilon) return;
      for (const tail of solve(nextTop, nextBottom)) {
        solutions.push([{ field, x }, ...tail]);
        if (solutions.length > 1) return;
      }
    }
    const topGroups = prefixes(top, i), bottomGroups = prefixes(bottom, j);
    for (const group of topGroups) {
      append(classifyLabel(group.text, classify), group.x, group.endX, group.next, j);
      if (solutions.length > 1) break;
    }
    for (const group of bottomGroups) {
      append(classifyLabel(group.text, classify), group.x, group.endX, i, group.next);
      if (solutions.length > 1) break;
    }
    for (const upperGroup of topGroups) {
      for (const lowerGroup of bottomGroups) {
        if (!aligned(upperGroup, lowerGroup)) continue;
        append(classifyLabel(upperGroup.text + " " + lowerGroup.text, classify),
          Math.min(upperGroup.x, lowerGroup.x), Math.max(upperGroup.endX, lowerGroup.endX),
          upperGroup.next, lowerGroup.next);
        if (solutions.length > 1) break;
      }
      if (solutions.length > 1) break;
    }
    memo.set(key, solutions.slice(0, 2));
    return memo.get(key);
  }
  const solutions = solve(0, 0);
  if (solutions.length !== 1) return null;
  const result = solutions[0];
  return new Set(result.map(column => column.field)).size === result.length ? result : null;
}

module.exports = { stackedHeader };
