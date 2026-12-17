import argparse
import json
import os
import random
import tempfile
from datetime import datetime, timedelta, timezone
from itertools import groupby
from pathlib import Path

from psycopg import connect
from psycopg.conninfo import conninfo_to_dict

from .recommendation_model import ATTRIBUTION_HOURS, BASELINE_WEIGHTS, FEATURES, RankingModel, read_model, sigmoid


def fit(examples, version, initial=None):
    weights = list(initial.weights) if initial else [0.0] * len(FEATURES)
    intercept = initial.intercept if initial else 0.0
    for _ in range(350):
        gradient = [0.0] * len(FEATURES)
        bias = 0.0
        for features, label in examples:
            error = sigmoid(intercept + sum(w * x for w, x in zip(weights, features))) - label
            bias += error
            for index, value in enumerate(features):
                gradient[index] += error * value
        intercept -= 0.25 * bias / len(examples)
        weights = [w - 0.25 * (g / len(examples) + 0.005 * w) for w, g in zip(weights, gradient)]
    return RankingModel(version, tuple(weights), intercept)


def auc(examples, score):
    ranked = sorted((score(features), label) for features, label in examples)
    negatives = wins = 0
    for _, tied in groupby(ranked, key=lambda item: item[0]):
        labels = [label for _, label in tied]
        positive = sum(labels)
        negative = len(labels) - positive
        wins += positive * (negatives + negative / 2)
        negatives += negative
    positive_total = len(ranked) - negatives
    return wins / (positive_total * negatives)


def baseline(features):
    return sum(w * x for w, x in zip(BASELINE_WEIGHTS, features))


def bootstrap():
    rng = random.Random(42)
    examples = []
    for _ in range(3000):
        affinity, discount, popularity, urgency = features = tuple(rng.random() for _ in FEATURES)
        chance = sigmoid(-4.4 + 3 * affinity + 2.1 * discount + 0.8 * popularity + 0.4 * urgency)
        examples.append((features, int(rng.random() < chance)))
    return examples[:2400], examples[2400:]


def real_examples(dsn):
    # Wait for the attribution window and any associated visit to finish before assigning labels.
    options = conninfo_to_dict(dsn).get('options', '')
    with connect(dsn, connect_timeout=5, options=f'{options} -c statement_timeout=30000'.strip()) as connection:
        rows = connection.execute('''
            SELECT i.features, COALESCE(outcome.booked, false)::int, i.shown_at,
                   GREATEST(i.shown_at + make_interval(hours => %s), outcome.visit_end)
            FROM recommendation_impressions i
            LEFT JOIN LATERAL (
                SELECT bool_or(status IN ('confirmed', 'arrived')) AS booked,
                       max(GREATEST(((visit_date + visit_time) AT TIME ZONE 'Asia/Bishkek')
                                    + make_interval(mins => duration), status_changed_at)) AS visit_end
                FROM bookings WHERE recommendation_impression_id = i.id
                AND created_at >= i.shown_at
                AND created_at <= i.shown_at + make_interval(hours => %s)
            ) outcome ON true
            WHERE i.shown_at >= now() - interval '180 days'
            AND GREATEST(i.shown_at + make_interval(hours => %s), outcome.visit_end) < now()
            ORDER BY i.shown_at DESC, i.id DESC LIMIT 30000
        ''', (ATTRIBUTION_HOURS,) * 3).fetchall()
    if not rows:
        return [], []
    rows.reverse()
    split = rows[int(len(rows) * 0.8)][2]
    train = [(features, label) for features, label, shown, settled in rows if shown < split and settled < split]
    test = [(features, label) for features, label, shown, _ in rows if shown >= split]
    return train, test


def save_model(path, model, source, metrics):
    payload = {
        'version': model.version, 'source': source, 'features': FEATURES,
        'weights': model.weights, 'intercept': model.intercept, 'metrics': metrics,
    }
    target = Path(path)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=target.parent, delete=False) as file:
        temp = Path(file.name)
        try:
            json.dump(payload, file, indent=2)
            file.write('\n')
            file.close()
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description='Train the EarlyVo recommendation ranker')
    parser.add_argument('source', choices=('bootstrap', 'postgres'))
    parser.add_argument('--output', required=True)
    parser.add_argument('--initial-model')
    parser.add_argument('--current-model', help='Model currently used for ranking, for holdout comparison')
    args = parser.parse_args()
    if args.source == 'bootstrap':
        train, test = bootstrap()
        version = 'bootstrap-v1'
    else:
        train, test = real_examples(os.environ['DATABASE_URL'])
        version = datetime.now(timezone.utc).strftime('bookings-%Y%m%dT%H%M%SZ')
    for name, examples, minimum in [('train', train, 20), ('validation', test, 5)]:
        positives = sum(label for _, label in examples)
        if min(positives, len(examples) - positives) < minimum:
            raise SystemExit(f'Not enough settled examples in {name}: {len(examples)} total, {positives} bookings. Existing model kept.')
    initial = read_model(args.initial_model) if args.initial_model else None
    model = fit(train, version, initial)
    validation_auc = auc(test, model.score)
    rules_auc = auc(test, baseline)
    metrics = {'train_rows': len(train), 'validation_rows': len(test),
               'validation_auc': round(validation_auc, 6), 'rules_auc': round(rules_auc, 6)}
    current_path = args.current_model or os.getenv('EARLYVO_RECOMMENDATION_MODEL')
    if args.source == 'postgres' and not current_path and Path(args.output).is_file():
        current_path = args.output
    current_auc = auc(test, read_model(current_path).score) if args.source == 'postgres' and current_path else rules_auc
    if current_path and args.source == 'postgres':
        metrics['current_model_auc'] = round(current_auc, 6)
    print(json.dumps(metrics))
    if args.source == 'postgres' and (validation_auc <= 0.5 or validation_auc < max(rules_auc, current_auc)):
        raise SystemExit('Candidate did not beat chance or match the ranking baselines. Existing model kept.')
    save_model(args.output, model, args.source, metrics)


if __name__ == '__main__':
    main()
