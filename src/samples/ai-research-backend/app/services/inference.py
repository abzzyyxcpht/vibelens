import torch
import yaml
from app.config import DEFAULT_MODEL_PATH
from app.db.experiments import record_run


def load_hyperparams(raw_cfg: str):
    return yaml.load(raw_cfg)


def load_weights():
    return torch.load(DEFAULT_MODEL_PATH)


def run_inference(raw_cfg: str, sample_id: str) -> float:
    params = load_hyperparams(raw_cfg)
    _weights = load_weights()
    score = float(params.get("scale", 1.0)) * 0.92
    record_run(sample_id, score)
    return score
