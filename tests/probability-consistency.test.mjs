import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectHorizonProbabilities } from '../src/probability-consistency.js';

test('keeps the calibrated 20-day estimate and marks all cells in violated comparisons', () => {
  const source = {
    horizon_probabilities: {
      dd_5pct: { '10d': { prob: 0.1829 }, '20d': { prob: 0.194 } },
      dd_10pct: {
        '10d': { prob: 0.1829, monotone_adjusted: true, prob_model_raw: 0.2231 },
        '20d': { prob: 0.1829, monotone_adjusted: true, prob_model_raw: 0.047, raw_prob: 0.018 },
      },
    },
  };
  const output = inspectHorizonProbabilities(source);
  assert.ok(output.probability_consistency.has_conflicts);
  assert.equal(output.horizon_probabilities.dd_10pct['10d'].prob, 0.2231);
  assert.equal(output.horizon_probabilities.dd_10pct['20d'].prob, 0.047);
  assert.equal(output.horizon_probabilities.dd_10pct['20d'].consistency_status, 'conflict');
  assert.equal(source.horizon_probabilities.dd_10pct['20d'].prob, 0.1829);
  assert.deepEqual(inspectHorizonProbabilities(output), output);
});

test('ignores unavailable cells and detects violations spanning a missing period', () => {
  const output = inspectHorizonProbabilities({
    horizon_probabilities: {
      dd_10pct: {
        '5d': { prob: 0.15 },
        '10d': { prob: null, status: 'insufficient_samples' },
        '20d': { prob: 0.12 },
      },
    },
  });
  assert.equal(output.horizon_probabilities.dd_10pct['10d'].prob, null);
  assert.equal(output.horizon_probabilities.dd_10pct['10d'].consistency_status, 'unavailable');
  assert.equal(output.probability_consistency.conflicts.length, 1);
  assert.equal(output.horizon_probabilities.dd_10pct['5d'].consistency_status, 'conflict');
});

test('preserves valid zero estimates and does not flag equal risk', () => {
  const output = inspectHorizonProbabilities({
    horizon_probabilities: {
      dd_5pct: { '5d': { prob: 0 } },
      dd_10pct: { '5d': { prob: 0 } },
    },
  });
  assert.equal(output.horizon_probabilities.dd_5pct['5d'].prob, 0);
  assert.equal(output.horizon_probabilities.dd_5pct['5d'].consistency_status, 'consistent');
  assert.equal(output.probability_consistency.has_conflicts, false);
});

test('compares across duration and threshold only when events are nested', () => {
  const output = inspectHorizonProbabilities({
    horizon_probabilities: {
      dd_5pct: { '5d': { prob: 0.01 }, '20d': { prob: 0.1 } },
      dd_10pct: { '10d': { prob: 0.2 } },
    },
  });
  assert.deepEqual(output.probability_consistency.conflicts, [{
    narrower: { group: 'dd_10pct', period: '10d' },
    broader: { group: 'dd_5pct', period: '20d' },
  }]);
  assert.equal(output.horizon_probabilities.dd_5pct['5d'].consistency_status, 'consistent');
});
