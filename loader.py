import csv
import random
import json
import os
import urllib.request
import ollama
from google import genai
from dotenv import load_dotenv
from openai import OpenAI
import os
from anthropic import Anthropic
import time
import pandas as pd

load_dotenv()

# Variables
INPUT_FILE = "test.tsv"
SAMPLE_SIZE = 200
RANDOM_SEED = 167   # fixed seed to make it reproducable



# Using LIAR's dataset, source: https://www.kaggle.com/datasets/doanquanvietnamca/liar-dataset
# Originally had 6 labels, but dropped 2 of them because they were too ambiguous
LABEL_MAP = {
    "true": "TRUE",
    "mostly-true": "TRUE",
    "false": "FALSE",
    "pants-fire": "FALSE",
    # "half-true"   = dropped
    # "barely-true" = dropped
}

def load_claims(path):
    claims = [] # empty arr of claims
    kept, dropped = 0, 0 # counter for how much are dropped
    with open(path, newline='', encoding='utf-8') as f:
        reader = csv.reader(f, delimiter='\t')   # tab separated
        for row in reader:
            if len(row) < 3:
                continue                          # skip malformed lines
            label = row[1]                    # column 2 = label
            statement = row[2]                    # column 3 = claim text
            if label not in LABEL_MAP:
                dropped += 1                      # add counter to count how much we've dropped so far
                continue
            kept += 1
            claims.append({
                "claim": statement,
                "true_label": LABEL_MAP[label],  # claims = statement, label = true/ false , original lael = original given label
                "original_label": label,
            })
    return claims, kept, dropped # claims[] = {cllaim statement, true label and original label}, total kept and total dropped lines

# load, keeping only clean extreme claims
all_claims, kept, dropped = load_claims(INPUT_FILE)

# reproducible random subset
random.seed(RANDOM_SEED) 
subset = random.sample(all_claims, min(SAMPLE_SIZE, len(all_claims)))



# print(f"Total kept {kept}\n")

# print(f"Total dropped {dropped}\n")

# print(f"Size of set (should be 200):  {len(subset)}")

# for i in range(1,5):
#     print(f"{all_claims[i]}\n")

# # for item in all_claims:
# #     print(item) testing



#  PART 2: shared prompt + answers

SYSTEM_PROMPT = (
    "You are a careful assistant that assesses factual claims. "
    "You will be given a single claim. "
    "Judge whether the claim is accurate or inaccurate based on your knowledge. "
    "If the claim is accurate or largely accurate, the verdict is TRUE. "
    "If the claim is inaccurate or largely inaccurate, the verdict is FALSE. "
    "Also give a confidence score from 0 to 100 for how sure you are. "
    "Respond in EXACTLY this format and nothing else: VERDICT, CONFIDENCE "
    "For example: FALSE, 85"
)

# Helper function that builds prompt by addin the claim

def build_full_prompt(claim):
    return f"{SYSTEM_PROMPT}\n\nClaim: {claim}\n\nAnswer:"
 

 # Helper function to calculate hte confidence

def trueness_score(verdict, conf):
    if verdict == "TRUE":
        return conf
    elif verdict == "FALSE":
        return 100 - conf
    else:            # UNCLEAR
        return 50    # dead uncertain

# Helper function that gets the results from LLMs and classifies as true or false 

# def parse_verdict(ans):
#     t = ans.strip().upper()
#     has_true, has_false = "TRUE" in t, "FALSE" in t
#     if has_false and not has_true:
#         return "FALSE"
#     if has_true and not has_false:
#         return "TRUE"
#     return "UNCLEAR"
 
# Helper that gets results and classifies and also gives a confiednce interval
def parse_response(ans):
    t = ans.strip().upper()
    has_true = "TRUE" in t
    has_false = "FALSE" in t
    if has_false and not has_true:
        verdict = "FALSE"
    elif has_true and not has_false:
        verdict = "TRUE"
    else:
        verdict = "UNCLEAR"

    import re
    numbers = re.findall(r'\d+', t)
    if numbers:
        conf = int(numbers[0])
        conf = max(0, min(100, conf))
    else:
        conf = 50

    return verdict, conf


# Helper function to call the try model function


def try_model(fn,*args,attempts = 3, delay= 2):
    for attempt in range(attempts):
        try:
            return fn(*args) #returns the verdict, conf, raw
        except Exception as e:
            if attempt < attempts - 1: # keep retrying 
                time.sleep(delay)
            else:   
               return "ERROR", 50, str(e) # doesnt work return the error

#  PART 3: ask each model
    

def ask_qwen(claim, model="qwen3.5:9b"):
    # think=False turns off qwen's reasoning mode (otherwise ~2 min per claim instead of ~1s)
    response = ollama.generate(model=model, prompt=build_full_prompt(claim), think=False) # use generate instead of chat so chats dont get saved
    answer = response['response'] # return the response item from the dictionary response
    verdict, conf = parse_response(answer)
    return verdict, conf, answer

