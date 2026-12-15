const MODEL_LABELS = {
  qwen: "Qwen 3.5 9B",
  gemini: "Gemini 2.5 Flash",
  gpt: "GPT-5.4 mini",
  claude: "Claude Haiku 4.5",
};

async function handleSubmit() {
  const input = document.getElementById("claimInput").value.trim();
  if (!input) return;

  const btn = document.getElementById("sendBtn");
  const outputDiv = document.getElementById("output");
  const cards = document.getElementById("cards");

  btn.textContent = "checking...";
  btn.disabled = true;
  outputDiv.style.display = "block";
  cards.innerHTML = `<p class="loading">asking all 4 models... this can take a few seconds.</p>`;

  try {
    const res = await fetch("http://localhost:3000/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claim: input }),
    });

    const data = await res.json();

    if (data.error) {
      cards.innerHTML = `<p class="loading">error: ${data.error}</p>`;
      return;
    }

    cards.innerHTML = "";
    for (const r of data.results) {
      cards.appendChild(renderCard(r));
    }
  } catch (err) {
    cards.innerHTML = `<p class="loading">couldn't reach the server. is server.js running?</p>`;
    console.error(err);
  } finally {
    btn.textContent = "check claim";
    btn.disabled = false;
  }
}

function renderCard(r) {
  const card = document.createElement("div");
  card.className = "card";

  const verdictClass =
    r.verdict === "TRUE" ? "true"
    : r.verdict === "FALSE" ? "false"
    : r.verdict === "ERROR" ? "error"
    : "unclear";

  card.innerHTML = `
    <div class="card-top">
      <span class="model-name">${MODEL_LABELS[r.model] || r.model}</span>
      <span class="verdict ${verdictClass}">${r.verdict}</span>
    </div>
    <div class="conf-row">
      <div class="conf-track">
        <div class="conf-fill ${verdictClass}" style="width:${r.verdict === "ERROR" ? 0 : r.conf}%"></div>
      </div>
      <span class="conf-num">${r.verdict === "ERROR" ? "--" : r.conf + "%"}</span>
    </div>
    ${r.reason ? `<p class="reason"></p>` : ""}
  `;

  if (r.reason) {
    card.querySelector(".reason").textContent = r.reason;
  }
  return card;
}