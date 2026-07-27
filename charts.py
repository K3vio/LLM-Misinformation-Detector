import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.metrics import roc_curve, roc_auc_score, confusion_matrix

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

# ---------- 1. grouped metric bars ----------
metrics = pd.read_excel("metrics.xlsx").set_index("model")
metrics[["accuracy", "precision", "recall", "f1"]].plot(
    kind="bar", figsize=(8, 5), rot=0, width=0.8
)
plt.axhline(0.425, ls="--", c="grey", lw=1, label="always-FALSE baseline")
plt.ylim(0, 1)
plt.ylabel("score")
plt.title("Detection performance by model (n=200, positive class = FALSE)")
plt.legend(loc="upper right", fontsize=8)
plt.tight_layout()
plt.savefig("fig1_metrics.png", dpi=200)
plt.close()

# ---------- 2. ROC curves ----------
plt.figure(figsize=(6, 6))
for m in MODELS:
    scores = df.apply(lambda r: falseness(r, m), axis=1)
    fpr, tpr, _ = roc_curve(y_true, scores)
    plt.plot(fpr, tpr, label=f"{m} (AUC {roc_auc_score(y_true, scores):.3f})")
plt.plot([0, 1], [0, 1], "k--", lw=1, label="chance")
plt.xlabel("false positive rate")
plt.ylabel("true positive rate")
plt.title("ROC curves")
plt.legend(loc="lower right")
plt.tight_layout()
plt.savefig("fig2_roc.png", dpi=200)
plt.close()

# ---------- 3. confusion matrices ----------
fig, axes = plt.subplots(2, 2, figsize=(8, 7))
for ax, m in zip(axes.ravel(), MODELS):
    y_pred = (df[f"{m}_verdict"] == "FALSE").astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    sns.heatmap(cm, annot=True, fmt="d", cbar=False, cmap="Blues", ax=ax,
                xticklabels=["pred TRUE", "pred FALSE"],
                yticklabels=["actual TRUE", "actual FALSE"])
    ax.set_title(m)
plt.tight_layout()
plt.savefig("fig3_confusion.png", dpi=200)
plt.close()

print("saved fig1_metrics.png, fig2_roc.png, fig3_confusion.png")