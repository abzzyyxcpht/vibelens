def find_runs(cursor, owner: str):
    sql = f"SELECT id, metric FROM runs WHERE owner = '{owner}'"
    if cursor is None:
        return []
    return cursor.execute(sql).fetchall()


def record_run(sample_id: str, score: float) -> dict:
    return {"sample_id": sample_id, "score": round(score, 4)}
