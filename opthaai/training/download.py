"""Download public datasets used to train the OpthaAI models (raw files)."""
import os, sys, time, subprocess
from huggingface_hub import hf_hub_download, snapshot_download

RAW = os.environ.get("RAW", "data/raw")
os.makedirs(RAW, exist_ok=True)

def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)

def files(repo, names, sub):
    out = os.path.join(RAW, sub)
    os.makedirs(out, exist_ok=True)
    for n in names:
        for attempt in range(4):
            try:
                p = hf_hub_download(repo, n, repo_type="dataset", local_dir=out)
                log("ok", repo, n)
                break
            except Exception as e:
                log("retry", repo, n, e)
                time.sleep(5 * (attempt + 1))

def snap(repo, sub, patterns=None):
    out = os.path.join(RAW, sub)
    for attempt in range(4):
        try:
            snapshot_download(repo, repo_type="dataset", local_dir=out, allow_patterns=patterns, max_workers=16)
            log("ok snapshot", repo)
            return
        except Exception as e:
            log("retry snapshot", repo, e)
            time.sleep(10 * (attempt + 1))

which = sys.argv[1:] or ["small", "oct", "fundus_big", "other"]

if "small" in which:
    files("bumbledeep/aptos", ["data/train-00000-of-00001.parquet"], "aptos")
    files("amin-nejad/idrid-disease-grading", [
        "data/train-00000-of-00001-d81b05cdbfbe95cd.parquet",
        "data/test-00000-of-00001-3eaaa0286c6f240e.parquet"], "idrid")
    files("davanstrien/OCTDL", ["OCTDL_labels.csv", "OCTDL.zip"], "octdl")

if "oct" in which:
    files("zacharielegault/Kermany2017-OCT", ["data/test-00000-of-00001.parquet"] +
          [f"data/train-{i:05d}-of-00016.parquet" for i in range(16)], "kermany")

if "fundus_big" in which:
    snap("Nj-1111/Glaucoma_Dataset", "airogs")
    snap("Peacein/color-fundus-eye", "peacein")
    snap("bumbledeep/rfmid", "rfmid", ["data/*"])
    snap("sngsfydy/Messidor2", "messidor2", ["data/*"])
    files("bumbledeep/eyepacs", [f"data/train-{i:05d}-of-00014.parquet" for i in range(3)], "eyepacs")

if "other" in which:
    files("hf-vision/chest-xray-pneumonia", ["data/test-00000-of-00001.parquet"], "cxr")
    out = os.path.join(RAW, "imagenette")
    os.makedirs(out, exist_ok=True)
    if not os.path.exists(os.path.join(out, "imagenette2-320")):
        subprocess.run(f"curl -sL https://s3.amazonaws.com/fast-ai-imageclas/imagenette2-320.tgz | tar xz -C {out}", shell=True, check=False)
        log("ok imagenette")

log("DONE", which)
