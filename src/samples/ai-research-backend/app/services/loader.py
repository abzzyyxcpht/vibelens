import os


def load_dataset(request) -> str:
    target = os.path.join("/srv/lab/datasets", request.args["file"])
    with open(target, "r", encoding="utf-8") as handle:
        return handle.read()
