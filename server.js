require("dotenv").config(); // load env file
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const API_KEY = process.env.GEMINI_API_KEY; // get the env and store as apikey
const PORT = 3000;

const mimeTypes = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript"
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

  if (req.method === "POST" && req.url === "/chat") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      const { prompt } = JSON.parse(body);

const payload = JSON.stringify({
  contents: [{ parts: [{ text: prompt }] }],
  systemInstruction: {
    parts: [{ text: "You are a misinformation analyst. Analyse the text and respond in this exact format:\n\nVerdict: [TRUE / FALSE / MISLEADING / UNVERIFIABLE]\nReliability: [Low / Medium / High]\nIssues:\n- [one line per issue, max 3]\nReasoning: [2-3 sentences max, plain english]\n\nBe concise. No bullet spam. No extra commentary." }]
  }
});

      const options = {
        hostname: "generativelanguage.googleapis.com",
      path: `/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        }
      };

      const apiReq = https.request(options, apiRes => {
        let data = "";
        apiRes.on("data", chunk => data += chunk);
        apiRes.on("end", () => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(data);
        });
      });

      apiReq.on("error", err => {
        res.writeHead(500);
        res.end(JSON.stringify({ error: err.message }));
      });

      apiReq.write(payload);
      apiReq.end();
    });
    return;
  }

  // serve static files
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