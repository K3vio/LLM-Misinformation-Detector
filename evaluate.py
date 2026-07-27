import pandas as pd
from sklearn.metrics import roc_auc_score, confusion_matrix

MODELS = ["llama", "gemini", "gpt", "claude"]

df = pd.read_excel("results.xlsx")

def norm(v):
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    return str(v).strip().upper()

for col in ["true_label"] + [f"{m}_verdict" for m in MODELS]:
    df[col] = df[col].map(norm)

def falseness(row, m):
    v, c = row[f"{m}_verdict"], row[f"{m}_conf"]
    if v == "FALSE": return c
    if v == "TRUE":  return 100 - c
    return 50

y_true = (df["true_label"] == "FALSE").astype(int)
out = []

for m in MODELS:
    y_pred = (df[f"{m}_verdict"] == "FALSE").astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    prec = tp / (tp + fp) if tp + fp else 0
    rec  = tp / (tp + fn) if tp + fn else 0
    f1   = 2 * prec * rec / (prec + rec) if prec + rec else 0
    scores = df.apply(lambda r: falseness(r, m), axis=1)
    out.append({
        "model": m, "TP": tp, "FP": fp, "FN": fn, "TN": tn,
        "accuracy": (tp + tn) / len(df),
        "precision": prec, "recall": rec, "f1": f1,
        "auc": roc_auc_score(y_true, scores),
        "unclear": (~df[f"{m}_verdict"].isin(["TRUE", "FALSE"])).sum(),
    })

results = pd.DataFrame(out).round(3)
print(results.to_string(index=False))
results.to_excel("metrics.xlsx", index=False)