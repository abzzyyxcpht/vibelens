import requests
from app.config import EVAL_CALLBACK_URL, LAB_MODEL_TOKEN


def report_metric(sample_id: str, score: float):
    headers = {"Authorization": f"Bearer {LAB_MODEL_TOKEN}"}
    payload = {"sample_id": sample_id, "score": score}
    return requests.post(EVAL_CALLBACK_URL, json=payload, headers=headers, verify=False, timeout=5)
