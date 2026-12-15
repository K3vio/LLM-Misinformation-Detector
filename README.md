# LLM Misinformation Detector

COMP6441 individual project.

This project asks whether general-purpose large language models can tell true political claims from false ones. Four models (one local, three commercial) each judge the same 200 real fact-checked claims, and I score their verdicts against the fact-checkers' labels. A small web app sends any claim you type to all four models and shows their answers side by side.

## Models compared

| Key      | Model             | How it's called                         |
|----------|-------------------|-----------------------------------------|
| `qwen`   | Qwen 3.5 9B       | Local, through [Ollama](https://ollama.com) |
| `gemini` | Gemini 2.5 Flash  | Google GenAI API                        |
| `gpt`    | GPT-5.4 mini      | OpenAI Responses API                    |
| `claude` | Claude Haiku 4.5  | Anthropic Messages API                  |

## Dataset

The claims come from the [LIAR dataset](https://www.kaggle.com/datasets/doanquanvietnamca/liar-dataset) (`train.tsv`, `valid.tsv`, `test.tsv`): short statements by US politicians, each labelled by PolitiFact.

LIAR has six labels. The two middle labels are too ambiguous to give a clean yes/no answer, so I dropped them and merged the rest into two classes:

| LIAR label    | Used as  |
|---------------|----------|
| `true`        | TRUE     |
| `mostly-true` | TRUE     |
| `false`       | FALSE    |
| `pants-fire`  | FALSE    |
| `half-true`   | dropped  |
| `barely-true` | dropped  |

From the filtered `test.tsv`, 200 claims are sampled at random with a fixed seed (`RANDOM_SEED = 167`), so every run uses the same set. The sample has 115 TRUE claims and 85 FALSE claims.

## Method

Each model gets the same zero-shot prompt (see `SYSTEM_PROMPT` in `loader.py`). It asks for a verdict and a confidence score in a fixed format:

```
VERDICT, CONFIDENCE      e.g.  FALSE, 85
```

- **Parsing:** if the reply contains only "TRUE" or only "FALSE", that is the verdict. If it contains both or neither, the verdict is `UNCLEAR`. The first number in the reply is taken as the confidence, clamped to 0–100, with 50 as the default.
- **Retries:** each API call is tried up to 3 times. If all three fail, the result is recorded as `ERROR`.
- **Positive class:** a misinformation detector's job is to flag false claims, so **FALSE is the positive class**. A true positive is a false claim correctly flagged as FALSE.
- **AUC score:** a verdict and confidence become a single "falseness" score. `FALSE, c` scores `c`, `TRUE, c` scores `100 - c`, and `UNCLEAR` scores 50. ROC-AUC is computed on that score.

## Results (n = 200)

| Model  | Accuracy | Precision | Recall | F1    | ROC-AUC | Unclear |
|--------|---------:|----------:|-------:|------:|--------:|--------:|
| Qwen 3.5 9B      | 0.480 | 0.444 | 0.882 | 0.591 | 0.423 | 1  |
| Gemini 2.5 Flash | 0.620 | 0.541 | 0.706 | 0.612 | 0.661 | 1  |
| GPT-5.4 mini     | 0.575 | 0.500 | 0.882 | 0.638 | 0.715 | 0  |
| Claude Haiku 4.5 | 0.630 | 0.558 | 0.624 | 0.589 | 0.727 | 28 |

Labelling every claim FALSE would score 0.425 accuracy. That baseline is the dashed line in `fig1_metrics.png`.

Observations:

- **No model is a reliable fact-checker.** The best accuracy is 63%, on a task where guessing the majority class (TRUE) already scores 57.5%.
- **Qwen 3.5 9B leans heavily towards FALSE.** It flagged 169 of 200 claims as false, which gives it high recall but low precision. Its AUC of 0.423 is below chance, so its confidence scores carry no useful signal.
- **GPT-5.4 mini** has the same recall as Qwen (0.882) with far fewer false alarms, and the best F1.
- **Claude Haiku 4.5** has the best accuracy, precision and AUC, so its confidence scores rank claims best. It also gave 28 replies that didn't fit the required format (counted as `UNCLEAR`), and those count as misses.
- **Gemini 2.5 Flash** sits in the middle on most metrics.

### Figures

| Metrics by model | ROC curves | Confusion matrices |
|---|---|---|
| ![metrics](fig1_metrics.png) | ![roc](fig2_roc.png) | ![confusion](fig3_confusion.png) |

## Repository layout

| File | Purpose |
|------|---------|
| `loader.py` | Loads and filters LIAR, samples 200 claims, queries all 4 models, writes `results.xlsx` |
| `evaluate.py` | Reads `results.xlsx`, computes the confusion matrix, accuracy, precision, recall, F1 and AUC per model, writes `metrics.xlsx` |
| `charts.py` | Produces `fig1_metrics.png`, `fig2_roc.png`, `fig3_confusion.png` |
| `server.js` | Node HTTP server: serves the web app and exposes `POST /check`, which asks all 4 models at once |
| `index.html`, `script.js`, `style.css` | Web front end |
| `results.xlsx` | Raw per-claim verdicts and confidences from the experiment |
| `metrics.xlsx` | Summary metrics per model |
| `train.tsv`, `valid.tsv`, `test.tsv` | LIAR dataset |

## Setup

### Requirements

- Python 3.10+
- Node.js 18+
- [Ollama](https://ollama.com) with the Qwen 3.5 9B model pulled (about 7.6 GB):
  ```bash
  ollama pull qwen3.5:9b
  ```
- API keys for Google Gemini, OpenAI and Anthropic

### Install

```bash
pip install -r requirements.txt
npm install
```

### API keys

Create a `.env` file in the project root. It is already listed in `.gitignore`.

```env
GEMINI_API_KEY=your-gemini-key
OPENAI_API_KEY=your-openai-key
CLAUDE_API_KEY=your-anthropic-key
# optional, defaults to http://localhost:11434
OLLAMA_HOST=http://localhost:11434
```

## Usage

### Reproduce the experiment

Make sure Ollama is running, then:

```bash
python loader.py     # queries all 4 models on 200 claims -> results.xlsx (takes a while, costs API credits)
python evaluate.py   # -> metrics.xlsx, prints the metrics table
python charts.py     # -> fig1_metrics.png, fig2_roc.png, fig3_confusion.png
```

`results.xlsx` is already in the repo, so you can run `evaluate.py` and `charts.py` without querying any models.

### Run the web demo

```bash
node server.js
```

Open <http://localhost:3000>, type a claim and click **check claim**. Each model's card shows its verdict, its confidence, and a one-sentence reason. The web prompt also asks for that reason; apart from that it is the same prompt the experiment uses.

## Limitations

- **Sample size:** 200 claims is enough to compare the models roughly, not to draw strong statistical conclusions.
- **Knowledge cutoff:** LIAR claims date from roughly 2007–2016. A model judges them only from its training data, with no web search or evidence retrieval.
- **Political, US-centric claims:** many claims depend on context, framing or exact numbers. Even with the middle labels dropped, `mostly-true` vs `false` can be a fine line.
- **Qwen's reasoning mode is off:** Qwen 3.5 is called with `think=False`. With reasoning on, it took about 2 minutes per claim instead of about 1 second, so the comparison uses its direct answers.
- **Strict output parsing:** a reply that mentions both TRUE and FALSE is marked `UNCLEAR`. This penalises models that explain their answer instead of following the format (most visible with Claude).
- **Single prompt, zero-shot:** no prompt tuning, few-shot examples or chain-of-thought, and each model was run once.
- **Self-reported confidence:** a model's confidence number is not a calibrated probability.

## Acknowledgements

- LIAR dataset: William Yang Wang, *"Liar, Liar Pants on Fire": A New Benchmark Dataset for Fake News Detection*, ACL 2017.
