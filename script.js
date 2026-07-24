let x = "";

async function handleSubmit() {
  const input = document.getElementById("promptInput").value.trim();
  if (!input) return;

  const btn = document.querySelector("button");
  const outputDiv = document.getElementById("output");
  const outputValue = document.getElementById("outputValue");

  btn.textContent = "sending...";
  btn.disabled = true;
  outputDiv.style.display = "block";
  outputValue.textContent = "thinking...";

  try {
    const res = await fetch("http://localhost:3000/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: input })
    });

    const data = await res.json();

    if (data.error) {
      outputValue.textContent = "api error: " + data.error.message;
      return;
    }

    x = data.candidates[0].content.parts[0].text;

    console.log("x =", x);
    outputValue.innerHTML = x.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  } catch (err) {
    outputValue.textContent = "error: couldn't reach the server. is server.js running?";
    console.error(err);
  } finally {
    btn.textContent = "send";
    btn.disabled = false;
  }
}