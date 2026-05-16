// StopWords
const stopWords = new Set([
  "the","a","an","and","or","but","as","of","to","in","on","for","with","at",
  "by","from","up","about","into","over","after","is","are","was","were",
  "be","been","being","that","this","it","its","they","them","their","he","she",
  "we","you","i","not","so","if","then","than","too","very","can","could","should"
]);

// Tokenizer
function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(w => w && !stopWords.has(w));
}

// Build weighted vector from all user inputs
function getUserSections() {
  return [
    { text: document.querySelector("#topic").value, weight: 1.0 },
    { text: document.querySelector("#context").value, weight: 0.9 },
    { text: document.querySelector("#thesis").value, weight: 0.8 },
    { text: document.querySelector("#overall").value, weight: 0.7 },
    { text: document.querySelector("#keywords").value, weight: 0.7 },
    { text: document.querySelector("#related").value, weight: 0.6 },
    { text: document.querySelector("#background").value, weight: 0.4 },
    { text: document.querySelector("#hook").value, weight: 0.3 },
    { text: document.querySelector("#title").value, weight: 0.2 }
  ].filter(sec => sec.text.trim().length > 0);
}

function buildWeightedVector() {
  const sections = getUserSections();
  const vec = {};

  for (const sec of sections) {
    const words = tokenize(sec.text);
    for (const w of words) {
      vec[w] = (vec[w] || 0) + sec.weight;
    }
  }
  return vec;
}

// Cosine similarity
function cosineSimilarity(vecA, vecB) {
  let dot = 0, magA = 0, magB = 0;
  const allWords = new Set([...Object.keys(vecA), ...Object.keys(vecB)]);

  for (const w of allWords) {
    const a = vecA[w] || 0;
    const b = vecB[w] || 0;
    dot += a * b;
    magA += a * a;
    magB += b * b;
  }

  return dot / (Math.sqrt(magA) * Math.sqrt(magB) || 1);
}

// PDF Text Cleaning
function cleanExtractedText(text) {
  return text
    // Fix hyphenated line breaks: "li-\nke" → "like"
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")

    // Fix hyphen + space splits: "li- ke" → "like"
    .replace(/(\w)-\s+(\w)/g, "$1$2")

    // Remove leftover newlines inside paragraphs
    .replace(/\n+/g, " ")

    // Collapse multiple spaces → single space
    .replace(/\s{2,}/g, " ")

    // Trim edges
    .trim();
}

// File Upload Handling
document.querySelector("#fileInput").addEventListener("change", async function () {
  const file = this.files[0];
  if (!file) return;

  const source = document.querySelector("#source");

  const ext = file.name.split(".").pop().toLowerCase();

  if (ext === "txt") {
    const text = await file.text();
    source.value = text;
  }
  else if (ext === "docx") {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    source.value = result.value;
  }
  else if (ext === "pdf") {
    const pdf = await pdfjsLib.getDocument(await file.arrayBuffer()).promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(i => i.str).join(" ") + "\n";
    }

    // Clean up hyphens, spacing, etc.
    text = cleanExtractedText(text);

    source.value = text;
  }

});

// Dynamic Score Mapping
function mapScore(score, min, max) {
  if (max === min) return 1;
  return (score - min) / (max - min);
}

function scoreToColor(norm) {
  if (norm > 0.66) return "hStrong";
  if (norm > 0.33) return "hMedium";
  return "hWeak";
}

// Error message
errorContainer = document.querySelector("#resultsError");
resultsContent = document.querySelector("#resultsContent");
function resultsError(message) {
  resultsContent.style.display = "none";
  errorContainer.innerHTML = `
    <p style="color:red;">${message}</p>
  `;
  // Scroll to results section
  resultContainer.scrollIntoView({ behavior: "smooth" });
}

// Main Quote Finder
function findQuotes() {
  const source = document.querySelector("#source").value.trim();
  const resultContainer = document.querySelector("#resultContainer");
  const quotes = document.querySelector("#quotes");
  const annotatedDiv = document.querySelector("#annotatedSource");
  const requestedCount = parseInt(document.querySelector("#quoteCount").value);

  // Show results section now that user clicked
  resultContainer.style.display = "block";

  // Clear previous results
  resultsContent.style.display = "block";
  errorContainer.innerHTML = "";
  quotes.innerHTML = "";
  annotatedDiv.innerHTML = "";

  if (!source) {
    resultsError("Please provide source text or upload a file.");
    return;
  }

  const sentences = source.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);

  if (sentences.length === 0) {
    resultsError("No sentences detected in the source.");
    return;
  }

  const combinedVec = buildWeightedVector();
  const combinedWords = Object.keys(combinedVec);

  if (combinedWords.length === 0) {
    resultsError("Please fill in at least one input field.");
    return;
  }

  const results = [];

  for (const sentence of sentences) {
    const words = tokenize(sentence);
    if (words.length === 0) continue;

    const vec = {};
    for (const w of words) vec[w] = (vec[w] || 0) + 1;

    const similarity = cosineSimilarity(combinedVec, vec);
    results.push({ sentence, score: similarity });
  }

  results.sort((a, b) => b.score - a.score);

  // Guard: user requested more quotes than exist
  if (requestedCount > results.length) {
    resultsError(`Requested ${requestedCount} quotes, but only ${results.length} sentences exist in the source.`);
    return;
  }

  // trim to max 25 quotes for consistent scoring across different quote amount requests
  const quoteCount = Math.min(25, results.length);

  const topQuotes = results.slice(0, quoteCount);

  const maxScore = topQuotes[0].score;
  const minScore = topQuotes[topQuotes.length - 1].score;

  // trim to user requested count
  topQuotes.length = Math.min(requestedCount, topQuotes.length);

  let annotated = source;

  // Show quotes
  let quoteIndex = 1;
  
  for (const q of topQuotes) {
    const norm = mapScore(q.score, minScore, maxScore);
    const cssClass = scoreToColor(norm);
    const score = q.score.toFixed(4);

    // individual quotes with score and color coding
    quotes.innerHTML += `
      <div class="quote">
        <h4>Quote ${quoteIndex}: </h4>
        <span class="score ${cssClass}">Score: ${score}</span>
        <p>${q.sentence}</p>
      </div>
    `;

    // Add highlighting to Annotated section
    const safeSentence = q.sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    annotated = annotated.replace(
      new RegExp(safeSentence, "g"),
      `<span class="${cssClass} highlighted" data-quote="${quoteIndex++}" data-score="${score}">${q.sentence}</span>`
    );

  }

  annotatedDiv.innerHTML = annotated;

  // Scroll to results section
  resultContainer.scrollIntoView({ behavior: "smooth" });

}

document.addEventListener("click", e => {
  const quote = e.target.closest(".highlighted") || e.target.closest(".quote p");
  if (!quote) return;

  const text = quote.textContent.trim();
  navigator.clipboard.writeText(text);

  quote.classList.add("copied");
  setTimeout(() => quote.classList.remove("copied"), 500);
});