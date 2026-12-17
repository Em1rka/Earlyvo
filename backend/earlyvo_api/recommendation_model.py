import json
import logging
import math
import os
from dataclasses import dataclass
from pathlib import Path

FEATURES = ('affinity', 'discount', 'popularity', 'urgency')
BASELINE_WEIGHTS = (0.55, 0.20, 0.15, 0.10)
ATTRIBUTION_HOURS = 24


def sigmoid(logit):
    return 1 / (1 + math.exp(-max(-60, min(60, logit))))


@dataclass(frozen=True)
class RankingModel:
    version: str
    weights: tuple[float, ...]
    intercept: float

    def score(self, features):
        return sigmoid(self.intercept + sum(weight * value for weight, value in zip(self.weights, features)))


def read_model(path):
    payload = json.loads(Path(path).read_text(encoding='utf-8'))
    if payload['features'] != list(FEATURES):
        raise ValueError('Unexpected model feature order')
    weights = tuple(float(value) for value in payload['weights'])
    intercept = float(payload['intercept'])
    version = payload['version']
    if (len(weights) != len(FEATURES) or not all(math.isfinite(x) for x in (*weights, intercept))
            or not isinstance(version, str) or not 1 <= len(version) <= 100):
        raise ValueError('Invalid model parameters')
    return RankingModel(version, weights, intercept)


def load_model():
    path = os.getenv('EARLYVO_RECOMMENDATION_MODEL')
    if path:
        try:
            return read_model(path)
        except (OSError, ValueError, KeyError, TypeError):
            logging.getLogger(__name__).warning('Recommendation model unavailable; using rules')
    return None
