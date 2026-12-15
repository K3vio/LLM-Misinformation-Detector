require("dotenv").config();
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const PORT = 3000;
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const CLAUDE_KEY = process.env.CLAUDE_API_KEY;
const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";

// Same prompt used in loader
const SYSTEM_PROMPT =
  "You are a careful assistant that assesses factual claims. " +
  "You will be given a single claim. " +
  "Judge whether the claim is accurate or inaccurate based on your knowledge. " +
  "If the claim is accurate or largely accurate, the verdict is TRUE. " +
  "If the claim is inaccurate or largely inaccurate, the verdict is FALSE. " +
  "Also give a confidence score from 0 to 100 for how sure you are. " +
  "Also give a short one sentence reason for your verdict. " +
  "Respond in EXACTLY this format and nothing else: VERDICT, CONFIDENCE, REASON " +
  "For example: FALSE, 85, This claim contradicts well established scientific consensus.";

function buildFullPrompt(claim) {
  return `${SYSTEM_PROMPT}\n\nClaim: ${claim}\n\nAnswer:`;
}

// parsing the response
function parseResponse(ans) {
  const raw = (ans || "").trim();

  // try the strict "VERDICT, CONFIDENCE, REASON" format first
  const match = raw.match(/^(TRUE|FALSE)\s*,\s*(\d+)\s*,\s*(.+)$/is);
  if (match) {
    const verdict = match[1].toUpperCase();
    const conf = Math.max(0, Math.min(100, parseInt(match[2], 10)));
    const reason = match[3].trim();
    return { verdict, conf, reason };
  }

  // fallback: old loose parsing for whenever a model doesn't follow format, no reason available
  const t = raw.toUpperCase();
  const hasTrue = t.includes("TRUE");
  const hasFalse = t.includes("FALSE");
  let verdict;
  if (hasFalse && !hasTrue) verdict = "FALSE";
  else if (hasTrue && !hasFalse) verdict = "TRUE";
  else verdict = "UNCLEAR";

  const numbers = t.match(/\d+/g);
  let conf = 50;
  if (numbers && numbers.length) {
    conf = Math.max(0, Math.min(100, parseInt(numbers[0], 10)));
  }
  return { verdict, conf, reason: "" };
}

// https helper
function httpsJson(options, payload) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        let body;
        try {
          body = JSON.parse(data);
        } catch (e) {
          return reject(new Error("bad json: " + data.slice(0, 200)));
        }
        // api returned an error (bad key, deprecated model, no credits...) -> show as ERROR, not UNCLEAR
        if (res.statusCode >= 400 || body.error) {
          const msg = body.error?.message || JSON.stringify(body.error) || `HTTP ${res.statusCode}`;
          return reject(new Error(msg));
        }
        resolve({ status: res.statusCode, body });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// ollama is local
function askQwen(claim, model = "qwen3.5:9b") {
  return new Promise((resolve, reject) => {
    const url = new URL("/api/generate", OLLAMA_HOST);
    const payload = JSON.stringify({
      model,
      prompt: buildFullPrompt(claim),
      stream: false,
      think: false, // qwen reasoning off, otherwise ~2 min per claim
    });
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: "POST",
        headers: { "Content-Type": "application/json" },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            const body = JSON.parse(data);
            if (body.error) return reject(new Error(body.error)); // e.g. model not pulled yet
            const raw = body.response || "";
            resolve({ ...parseResponse(raw), raw });
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

// gemini
async function askGemini(claim, model = "gemini-2.5-flash") {
  const payload = JSON.stringify({
    contents: [{ parts: [{ text: buildFullPrompt(claim) }] }],
  });
  const { body } = await httpsJson(
    {
      hostname: "generativelanguage.googleapis.com",
      path: `/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
    },
    payload
  );
  const raw = body?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return { ...parseResponse(raw), raw };
}

// gpt
async function askGpt(claim, model = "gpt-5.4-mini") {
  const payload = JSON.stringify({
    model,
    input: buildFullPrompt(claim),
  });
  const { body } = await httpsJson(
    {
      hostname: "api.openai.com",
      path: "/v1/responses",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_KEY}`,
      },
    },
    payload
  );
  // responses api
  let raw = "";
  if (body.output_text) {
    raw = body.output_text;
  } else if (Array.isArray(body.output)) {
    for (const item of body.output) {
      if (item.content) {
        for (const c of item.content) {
          if (c.type === "output_text" && c.text) raw += c.text;
        }
      }
    }
  }
  return { ...parseResponse(raw), raw };
}

// claude
async function askClaude(claim, model = "claude-haiku-4-5") {
  const payload = JSON.stringify({
    model,
    max_tokens: 300,
    messages: [{ role: "user", content: buildFullPrompt(claim) }],
  });
  const { body } = await httpsJson(
    {
      hostname: "api.anthropic.com",
      path: "/v1/messages",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": CLAUDE_KEY,
        "anthropic-version": "2023-06-01",
      },
    },
    payload
  );
  let raw = "";
  if (Array.isArray(body.content)) {
    for (const block of body.content) {
      if (block.type === "text") raw += block.text;
    }
  }
  return { ...parseResponse(raw), raw };
}

// try
async function tryModel(name, fn, claim, attempts = 2, delay = 1500) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fn(claim);
      return { model: name, ...r, error: null };
    } catch (e) {
      if (i < attempts - 1) await new Promise((res) => setTimeout(res, delay));
      else return { model: name, verdict: "ERROR", conf: 50, raw: "", error: e.message };
    }
  }
}

// server
const mimeTypes = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
};

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "POST" && req.url === "/check") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      try {
        const { claim } = JSON.parse(body);
        if (!claim || !claim.trim()) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "empty claim" }));
          return;
        }

        // run all
        const results = await Promise.all([
          tryModel("qwen", askQwen, claim),
          tryModel("gemini", askGemini, claim),
          tryModel("gpt", askGpt, claim),
          tryModel("claude", askClaude, claim),
        ]);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ claim, results }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // static files
  let filePath = req.url === "/" ? "/index.html" : req.url;
  filePath = path.join(__dirname, filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "text/plain" });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`server running at http://localhost:${PORT}`);
});