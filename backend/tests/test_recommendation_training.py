import json

import pytest

from earlyvo_api import train_recommendations as training
from earlyvo_api.recommendation_model import RankingModel, read_model


def test_training_exports_coefficients_and_uses_current_holdout_baseline(tmp_path, monkeypatch):
    train = [
        ((0.0, 1.0, 0.0, 0.0), 0), ((0.4, 0.0, 0.0, 0.0), 0),
        ((0.9, 0.0, 0.0, 0.0), 1), ((1.0, 0.4, 0.0, 0.0), 1),
    ] * 15
    validation = train[:20]
    monkeypatch.setenv('DATABASE_URL', 'unused-by-fixture')
    monkeypatch.delenv('EARLYVO_RECOMMENDATION_MODEL', raising=False)
    monkeypatch.setattr(training, 'real_examples', lambda _: (train, validation))
    output = tmp_path / 'candidate.json'
    monkeypatch.setattr('sys.argv', ['train', 'postgres', '--output', str(output)])
    training.main()
    artifact = output.read_bytes()
    assert json.loads(artifact)['metrics']['validation_auc'] == 1.0
    assert read_model(output).weights[0] > 0

    # The candidate beats the rules and chance, but loses to the deployed model.
    monkeypatch.setattr(training, 'fit', lambda *_: RankingModel('candidate', (1.0, 1.0, 0.0, 0.0), 0.0))
    monkeypatch.setattr(training, 'baseline', lambda features: features[1])
    with pytest.raises(SystemExit, match='Existing model kept'):
        training.main()
    assert output.read_bytes() == artifact