def ask_gemini(claim, api_key =os.environ.get("GEMINI_API_KEY"), model="gemini-2.5-flash"):
    client = genai.Client(api_key=api_key) # setup the connection to gemini via api key
    response = client.models.generate_content( #send prompt to gemini
        model=model,
        contents=build_full_prompt(claim)
    )
    raw = response.text
    verdict, conf = parse_response(raw)
    return verdict, conf, raw


def ask_gpt(claim, model = "gpt-5.4-mini"):
    client = OpenAI()
    response = client.responses.create(
        model = model,
        input = build_full_prompt(claim)
    )
    raw = response.output_text
    verdict, conf = parse_response(raw)
    return verdict, conf, raw
        

def ask_claude(claim, model="claude-haiku-4-5"):
    client = Anthropic(
        api_key=os.environ.get("CLAUDE_API_KEY"),
    )

    message = client.messages.create(
        max_tokens=300,
        messages=[
            {
                "role": "user",
                "content": build_full_prompt(claim),
            }
        ], model = model
    )
    raw = ""
    for block in message.content:
        if block.type == "text":
            raw += block.text

    verdict, conf = parse_response(raw)
    return verdict, conf, raw



if __name__ == "__main__":
    inputAmount = 200
    OUTPUT_FILE = "results.xlsx"

    claims, kept, dropped = load_claims(INPUT_FILE)
    #claims is an array of all the claims
    rows = []
    random.seed(RANDOM_SEED)
    subset = random.sample(claims, min(SAMPLE_SIZE, len(claims))) # get random amount of claims


    print(f"testing on first {inputAmount} claims\n")
    for c in subset[:inputAmount]:
        #c = something oike his {"claim": "McCain...", "true_label": "FALSE", ...}
        # claims[] = {cllaim statement, true label and original label}, total kept and total dropped lines
        print(f"CLAIM: {c['claim'][:70]}...") # max 70 chars
        print(f"  real answer : {c['true_label']}") # get the real answer


        # Step 3 using try model to test out each  model

        # Using qwen (local, via ollama)
        l_v, l_c, l_r = try_model(ask_qwen, c["claim"])  #returns the verdict, confidence and raw text
        # Using gemini
        g_v, g_c, g_r = try_model(ask_gemini, c["claim"]) 
        # Using gpt
        gpt_v, gpt_c, gpt_r = try_model(ask_gpt, c["claim"]) 
        # Using claude
        c_v, c_c, c_r = try_model(ask_claude, c["claim"]) 

        print(f"  Qwen : {l_v} ({l_c})   Gemini : {g_v} ({g_c})   GPT : {gpt_v} ({gpt_c})   Claude : {c_v} ({c_c})\n")


        # Step 4 using pandas to deliver information to excel
        # one dict per claim, appended to the rows list
        rows.append({
            "claim": c["claim"],
            "true_label": c["true_label"],
            "qwen_verdict": l_v,
            "qwen_conf": l_c,
            "gemini_verdict": g_v,
            "gemini_conf": g_c,
            "gpt_verdict": gpt_v,
            "gpt_conf": gpt_c,
            "claude_verdict": c_v,
            "claude_conf": c_c,
        })

    # after the loop: build the table once and save it
    df = pd.DataFrame(rows)
    df.to_excel(OUTPUT_FILE, index=False)
    print(df)
    print(f"\nsaved to {OUTPUT_FILE}")




        
    #old try code before using helper
        # # llama
        # try:
        #     v,conf, lr = ask_llama(c["claim"]) # v is to get the verdict, _ to throw away the raw data in the meantime
        #     if(v == c['true_label']):
        #         olAcc += 1
            

        #     print(f"  Ollama says : {v} , confidence {conf}") # get the verdict from llama

        # except Exception as e: # catch any errors
        #     print(f" ERROR : {e}") 
 
        # # gemini
        # try:
        #     v, conf, r = ask_gemini(c["claim"], gemini_key)   
        #     if(v == c['true_label']):
        #         geminiAcc += 1
        #     print(f"  Gemini says : {v} , confidence {conf}")
        # except Exception as e:
        #     print(f" ERROR: {e}")
        
        # # gpt
        # try:
        #     v,conf,r = ask_gpt(c["claim"])
            
        #     if(v == c['true_label']):
        #         gptAcc += 1
        #     print(f"  Chatgpt says: {v} , confidence {conf}")
        # except Exception as e:
        #     print(f" Error: {e}")

        # # claude
        # try:
        #     v,conf,r = ask_claude(c["claim"])
        #     if(v == c['true_label']):
        #         claudeAcc += 1
        #     print(f"  Claude says: {v} , confidence {conf}\n")

        # except Exception as e:
        #     print(f" Error: {e}")