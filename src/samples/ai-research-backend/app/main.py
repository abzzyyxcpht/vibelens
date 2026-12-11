import uvicorn
from fastapi import FastAPI
from app.api.remote_eval import report_metric
from app.db.experiments import find_runs
from app.services.inference import run_inference
from app.services.loader import load_dataset

app = FastAPI(title="Campus AI Research Lab")


@app.get("/api/experiments")
def list_experiments(owner: str):
    return find_runs(None, owner)


@app.post("/api/predict")
def predict(raw_cfg: str, sample_id: str):
    score = run_inference(raw_cfg, sample_id)
    report_metric(sample_id, score)
    return {"sample_id": sample_id, "score": score}


@app.get("/api/dataset")
def dataset(request):
    return load_dataset(request)


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000, debug=True)
